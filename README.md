<div align="center">

<img src="./assets/icon.png" alt="Noktir Emblem" width="88" />

# Noktir Browser

**A Zero-Trace, Self-Indexing Knowledge Browser.**  
*Built-in Okapi BM25 + Vector RRF Hybrid Search • RAM-Only Ghost Tabs • Network Privacy Firewall • Local Knowledge Graph*

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399.svg)](./LICENSE)
[![CI](https://github.com/soham04010/Noktir/actions/workflows/ci.yml/badge.svg)](https://github.com/soham04010/Noktir/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Electron-35-47848f.svg)](https://www.electronjs.org/)
[![Search: SearXNG](https://img.shields.io/badge/Web%20Search-SearXNG%20Optional-58a6ff.svg)](https://github.com/searxng/searxng)

[Features](#-features) • [Architecture](#-architecture) • [Quick Start](#-quick-start) • [Benchmarks](#-benchmarks) • [Privacy Model](#-privacy--threat-model) • [License](#-license)

</div>

<!-- DEMO_SLOT: Once you record your 45s demo GIF/MP4 (see Phase B2), embed it right here:
<div align="center">
  <img src="./assets/demo.gif" alt="Noktir Browser Demo" width="820" />
</div>
-->

---

## Why Noktir?

Traditional browsers (Chrome, Edge, Brave, Arc) treat **browsing** and **searching** as separate worlds:
1. Web searches are routed to external ad-funded search engines.
2. Browser history only remembers **URLs and page titles**—not *what you actually read*.

**Noktir** flips that model by embedding a **local hybrid search engine** directly inside a privacy-hardened desktop browser:
- Remember a concept, error message, or phrase from an article you read two weeks ago? Search **inside the full text** of every page you visited in **Vault Mode**—locally, offline, in milliseconds.
- Need total anonymity for a session? Open a **Ghost Tab**—isolated in RAM with zero disk indexing and automatic storage wipe on close.

---

## ✨ Features

- **Vault Tabs (`persist:noktir-vault`) — Self-Indexing Memory:**
  - Automatically extracts clean article text using `@mozilla/readability` (stripping navbars, ads, and scripts).
  - Indexes content locally via a custom **Okapi BM25 Inverted Index** + **256-dim subword dense vectors**, merged with **Reciprocal Rank Fusion (RRF)**.
  - Supports power-user operators (`site:github.com`, `"exact phrase"`) and keyword `<mark>` highlighting.
- **Offline Snapshot Reader:**
  - Saves script-sanitized HTML snapshots (`linkedom`) so you can read saved Vault articles anytime—even offline or if the original webpage goes down.
- **Ghost Tabs (`noktir-ghost-*`) — Zero-Trace Sessions:**
  - Isolated RAM-only Electron sessions that never index pages to disk and wipe cache/cookies/storage the moment the tab closes.
- **Network-Level Privacy Firewall:**
  - Intercepts requests via `session.webRequest` before they leave your machine: blocks known tracker/telemetry domains, strips URL tracking parameters (`utm_*`, `fbclid`, `gclid`, etc.), and removes cross-origin `Referer` headers.
  - Real-time **Privacy Shield Popover** shows every blocked domain and rule.
- **Topic Knowledge Graph:**
  - Automatically links saved Vault pages across different websites by shared concepts and cosine similarity in an interactive graph inspector.
- **Unified Private Web Search (`SearXNG` + DuckDuckGo Fallback):**
  - Pairs local Vault results side-by-side with private metasearch results from a self-hosted **Docker SearXNG** container (`127.0.0.1:18080`).

---

## 🏗 Architecture

```mermaid
flowchart LR
    UI["Frameless Browser UI (Chrome + New Tab + Canvas Graph)"] <-->|IPC| Main["Electron Main Process"]
    Main --> Firewall["Privacy Firewall (webRequest Interceptor)"]
    Firewall -->|Vault Tabs| Readability["Mozilla Readability + HTML Sanitizer"]
    Firewall -->|Ghost Tabs| Ghost["RAM-Only Ephemeral Session"]
    Readability --> Search["Hybrid Engine (Okapi BM25 + 256-d Vector RRF)"]
    Search --> Disk[("Local Vault Index")]
    Search --> Graph["Topic Knowledge Graph"]
    Main -->|Private Web Search| SearXNG["Docker SearXNG (:18080 JSON API)"]
```

---

## ⚡ Benchmarks

Measured on a 1,000-document HTML corpus (32,390 words, 1,095 unique terms) including full Readability extraction, inverted index construction, 256-dim vector embedding generation, and 120 timed queries (`npm run benchmark`):

| Metric | Observed Result |
| :--- | :--- |
| **Indexing Throughput** | **568 docs/sec** (`1,760.7 ms` for 1,000 HTML pages) |
| **Disk Footprint** | **2.63 MB** (`27.9 ms` atomic flush) |
| **Lexical BM25 Latency** | **p50:** `0.92 ms` • **p95:** `1.882 ms` • **p99:** `3.419 ms` |
| **Hybrid BM25 + Vector RRF Latency** | **p50:** `2.103 ms` • **p95:** `3.984 ms` • **p99:** `6.452 ms` |
| **Topic Knowledge Graph (60 nodes, 140 edges)** | `8.62 ms` |

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** `20+` and **npm**
- *(Optional)* **Docker Desktop** for private live metasearch via SearXNG

### 1. Clone, Install & Run
```bash
git clone https://github.com/soham04010/Noktir.git
cd Noktir
npm install
npm start
```

### 2. Start Private Web Metasearch (Optional)
```bash
docker compose up -d
```
Noktir automatically detects SearXNG on `http://127.0.0.1:18080` and displays live private web results alongside your local Vault matches. *(If SearXNG is offline, Noktir gracefully falls back to DuckDuckGo when opening web searches.)*

### 3. Tests & Benchmarks
```bash
npm run test:search     # Unit & integration tests (firewall, BM25, RRF, sanitizer, SearXNG mock)
npm run benchmark       # 1,000-document indexing & latency benchmark
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+T` / `Cmd+T` | New Vault Tab |
| `Ctrl+Shift+G` / `Cmd+Shift+G` | New Ghost Tab (RAM-only) |
| `Ctrl+K` / `Cmd+K` | Open Unified Search (`Vault + Web`) |
| `Ctrl+L` / `Cmd+L` | Focus Omnibar |
| `Ctrl+W` / `Cmd+W` | Close Active Tab |
| `Esc` | Close Popovers / Reader / Knowledge Graph |

---

## 🔒 Privacy & Threat Model

- **Zero Telemetry:** Noktir sends zero analytics, crash reports, or usage pings.
- **Encrypted Local-First Storage:** Vault pages, snapshots, and indexes are encrypted at rest using **AES-256-GCM** (`noktir-vault.enc`) with a 256-bit key protected by your OS keychain via Electron `safeStorage`.
- **Ghost Session Isolation:** Ghost tabs use unique ephemeral partitions (`noktir-ghost-<id>`) and purge cookies, storage, and cache on close.
- **Zero-Setup Private Search:** Works out of the box with zero Docker setup (DuckDuckGo private fallback), while optionally supporting self-hosted **Docker SearXNG (`:18080`)**.

---

## 🗺 Roadmap

- [x] **v0.2:** AES-256-GCM Vault encryption at rest + Windows NSIS installer (`electron-builder`) + zero-Docker web search fallback
- [ ] **v0.3:** Local PDF, Markdown & GitHub repo ingestion into the Knowledge Graph
- [ ] **v0.4:** Optional local LLM Q&A over saved Vault snapshots (Ollama) & Markdown/Obsidian export
- [ ] **v0.5:** End-to-End Encrypted (E2EE) cross-device Vault sync

---

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.

## 📄 License

Noktir Browser is open-source software licensed under the **MIT License** — see [LICENSE](./LICENSE).  
For third-party dependency licenses and optional SearXNG notices, see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
