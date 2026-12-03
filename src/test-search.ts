import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildKnowledgeGraph } from './knowledgeGraph';
import { cleanTrackingUrl, isTrackerDomain } from './privacyFirewall';
import { NoktirSearchEngine, parseSearchQuery, sanitizeSnapshotHtml } from './searchEngine';
import { queryLocalSearxng, unwrapDuckDuckGoUrl } from './searxngClient';
import { decryptVaultPayload, encryptVaultPayload, loadOrCreateMasterKey } from './vaultCrypto';
import { computeLocalEmbedding, cosineSimilarity } from './vectorEngine';

async function runTests(): Promise<void> {
  const tempDir = mkdtempSync(join(tmpdir(), 'noktir-test-'));
  const vaultFile = join(tempDir, 'vault.json');

  try {
    // 1. Privacy firewall checks
    const cleaned = cleanTrackingUrl('https://example.com/article?id=42&utm_source=twitter&fbclid=abc123');
    assert.equal(cleaned.strippedCount, 2);
    assert.equal(cleaned.cleanedUrl, 'https://example.com/article?id=42');

    assert.equal(isTrackerDomain('www.google-analytics.com'), true);
    assert.equal(isTrackerDomain('stats.doubleclick.net'), true);
    assert.equal(isTrackerDomain('developer.mozilla.org'), false);

    // 2. Vector embedding similarity check (morphological/fuzzy concepts)
    const vA = computeLocalEmbedding('distributed consensus leader election protocol');
    const vB = computeLocalEmbedding('distributing consensual leaders electing protocols');
    const vC = computeLocalEmbedding('chocolate pastry baking oven recipe');
    assert.ok(cosineSimilarity(vA, vB) > cosineSimilarity(vA, vC));

    // 3. Query operator parsing + HTML snapshot sanitization checks
    const parsedOp = parseSearchQuery('site:systems.example.com "leader election" consensus');
    assert.equal(parsedOp.siteFilter, 'systems.example.com');
    assert.deepEqual(parsedOp.phrases, ['leader election']);
    assert.equal(parsedOp.terms.includes('consensus'), true);

    const sanitized = sanitizeSnapshotHtml(
      '<p onclick="alert(1)">Safe text</p><script>evil()</script><a href="javascript:alert(2)">link</a>'
    );
    assert.equal(sanitized.includes('<script'), false);
    assert.equal(sanitized.includes('onclick'), false);
    assert.equal(sanitized.includes('javascript:'), false);
    assert.equal(sanitized.includes('Safe text'), true);

    // 4. Hybrid search engine indexing, operators, offline snapshots & knowledge graph
    const engine = new NoktirSearchEngine(vaultFile);

    const html1 = `
      <html><head><title>Understanding Raft Consensus</title></head>
      <body>
        <nav>Home About Contact</nav>
        <article>
          <h1>Raft Consensus Algorithm</h1>
          <p>Raft achieves distributed consensus through leader election and replicated state machines.
          Every node starts as a follower and increments its term during election timeouts.</p>
          <script>window.trackEvil = true;</script>
        </article>
      </body></html>
    `;

    const html2 = `
      <html><head><title>Introduction to BM25 Search</title></head>
      <body>
        <article>
          <h1>Okapi BM25 Ranking</h1>
          <p>BM25 improves upon TF-IDF by applying term frequency saturation and document length normalization
          for inverted index retrieval engines. Leader election is mentioned here without exact ordering.</p>
        </article>
      </body></html>
    `;

    const html3 = `
      <html><head><title>Paxos and Raft Fault Tolerance</title></head>
      <body>
        <article>
          <h1>Consensus Protocols in Distributed Systems</h1>
          <p>Fault-tolerant distributed systems use Raft consensus, quorum replication, and leader election
          to keep replicated state machines consistent across partitions.</p>
        </article>
      </body></html>
    `;

    const r1 = engine.indexHtmlPage('https://systems.example.com/raft', html1);
    const r2 = engine.indexHtmlPage('https://search.example.com/bm25', html2);
    const r3 = engine.indexHtmlPage('https://dist.example.org/paxos-raft', html3);
    assert.equal(r1.indexed, true);
    assert.equal(r2.indexed, true);
    assert.equal(r3.indexed, true);

    const r1Dup = engine.indexHtmlPage('https://systems.example.com/raft', html1);
    assert.equal(r1Dup.indexed, false);
    assert.equal(r1Dup.reason, 'unchanged');

    // Site filter check
    const siteHits = engine.search('site:search.example.com leader');
    assert.equal(siteHits.length, 1);
    assert.equal(siteHits[0].url, 'https://search.example.com/bm25');

    // Exact phrase check
    const phraseHits = engine.search('"replicated state machines"');
    assert.equal(phraseHits.length, 2);
    assert.equal(phraseHits[0].matchedTerms.includes('replicated state machines'), true);

    // Hybrid semantic fuzzy match check (morphological variant with zero exact stem token match)
    const fuzzyHits = engine.search('distributing consensual leaders');
    assert.ok(fuzzyHits.length >= 1);
    assert.equal(fuzzyHits[0].matchType, 'semantic');

    // Knowledge graph links related Raft/consensus pages across different domains
    const graph = buildKnowledgeGraph(engine.getAllDocuments());
    assert.equal(graph.nodes.length, 3);
    assert.ok(graph.edges.some((e) => e.sharedKeywords.includes('consensus') || e.weight >= 0.25));

    // Offline snapshot retrieval check (fetch html1 explicitly to confirm <script> stripping)
    assert.ok(r1.doc);
    const doc = engine.getDocument(r1.doc.id);
    assert.ok(doc);
    assert.equal(doc.snapshotHtml.includes('trackEvil'), false);
    assert.equal(doc.snapshotHtml.includes('Raft achieves'), true);

    // Persistence reload check
    const reloaded = new NoktirSearchEngine(vaultFile);
    assert.equal(reloaded.getStats().totalDocs, 3);
    assert.equal(reloaded.search('Raft').length >= 1, true);

    // 4b. AES-256-GCM Vault encryption + tamper rejection + legacy migration checks
    const key = randomBytes(32);
    const cipherJson = encryptVaultPayload('{"secret":"noktir"}', key);
    assert.equal(cipherJson.includes('noktir'), false);
    assert.equal(decryptVaultPayload(cipherJson, key), '{"secret":"noktir"}');

    const parsedEnv = JSON.parse(cipherJson) as { data: string; v: number; alg: string; iv: string; tag: string };
    parsedEnv.data = Buffer.from('tampered').toString('base64');
    assert.throws(() => decryptVaultPayload(JSON.stringify(parsedEnv), key));

    const keyFile = join(tempDir, 'vault.key');
    const loadedKey1 = loadOrCreateMasterKey(keyFile);
    const loadedKey2 = loadOrCreateMasterKey(keyFile);
    assert.equal(loadedKey1.equals(loadedKey2), true);

    const encVaultPath = join(tempDir, 'noktir-vault.enc');
    const migratedEngine = new NoktirSearchEngine(encVaultPath, {
      masterKey: loadedKey1,
      legacyPlaintextPath: vaultFile,
    });
    assert.equal(migratedEngine.getStats().totalDocs, 3);
    assert.equal(existsSync(vaultFile), false);
    assert.equal(existsSync(encVaultPath), true);
    assert.equal(readFileSync(encVaultPath, 'utf8').includes('Raft achieves'), false);

    const encReloaded = new NoktirSearchEngine(encVaultPath, { masterKey: loadedKey1 });
    assert.equal(encReloaded.getStats().totalDocs, 3);
    assert.equal(encReloaded.search('Raft').length >= 1, true);

    // 4c. Zero-Docker DuckDuckGo redirect unwrapper check
    const unwrapped = unwrapDuckDuckGoUrl(
      '//duckduckgo.com/l/?uddg=https%3A%2F%2Fgithub.com%2Fsearxng%2Fsearxng%3Futm_source%3Dddg&rut=123'
    );
    assert.equal(unwrapped, 'https://github.com/searxng/searxng');

    // 5. Mock local SearXNG JSON API integration check
    const mockServer = createServer((req, res) => {
      if (req.url?.startsWith('/search')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              {
                title: 'SearXNG GitHub',
                url: 'https://github.com/searxng/searxng?utm_source=test',
                content: 'Privacy-respecting metasearch engine',
                engines: ['github', 'duckduckgo'],
              },
            ],
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const addr = mockServer.address();
    assert.ok(addr && typeof addr !== 'string');

    try {
      const webRes = await queryLocalSearxng('searxng', `http://127.0.0.1:${addr.port}`);
      assert.equal(webRes.online, true);
      assert.equal(webRes.results.length, 1);
      assert.equal(webRes.results[0].url, 'https://github.com/searxng/searxng');
      assert.deepEqual(webRes.results[0].engines, ['github', 'duckduckgo']);
    } finally {
      mockServer.close();
    }

    console.log('ALL NOKTIR PHASE 3 TESTS PASSED:', reloaded.getStats());
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

void runTests();
