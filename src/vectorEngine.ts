import { tokenize } from './searchEngine';

const VECTOR_DIM = 256;

function fnv1aHash(str: string, seedOffset = 0): number {
  let hash = (0x811c9dc5 ^ seedOffset) >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Generates a deterministic 256-dimensional L2-normalized dense vector using
 * subword character trigrams + normalized tokens. Captures morphological
 * overlap and fuzzy concepts locally with zero native binary dependencies.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float64Array(VECTOR_DIM);
  const tokens = tokenize(text).slice(0, 600);
  if (tokens.length === 0) return Array.from(vec);

  for (const token of tokens) {
    // Whole-token projection (higher weight)
    const idx = fnv1aHash(token, 17) % VECTOR_DIM;
    const sign = (fnv1aHash(token, 53) & 1) === 0 ? 1 : -1;
    vec[idx] += 2.0 * sign;

    // Character 3-gram & 4-gram subword projections for fuzzy/stem matching
    const padded = `^${token}$`;
    for (let i = 0; i <= padded.length - 3; i += 1) {
      const tri = padded.slice(i, i + 3);
      const tIdx = fnv1aHash(tri, 97) % VECTOR_DIM;
      const tSign = (fnv1aHash(tri, 131) & 1) === 0 ? 1 : -1;
      vec[tIdx] += 0.65 * tSign;
    }
  }

  let normSq = 0;
  for (let i = 0; i < VECTOR_DIM; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return Array.from(vec);

  const normalized = new Array<number>(VECTOR_DIM);
  for (let i = 0; i < VECTOR_DIM; i += 1) {
    normalized[i] = Number((vec[i] / norm).toFixed(5));
  }
  return normalized;
}

/**
 * Computes cosine similarity between two dense vectors (supports arbitrary matching dimensions).
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Optional neural embedding upgrade via local Ollama (if running on :11434).
 * Returns null immediately when Ollama is not running so indexing never blocks.
 */
export async function tryOllamaEmbedding(
  text: string,
  model = 'nomic-embed-text',
  baseUrl = 'http://127.0.0.1:11434'
): Promise<number[] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(`${baseUrl}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: text.slice(0, 4000) }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: number[] };
    return Array.isArray(data.embedding) && data.embedding.length > 0 ? data.embedding : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
