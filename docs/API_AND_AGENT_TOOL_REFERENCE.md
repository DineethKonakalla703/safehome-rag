# SafeHome-RAG — Verified API, Model & RBAC Scope Reference

This reference documents the verified mounted routes, Mongoose schemas, Role-Based Access Control (RBAC) scope matrix, and Anthropic agent tools inspected across `backend/src/` and `backend/scripts/audit_counts.js`.

---

## 1. System Counts & Classification

| Category | Verified Count | Breakdown |
| --- | --- | --- |
| **Total Unique Mounted HTTP Routes** | **226** | `1` root (`GET /`) + `225` `/api/*` endpoints |
| **`/api/*` Mounted Endpoints** | **225** | `189` business (incl. `/api/auth/accept-invite`) + `34` AI/Knowledge prefix routes (`30` active + `4` disabled `403` experimental graph routes) + `2` health/readiness |
| **Mongoose Models** | **37** | `32` business collections (including `PaymentAttempt`) + `5` AI models (`AgentSession`, `AIConversation`, `ChatbotConfirmation`, `KnowledgeChunk`, `KnowledgeDocument`) |
| **RBAC Roles** | **6** | `MAIN_ADMIN`, `BLOCK_SUB_ADMIN`, `FACILITY_MANAGER`, `SECURITY`, `TECHNICIAN`, `RESIDENT` |
| **Registered Agent Tools** | **9** | `query_records`, `get_record`, `create_record`, `update_record`, `delete_record`, `run_action`, `get_report`, `navigate`, `bulk_build` |
| **Agent Catalog Surface** | **31 / 41 / 9** | `31` CRM resources, `41` workflow actions (`ACTIONS`), `9` role-scoped reports (`REPORTS`) |

---

## 2. Intended Role & Community/Block Scope Matrix

Enforced consistently across REST routes (`authorize`, `scopedFilter`, `resourceFilter`), CRM reports, AI `/api/ai/*`, chatbot tools, and knowledge retrieval/writes:

| Role | Community Scope | Block / Personal Scope | Knowledge Read vs Write Scope | Primary Capabilities |
| --- | --- | --- | --- | --- |
| **`MAIN_ADMIN`** | All managed communities (`{}`) | Unrestricted | Read & Write all communities/blocks | Full society administration, communities/blocks/apartments, billing settlement, imports, reports, knowledge CRUD |
| **`FACILITY_MANAGER`** | Restricted to `user.communityId` | Cross-block **within** `user.communityId` (`scopedFilter` enforces `communityId`) | Read community-wide & block docs in `C`; **Write** only docs inside `user.communityId` matching role | Work orders, technicians, vendors, inventory, amenities, maintenance schedules, AI insights/incidents, non-legacy retrieval modes |
| **`SECURITY`** | Restricted to `user.communityId` | Restricted to `user.blockId` when assigned | Read allowed community/block docs; **No write** | Gate pass verify, visitor check-in/exit, staff check-in/out, parcel logging, move completions, SOS response |
| **`BLOCK_SUB_ADMIN`** | Restricted to `user.communityId` | Restricted strictly to `user.blockId` | **Read:** own block + community-wide (`blockId: null`); **Write:** strictly own `communityId + blockId` only | Block-level tickets, work orders, residents, visitors, bookings, block notices & block SOPs (cannot edit community-wide docs) |
| **`TECHNICIAN`** | Assigned `communityId` | Restricted to `technicianId` | Read allowed SOPs only; **No write** | View/update assigned work orders, upload photo proof, record preventive maintenance completion, inventory use |
| **`RESIDENT`** | Own `communityId` | Restricted to `residentId` (personal records) | Read community-wide & own block docs (`dense` mode only); **No write** | Raise/track tickets, view/pay bills via verified checkout/webhook (cannot manual-settle), register visitors/moves/bookings, vote polls, SOS |

---

## 3. Authentication, Security & Route Inventory

- **Auth & Token Safety:** `POST /api/auth/request-password-reset` and `POST /api/users/:id/resend-invite` dispatch via configurable `authDeliveryService`, fail explicitly (`503`/`502`) when unconfigured or failing, preserve existing credentials on invite resend (issuing single-use 24h `/api/auth/accept-invite` links), and **never** expose reset tokens or plaintext temporary passwords in HTTP responses. *(Real outbound SMTP delivery remains unconfigured/unverified locally.)*
- **Payment Lifecycle:** `POST /api/bills/:id/create-order` serializes concurrent checkouts via an atomic per-bill lease (`checkoutLockToken`), supports `Idempotency-Key`, and manages persistent `PaymentAttempt` records (reusing valid active unpaid orders unless `forceNewOrder: true` is passed). Simulation checkout is **disabled by default** outside isolated local demo configuration. `/api/bills/webhook` validates raw-body HMAC signatures and flags duplicate captured payments across orders (`DuplicateCapturedNeedsReconciliation`).
- **Disabled Experimental Graph Routes (`403`):** `GET /api/knowledge/graph/stats`, `POST /api/knowledge/graph/extract`, `POST /api/knowledge/graph/query`, `POST /api/knowledge/graph/bootstrap`.
- **Restricted Retrieval Mode (`POST /api/knowledge/query`):** `legacy_hash` and `graph` are rejected (`400`); ordinary users default strictly to `dense` MiniLM (`384`-d) with `0.45` abstention gating.

*(For full route table breakdown across all 35 mounted router prefixes, see [`backend/src/server.js`](../backend/src/server.js) and [`docs/SECURITY_AND_PAYMENT_AUDIT.md`](SECURITY_AND_PAYMENT_AUDIT.md).)*
