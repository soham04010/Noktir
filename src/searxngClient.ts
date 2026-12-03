import { cleanTrackingUrl } from './privacyFirewall';

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  engines: string[];
}

export interface WebSearchResponse {
  online: boolean;
  elapsedMs: number;
  results: WebSearchHit[];
  error?: string;
}

interface RawSearxngResult {
  title?: string;
  url?: string;
  content?: string;
  engines?: string[];
}

interface RawSearxngPayload {
  results?: RawSearxngResult[];
}

const DEFAULT_SEARXNG_BASE = 'http://127.0.0.1:18080';

/**
 * Queries a local SearXNG instance over JSON API and strips any outbound
 * tracking parameters before handing results back to the browser UI.
 */
export async function queryLocalSearxng(
  query: string,
  baseUrl = DEFAULT_SEARXNG_BASE,
  limit = 15
): Promise<WebSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { online: true, elapsedMs: 0, results: [] };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const endpoint = `${baseUrl}/search?q=${encodeURIComponent(trimmed)}&format=json`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        online: false,
        elapsedMs: Number((performance.now() - start).toFixed(2)),
        results: [],
        error: `SearXNG returned HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as RawSearxngPayload;
    const rawResults = Array.isArray(payload.results) ? payload.results : [];

    const results: WebSearchHit[] = [];
    for (const item of rawResults.slice(0, limit)) {
      if (!item.url) continue;
      results.push({
        title: (item.title || item.url).trim(),
        url: cleanTrackingUrl(item.url).cleanedUrl,
        snippet: (item.content || '').replace(/\s+/g, ' ').trim(),
        engines: Array.isArray(item.engines) ? item.engines : [],
      });
    }

    return {
      online: true,
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results,
    };
  } catch (err) {
    return {
      online: false,
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results: [],
      error: err instanceof Error ? err.message : 'SearXNG unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkSearxngHealth(baseUrl = DEFAULT_SEARXNG_BASE): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/healthz`, { signal: controller.signal });
    if (res.ok) return true;
    const fallback = await fetch(`${baseUrl}/`, { signal: controller.signal });
    return fallback.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
