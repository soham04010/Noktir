# Contributing to Noktir Browser

Thank you for your interest in contributing to **Noktir**!

## Development Setup

1. **Prerequisites:**
   - Node.js `20+` (tested on `v24.11.1`)
   - npm `10+`
   - *(Optional)* Docker Desktop for running the local SearXNG metasearch container

2. **Install & Build:**
   ```bash
   npm install
   npm run build
   ```

3. **Run Tests, Smoke Check & Benchmarks:**
   ```bash
   npm run test:search
   npm run benchmark
   npx electron . --smoke-test
   ```

## Codebase Structure

- `src/main.ts` — Electron main process, `WebContentsView` tabs, session isolation (`Vault` vs. `Ghost`), IPC handlers
- `src/preload.ts` — Context-isolated IPC bridge (`window.noktir`)
- `src/privacyFirewall.ts` — Tracker domain blocker, tracking query-param sanitizer, cross-origin `Referer` stripper
- `src/searchEngine.ts` — Inverted index, Okapi BM25 ranker, hybrid RRF fusion, HTML sanitizer, disk persistence
- `src/vectorEngine.ts` — 256-dim subword dense vectorizer + optional local Ollama embedding adapter
- `src/knowledgeGraph.ts` — Keyword extraction & semantic similarity edge builder
- `src/searxngClient.ts` — Local SearXNG JSON API client & health check
- `src/renderer/` — Frameless browser chrome, New Tab search surface, Knowledge Graph canvas, Offline Reader modal

## Pull Request Guidelines

- Keep TypeScript strict mode passing (`npm run build`).
- Add unit tests in `src/test-search.ts` for any changes to indexing, ranking, sanitization, or firewall rules.
- Never introduce telemetry, external analytics, or unrequested background network requests.
