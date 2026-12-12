# SafeHome-RAG — Security, Payment Integrity & Authorization Audit Summary

## 1. Payment & Webhook Vulnerabilities Rectified
1. **Restricted Manual Bill Settlement ([`billRoutes.js`](../backend/src/routes/billRoutes.js), [`billController.js`](../backend/src/controllers/billController.js), [`catalog.js`](../backend/src/ai/agent/catalog.js)):**
   - Removed `'RESIDENT'` from `PATCH /api/bills/:id/status` and `ACTIONS.bill_update_status.roles`. Residents can no longer self-mark bills as `Paid`.
   - Paid bills cannot be reverted to `Pending`, `Failed`, or `Cancelled` (`409 Conflict`).
2. **Checkout Verification & Simulation Safeguards ([`paymentGatewayService.js`](../backend/src/services/paymentGatewayService.js), [`Billing.jsx`](../frontend/src/pages/Billing.jsx)):**
   - Development simulation orders are signed server-side via HMAC-SHA256 (`signSimulationPayment`) using a per-process secret (`PAYMENT_SIMULATION_SECRET` / 32-byte random key) and strictly disabled when `NODE_ENV=production` or live Razorpay keys exist.
   - `verifyCheckoutPayment()` verifies `bill.orderId === orderId`, currency `'INR'`, exact paise amount, timing-safe signature match, cross-bill `paymentId` replay block, and atomic conditional `Bill.findOneAndUpdate(..., { paymentStatus: { $ne: 'Paid' } })`.
3. **Raw-Body Payment Webhook HMAC ([`server.js`](../backend/src/server.js), [`billController.js`](../backend/src/controllers/billController.js)):**
   - Captures `req.rawBody` for `/api/bills/webhook` in `express.json({ verify })`.
   - `verifyWebhookSignature()` enforces constant-time (`crypto.timingSafeEqual`) HMAC-SHA256 over the raw body, returning `401` on missing/invalid signatures.
   - Handles duplicate `payment.captured` webhooks idempotently and ignores out-of-order `payment.failed` events once `Paid`.

## 2. Chatbot, Controller & Middleware Security Fixes
- **Resident Password Safety ([`chatbotCrudTools.js`](../backend/src/ai/chatbot/chatbotCrudTools.js), [`coreResourceControllers.js`](../backend/src/controllers/coreResourceControllers.js)):** Replaced weak `Math.random()` and hardcoded `'Demo@123'` passwords with `crypto.randomBytes(12).toString('base64url')`, enforced `activationStatus: 'PENDING'` / `mustChangePassword: true`, and prevented credential leakage in responses/logs.
- **Shared Amenity Booking Workflow ([`amenityBookingService.js`](../backend/src/services/amenityBookingService.js)):** Both REST (`POST /api/amenity-bookings`) and Chatbot CRUD (`CREATE_AMENITY_BOOKING`) share one service enforcing slot clash checks (`409`), amenity fee lookup, block authorization, and forced `'Pending'` status for resident bookings.
- **ReDoS & NoSQL Injection Hardening ([`operationsController.js`](../backend/src/controllers/operationsController.js), [`security.js`](../backend/src/middleware/security.js), [`entityExtractor.js`](../backend/src/ai/chatbot/entityExtractor.js)):** Escaped user-controlled regex metacharacters (`escapeRegExp`) in gate-pass and amenity lookups; extended `sanitizeInput` to reject `$` / `.` keys in `req.query` and `req.params` (covering Express 5 simple parser keys like `status[$ne]`).
- **Authentication & Validation ([`ticketController.js`](../backend/src/controllers/ticketController.js), [`validate.js`](../backend/src/middleware/validate.js), [`schemas.js`](../backend/src/validation/schemas.js)):** Removed unauthenticated `roleFilter(req.query)` fallback in `listTickets`/`getTicket`; wired Zod validation schemas onto `/api/auth/*`, `/api/bills/*`, and `/api/knowledge/query`.
- **Single TTL Index ([`ChatbotConfirmation.js`](../backend/src/models/ChatbotConfirmation.js)):** Removed duplicate field `index: true` on `expiresAt`, preserving a single TTL index.
