import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { decryptVaultPayload, encryptVaultPayload } from './vaultCrypto';
import { computeLocalEmbedding, cosineSimilarity } from './vectorEngine';

export interface IndexedDocument {
  id: number;
  url: string;
  domain: string;
  title: string;
  excerpt: string;
  content: string;
  snapshotHtml: string;
  embedding: number[];
  wordCount: number;
  contentHash: string;
  savedAt: number;
}

export interface SearchHit {
  id: number;
  url: string;
  domain: string;
  title: string;
  snippet: string;
  matchedTerms: string[];
  score: number;
  bm25Score: number;
  vectorScore: number;
  matchType: 'hybrid' | 'lexical' | 'semantic';
  wordCount: number;
  savedAt: number;
}

export interface VaultStats {
  totalDocs: number;
  uniqueTerms: number;
  totalWords: number;
  indexFileBytes: number;
}

export interface ParsedQuery {
  siteFilter: string | null;
  phrases: string[];
  terms: string[];
  rawFreeText: string;
}

interface SerializedVault {
  version: number;
  nextId: number;
  docs: IndexedDocument[];
}

const STOP_WORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from',
  'has', 'have', 'he', 'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that',
  'the', 'to', 'was', 'were', 'will', 'with', 'this', 'they', 'you', 'your',
  'we', 'can', 'not', 'all', 'if', 'into', 'than', 'then', 'there', 'their',
]);

const BM25_K1 = 1.5;
const BM25_B = 0.75;
const RRF_K = 60;

/**
 * Tokenizes text into normalized search terms while splitting camelCase/snake_case
 * identifiers so technical docs and code snippets remain searchable.
 */
export function tokenize(text: string): string[] {
  const splitCamel = text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_./:-]+/g, ' ')
    .toLowerCase();

  const rawTokens = splitCamel.match(/[a-z0-9]{2,}/g);
  if (!rawTokens) return [];

  return rawTokens.filter((token) => !STOP_WORDS.has(token));
}

/**
 * Parses power-user operators (`site:domain.com`, `"exact phrase"`) alongside free-text terms.
 */
export function parseSearchQuery(rawQuery: string): ParsedQuery {
  let siteFilter: string | null = null;
  const phrases: string[] = [];

  let working = rawQuery.replace(/"([^"]+)"/g, (_m, phrase: string) => {
    const cleanPhrase = phrase.trim().toLowerCase();
    if (cleanPhrase) phrases.push(cleanPhrase);
    return ' ';
  });

  working = working.replace(/\bsite:([^\s]+)/gi, (_m, domain: string) => {
    siteFilter = domain.trim().toLowerCase().replace(/^www\./, '');
    return ' ';
  });

  const freeText = `${working} ${phrases.join(' ')}`.trim();
  const terms = Array.from(new Set(tokenize(freeText)));

  return {
    siteFilter,
    phrases,
    terms,
    rawFreeText: working.trim(),
  };
}

/**
 * Removes executable tags and inline event handlers from snapshot HTML
 * so offline Vault snapshots render safely inside the Noktir Reader modal.
 */
export function sanitizeSnapshotHtml(rawSnippetHtml: string): string {
  const { document } = parseHTML(`<div id="noktir-root">${rawSnippetHtml}</div>`);
  const root = document.getElementById('noktir-root');
  if (!root) return '';

  for (const dangerous of root.querySelectorAll('script, style, iframe, object, embed, form, meta, link')) {
    dangerous.remove();
  }

  for (const el of root.querySelectorAll('*')) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || ((name === 'href' || name === 'src') && val.startsWith('javascript:'))) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return root.innerHTML;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Extracts clean readable article content and a sanitized offline snapshot
 * from raw HTML using Mozilla Readability.
 */
export function extractReadableContent(
  rawHtml: string,
  pageUrl: string,
  fallbackTitle: string
): { title: string; content: string; excerpt: string; snapshotHtml: string } {
  const { document } = parseHTML(rawHtml);
  const reader = new Readability(document as unknown as Document);
  const article = reader.parse();

  if (article && article.textContent && article.textContent.trim().length > 80) {
    const cleanText = article.textContent.replace(/\s+/g, ' ').trim();
    const safeHtml = sanitizeSnapshotHtml(article.content || `<p>${escapeHtml(cleanText)}</p>`);
    return {
      title: (article.title || fallbackTitle || pageUrl).trim(),
      content: cleanText,
      excerpt: (article.excerpt || cleanText.slice(0, 220)).trim(),
      snapshotHtml: safeHtml,
    };
  }

  for (const el of document.querySelectorAll('script, style, noscript, svg')) {
    el.remove();
  }
  const bodyText = (document.body?.textContent || '').replace(/\s+/g, ' ').trim();
  const titleText = (document.title || fallbackTitle || pageUrl).trim();
  const paragraphs = bodyText
    .split(/(?<=[.!?])\s+/)
    .slice(0, 80)
    .map((chunk) => `<p>${escapeHtml(chunk)}</p>`)
    .join('\n');

  return {
    title: titleText,
    content: bodyText,
    excerpt: bodyText.slice(0, 220),
    snapshotHtml: paragraphs,
  };
}

