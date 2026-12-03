import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildKnowledgeGraph } from './knowledgeGraph';
import { NoktirSearchEngine } from './searchEngine';

const TOPICS = [
  {
    domain: 'systems.dev',
    title: 'Raft Consensus and Leader Election',
    body: 'Distributed systems rely on Raft consensus, leader election, log replication, term numbers, heartbeat timeouts, and state machine safety across quorum nodes.',
  },
  {
    domain: 'search.org',
    title: 'Okapi BM25 and Reciprocal Rank Fusion',
    body: 'Information retrieval engines combine inverted index postings, TF-IDF saturation, document length normalization, dense vector embeddings, and reciprocal rank fusion.',
  },
  {
    domain: 'privacy.net',
    title: 'Zero-Trace Browser Firewalls and Metasearch',
    body: 'Network request interceptors strip tracking query parameters, block telemetry scripts, isolate ephemeral RAM sessions, and proxy queries through SearXNG.',
  },
  {
    domain: 'compilers.io',
    title: 'Recursive Descent Parsing and Assembly Emission',
    body: 'A C compiler tokenizes source files into an AST, resolves symbol scopes and stack frame offsets, and lowers expressions to x86-64 or WebAssembly IR.',
  },
  {
    domain: 'storage.dev',
    title: 'B-Plus Trees and Write-Ahead Logging',
    body: 'Database storage engines manage fixed-size disk pages, LRU buffer pools, B+ tree node splits, reader-writer locks, and crash-safe write-ahead logs.',
  },
];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}

function runBenchmark(): void {
  const tempDir = mkdtempSync(join(tmpdir(), 'noktir-bench-'));
  const vaultFile = join(tempDir, 'bench-vault.json');

  try {
    const docCount = 1000;
    const engine = new NoktirSearchEngine(vaultFile, { autoSave: false });

    const htmlDocs: Array<{ url: string; html: string }> = [];
    for (let i = 0; i < docCount; i += 1) {
      const topic = TOPICS[i % TOPICS.length];
      const url = `https://${topic.domain}/docs/article-${i}`;
      const html = `
        <html><head><title>${topic.title} #${i}</title></head>
        <body>
          <article>
            <h1>${topic.title} Part ${i}</h1>
            <p>${topic.body} Benchmark document identifier doc_${i} covering latency, throughput, and architecture trade-offs in production systems.</p>
          </article>
        </body></html>
      `;
      htmlDocs.push({ url, html });
    }

    const indexStart = performance.now();
    for (const item of htmlDocs) {
      engine.indexHtmlPage(item.url, item.html);
    }
    const indexElapsedMs = performance.now() - indexStart;

    const flushStart = performance.now();
    engine.flushToDisk();
    const flushElapsedMs = performance.now() - flushStart;

    const queries = [
      'raft leader election quorum',
      'bm25 reciprocal rank fusion',
      'tracker blocking searxng',
      'recursive descent parser ast',
      'write ahead logging buffer pool',
      'site:systems.dev consensus',
      '"state machine safety"',
      'webassembly compiler offsets',
    ];

    const lexicalLatencies: number[] = [];
    const hybridLatencies: number[] = [];

    for (let round = 0; round < 15; round += 1) {
      for (const q of queries) {
        const t1 = performance.now();
        engine.searchLexical(q, 20);
        lexicalLatencies.push(performance.now() - t1);

        const t2 = performance.now();
        engine.search(q, 20);
        hybridLatencies.push(performance.now() - t2);
      }
    }

    lexicalLatencies.sort((a, b) => a - b);
    hybridLatencies.sort((a, b) => a - b);

    const graphStart = performance.now();
    const graph = buildKnowledgeGraph(engine.getAllDocuments(), 60);
    const graphElapsedMs = Number((performance.now() - graphStart).toFixed(2));

    const stats = engine.getStats();
    const docsPerSec = Math.round((docCount / indexElapsedMs) * 1000);

    console.log(
      JSON.stringify(
        {
          corpusDocs: stats.totalDocs,
          uniqueTerms: stats.uniqueTerms,
          totalWords: stats.totalWords,
          diskIndexMB: Number((stats.indexFileBytes / (1024 * 1024)).toFixed(2)),
          indexTimeMs: Number(indexElapsedMs.toFixed(1)),
          indexThroughputDocsPerSec: docsPerSec,
          diskFlushMs: Number(flushElapsedMs.toFixed(1)),
          lexicalBm25LatencyMs: {
            p50: percentile(lexicalLatencies, 50),
            p95: percentile(lexicalLatencies, 95),
            p99: percentile(lexicalLatencies, 99),
          },
          hybridRrfLatencyMs: {
            p50: percentile(hybridLatencies, 50),
            p95: percentile(hybridLatencies, 95),
            p99: percentile(hybridLatencies, 99),
          },
          knowledgeGraph60NodesMs: graphElapsedMs,
          knowledgeGraphEdges: graph.edges.length,
        },
        null,
        2
      )
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

runBenchmark();
