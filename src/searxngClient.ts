import { parseHTML } from 'linkedom';
import { cleanTrackingUrl } from './privacyFirewall';

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  engines: string[];
}

export interface WebSearchResponse {
  online: boolean;
  source: 'searxng' | 'duckduckgo' | 'none';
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
 * Unwraps DuckDuckGo redirect URLs (`uddg=` parameter) and strips tracking params.
 */
export function unwrapDuckDuckGoUrl(rawHref: string): string {
  try {
    const normalized = rawHref.startsWith('//') ? `https:${rawHref}` : rawHref;
    const parsed = new URL(normalized);
    const target = parsed.searchParams.get('uddg');
    const resolved = target ? decodeURIComponent(target) : normalized;
    return cleanTrackingUrl(resolved).cleanedUrl;
  } catch {
    return rawHref;
  }
}

/**
 * Queries a local SearXNG instance over JSON API and strips outbound tracking parameters.
 */
export async function queryLocalSearxng(
  query: string,
  baseUrl = DEFAULT_SEARXNG_BASE,
  limit = 15
): Promise<WebSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { online: true, source: 'searxng', elapsedMs: 0, results: [] };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3200);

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
        source: 'searxng',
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
      source: 'searxng',
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results,
    };
  } catch (err) {
    return {
      online: false,
      source: 'searxng',
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results: [],
      error: err instanceof Error ? err.message : 'SearXNG unreachable',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Zero-Docker fallback: fetches DuckDuckGo HTML results with minimal privacy headers
 * and parses them locally without cookies or telemetry.
 */
export async function queryDuckDuckGoFallback(
  query: string,
  limit = 12
): Promise<WebSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { online: true, source: 'duckduckgo', elapsedMs: 0, results: [] };
  }

  const start = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(trimmed)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'text/html',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        online: false,
        source: 'duckduckgo',
        elapsedMs: Number((performance.now() - start).toFixed(2)),
        results: [],
        error: `DuckDuckGo HTTP ${response.status}`,
      };
    }

    const html = await response.text();
    const { document } = parseHTML(html);
    const items = Array.from(document.querySelectorAll('.result'));
    const results: WebSearchHit[] = [];

    for (const item of items) {
      if (results.length >= limit) break;
      const anchor = item.querySelector('.result__a');
      const snippetEl = item.querySelector('.result__snippet');
      const href = anchor?.getAttribute('href') || '';
      const title = (anchor?.textContent || '').replace(/\s+/g, ' ').trim();
      const snippet = (snippetEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const url = unwrapDuckDuckGoUrl(href);

      if (title && url.startsWith('http')) {
        results.push({
          title,
          url,
          snippet,
          engines: ['duckduckgo'],
        });
      }
    }

    return {
      online: results.length > 0,
      source: 'duckduckgo',
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results,
    };
  } catch (err) {
    return {
      online: false,
      source: 'duckduckgo',
      elapsedMs: Number((performance.now() - start).toFixed(2)),
      results: [],
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Tries local SearXNG first if enabled/available, and automatically falls back to
 * zero-Docker DuckDuckGo results so normal users never need Docker Desktop.
 */
export async function searchWebPrivate(
  query: string,
  preferSearxng = true
): Promise<WebSearchResponse> {
  if (preferSearxng) {
    const searxRes = await queryLocalSearxng(query);
    if (searxRes.online) {
      return searxRes;
    }
  }
  return queryDuckDuckGoFallback(query);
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