/**
 * Custom Hybrid Search Engine combining an Okapi BM25 inverted index with
 * dense vector cosine similarity merged via Reciprocal Rank Fusion (RRF).
 */
export class NoktirSearchEngine {
  private readonly storagePath: string;
  private readonly autoSave: boolean;
  private readonly masterKey?: Buffer;
  private readonly legacyPlaintextPath?: string;
  private nextId = 1;
  private docs = new Map<number, IndexedDocument>();
  private urlToId = new Map<string, number>();
  private postings = new Map<string, Map<number, number>>();
  private titlePostings = new Map<string, Set<number>>();
  private totalWords = 0;

  constructor(
    storagePath: string,
    options?: { autoSave?: boolean; masterKey?: Buffer; legacyPlaintextPath?: string }
  ) {
    this.storagePath = storagePath;
    this.autoSave = options?.autoSave ?? true;
    this.masterKey = options?.masterKey;
    this.legacyPlaintextPath = options?.legacyPlaintextPath;
    if (this.autoSave) {
      this.loadFromDisk();
    }
  }

  public indexHtmlPage(
    url: string,
    rawHtml: string,
    fallbackTitle = '',
    customEmbedding?: number[]
  ): {
    indexed: boolean;
    reason?: string;
    doc?: IndexedDocument;
  } {
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return { indexed: false, reason: 'non-http' };
      }

      const { title, content, excerpt, snapshotHtml } = extractReadableContent(rawHtml, url, fallbackTitle);
      if (content.length < 60) {
        return { indexed: false, reason: 'too-short' };
      }

      const cappedContent = content.slice(0, 120_000);
      const cappedSnapshot = snapshotHtml.slice(0, 180_000);
      const contentHash = createHash('sha256').update(`${title}\n${cappedContent}`).digest('hex');

      const existingId = this.urlToId.get(url);
      if (existingId !== undefined) {
        const existingDoc = this.docs.get(existingId);
        if (existingDoc && existingDoc.contentHash === contentHash) {
          return { indexed: false, reason: 'unchanged', doc: existingDoc };
        }
        this.removeDocFromIndex(existingId);
      }

      const id = existingId ?? this.nextId++;
      const tokens = tokenize(cappedContent);
      const embedding = customEmbedding ?? computeLocalEmbedding(`${title} ${cappedContent.slice(0, 8000)}`);

      const doc: IndexedDocument = {
        id,
        url,
        domain: parsedUrl.hostname.toLowerCase(),
        title,
        excerpt,
        content: cappedContent,
        snapshotHtml: cappedSnapshot,
        embedding,
        wordCount: tokens.length,
        contentHash,
        savedAt: Date.now(),
      };

      this.addDocToIndex(doc, tokens);
      if (this.autoSave) {
        this.saveToDisk();
      }

