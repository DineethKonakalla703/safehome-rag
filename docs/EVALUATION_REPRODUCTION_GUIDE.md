# SafeHome-RAG — Environment Setup & Evaluation Reproduction Guide

This guide documents exact commands to install, configure, test, and reproduce benchmarks for SafeHome-RAG, clearly separating **Deployed Production**, **Experimental**, and **Offline Research** components.

---

## 1. Component Classification

| Classification | Components & Paths | Notes |
| --- | --- | --- |
| **Deployed / Production** | Express 5 REST API (`backend/src/server.js`), React 18 frontend (`frontend/`), MongoDB/Mongoose (36 models), JWT + RBAC (`6` roles), Razorpay HMAC checkout/webhooks, `Xenova/all-MiniLM-L6-v2` 384-d RAG (`backend/src/ai/rag/`), Claude `claude-sonnet-4-6` 9-tool copilot + atomic HITL (`backend/src/ai/agent/`, `chatbot/confirmationStore.js`) | Actively mounted and exercised by UI, mobile API client, and integration tests. |
| **Experimental (Not Live Runtime Verified)** | Property graph engine (`backend/src/ai/graph/`, offline `InMemoryGraph` fallback; no `neo4j-driver`), custom JS heuristic evaluator (`backend/src/ai/evaluation/ragasEvaluator.js`) | Retained for research continuity; not official Python `ragas` and not connected to live Neo4j. |
| **Historical Research Artifacts** | Legacy comparative graph experiments (`SafeHome_Comparative_Research/`) | Preserved for provenance only; metrics excluded from active production claims. |

---

## 2. Installation & Configuration

```powershell
# 1. Backend
cd backend
npm install

# 2. Frontend
cd ../frontend
npm install

# 3. Mobile (Expo SDK 58)
cd ../mobile
npm install
```

### Environment Variables (`backend/.env`)
Required runtime configuration (see `backend/.env.example`):
- `PORT=5000`
- `NODE_ENV=development`
- `MONGODB_URI=...` *(unit, integration, E2E, and evaluation harnesses spin up isolated `mongodb-memory-server` instances and do not write to remote Atlas)*
- `JWT_SECRET=<secure-random-string>` *(fails closed if left as default placeholder)*
- `CLIENT_URL=http://localhost:5173`
- `ANTHROPIC_API_KEY=...` *(only required for live Claude calls)*
- `CLAUDE_MODEL=claude-sonnet-4-6`
- `RAG_EMBEDDING_MODEL=Xenova/all-MiniLM-L6-v2`
- `RAG_RETRIEVAL_MODE=dense`

### Model Initialization & Safe Embedding Migration

```powershell
cd backend
# Download/warm Xenova/all-MiniLM-L6-v2 ONNX weights and verify 384-d output
node -e "import('./src/ai/rag/embeddingService.js').then(m => m.createEmbedding('warm up').then(v => console.log('dim:', v.length)))"

# Dry-run or execute safe migration from legacy 64-d MD5 vectors to 384-d MiniLM
# (refuses non-local URIs unless ALLOW_REMOTE_MIGRATION=true)
npm run migrate:embeddings -- --dry-run
```

### Safe Preflight Procedure for `Bill.paymentId` and `Bill.orderId` Unique Indexes
[`Bill.js`](../backend/src/models/Bill.js) defines partial unique indexes on `paymentId` and `orderId` (`{ unique: true, partialFilterExpression: { <field>: { $type: 'string' } } }`). **Before building these indexes on an existing pre-hardened database**, inspect for duplicate non-null string values in read-only `mongosh` (do not build unique indexes blindly if duplicates exist, as `createIndexes` will fail):

```javascript
// 1. Read-only duplicate preflight for Bill.paymentId and Bill.orderId
db.bills.aggregate([
  { $match: { paymentId: { $type: "string" } } },
  { $group: { _id: "$paymentId", count: { $sum: 1 }, billIds: { $push: "$billId" } } },
  { $match: { count: { $gt: 1 } } }
]);

db.bills.aggregate([
  { $match: { orderId: { $type: "string" } } },
  { $group: { _id: "$orderId", count: { $sum: 1 }, billIds: { $push: "$billId" } } },
  { $match: { count: { $gt: 1 } } }
]);
```

If duplicates are found in an existing environment, reconcile which bill holds the valid settlement record, archive/audit the superseded record, and clear duplicate `paymentId`/`orderId` strings (or unset empty strings) before running `Bill.syncIndexes()`. Note: All automated test and benchmark suites run strictly against isolated `mongodb-memory-server` instances and never execute migrations against remote production databases.

---

## 3. Automated Testing & Coverage

```powershell
cd backend

# Unit & feature helper suites (8 files, 49 tests)
npm run test:unit

# Supertest + isolated mongodb-memory-server HTTP suites (5 files, 15 tests)
npm run test:integration

# Combined backend suite (13 files, 64 tests)
npm test

# Full V8 coverage across all production source files (no artificial exclusions)
npm run test:coverage
```

---

## 4. Benchmarks & Full-Stack E2E Reproduction

### 120-Query Domain RAG Benchmark (Offline Model Inference Only — $0 API Cost)
```powershell
cd backend
npm run eval:rag
# Output saved to: backend/research/rag_eval/results/rag_benchmark_latest.json
```

### 60-Case Agent HTTP + MongoDB Evaluation (Deterministic Mock LLM — $0 API Cost)
```powershell
cd backend
npm run eval:agent
# Output saved to: backend/research/agent_eval/results/agent_eval_latest.json
```

### Bounded Live Claude API Verification (`claude-sonnet-4-6` — Uses Anthropic API Credits)
Guardrails hardcoded in script: max `8` cases (`LC01`–`LC08`), `maxExternalRequests=18`, `maxAgentSteps=4`, `maxOutputTokens=1024`, `retries=0`, `targetMaxUsd=0.25`. Uses synthetic `mongodb-memory-server` fixtures only.
```powershell
cd backend
node research/live_claude_eval/runLiveClaudeEval.js
# Output saved to: backend/research/live_claude_eval/results/live_claude_eval_latest.json
```

### Playwright Full-Stack Browser E2E (Real Chrome + Vite Build + Express + Isolated MongoDB)
```powershell
cd frontend
npm run build

cd ../backend
# Runs all 7 specs (4 crm-ai-flows.spec.js + 3 verified-fullstack.spec.js) against isolated MongoDB
node scripts/runIsolatedE2E.js
```

### Mobile Static Lint & Web Bundler Smoke Export
```powershell
cd mobile
node node_modules/eslint/bin/eslint.js src
npx expo config --type public
npx expo export --platform web --output-dir .expo_smoke_tmp --clear
Remove-Item -Recurse -Force .expo_smoke_tmp
```
