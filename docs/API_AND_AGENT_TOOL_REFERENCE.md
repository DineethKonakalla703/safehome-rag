# SafeHome-RAG — Verified API & Agent Tool Reference

This reference documents the exact mounted HTTP routes, Mongoose collections, RBAC roles, and Anthropic agent tools verified via Express introspection (`backend/scripts/audit_counts.js`) and source inspection.

---

## 1. System Counts & Classification

| Category | Verified Count | Source Breakdown |
| --- | --- | --- |
| **Total Unique Mounted HTTP Routes** | **225** | `1` root (`GET /`) + `224` `/api/*` endpoints |
| **`/api/*` Mounted Endpoints** | **224** | `188` business + `34` AI/Knowledge/Chatbot/Agent + `2` health/readiness |
| **Mongoose Models** | **36** | `31` business collections + `5` AI models (`AgentSession`, `AIConversation`, `ChatbotConfirmation`, `KnowledgeChunk`, `KnowledgeDocument`; `AIAuditLog` metrics reuse `AuditLog`) |
| **RBAC Roles** | **6** | `MAIN_ADMIN`, `BLOCK_SUB_ADMIN`, `RESIDENT`, `TECHNICIAN`, `SECURITY`, `FACILITY_MANAGER` |
| **Registered Agent Tools** | **9** | `query_records`, `get_record`, `create_record`, `update_record`, `delete_record`, `run_action`, `get_report`, `navigate`, `bulk_build` |
| **Agent Catalog Surface** | **31 / 41 / 9** | `31` CRM resources, `41` workflow actions (`ACTIONS`), `9` role-scoped reports (`REPORTS`) |

---

## 2. Authentication, Security & Scoping Model

- **Authentication:** `POST /api/auth/login` issues signed JWT bearer tokens (`jsonwebtoken`). `requireAuth` (`backend/src/middleware/auth.js`) verifies the signature, reloads the active `User` from MongoDB, and rejects deactivated accounts.
- **Role & Tenant Isolation:** `authorize(...roles)` restricts route access by role. Query helpers (`scopedFilter` in `backend/src/utils/scope.js`) isolate `BLOCK_SUB_ADMIN` to assigned blocks/communities and `RESIDENT` to their own resident/apartment records.
- **Input Sanitization & Validation:** `sanitizeInput` (`backend/src/middleware/security.js`) rejects MongoDB `$` operators and `.` keys across `req.body`, `req.query`, and `req.params`; `validate(schema)` (`backend/src/validation/schemas.js`) validates payloads with `zod`.
- **Payment Webhook Verification:** `server.js` captures `req.rawBody` on `/api/bills/webhook`; `billController.js` validates Razorpay HMAC-SHA256 via `crypto.timingSafeEqual`. `Bill.paymentId` and `Bill.orderId` enforce database-level partial unique indexes (`{ $type: 'string' }`).

---

## 3. Mounted HTTP Endpoints by Route Group (225 Total)

### Root & Health (`3` endpoints)
- `GET /` — API service descriptor & frontend link
- `GET /api/health` — Service + MongoDB connection status
- `GET /api/readiness` — `200` when MongoDB is connected, `503` otherwise

### Business CRM Routes (`188` endpoints)

