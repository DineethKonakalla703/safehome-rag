# SafeHome-RAG: Module-Wise Technical Architecture
**Granular Analysis of All 12 Functional Modules, Component Synergy, and Data Flows**

---

## Module 1: AI Reasoning, RAG & GraphRAG Subsystem
- **Purpose:** Powers all automated decision-making, semantic document search, grounded answer generation, and multi-hop relationship exploration.
- **Related Files:**
  - `backend/src/ai/graph/neo4jClient.js`: Graph database client (HTTP Cypher + in-memory fallback).
  - `backend/src/ai/graph/entityExtractor.js`: Entity & relationship extraction with regex fallback.
  - `backend/src/ai/graph/graphTraversal.js`: Multi-hop breadth-first search traversal.
  - `backend/src/ai/graph/knowledgeGraphPipeline.js`: Ingestion and context query orchestrator.
  - `backend/src/ai/rag/embeddingService.js`: Embedding creation and local fallback.
  - `backend/src/ai/rag/vectorStore.js`: Hybrid ranking (45% keyword, 55% vector) and Atlas Vector Search.
  - `backend/src/ai/rag/retriever.js`: High-level chunk-to-document join.
  - `backend/src/ai/rag/answerGenerator.js`: Grounded answer synthesis with citation formatting.
  - `backend/src/ai/rag/graphContextBuilder.js`: CRM context aggregation and graph query coupling.
- **How They Work Together:** When a user asks a question, `retriever.js` fetches relevant text chunks via hybrid search, while `graphContextBuilder.js` extracts query entities, traverses the Neo4j graph for related physical infrastructure and SOP rules, and passes both text chunks and graph topology to `answerGenerator.js` to produce a cited, hallucination-free response.

---

## Module 2: AI Natural Language Chatbot & Operational Copilot
- **Purpose:** Allows residents and estate administrators to perform operations (e.g. *"Book tennis court tomorrow at 6 PM"*, *"Show SLA risk tickets"*) via natural language.
- **Related Files:**
  - `backend/src/ai/chatbot/chatbotController.js`: Chat session management and human-in-the-loop state machine.
  - `backend/src/ai/chatbot/confirmationStore.js`: In-memory staging of sensitive write actions.
  - `backend/src/ai/chatbot/intentDetector.js`: Fast intent classifier.
  - `backend/src/ai/chatbot/entityExtractor.js`: Slot filling (dates, times, amenities, units).
  - `backend/src/ai/chatbot/permissionGuard.js`: Role-based intent authorization.
  - `backend/src/ai/chatbot/toolRouter.js`: Dynamic dispatcher to CRM services and DB models.
  - `backend/src/ai/chatbot/chatbotCrudTools.js`: Atomic execution of verified chatbot operations.
- **Safety Mechanism:** Read intents (`SHOW_TICKETS`, `QUERY_KNOWLEDGE`) execute immediately. Destructive or state-changing intents (`CREATE_AMENITY_BOOKING`, `GENERATE_BILL`) generate a confirmation token and require explicit user approval before execution.

---

## Module 3: Maintenance Ticket & Complaint Lifecycle
- **Purpose:** Manages resident complaints from intake through AI hazard analysis, automated triage, technician dispatch, and resolution.
- **Related Files:**
  - `backend/src/controllers/ticketController.js`: Ticket REST CRUD and status transitions.
  - `backend/src/models/Ticket.js`: Schema with embedded AI analysis, risk types, and timeline audit.
  - `backend/src/ai/complaintAnalyzer.js`: Multi-label classification and safety hazard detection.
  - `backend/src/ai/slaRiskPredictor.js`: SLA deadline tracking and breach risk forecasting.
  - `backend/src/ai/collectiveIncidentDetector.js`: Temporal-spatial clustering for community incidents.
  - `frontend/src/pages/CreateComplaint.jsx`: Resident complaint submission UI with photo preview.
  - `frontend/src/pages/TicketDetails.jsx`: Detailed ticket view with recommendations and timeline.

---

## Module 4: Field Operations & Work Order Verification
- **Purpose:** Tracks on-site technician assignments and enforces strict completion compliance.
- **Related Files:**
  - `backend/src/controllers/workOrderController.js`: Work order lifecycle and completion enforcement.
  - `backend/src/models/WorkOrder.js`: Work order schema with completion image metadata.
  - `backend/src/routes/workOrderRoutes.js`: Protected API endpoints.
  - `frontend/src/pages/TechnicianDashboard.jsx`: Technician task desk with locked completion button.
- **Enforcement Rule:** Technicians cannot mark a work order completed without both uploading a verified photo evidence file (validated via magic bytes) and providing resolution notes of $ge 10$ characters.

---

## Module 5: Visitor Management & Gate Security
- **Purpose:** Provides digital gate passes, QR codes, and real-time entry/exit tracking.
- **Related Files:**
  - `backend/src/controllers/operationsController.js`: Gate pass creation, lookup, and status updates.
  - `backend/src/models/Visitor.js`: Schema enforcing Indian 10-digit mobile number validation.
  - `backend/src/routes/coreRoutes.js`: Routing configuration with explicit priority ordering.
  - `frontend/src/pages/VisitorsPage.jsx`: Resident pre-authorization portal.
  - `frontend/src/pages/SecurityDashboard.jsx`: Security guard verification station.

---

## Module 6: Knowledge Management & SOP Reader
- **Purpose:** Organizes community bylaws, emergency safety procedures, and billing FAQs with source citations.
- **Related Files:**
  - `backend/src/controllers/knowledgeController.js`: Document ingestion and question-answering endpoints.
  - `backend/src/models/KnowledgeDocument.js` & `KnowledgeChunk.js`: Content and vector embeddings.
  - `frontend/src/pages/KnowledgeSupport.jsx`: Knowledge search portal.
  - `frontend/src/components/SOPViewerModal.jsx`: Modal reader for detailed SOP inspection.
