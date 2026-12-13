# SafeHome-RAG — Verified System Architecture

This document summarizes the verified architecture of the canonical `SafeHome-RAG` monorepo (`backend/`, `frontend/`, `mobile/`).

## Verified Component Inventory

| Component | Verified Metric / Technology | Source Reference |
| --- | --- | --- |
| Backend Runtime | Node.js + Express 5 (`type: module`) | [`backend/src/server.js`](../backend/src/server.js) |
| Database / ODM | MongoDB + Mongoose (**37 models**: `32` business including `PaymentAttempt`, `5` AI) | [`backend/src/models/`](../backend/src/models/) |
| Unique Mounted Endpoints | **225** total (**224** `/api/*`: `188` business, `34` AI/Knowledge prefix routes with `4` disabled `403` graph routes, `2` health/readiness + `1` root `/`) | [`backend/scripts/audit_counts.js`](../backend/scripts/audit_counts.js) |
| RBAC & Isolation | **6 roles** (`MAIN_ADMIN`, `BLOCK_SUB_ADMIN`, `FACILITY_MANAGER`, `SECURITY`, `TECHNICIAN`, `RESIDENT`); community/block/resident `scopedFilter` | [`backend/src/middleware/auth.js`](../backend/src/middleware/auth.js) |
| Semantic Embeddings & Abstention | `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`, **384-d**, mean pooling, L2-normalized), `dense` default, **`0.45`** abstention gate across LLM & fallback | [`backend/src/ai/rag/retriever.js`](../backend/src/ai/rag/retriever.js) |
| Claude Agent Copilot | Anthropic SDK (`claude-sonnet-4-6`), **9 registered tools**, **31** resources, **41** actions, **9** reports; atomic `ChatbotConfirmation` HITL + date-preserving PII redaction | [`backend/src/ai/agent/tools.js`](../backend/src/ai/agent/tools.js) |
| Web & Mobile Clients | React `18.3.1` + Vite `8.3.1` + React Router `7`; Expo SDK `58` / React Native `0.88.1` (no embedded shared demo passwords) | [`frontend/package.json`](../frontend/package.json), [`mobile/package.json`](../mobile/package.json) |
| Containerization & CI | Hardened `docker-compose.yml` (internal authenticated MongoDB, no `27017:27017`, `.dockerignore` files) + `.github/workflows/ci.yml` | [`docker-compose.yml`](../docker-compose.yml) |

## Architecture Flow

```mermaid
flowchart TB
  Web["React 18 Web App (Vite)"] -->|HTTPS / REST + SSE| API["Express 5 API Gateway"]
  Mobile["Expo Mobile App (SDK 58)"] -->|HTTPS / REST + SSE| API

  API --> Sec["Helmet, CORS, RequestId, Rate Limiter, Input Sanitizer, Zod"]
  Sec --> Auth["JWT Auth + RBAC Authorize + Community/Block ScopedFilter"]
  Auth --> Biz["Business Controllers (Tickets, WorkOrders, Bills & PaymentAttempt, Visitors, Amenities, Ledger, SOS, Parcels)"]
  Auth --> Rag["Dense MiniLM 384-d RAG (Pre-Ranking Scope Filter + 0.45 Abstention Gate)"]
  Auth --> Agent["Claude Agent Loop (9 Tools + Atomic Server-Side HITL Confirmations)"]

  Biz --> Mongo[("MongoDB (37 Mongoose Collections)")]
  Rag --> Mongo
  Agent -->|Authenticated HTTP Loopback| Auth
  Agent -->|Redacted & Allowlisted Context| Claude["Anthropic Claude API (claude-sonnet-4-6)"]
```

## Deployed vs Disabled / Experimental Capabilities
- **Deployed Production Core:** Multi-role CRM, `PaymentAttempt` order lifecycle + raw-body HMAC webhooks (simulation disabled by default), JWT + reset-token delivery separation, `Xenova/all-MiniLM-L6-v2` semantic retrieval with pre-ranking scoping and `0.45` abstention, and Claude 9-tool copilot with atomic HITL approvals and date-preserving PII redaction.
- **Disabled / Experimental Prototypes:** `backend/src/ai/graph/` (`InMemoryGraph`) is disabled by default (`403` on `/api/knowledge/graph/*`, disconnected from ingestion and answer generation); `backend/src/ai/evaluation/ragasEvaluator.js` is a custom JS heuristic evaluator (**not** official Python `ragas`). Neither live Neo4j nor Redis nor ChromaDB is integrated.