| Prefix | Count | Routes |
| --- | --- | --- |
| `/api/auth` | 5 | `POST /login`, `GET /me`, `POST /change-password`, `POST /request-password-reset`, `POST /reset-password` |
| `/api/users` | 3 | `GET /demo`, `GET /`, `POST /:id/resend-invite` |
| `/api/reference` | 1 | `GET /` |
| `/api/tickets` | 12 | `GET /`, `GET /:ticketId`, `POST /`, `PATCH /:ticketId/assign`, `PATCH /:ticketId/status`, `POST /:ticketId/comments`, `POST /:ticketId/reopen`, `PATCH /:ticketId/escalate`, `POST /:ticketId/reanalyze`, `POST /:ticketId/override-ai`, `POST /:ticketId/attachments`, `POST /:ticketId/analyze-image/:attachmentId` |
| `/api/bills` | 9 | `POST /webhook`, `GET /`, `GET /resident/:residentId`, `GET /:id/tax-invoice`, `POST /:id/create-order`, `POST /:id/verify-payment`, `POST /`, `POST /monthly-generate`, `PATCH /:id/status` *(Main/Block Admin only; writes `BILL_STATUS_UPDATED` AuditLog)* |
| `/api/dashboard` | 3 | `GET /main-admin`, `GET /block-admin/:blockId`, `GET /resident/:residentId` |
| `/api/communities` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/blocks` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/apartments` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/residents` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/work-orders` | 4 | `GET /`, `POST /`, `PATCH /:id/status`, `POST /:id/completion-image` |
| `/api/visitors` | 9 | `GET /verify-pass`, `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id`, `PATCH /:id/approve`, `PATCH /:id/check-in`, `PATCH /:id/exit` |
| `/api/vehicles` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/parking-slots` | 6 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id`, `PATCH /:id/assign` |
| `/api/amenities` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/amenity-bookings` | 6 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id`, `PATCH /:id/status` |
| `/api/notices` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/documents` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/inventory` | 6 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id`, `POST /:id/use` |
| `/api/reports` | 5 | `GET /tickets`, `GET /billing`, `GET /technicians`, `GET /residents`, `GET /sla` |
| `/api/audit-logs` | 1 | `GET /` |
| `/api/import` | 5 | `POST /preview-block-residents`, `POST /confirm-block-residents`, `GET /jobs`, `GET /jobs/:importId`, `POST /jobs/:importId/cancel` |
| `/api/incidents` | 9 | `GET /`, `GET /:id`, `PATCH /:id/status`, `POST /:id/comments`, `POST /:id/assign`, `POST /:id/merge-ticket`, `POST /:id/remove-ticket`, `POST /:id/notify-residents`, `GET /:id/audit` |
| `/api/notifications` | 3 | `GET /`, `PATCH /read-all`, `PATCH /:id/read` |
| `/api/vendors` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/staff` | 7 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id/check-in`, `PATCH /:id/check-out`, `PATCH /:id`, `DELETE /:id` |
| `/api/accounts` | 6 | `GET /summary`, `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id` |
| `/api/polls` | 7 | `GET /`, `GET /:id`, `POST /`, `POST /:id/vote`, `PATCH /:id/close`, `PATCH /:id`, `DELETE /:id` |
| `/api/events` | 6 | `GET /`, `GET /:id`, `POST /`, `POST /:id/rsvp`, `PATCH /:id`, `DELETE /:id` |
| `/api/sos` | 5 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id/acknowledge`, `PATCH /:id/resolve` |
| `/api/move-requests` | 7 | `GET /`, `GET /:id`, `POST /`, `PATCH /:id/approve`, `PATCH /:id/reject`, `PATCH /:id/complete`, `PATCH /:id/cancel` |
| `/api/parcels` | 4 | `GET /`, `POST /`, `PATCH /:id/collect`, `PATCH /:id/return` |
| `/api/maintenance` | 6 | `GET /`, `GET /:id`, `POST /`, `POST /:id/complete`, `PATCH /:id`, `DELETE /:id` |
| `/api/forum` | 8 | `GET /`, `GET /:id`, `POST /`, `POST /:id/comments`, `DELETE /:id/comments/:commentId`, `POST /:id/like`, `PATCH /:id`, `DELETE /:id` |

### AI, RAG & Copilot Routes (`34` endpoints)

| Prefix | Count | Status | Routes |
| --- | --- | --- | --- |
| `/api/ai` | 13 | Production + Claude-assisted | `GET /insights`, `GET /analytics`, `GET /analytics/summary`, `GET /analytics/usage`, `GET /analytics/overrides`, `GET /incidents`, `POST /recommend-technicians`, `POST /recommend-vendors`, `POST /predict-sla-risk`, `POST /detect-incidents`, `POST /tickets/:ticketId/reanalyze`, `PATCH /tickets/:ticketId/review`, `GET /tickets/:ticketId/history` |
| `/api/knowledge` | 14 | RAG Production (`8`) + Experimental Graph/Heuristic (`6`) | **Production RAG (`Xenova/all-MiniLM-L6-v2` 384-d):** `POST /documents`, `GET /documents`, `GET /documents/:documentId`, `PATCH /documents/:documentId`, `DELETE /documents/:documentId`, `POST /documents/:documentId/reindex`, `GET /chunks/:documentId`, `POST /query`. **Experimental / Research:** `GET /graph/stats`, `POST /graph/extract`, `POST /graph/query`, `POST /graph/bootstrap`, `POST /evaluation/ragas`, `GET /evaluation/latest` |
| `/api/chatbot` | 2 | Legacy Rule/Claude Chatbot | `POST /message`, `POST /confirmation/:id/cancel` |
| `/api/agent` | 5 | Claude Tool-Calling Copilot | `GET /status`, `POST /chat`, `GET /sessions`, `GET /sessions/:id`, `DELETE /sessions/:id` |

