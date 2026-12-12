# SafeHome-RAG — Verified System Architecture

This document summarizes the verified architecture of the canonical `SafeHome-RAG` monorepo (`backend/`, `frontend/`, `mobile/`).

## Verified Component Inventory

| Component | Verified Metric / Technology | Source Reference |
| --- | --- | --- |
| Backend Runtime | Node.js + Express 5 (`type: module`) | [`backend/src/server.js`](../backend/src/server.js) |
| Database / ODM | MongoDB + Mongoose (**36 models**: 31 business, 5 AI) | [`backend/src/models/`](../backend/src/models/) |
| Unique Mounted Endpoints | **225** total (**224** `/api/*` endpoints: **188** business, **34** AI/Knowledge/Chatbot/Agent, **2** health/readiness + **1** root `/`) | [`backend/scripts/audit_counts.js`](../backend/scripts/audit_counts.js) |
| RBAC Roles | **6 roles** (`MAIN_ADMIN`, `BLOCK_SUB_ADMIN`, `RESIDENT`, `TECHNICIAN`, `SECURITY`, `FACILITY_MANAGER`) | [`backend/src/middleware/auth.js`](../backend/src/middleware/auth.js) |
| Semantic Embeddings | `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`, **384-d**, mean pooling, L2-normalized) | [`backend/src/ai/rag/embeddingService.js`](../backend/src/ai/rag/embeddingService.js) |
| Claude Agent Copilot | Anthropic SDK (`claude-sonnet-4-6` configurable), **9 registered tools**, **31** resources, **41** actions, **9** reports | [`backend/src/ai/agent/tools.js`](../backend/src/ai/agent/tools.js) |
| Web Frontend | React 18, Vite 8, React Router 7, Lucide icons | [`frontend/package.json`](../frontend/package.json) |
| Mobile App | Expo SDK 58 / React Native 0.88.1 / Expo Router | [`mobile/package.json`](../mobile/package.json) |
| Caching Layer | In-memory `Map` with TTL expiration (no Redis client/server) | [`backend/src/services/cacheService.js`](../backend/src/services/cacheService.js) |

## Architecture Flow

```mermaid
flowchart TB
  Web["React 18 Web App (Vite)"] -->|HTTPS / REST + SSE| API["Express 5 API Gateway"]
  Mobile["Expo Mobile App (SDK 58)"] -->|HTTPS / REST + SSE| API

  API --> Sec["Helmet, CORS, RequestId, Rate Limiter, Input Sanitizer, Zod"]
  Sec --> Auth["JWT Auth + RBAC Authorize + Block/Resident ScopedFilter"]
  Auth --> Biz["Business Controllers (Tickets, WorkOrders, Bills, Visitors, Amenities, Ledger, SOS, Parcels)"]
  Auth --> Rag["Semantic RAG Pipeline (MiniLM 384-d + Scope Filter Before Ranking)"]
  Auth --> Agent["Claude Agent Loop (9 Tools + Atomic Server-Side HITL Confirmations)"]

  Biz --> Mongo[("MongoDB (36 Mongoose Collections)")]
  Rag --> Mongo
  Agent -->|Authenticated HTTP Loopback| Auth
  Agent -->|Redacted Context & Tools| Claude["Anthropic Claude API (claude-sonnet-4-6)"]
  Rag -.->|Experimental / Offline Prototype Only| Graph["InMemoryGraph Prototype"]
```

## Implemented vs Experimental Capabilities

- **Production Core CRM & Security:** JWT login, bcrypt password hashing, RBAC across 6 roles, block/resident query isolation, raw-body HMAC payment webhook verification, checkout order/signature verification, photo-proof work order enforcement, and SSE AI streaming are all implemented in active route handlers.
- **Genuine Semantic RAG in Node.js:** Knowledge ingestion and queries use `Xenova/all-MiniLM-L6-v2` (384-d) directly inside Node.js without external Python microservices. Community, tower/block, and role filters execute **before** chunk ranking.
- **Experimental / Offline Prototypes:** The property graph engine (`backend/src/ai/graph/`) runs an offline `InMemoryGraph` prototype without a live Neo4j driver dependency, and `backend/src/ai/evaluation/` contains a custom JavaScript lexical-overlap heuristic evaluator (not the official Python `ragas` library).
