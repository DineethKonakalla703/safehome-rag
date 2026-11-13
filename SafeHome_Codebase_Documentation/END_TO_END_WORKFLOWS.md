# SafeHome-RAG: End-to-End Operational Workflows
**Traceable Code Execution Paths, State Transitions, and Failure Handling**

---

## Workflow 1: Resident Registration & JWT Authentication
1. **Client Action:** User enters credentials on `/login` ([Login.jsx](file:///frontend/src/pages/Login.jsx)).
2. **API Request:** `POST /api/auth/login` with `{ email, password }`.
3. **Controller Handling:** [authController.js](file:///backend/src/controllers/authController.js) calls `loginUser()`.
   - Fetches user record from MongoDB `User` collection.
   - Compares bcrypt password hash via `bcrypt.compare()`.
   - Issues signed JWT token containing `{ userId, role, communityId, blockId, apartmentId }` with 24-hour expiration.
4. **Client State Persistence:** Frontend stores token and user object in `localStorage` via [auth.js](file:///frontend/src/utils/auth.js).
5. **Route Navigation:** User redirected to their role-specific dashboard (e.g. `/resident/dashboard`).

---

## Workflow 2: Maintenance Ticket Creation with Automated AI Triage
1. **Resident Action:** Resident opens complaint drawer, fills title/description, and optionally attaches photo ([CreateComplaint.jsx](file:///frontend/src/pages/CreateComplaint.jsx)).
2. **API Request:** `POST /api/tickets` (handled by [ticketController.js](file:///backend/src/controllers/ticketController.js)).
3. **AI Complaint Triage:** [complaintAnalyzer.js](file:///backend/src/ai/complaintAnalyzer.js) calls Claude:
   - Predicts category (e.g. *"Plumbing"*), severity (*"High"*), and scans for safety hazards (*"water near electrical box"* $ightarrow$ `safetyRisk: true`).
4. **Incident Clustering Scan:** [collectiveIncidentDetector.js](file:///backend/src/ai/collectiveIncidentDetector.js) runs:
   - Checks if 3+ related complaints occurred in the same block within 72 hours.
   - If threshold met, links ticket to an `Incident` and elevates community alert.
5. **SLA Risk Calculation:** [slaRiskPredictor.js](file:///backend/src/ai/slaRiskPredictor.js) computes deadline and risk score.
6. **Database Persistence:** New ticket created with public ID (e.g. `TK003`) and saved to MongoDB `Ticket` collection.

---

## Workflow 3: Mandatory Work Order Completion with Verification Evidence
1. **Technician View:** Technician logs in and views assigned tasks ([TechnicianDashboard.jsx](file:///frontend/src/pages/TechnicianDashboard.jsx)).
2. **Authentication Constraint:** The *"Complete & Submit Proof"* button is **strictly locked/disabled** unless:
   - An evidence image (JPEG, PNG, WebP) is staged or attached.
   - A descriptive resolution text note with at least 10 characters is entered.
3. **Submission:** Technician clicks *"Complete & Submit Proof"*.
4. **API Request:** `POST /api/work-orders/:id/completion-image` (multipart form with image file and `completionNote`).
5. **Backend Verification:** [workOrderController.js](file:///backend/src/controllers/workOrderController.js):
   - Reads 16-byte magic number to confirm image signature.
   - Validates that `completionNote` length $ge 10$.
   - Transitions WorkOrder to `'Completed'` and sets `completedAt: new Date()`.
   - Automatically marks linked Ticket as `'Resolved'` and pushes audit timeline event.

---

## Workflow 4: Digital Visitor Pre-Authorization & Gate Pass Verification
1. **Resident Pre-Pass Creation:**
   - Resident fills visitor form on `/visitors` ([VisitorsPage.jsx](file:///frontend/src/pages/VisitorsPage.jsx)).
   - Enforces 10-digit Indian phone number (`/^[6-9]\d{9}$/`).
   - Generates unique gate code `GP-XXXXXX` and QR code.
2. **Security Officer Verification:**
   - Security officer enters `GP-XXXXXX` or scans QR on `/security/dashboard`.
   - Calls `GET /api/visitors/verify-pass?code=GP-XXXXXX` ([operationsController.js](file:///backend/src/controllers/operationsController.js)).
   - Route precedence ensures `/verify-pass` is evaluated before `/:id`.
   - Returns visitor details with badge: `Approved` / `Pending` / `Expired`.
3. **Check-In Action:** Security clicks *"Check In"* $ightarrow$ records entry timestamp and updates status to `Inside Community`.