---

## 4. Registered AI Agent Tools (`9` Tools)

All 9 tools are defined in `backend/src/ai/agent/tools.js` (`TOOL_DEFINITIONS`). Tools execute via authenticated HTTP loopback against the Express API with RBAC prechecks (`precheckTool`) and PII redaction (`redactForLlm`).

| Tool Name | Confirmation Required | Key Inputs (`input_schema`) | Behavior & Authorization Enforcement |
| --- | --- | --- | --- |
| `query_records` | No (`auto`) | `resource` (enum of 31), `search`, `filters`, `sort_by`, `sort_desc`, `limit` (`1..50`) | Read-only query over authorized REST collections with role & block scoping. |
| `get_record` | No (`auto`) | `resource` (enum of 31), `id` | Fetch single record by custom ID or Mongo `_id`; rejects unauthorized cross-block/resident IDs (`404`/`403`). |
| `create_record` | **Yes** (`ChatbotConfirmation`) | `resource`, `data` | Enforces `RESOURCES[resource].createRoles` upfront before confirmation card; binds `(userId, sessionId, argsHash)` atomically. |
| `update_record` | **Yes** (`ChatbotConfirmation`) | `resource`, `id`, `data` | Enforces `RESOURCES[resource].updateRoles` upfront; mutates only after user approval (`autoApprove=true` cannot bypass). |
| `delete_record` | **Yes** (`ChatbotConfirmation`) | `resource`, `id` | Enforces `RESOURCES[resource].deleteRoles` upfront; non-auto-approvable destructive confirmation gate. |
| `run_action` | Action-dependent (`confirm` or `auto`) | `action` (enum of 41), `id`, `params` | Checks `ACTIONS[action].roles` upfront. Read actions (`knowledge_query`, `ai_recommend_*`, `ai_predict_sla_risk`, `ai_detect_incidents`, `notifications_mark_all_read`) run immediately; workflow mutations pause for HITL confirmation. |
| `get_report` | No (`auto`) | `report` (enum of 9) | Reads analytics/reporting endpoints (`dashboard`, `tickets`, `billing`, `technicians`, `residents`, `sla`, `ai_insights`, `ai_usage`, `accounts`) scoped by role. |
| `navigate` | No (`auto`) | `path`, `highlight` | Validates route against `PAGES[role]` allowlist; instructs frontend/mobile UI to navigate safely. |
| `bulk_build` | **Yes** (`ChatbotConfirmation`) | `summary`, `expected_totals`, `nodes` | Validates hierarchical tree (`communities` -> `blocks` -> `apartments`), verifies `expected_totals` math, and enforces write roles on every node before confirmation. |

### Catalog Scope (`backend/src/ai/agent/catalog.js`)
- **31 Resources:** `tickets`, `bills`, `work-orders`, `communities`, `blocks`, `apartments`, `residents`, `visitors`, `vehicles`, `parking-slots`, `amenities`, `amenity-bookings`, `notices`, `documents`, `inventory`, `vendors`, `incidents`, `technicians`, `users`, `notifications`, `audit-logs`, `knowledge-documents`, `staff`, `ledger-entries`, `polls`, `events`, `sos-alerts`, `move-requests`, `parcels`, `maintenance-schedules`, `forum-posts`.
- **41 Actions (`ACTIONS`):** `ticket_update_status`, `ticket_assign_technician`, `ticket_add_comment`, `ticket_escalate`, `ticket_reopen`, `ticket_reanalyze_ai`, `bill_update_status`, `bills_generate_monthly`, `work_order_update_status`, `visitor_approve`, `visitor_check_in`, `visitor_exit`, `booking_update_status`, `parking_assign`, `inventory_use`, `incident_update_status`, `incident_notify_residents`, `ai_recommend_technicians`, `ai_recommend_vendors`, `ai_predict_sla_risk`, `ai_detect_incidents`, `knowledge_query`, `staff_check_in`, `staff_check_out`, `poll_vote`, `poll_close`, `event_rsvp`, `sos_raise`, `sos_acknowledge`, `sos_resolve`, `move_approve`, `move_reject`, `move_complete`, `move_cancel`, `parcel_log`, `parcel_collect`, `parcel_return`, `maintenance_mark_done`, `forum_comment`, `forum_like`, `notifications_mark_all_read`.
- **9 Reports (`REPORTS`):** `dashboard`, `tickets`, `billing`, `technicians`, `residents`, `sla`, `ai_insights`, `ai_usage`, `accounts`.
