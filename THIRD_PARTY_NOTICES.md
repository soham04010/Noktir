# Third-Party Licenses & Notices

Noktir Browser is licensed under the **MIT License** (see [LICENSE](./LICENSE)).  
It builds upon the following open-source packages and optional external services:

## Application Dependencies

| Package | Version | License | Role in Noktir |
| :--- | :--- | :--- | :--- |
| [electron](https://github.com/electron/electron) | `35.7.5` | **MIT** | Chromium rendering engine, desktop shell, and isolated `session` / `webRequest` APIs |
| [electron-updater](https://github.com/electron-userland/electron-builder) | `6.8.11` | **MIT** | Auto-update client for packaged desktop releases |
| [@mozilla/readability](https://github.com/mozilla/readability) | `0.6.0` | **Apache-2.0** | Article extraction for clean Vault indexing and Offline Snapshot Reader |
| [linkedom](https://github.com/WebReflection/linkedom) | `0.18.15` | **ISC** | Fast server-side DOM parsing and HTML sanitization |
| [typescript](https://github.com/microsoft/TypeScript) | `5.9.3` | **Apache-2.0** | TypeScript compiler & toolchain (`devDependency`) |
| [electron-builder](https://github.com/electron-userland/electron-builder) | `26.18.0` | **MIT** | Desktop installer packaging (`devDependency`) |

## Optional External Service (Docker)

| Service | License | Integration Boundary |
| :--- | :--- | :--- |
| [searxng/searxng](https://github.com/searxng/searxng) | **AGPL-3.0** | Optional standalone container defined in [docker-compose.yml](./docker-compose.yml). Not bundled or linked inside Noktir's source code; Noktir communicates with an unmodified local SearXNG instance solely over HTTP (`127.0.0.1:18080`). |

> **Commercial & Distribution Note:**  
> All direct JavaScript/TypeScript dependencies (`MIT`, `Apache-2.0`, `ISC`) are permissive and compatible with commercial distribution under the MIT License, provided copyright and license notices (including Apache-2.0 `NOTICE`/attribution) are preserved. If you ever modify and host a custom SearXNG server over a network, comply with SearXNG's **AGPL-3.0** terms for those server-side SearXNG modifications.
