# SafeHome-RAG

SafeHome-RAG is a collaborative full-stack residential operations CRM (`backend/`, `frontend/`, `mobile/`) for communities, blocks, apartments, residents, maintenance tickets, work orders, billing, visitors, parking, amenities, notices, documents, inventory, reporting, and audit history.

This repository combines the core MERN CRM with a governed Phase 2 intelligence layer. Claude performs reasoning only while authenticated Express backend controllers enforce authorization, schema validation, confirmation gates, persistence, and audit logging.

> **Authorship & Attribution:** Built collaboratively by `DineethKonakalla703` (`32` commits) and `akhileshsamayamanthula` (`6` commits on `main`/`dev` history). Commit `fac5fbf` introduced the initial AI copilot engine, extended community modules, and mobile application; RAG retrieval/migration, payment/webhook lifecycle hardening, HITL confirmation security, E2E suites, and security rectifications (**F1–F9**) were developed and verified separately.

## Stack

- React `18.3.1`, Vite `8.3.1`, React Router `7`, Lucide icons, and plain CSS
- Node.js, Express `5.1.0`, MongoDB, Mongoose `8.19.3` (**37 models**, **226 unique mounted HTTP routes** / **225** `/api/*`)
- JWT authentication, bcrypt hashing, Zod validation, and server-side RBAC (**6 roles**) + community/block isolation
- Anthropic Claude SDK (`claude-sonnet-4-6`) with **9 registered tools** covering **31 resources** and **41 workflow actions**
- Dense semantic retrieval (`@huggingface/transformers`, `Xenova/all-MiniLM-L6-v2` 384-d) with pre-ranking scope filtering and `0.45` abstention gating
- Expo SDK `58` / React Native `0.88.1` mobile app (`mobile/`)
- Automated verification: Node test runner + Supertest + `mongodb-memory-server` (**77 passing backend tests**, **68.68% c8 V8 line/statement coverage**), Playwright Chromium (**7/7 E2E**), and GitHub Actions CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))

## Verified Architecture, Security & Evaluation Metrics

| Domain | Verified Status | Reference |
| --- | --- | --- |
| **HTTP & API Surface** | **226** unique mounted HTTP routes (**225** `/api/*`: `189` business incl. `/api/auth/accept-invite`, `34` AI/Knowledge prefix routes incl. `4` disabled `403` graph routes, `2` health + `1` root `/`) | [`docs/API_AND_AGENT_TOOL_REFERENCE.md`](docs/API_AND_AGENT_TOOL_REFERENCE.md) |
| **Data Model & RBAC** | **37** Mongoose models (`32` business incl. `PaymentAttempt`, `5` AI), **6** RBAC roles with multi-community/overlapping-block fail-closed isolation (`Amenity`, `AmenityBooking`, `Document`, `InventoryItem`, `Notice`, `ParkingSlot`, `Vehicle`, `Visitor`, `Notification`, `AuditLog`) and separated knowledge read vs write scoping | [`docs/SECURITY_AND_PAYMENT_AUDIT.md`](docs/SECURITY_AND_PAYMENT_AUDIT.md) |
| **Security & Deployment Hardening** | Opaque short-lived PII reference vault (`[[PII_*]]`) for privacy-preserving copilot writes; explicit fail-closed auth delivery + single-use invite links (`accept-invite`); payment simulation **disabled by default**; atomic checkout lock + `PaymentAttempt` multi-order/idempotency reconciliation; private authenticated MongoDB Compose + `.dockerignore`; no prefilled shared demo passwords in web/mobile login | [`docs/IMPLEMENTATION_CHANGELOG.md`](docs/IMPLEMENTATION_CHANGELOG.md) |
| **Backend Tests & V8 Coverage** | **77 / 77** passing (`49` unit + `28` isolated Supertest/`mongodb-memory-server` HTTP integration); **68.68%** lines/statements (`7,903/11,506`; rounded `68.69%`), **68.46%** functions (`241/352`; rounded `68.47%`), **60.22%** branches (`1,396/2,318`) via `c8 --all` *(V8 line==statement coverage excludes frontend/mobile)* | [`docs/TESTING_AND_COVERAGE_REPORT.md`](docs/TESTING_AND_COVERAGE_REPORT.md) |
| **Frontend & Mobile Checks** | Vite build (`1,650` modules); **7 / 7** Playwright Chromium E2E tests against isolated MongoDB; Mobile ESLint (`0` errors) & Expo Metro web export (`949` modules). *Native mobile runtime not executed.* | [`docs/TESTING_AND_COVERAGE_REPORT.md`](docs/TESTING_AND_COVERAGE_REPORT.md) |
| **Frozen Retrieval Benchmark** | **24** synthetic docs, **48** chunks, **120** queries (`40` dev / `80` held-out; `72` answerable held-out): `dense` MiniLM (`0.45` dev-selected policy) achieves **99.31% (`0.9931`) Recall@5** vs **95.83% (`0.9583`)** BM25 and **57.87% (`0.5787`)** legacy MD5 hash *(small synthetic corpus, not large-scale retrieval)* | [`docs/RAG_EVALUATION_REPORT.md`](docs/RAG_EVALUATION_REPORT.md) |
| **App-Level Ingestion + Abstention Eval** | Reused 24-doc/120-query regression through real MongoDB chunking & `0.45` gate: `0%` unanswerable false positives (`0/4` dev, `0/8` held-out; `0/12` combined), `0` cross-block leaks, **`22.22%` dev (`77.78%` coverage) / `29.17%` held-out (`70.83%` coverage)** false refusals | [`docs/RAG_EVALUATION_REPORT.md`](docs/RAG_EVALUATION_REPORT.md) |
| **Mocked vs Live Agent Eval** | **Mocked 60-case HTTP/DB evaluation** (scripted tool plans, not live LLM reasoning): `59/60` strict completion, **`0/16` unauthorized DB mutations** (`AG58`/`AG59` label discrepancies preserved). **Bounded Live Claude (`claude-sonnet-4-6`, 18 reqs, `$0.176437`):** `4` cases completed (`3` strict passes + `1` manual abstention pass `LC02`), `LC05`–`LC08` stopped by budget cap *(live multi-step pending)* | [`docs/AGENT_EVALUATION_AND_LIVE_PLAN.md`](docs/AGENT_EVALUATION_AND_LIVE_PLAN.md) |
| **Disabled Experimental Prototypes** | `src/ai/graph/` (`InMemoryGraph`) disabled by default (`403` on `/graph/*`, disconnected from RAG); `src/ai/evaluation/` is a custom JS heuristic (**not** official Python `ragas`). No live Neo4j, Redis, or ChromaDB. | [`docs/EXPERIMENTAL_MODULES_NOTICE.md`](docs/EXPERIMENTAL_MODULES_NOTICE.md) |

## Quick Setup & Reproduction

See [`docs/EVALUATION_REPRODUCTION_GUIDE.md`](docs/EVALUATION_REPRODUCTION_GUIDE.md) for offline Hugging Face / `mongodb-memory-server` caching, database index migration preflight queries, Docker Compose instructions, and exact commands across backend, frontend, and mobile.
