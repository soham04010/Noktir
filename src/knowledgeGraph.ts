import { IndexedDocument, tokenize } from './searchEngine';
import { cosineSimilarity } from './vectorEngine';

export interface GraphNode {
  id: number;
  title: string;
  url: string;
  domain: string;
  wordCount: number;
  topKeywords: string[];
  degree: number;
}

export interface GraphEdge {
  source: number;
  target: number;
  weight: number;
  sharedKeywords: string[];
}

export interface KnowledgeGraphPayload {
  nodes: GraphNode[];
  edges: GraphEdge[];
  domains: string[];
}

function extractTopKeywords(doc: IndexedDocument, limit = 5): string[] {
  const counts = new Map<string, number>();
  for (const t of tokenize(`${doc.title} ${doc.title} ${doc.content.slice(0, 8000)}`)) {
    if (t.length < 3) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term);
}

/**
 * Builds a semantic & keyword knowledge graph connecting Vault pages
 * across domains based on shared concepts and vector cosine similarity.
 */
export function buildKnowledgeGraph(docs: IndexedDocument[], maxNodes = 60): KnowledgeGraphPayload {
  const subset = [...docs]
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, maxNodes);

  const keywordMap = new Map<number, string[]>();
  const degreeMap = new Map<number, number>();
  const domainSet = new Set<string>();

  for (const doc of subset) {
    keywordMap.set(doc.id, extractTopKeywords(doc, 6));
    degreeMap.set(doc.id, 0);
    domainSet.add(doc.domain);
  }

  const edges: GraphEdge[] = [];

  for (let i = 0; i < subset.length; i += 1) {
    for (let j = i + 1; j < subset.length; j += 1) {
      const a = subset[i];
      const b = subset[j];
      const kwA = keywordMap.get(a.id) ?? [];
      const kwB = new Set(keywordMap.get(b.id) ?? []);
      const sharedKeywords = kwA.filter((k) => kwB.has(k));

      const sim = cosineSimilarity(a.embedding, b.embedding);
      const sameDomain = a.domain === b.domain;
      const combinedWeight = sim + sharedKeywords.length * 0.12 + (sameDomain ? 0.08 : 0);

      if (sim >= 0.25 || sharedKeywords.length >= 2) {
        edges.push({
          source: a.id,
          target: b.id,
          weight: Number(Math.min(1, combinedWeight).toFixed(3)),
          sharedKeywords,
        });
        degreeMap.set(a.id, (degreeMap.get(a.id) ?? 0) + 1);
        degreeMap.set(b.id, (degreeMap.get(b.id) ?? 0) + 1);
      }
    }
  }

  edges.sort((a, b) => b.weight - a.weight);
  const cappedEdges = edges.slice(0, 140);

  const nodes: GraphNode[] = subset.map((doc) => ({
    id: doc.id,
    title: doc.title,
    url: doc.url,
    domain: doc.domain,
    wordCount: doc.wordCount,
    topKeywords: (keywordMap.get(doc.id) ?? []).slice(0, 4),
    degree: degreeMap.get(doc.id) ?? 0,
  }));

  return {
    nodes,
    edges: cappedEdges,
    domains: Array.from(domainSet),
  };
}