      return { indexed: true, doc };
    } catch (err) {
      return {
        indexed: false,
        reason: err instanceof Error ? err.message : 'index-error',
      };
    }
  }

  public flushToDisk(): void {
    this.saveToDisk();
  }

  /**
   * Pure lexical Okapi BM25 search with `site:` and `"exact phrase"` support.
   */
  public searchLexical(rawQuery: string, limit = 20): SearchHit[] {
    if (this.docs.size === 0) return [];

    const parsed = parseSearchQuery(rawQuery);
    if (parsed.terms.length === 0 && parsed.phrases.length === 0 && !parsed.siteFilter) {
      return [];
    }

    if (parsed.terms.length === 0 && parsed.phrases.length === 0 && parsed.siteFilter) {
      return Array.from(this.docs.values())
        .filter((doc) => this.matchesSite(doc.domain, parsed.siteFilter!))
        .sort((a, b) => b.savedAt - a.savedAt)
        .slice(0, limit)
        .map((doc) => ({
          id: doc.id,
          url: doc.url,
          domain: doc.domain,
          title: doc.title,
          snippet: doc.excerpt || doc.content.slice(0, 180),
          matchedTerms: [],
          score: 1.0,
          bm25Score: 1.0,
          vectorScore: 0,
          matchType: 'lexical',
          wordCount: doc.wordCount,
          savedAt: doc.savedAt,
        }));
    }

    const numDocs = this.docs.size;
    const avgDocLen = Math.max(1, this.totalWords / numDocs);
    const scores = new Map<number, number>();
    const docMatchedTerms = new Map<number, Set<string>>();

    for (const term of parsed.terms) {
      const termPostings = this.postings.get(term);
      const titleDocs = this.titlePostings.get(term);

      if (termPostings) {
        const df = termPostings.size;
        const idf = Math.log(1 + (numDocs - df + 0.5) / (df + 0.5));

        for (const [docId, tf] of termPostings.entries()) {
          const doc = this.docs.get(docId);
          if (!doc) continue;

          const docLen = Math.max(1, doc.wordCount);
          const tfNorm = (tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * (docLen / avgDocLen)));
          let score = idf * tfNorm;

          if (titleDocs?.has(docId)) {
            score += idf * 2.5;
          }

          scores.set(docId, (scores.get(docId) ?? 0) + score);
          this.recordMatchedTerm(docMatchedTerms, docId, term);
        }
      } else if (titleDocs) {
        for (const docId of titleDocs) {
          scores.set(docId, (scores.get(docId) ?? 0) + 2.0);
          this.recordMatchedTerm(docMatchedTerms, docId, term);
        }
      }
    }

    const loweredFree = parsed.rawFreeText.toLowerCase();
    const results: SearchHit[] = [];

    for (const [docId, rawScore] of scores.entries()) {
      const doc = this.docs.get(docId);
      if (!doc || !this.matchesConstraints(doc, parsed)) continue;

      let finalScore = rawScore;
      if (parsed.phrases.length > 0) {
        finalScore += 3.5 * parsed.phrases.length;
      } else if (loweredFree && doc.title.toLowerCase().includes(loweredFree)) {
        finalScore += 3.0;
      } else if (loweredFree && doc.content.toLowerCase().includes(loweredFree)) {
        finalScore += 1.5;
      }

      const matchedTerms = Array.from(docMatchedTerms.get(docId) ?? parsed.terms);
      const highlightNeedles = Array.from(new Set([...parsed.phrases, ...matchedTerms]));

      results.push({
        id: doc.id,
        url: doc.url,
        domain: doc.domain,
        title: doc.title,
        snippet: this.buildSnippet(doc.content, highlightNeedles),
        matchedTerms: highlightNeedles,
        score: Number(finalScore.toFixed(3)),
        bm25Score: Number(finalScore.toFixed(3)),
        vectorScore: 0,
        matchType: 'lexical',
        wordCount: doc.wordCount,
        savedAt: doc.savedAt,
      });
    }

    results.sort((a, b) => b.score - a.score || b.savedAt - a.savedAt);
    return results.slice(0, limit);
  }

  /**
   * Hybrid search merging BM25 lexical ranks and dense vector cosine ranks
   * via Reciprocal Rank Fusion (RRF). Falls back to semantic fuzzy matches
   * even when exact keywords differ slightly.
   */
  public search(rawQuery: string, limit = 20, queryEmbedding?: number[]): SearchHit[] {
    if (this.docs.size === 0) return [];

    const parsed = parseSearchQuery(rawQuery);
    if (parsed.terms.length === 0 && parsed.phrases.length === 0 && !parsed.siteFilter) {
      return [];
    }

    // Site-only query uses pure filter
    if (parsed.terms.length === 0 && parsed.phrases.length === 0 && parsed.siteFilter) {
      return this.searchLexical(rawQuery, limit);
    }

    const lexicalHits = this.searchLexical(rawQuery, Math.max(limit * 2, 40));
    const qVec = queryEmbedding ?? computeLocalEmbedding(parsed.rawFreeText || rawQuery);

    const vectorRanked: Array<{ doc: IndexedDocument; sim: number }> = [];
    for (const doc of this.docs.values()) {
      if (!this.matchesConstraints(doc, parsed)) continue;
      const sim = cosineSimilarity(qVec, doc.embedding);
      if (sim >= 0.16) {
        vectorRanked.push({ doc, sim });
      }
    }
    vectorRanked.sort((a, b) => b.sim - a.sim);
    const topVector = vectorRanked.slice(0, Math.max(limit * 2, 40));

    const lexicalRankMap = new Map<number, { rank: number; hit: SearchHit }>();
    lexicalHits.forEach((hit, idx) => {
      lexicalRankMap.set(hit.id, { rank: idx + 1, hit });
    });

    const vectorRankMap = new Map<number, { rank: number; sim: number; doc: IndexedDocument }>();
    topVector.forEach((entry, idx) => {
      vectorRankMap.set(entry.doc.id, { rank: idx + 1, sim: entry.sim, doc: entry.doc });
    });

    const candidateIds = new Set<number>([...lexicalRankMap.keys(), ...vectorRankMap.keys()]);
    const fused: SearchHit[] = [];

    for (const docId of candidateIds) {
      const lex = lexicalRankMap.get(docId);
      const vec = vectorRankMap.get(docId);
      const doc = this.docs.get(docId);
      if (!doc) continue;

      const rrf = (lex ? 1 / (RRF_K + lex.rank) : 0) + (vec ? 0.85 / (RRF_K + vec.rank) : 0);
      const matchType: SearchHit['matchType'] = lex && vec ? 'hybrid' : lex ? 'lexical' : 'semantic';

      const highlightNeedles = lex?.hit.matchedTerms ?? Array.from(new Set([...parsed.phrases, ...parsed.terms]));

      fused.push({
        id: doc.id,
        url: doc.url,
        domain: doc.domain,
        title: doc.title,
        snippet: lex?.hit.snippet ?? this.buildSnippet(doc.content, highlightNeedles),
        matchedTerms: highlightNeedles,
        score: Number((rrf * 100).toFixed(3)),
        bm25Score: lex?.hit.bm25Score ?? 0,
        vectorScore: Number((vec?.sim ?? 0).toFixed(3)),
        matchType,
        wordCount: doc.wordCount,
        savedAt: doc.savedAt,
      });
    }

    fused.sort((a, b) => b.score - a.score || b.bm25Score - a.bm25Score || b.vectorScore - a.vectorScore);
    return fused.slice(0, limit);
  }

  public getDocument(id: number): IndexedDocument | null {
    return this.docs.get(id) ?? null;
  }

  public getAllDocuments(): IndexedDocument[] {
    return Array.from(this.docs.values());
  }

  public listRecent(limit = 25): SearchHit[] {
    return Array.from(this.docs.values())
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, limit)
      .map((doc) => ({
        id: doc.id,
        url: doc.url,
        domain: doc.domain,
        title: doc.title,
        snippet: doc.excerpt || doc.content.slice(0, 180),
        matchedTerms: [],
        score: 0,
        bm25Score: 0,
        vectorScore: 0,
        matchType: 'lexical',
        wordCount: doc.wordCount,
        savedAt: doc.savedAt,
      }));
  }

  public clearVault(): void {
    this.docs.clear();
    this.urlToId.clear();
    this.postings.clear();
    this.titlePostings.clear();
    this.totalWords = 0;
    this.nextId = 1;
    if (this.autoSave) {
      this.saveToDisk();
    }
  }

  public getStats(): VaultStats {
    let indexFileBytes = 0;
    try {
      if (existsSync(this.storagePath)) {
        indexFileBytes = readFileSync(this.storagePath).byteLength;
      }
    } catch {
      indexFileBytes = 0;
    }

    return {
      totalDocs: this.docs.size,
      uniqueTerms: this.postings.size,
      totalWords: this.totalWords,
      indexFileBytes,
    };
  }

  private matchesConstraints(doc: IndexedDocument, parsed: ParsedQuery): boolean {
    if (parsed.siteFilter && !this.matchesSite(doc.domain, parsed.siteFilter)) {
      return false;
    }
    if (parsed.phrases.length > 0) {
      const lowerTitle = doc.title.toLowerCase();
      const lowerContent = doc.content.toLowerCase();
      return parsed.phrases.every(
        (phrase) => lowerTitle.includes(phrase) || lowerContent.includes(phrase)
      );
    }
    return true;
  }

  private matchesSite(docDomain: string, siteFilter: string): boolean {
    const normalizedDoc = docDomain.replace(/^www\./, '');
    return normalizedDoc === siteFilter || normalizedDoc.endsWith(`.${siteFilter}`);
  }

  private recordMatchedTerm(store: Map<number, Set<string>>, docId: number, term: string): void {
    let set = store.get(docId);
    if (!set) {
      set = new Set<string>();
      store.set(docId, set);
    }
    set.add(term);
  }

  private addDocToIndex(doc: IndexedDocument, precomputedTokens?: string[]): void {
    const tokens = precomputedTokens ?? tokenize(doc.content);
    const titleTokens = new Set(tokenize(doc.title));

    this.docs.set(doc.id, doc);
    this.urlToId.set(doc.url, doc.id);
    this.totalWords += doc.wordCount;

    const termFreqs = new Map<string, number>();
    for (const token of tokens) {
      termFreqs.set(token, (termFreqs.get(token) ?? 0) + 1);
    }

    for (const [term, tf] of termFreqs.entries()) {
      let map = this.postings.get(term);
      if (!map) {
        map = new Map<number, number>();
        this.postings.set(term, map);
      }
      map.set(doc.id, tf);
    }

    for (const term of titleTokens) {
      let set = this.titlePostings.get(term);
      if (!set) {
        set = new Set<number>();
        this.titlePostings.set(term, set);
      }
      set.add(doc.id);
    }
  }

  private removeDocFromIndex(docId: number): void {
    const existing = this.docs.get(docId);
    if (!existing) return;

    this.totalWords = Math.max(0, this.totalWords - existing.wordCount);
    this.docs.delete(docId);
    this.urlToId.delete(existing.url);

    for (const [term, map] of this.postings.entries()) {
      map.delete(docId);
      if (map.size === 0) {
        this.postings.delete(term);
      }
    }

    for (const [term, set] of this.titlePostings.entries()) {
      set.delete(docId);
      if (set.size === 0) {
        this.titlePostings.delete(term);
      }
    }
  }

  private buildSnippet(content: string, needles: string[]): string {
    const lower = content.toLowerCase();
    let bestIdx = -1;

    for (const needle of needles) {
      const idx = lower.indexOf(needle);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
      }
    }

    if (bestIdx === -1) {
      return content.slice(0, 200) + (content.length > 200 ? '…' : '');
    }

    const start = Math.max(0, bestIdx - 70);
    const end = Math.min(content.length, bestIdx + 160);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < content.length ? '…' : '';

    return `${prefix}${content.slice(start, end).trim()}${suffix}`;
  }

  private loadFromDisk(): void {
    let rawJson: string | null = null;
    let migratedFromLegacy = false;

    if (existsSync(this.storagePath)) {
      try {
        const fileText = readFileSync(this.storagePath, 'utf-8');
        rawJson = this.masterKey ? decryptVaultPayload(fileText, this.masterKey) : fileText;
      } catch {
        rawJson = null;
      }
    } else if (this.legacyPlaintextPath && existsSync(this.legacyPlaintextPath)) {
      try {
        rawJson = readFileSync(this.legacyPlaintextPath, 'utf-8');
        migratedFromLegacy = true;
      } catch {
        rawJson = null;
      }
    }

    if (!rawJson) return;

    try {
      const parsed = JSON.parse(rawJson) as SerializedVault;
      if (!Array.isArray(parsed.docs)) return;

      this.nextId = parsed.nextId || 1;
      for (const rawDoc of parsed.docs) {
        const content = rawDoc.content || '';
        const doc: IndexedDocument = {
          ...rawDoc,
          snapshotHtml: rawDoc.snapshotHtml || `<p>${escapeHtml(content)}</p>`,
          embedding: Array.isArray(rawDoc.embedding) && rawDoc.embedding.length > 0
            ? rawDoc.embedding
            : computeLocalEmbedding(`${rawDoc.title || ''} ${content.slice(0, 8000)}`),
        };
        this.addDocToIndex(doc);
      }

      if (migratedFromLegacy && this.masterKey) {
        this.saveToDisk();
        if (this.legacyPlaintextPath && existsSync(this.legacyPlaintextPath)) {
          rmSync(this.legacyPlaintextPath, { force: true });
        }
      }
    } catch {
      // Corrupt vault file falls back to empty state without crashing the browser
    }
  }

  private saveToDisk(): void {
    const dir = dirname(this.storagePath);
    mkdirSync(dir, { recursive: true });

    const payload: SerializedVault = {
      version: 3,
      nextId: this.nextId,
      docs: Array.from(this.docs.values()),
    };

    const jsonString = JSON.stringify(payload);
    const serialized = this.masterKey ? encryptVaultPayload(jsonString, this.masterKey) : jsonString;

    const tempPath = `${this.storagePath}.tmp`;
    writeFileSync(tempPath, serialized, 'utf-8');
    renameSync(tempPath, this.storagePath);
  }
}
