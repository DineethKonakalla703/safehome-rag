# SafeHome-RAG — Security, Payment Lifecycle & Authorization Audit Summary

This document summarizes the verified security controls and audit rectifications (**F1–F9**) enforced across backend, frontend, mobile, and deployment files.

## 1. Payment Integrity & Order Lifecycle (`F2`, `F7`)
1. **Restricted Manual Settlement (`billRoutes.js`, `billController.js`, `catalog.js`):**
   - `PATCH /api/bills/:id/status` permits only `MAIN_ADMIN` and `BLOCK_SUB_ADMIN`, rejects transitions out of `'Paid'` (`409`), and records `BILL_STATUS_UPDATED` `AuditLog` entries.
2. **Default-Disabled Payment Simulation (`paymentGatewayService.js`, `server.js`):**
   - `isPaymentSimulationEnabled()` returns **`false` by default** and activates only when `NODE_ENV !== 'production'`, live Razorpay keys are absent, **both** `PAYMENT_SIMULATION_ENABLED=true` and `ALLOW_ISOLATED_DEMO_PAYMENTS=true` are set, and the active MongoDB connection is strictly local (`127.0.0.1` / `localhost` / `mongodb`).
   - Startup (`assertSafePaymentStartupConfig()`) fails closed if simulation flags are set when `NODE_ENV=production`. Live mode explicitly rejects `order_sim_*` and `pay_sim_*` identifiers.
3. **Persistent Payment Order Lifecycle (`PaymentAttempt.js`, `Bill.js`, `billController.js`):**
   - `createCheckoutOrder` reuses active unpaid `Created` `PaymentAttempt` records by default (or creates new `PaymentAttempt` rows when `forceNewOrder: true`) without overwriting historical order-to-bill associations.
   - `verifyCheckoutPayment` and raw-body HMAC `handlePaymentWebhook` resolve orders through `PaymentAttempt` (handling delayed captures arriving on an earlier valid order), enforce unique partial indexes on `paymentId`/`orderId`, and mark secondary captured payments on an already-settled bill as `DuplicateCapturedNeedsReconciliation` (`Bill.reconciliationRequired = true` + `BILL_DUPLICATE_PAYMENT_RECONCILIATION` audit entry).

## 2. Authentication, Password Reset & Demo Credential Removal (`F2`, `F9`)
- **Reset Token Isolation (`authController.js`, `authDeliveryService.js`):** `requestPasswordReset` and `resendInvite` no longer return `demoResetToken` or plaintext `temporaryPassword` in API responses in any environment (`development`, `production`, or `test`), delivering via `authDeliveryService` and returning identical responses for existing and non-existent emails. *Note: real outbound SMTP/email password-reset delivery is not configured or runtime-verified; automated verification exercises the isolated `NODE_ENV=test` delivery sink.*
- **Zero Embedded Shared Passwords (`Login.jsx`, `mobile/src/app/login.js`, `residents.js`):** Removed prefilled shared demo credentials from default web/mobile login screens and client JS bundles; optional email-only shortcuts require explicit local dev opt-in (`VITE_ENABLE_DEMO_LOGIN=true` / `EXPO_PUBLIC_ENABLE_DEMO_LOGIN=true`) without embedding passwords. `GET /api/users/demo` returns `[]` unless `ALLOW_DEMO_USER_DISCOVERY=true` outside production.

## 3. RAG, Knowledge Graph & Agent Security (`F1`, `F5`, `F6`, `F8`, `F9`)
- **Disabled Experimental Graph (`F1`):** `/api/knowledge/graph/*` endpoints return `403`, document ingestion no longer writes to `InMemoryGraph`, and `buildGraphContext`/`answerGenerator` omit experimental graph context from Claude prompts and responses.
- **Separated Knowledge Read vs Write Scope (`F8`):** `buildKnowledgeScopeFilter` allows reading community-wide (`blockId: null`) SOPs, whereas `buildKnowledgeWriteScopeFilter` (`PATCH`, `DELETE`, `/reindex`, `POST`) restricts `BLOCK_SUB_ADMIN` mutations strictly to their own `(communityId, blockId)` and blocks unauthorized scope reassignments.
- **Production `0.45` RAG Abstention (`F5`):** `evaluateRetrievalAbstention` applies threshold `0.45` uniformly before answer synthesis and no-LLM fallback (`ABSTAINED`, `sources: []`). Ordinary users cannot select `legacy_hash` or non-dense experimental retrieval modes.
- **Date-Preserving PII Redaction (`F6`):** [`piiRedactor.js`](../backend/src/ai/security/piiRedactor.js) and [`agentRunner.js`](../backend/src/ai/agent/agentRunner.js) preserve `YYYY-MM-DD`/`DD/MM/YYYY` dates, ISO timestamps, and maintenance IDs while redacting phones (India + international), emails, UPI handles (`@okhdfcbank`, `@ybl`), JWTs, and labeled addresses across tool outputs, CRM field allowlists (`minimizeCrmRecord`), RAG chunks, and outgoing user messages. Pattern matching is defense-in-depth alongside allowlists rather than claiming 100% exhaustive PII detection.
- **Multi-Community Role Isolation (`F9`):** `scopedFilter` (`auth.js`), `resourceController`, `communityLifeController`, `operationsPlusController`, and `userController` enforce `communityId` scoping for `FACILITY_MANAGER` and `communityId` (+ optional `blockId`) scoping for `SECURITY`.

## 4. Docker & Container Build Security (`F3`, `F4`)
- [`docker-compose.yml`](../docker-compose.yml) removes public host port `27017:27017` publishing, keeps MongoDB internal with authenticated root credentials passed via runtime env vars (`MONGO_INITDB_ROOT_USERNAME`, `MONGO_INITDB_ROOT_PASSWORD`), requires `JWT_SECRET`, and forces `PAYMENT_SIMULATION_ENABLED='false'`.
- Root `.dockerignore`, `backend/.dockerignore`, and `frontend/.dockerignore` exclude `.env`, `node_modules/`, `coverage/`, `uploads/`, nested standalone repos, and personal PDFs/deliverables from Docker build contexts. *(Static validation passed via `docker compose config --quiet`; container daemon execution unavailable in current environment.)*
