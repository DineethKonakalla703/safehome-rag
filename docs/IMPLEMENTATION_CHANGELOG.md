# SafeHome-RAG — Implementation & Security Hardening Changelog

Chronological log of all rectifications, security hardening, RAG upgrades, evaluation harnesses, and E2E fixes applied on canonical branch `dev` relative to the initial local audit baseline.

---

## 1. Critical Payment & Authorization Security Fixes
- **Restricted Manual Bill Settlement (`backend/src/routes/billRoutes.js`, `billController.js`, `catalog.js`):**
  - Removed `'RESIDENT'` from `PATCH /api/bills/:id/status` and `ACTIONS.bill_update_status.roles`.
  - Enforced atomic conditional updates blocking transitions out of terminal `'Paid'` bills (`409 Conflict`).
  - Added mandatory `BILL_STATUS_UPDATED` `AuditLog` entries capturing `previousStatus`, `paymentStatus`, `paymentMethod`, and acting role.
- **Database-Level Payment Uniqueness (`backend/src/models/Bill.js`):**
  - Added partial unique indexes on `Bill.paymentId` and `Bill.orderId` (`{ unique: true, partialFilterExpression: { <field>: { $type: 'string' } } }`), preventing concurrent checkout races and cross-bill payment ID reuse (`E11000` mapped to `409 Conflict`).
- **Checkout Signature & Raw-Body Webhook Verification (`paymentGatewayService.js`, `server.js`, `billController.js`, `frontend/src/pages/Billing.jsx`):**
  - Captured raw bytes (`req.rawBody`) on `/api/bills/webhook` for constant-time (`crypto.timingSafeEqual`) HMAC-SHA256 validation.
  - Bound checkout verification to server-issued `orderId`, `'INR'` currency, exact paise amount, and signed simulation tokens strictly blocked in production or when live gateway keys exist.
- **Shared Booking Workflow, Secure Credentials & Injection Hardening (`amenityBookingService.js`, `chatbotCrudTools.js`, `operationsController.js`, `security.js`, `schemas.js`):**
  - Consolidated REST and chatbot amenity booking into `amenityBookingService.js` enforcing conflict checks, amenity fees, and `'Pending'` status for residents.
  - Replaced weak `Math.random()` / static temporary passwords with `crypto.randomBytes(12).toString('base64url')` (`mustChangePassword: true`), stripping credentials from responses/logs.
  - Applied `escapeRegExp` to regex filters (gate pass/amenity lookups) and extended NoSQL `$` / `.` key rejection to `req.query` and `req.params`.
  - Wired Zod request validation across `/api/auth/*`, `/api/bills/*`, and `/api/knowledge/query`.

## 2. Genuine 384-d MiniLM Semantic RAG Upgrade & Scope Isolation
- **Pretrained Semantic Embeddings (`backend/src/ai/rag/embeddingService.js`):**
  - Integrated `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`, 384-d, `pooling: 'mean'`, `normalize: true`) directly in Node.js without introducing a separate Python service.
  - Replaced silent MD5 hash fallbacks with explicit `AppError(503)` errors when semantic embeddings are unavailable.
- **Pre-Ranking Authorization & Safe Migration (`vectorStore.js`, `migrateEmbeddings.js`, `embeddingMigrationService.js`, `KnowledgeChunk.js`, `KnowledgeDocument.js`):**
  - Enforced community, block, and role allowlist filtering (`buildKnowledgeScopeFilter`, `isChunkAuthorizedForUser`) **before** similarity scoring or Claude context assembly.
  - Separated legacy 64-d `feature-hash-v1` embeddings via explicit model/dimension metadata and built an idempotent, non-destructive migration CLI (`npm run migrate:embeddings`).
- **Document Indexing & Hybrid Experimental Modes (`ragService.js`, `ragBenchmark`):**
  - Implemented sentence-aware overlapping chunking, CRUD reindexing, and unified production ranking across `dense` (dev-selected default), `bm25`, `keyword`, `hybrid_weighted`, `rrf`, and labeled `legacy_hash`.

## 3. Claude Agent Copilot & Atomic HITL Confirmation State Machine
- **Atomic Server-Side HITL Confirmations (`confirmationStore.js`, `agentRunner.js`, `ChatbotConfirmation.js`):**
  - Replaced fragile `pendingJson` approval flows with atomic MongoDB `ChatbotConfirmation` records (`PENDING -> EXECUTING -> CONSUMED/FAILED/EXPIRED/REJECTED`) bound to `(userId, sessionId, argsHash)` with a single 15-minute TTL index.
  - Blocked `autoApprove=true` bypass on mutations, replay attempts, cross-user claims, and concurrent approvals; re-fetched the acting `User` from MongoDB before execution to catch role demotions.
- **Upfront Role Prechecks (`backend/src/ai/agent/catalog.js`, `tools.js`):**
  - Added exact `createRoles`, `updateRoles`, and `deleteRoles` allowlists matching Express routes across writable `RESOURCES`, blocking unauthorized role writes in `precheckTool()` **before** surfacing HITL confirmation cards.
- **PII Redaction, Prompt-Injection Framing & Runtime Guards (`piiRedactor.js`, `claudeClient.js`, `agentController.js`):**
  - Added field allowlists/redaction dropping phone, email, emergency contact, signature, and address fields before LLM payloads; framed untrusted CRM fields and RAG chunks inside `<untrusted_data>` tags.
  - Added per-tool (`15s`) and turn (`90s`) timeouts, repeated identical tool-call loop breakers, SSE cleanup, and optional telemetry metering (`__safehomeClaudeMeter`).

## 4. Truthful Documentation & Experimental Labeling
- Labeled `backend/src/ai/graph/` (`InMemoryGraph` + unverified Cypher prototype) and `backend/src/ai/evaluation/` (custom JS lexical-overlap evaluator, not Python `ragas`) clearly as **experimental / offline research** (`docs/EXPERIMENTAL_MODULES_NOTICE.md`).
- Kept Redis and ChromaDB unintroduced; documented in-memory cache (`cacheService.js`) and MongoDB-backed vector storage accurately.

## 5. Verification Harnesses & Legacy E2E Fixes
- Built 5 isolated Supertest + `mongodb-memory-server` HTTP integration suites (`httpAuthAndRbac`, `billingAndPayments`, `ragAndMigration`, `agentAndHitl`, `securityRegression`) totaling 15 HTTP/DB tests alongside 49 existing unit tests (`64/64` passing).
- Added a 120-query synthetic domain RAG benchmark (`backend/research/rag_eval/runRagBenchmark.js`), a 60-case deterministic agent HTTP/DB evaluation (`backend/research/agent_eval/runAgentEval.js`), and a budget-guarded live Claude evaluator (`backend/research/live_claude_eval/runLiveClaudeEval.js`).
- Fixed stale selectors in legacy `frontend/e2e/crm-ai-flows.spec.js` while preserving all 4 business assertions, achieving **7/7 passing** Playwright Chrome tests (`4/4` legacy + `3/3` `verified-fullstack.spec.js`) against isolated MongoDB.
