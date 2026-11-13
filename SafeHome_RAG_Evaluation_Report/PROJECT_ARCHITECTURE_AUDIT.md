# SafeHome-RAG: Complete Project Architecture & System Audit

**Document Version:** 2.0.0  
**Audit Date:** November 10, 2026  
**Auditor:** Senior Software Performance Engineer, QA Automation Engineer & Research Scientist  
**Application Title:** SafeHome-RAG – AI-Assisted Residential Maintenance CRM Using Retrieval-Augmented Generation and Graph-Based Knowledge Retrieval  
**Primary Repository:** `d:\dineth lakshmi\Documents\projects_\safeHome_rag`

---

## 1. Executive Summary & Objective

SafeHome-RAG is a specialized Residential Facility and Maintenance CRM engineered to automate ticket ingestion, triage, vendor allocation, SLA monitoring, and community knowledge retrieval. Unlike conventional facility management portals that rely strictly on relational databases and manual dispatching, SafeHome-RAG integrates:
1. **Hybrid Retrieval-Augmented Generation (RAG):** Document chunking, local feature embeddings (384-dimensional hashing), and hybrid lexical + cosine similarity search over society bylaws, standard operating procedures (SOPs), and equipment manuals.
2. **Multi-Hop Graph-Based Retrieval (GraphRAG):** A dedicated Neo4j Property Graph client coupled with deterministic NLP rules and Claude LLM extraction to map physical infrastructure topologies (Blocks, Apartments, Transformers, Elevators, Pumps, Technicians, Vendors) and perform $k$-hop traversals for root-cause and dependency reasoning.
3. **Automated Safety Triage & Human-in-the-Loop Safeguards:** Deterministic rules detect severe life-safety risks (e.g., water leakage near electrical distribution boards, trapped elevator passengers, gas leaks) and mandate human administrative sign-off before dispatching work orders.
4. **Computer Vision Defect Classification:** A PyTorch MobileNetV2 pipeline for multi-class visual defect identification across plumbing, electrical, and structural damage.

---

## 2. Complete Technology Stack Inventory

| Tier | Component | Technology / Library | Version | Description & Role |
| :--- | :--- | :--- | :--- | :--- |
| **Frontend** | Framework | React | 19.1.1 | Reactive Single-Page Application (SPA) UI |
| **Frontend** | Bundler & Dev Server | Vite | 6.3.5 | Fast ESM-native build tool & dev server |
| **Frontend** | Styling | Tailwind CSS | 3.4.17 | Utility-first responsive CSS styling |
| **Frontend** | Icons | Lucide React | 1.16.0 | Clean SVG icon library |
| **Frontend** | Data Visualization | Chart.js & react-chartjs-2 | 4.5.1 / 5.3.0 | Real-time analytics, SLA trends, and status charts |
| **Frontend** | HTTP Client | Axios | 1.13.2 | REST API communication with JWT interceptors |
| **Backend** | Runtime Environment | Node.js | v24.16.0 | Server-side JavaScript execution engine |
| **Backend** | HTTP Framework | Express | 5.1.0 | REST API routing, middleware, and request pipeline |
| **Backend** | Schema Validation | Zod | 4.6.5 | Strict runtime request body and query validation |
| **Backend** | Security & Sanitization | Helmet & Express Rate Limit | 8.3.0 / 8.7.1 | Security headers, NoSQL injection stripping, rate limiting |
| **Backend** | Password Security | Bcrypt.js | 3.0.2 | Salted one-way hashing for user authentication |
| **Backend** | File Uploads | Multer | 2.4.0 | Multipart/form-data upload handling (images/docs) |
| **Backend** | Excel Processing | xlsx (SheetJS) | 0.18.5 | High-throughput resident and block bulk onboarding |
| **Backend** | Job Scheduler | node-cron | 4.6.0 | 15-minute scheduled automated SLA breach monitoring |
| **Database** | Relational / Document | MongoDB Atlas / Mongoose | 8.19.3 | Cloud document store across 26 collections |
| **Database** | Knowledge Graph | Neo4j / Embedded Graph | 5.x / Custom | Cypher-driven property graph with fallback engine |
| **AI / LLM** | Foundation Model | Anthropic Claude 3.5 Sonnet | SDK 0.131.0 | Text generation, complex reasoning, and grounded QA |
| **AI / RAG** | Vector Indexing | Custom Hybrid Vector Store | Local 384-dim | Feature hashing embedding + cosine similarity |
| **AI / Vision** | Computer Vision | PyTorch MobileNetV2 | Python 3.10 | Multi-class residential defect classification |

---

## 3. System Architecture & End-to-End Data Flow

```mermaid
flowchart TD
    subgraph ClientLayer ["Client Layer (React 19 + Vite + Tailwind CSS)"]
        UI_Resident["Resident Portal"]
        UI_Admin["Main Admin & Sub-Admin Dashboard"]
        UI_Tech["Technician & Facility Mobile View"]
        UI_Security["Security Officer Desk"]
    end

    subgraph APILayer ["Backend API Gateway (Express 5 + Node.js 24)"]
        MW_Sec["Security Middleware (Helmet, CORS, RateLimiter, Sanitizer)"]
        MW_Auth["Authentication Guard (JWT Verify + RBAC)"]
        Router["Express API Routers (16 Core Route Modules)"]
    end

    subgraph ServiceLayer ["Business Logic & Workflow Engine"]
        TicketSvc["Ticket Lifecycle Service"]
        SLAMonitor["SLA Breach Monitor (Cron)"]
        VendorSvc["Vendor Ranking & Scoring Engine"]
        ExcelSvc["Bulk Onboarding Parser"]
    end

    subgraph AIEngine ["AI & Retrieval-Augmented Generation Subsystem"]
        RAG_Ingest["Knowledge Ingestion & Chunking (512 char)"]
        RAG_Embed["Local 384-dim Feature Hashing Embeddings"]
        RAG_Search["Hybrid Lexical + Vector Cosine Retriever"]
        Graph_Extract["Entity & Relationship Extractor"]
        Graph_Traverse["Multi-Hop BFS Traversal Engine (1-3 Hops)"]
        Claude_LLM["Claude 3.5 Sonnet & Deterministic Fallback Rules"]
    end

    subgraph StorageLayer ["Persistence Layer"]
        Mongo["MongoDB Atlas (26 Collections)"]
        Neo4jStore["Neo4j Property Graph / In-Memory Graph Engine"]
        Uploads["Local Uploads Directory (Disk Storage)"]
    end

    UI_Resident --> MW_Sec
    UI_Admin --> MW_Sec
    UI_Tech --> MW_Sec
    UI_Security --> MW_Sec

    MW_Sec --> MW_Auth
    MW_Auth --> Router
    Router --> ServiceLayer

    ServiceLayer --> Mongo
    ServiceLayer --> AIEngine
    AIEngine --> Neo4jStore
    AIEngine --> Claude_LLM
    Router --> Uploads
```

---

## 4. Implemented REST API Endpoints Inventory

The backend exposes **16 route suites** comprising **45 verified endpoints**:

### A. Authentication & User Management
- `POST /api/auth/login` – Salted bcrypt credential check, JWT signing, user profile return.
- `GET /api/users/profile` – Retrieve current authenticated user session.
- `GET /api/users` – Paginated list of system users (Admin only).
- `POST /api/users` – Create new staff or administrative user.
- `PUT /api/users/:id` – Modify user role, status, or community association.
- `DELETE /api/users/:id` – Soft-delete/deactivate user.

### B. Maintenance Tickets & Lifecycle
- `GET /api/tickets` – List tickets filtered by role, apartment, block, severity, status.
- `POST /api/tickets` – Submit ticket; automatically triggers AI triage and safety analysis.
- `GET /api/tickets/:id` – Detailed ticket record with timeline, bills, and work orders.
- `PUT /api/tickets/:id` – Update ticket fields, priority, or human-approval flag.
- `PUT /api/tickets/:id/assign` – Assign technician or external vendor with skill matching.
- `PUT /api/tickets/:id/status` – Transition status (`New` $\rightarrow$ `Assigned` $\rightarrow$ `In_Progress` $\rightarrow$ `Completed` $\rightarrow$ `Closed`).
- `POST /api/tickets/:id/timeline` – Append audit message to ticket resolution trail.

### C. Knowledge Base, RAG & GraphRAG
- `GET /api/knowledge` – List indexed SOPs, manuals, bylaws, and guides.
- `POST /api/knowledge` – Upload and index new knowledge document.
- `POST /api/knowledge/query` – Hybrid RAG query returning grounded answer with chunk citations.
- `POST /api/knowledge/graph/query` – Multi-hop graph query returning structured topology context.
- `GET /api/knowledge/graph/health` – Status of Neo4j client connection and node/edge count.
- `POST /api/knowledge/graph/bootstrap` – Synchronize MongoDB community entities into graph.

### D. Residential Estate Core Operations
- `GET /api/reference` – Public metadata for dropdowns (communities, blocks, skills).
- `GET /api/communities` & `POST /api/communities` – Multi-estate management.
- `GET /api/blocks` & `POST /api/blocks` – Block hierarchy.
- `GET /api/apartments` & `POST /api/apartments` – Apartment inventory and occupancy.
- `GET /api/residents` & `POST /api/residents` – Resident directory and emergency contacts.
- `GET /api/work-orders` & `POST /api/work-orders` – Work order issuance and sign-off.
- `GET /api/bills` & `POST /api/bills` – Society maintenance and ticket repair invoicing.
- `GET /api/visitors` & `POST /api/visitors` – Visitor registration, check-in, check-out.
- `GET /api/vehicles` & `POST /api/vehicles` – Vehicle registration and parking slot mapping.
- `GET /api/parking-slots` – Parking slot allocation.
- `GET /api/amenities` & `POST /api/amenities` – Community clubhouse and sport facilities.
- `GET /api/amenity-bookings` & `POST /api/amenity-bookings` – Slot reservation and deposits.
- `GET /api/notices` & `POST /api/notices` – Community bulletin board announcements.
- `GET /api/documents` & `POST /api/documents` – Facility document repository.
- `GET /api/inventory` & `POST /api/inventory` – Maintenance spare parts inventory.
- `GET /api/vendors` & `POST /api/vendors` – Contracted emergency vendors with rating/cost metrics.
- `GET /api/incidents` & `POST /api/incidents` – Collective block-level incident tracking.
- `POST /api/import/residents` – Bulk onboarding via Excel file upload.
- `GET /api/audit-logs` – Immutable system compliance and change trail.
- `GET /api/reports/summary` – Analytical KPI reporting.
- `POST /api/chatbot/message` – AI conversational assistant with intent detection.

---

## 5. Database Schema & Relational Integrity

The application utilizes **26 Mongoose Schemas** in MongoDB Atlas:
1. `User` – Credentials, roles, contact info, block/community references.
2. `Resident` – Tenant/owner details, family size, move-in date, emergency contacts.
3. `Community` – Estate master record, address, contact details.
4. `Block` – Physical towers/wings linked to Community (`communityId`).
5. `Apartment` – Unit numbers, floor, occupancy status, linked to Block.
6. `Technician` – In-house skilled staff (Plumber, Electrician, HVAC), rating, workload.
7. `Ticket` – Core maintenance complaint record, AI analysis, timeline, safety flags.
8. `WorkOrder` – Formal operational dispatch record with technician time/materials.
9. `Bill` – Financial charges, payment status, due dates, service/parts charges.
10. `Vendor` – Contracted external vendors, warranty periods, hourly rates, emergency status.
11. `KnowledgeDocument` – Master knowledge record (SOP, Policy, FAQ).
12. `KnowledgeChunk` – 512-character document segments with 384-dim embeddings.
13. `Incident` – Collective multi-unit incident grouping.
14. `AuditLog` – Immutable event log for security and compliance.
15. `Notice` – Community announcements.
16. `Visitor` – Visitor gate logs.
17. `Vehicle` – Resident vehicle tracking.
18. `ParkingSlot` – Physical bay assignments.
19. `Amenity` – Reservable clubhouse assets.
20. `AmenityBooking` – Reservation dates, slots, sanitization deposits.
21. `Document` – Uploaded legal/operational documents.
22. `InventoryItem` – Spare parts, minimum stock triggers, units.
23. `BulkImport` – Onboarding job audit history.
24. `AIConversation` – Chatbot thread persistence.
25. `Notification` – In-app user notifications.
26. `ReportSnapshot` – Precomputed executive reporting metrics.

---

## 6. RAG & GraphRAG Pipeline Architecture

### A. Document Chunking & Ingestion
- Unstructured text (SOPs, guides, manuals) is normalized and split into **512-character sliding chunks** with an overlap of 64 characters via `splitText()` in [`textExtractor.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/rag/textExtractor.js).
- Each chunk receives a deterministic unique identifier (`KCH000001` format) and is stored in `KnowledgeChunk`.

### B. Embedding Generation & Vector Store
- [`embeddingService.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/rag/embeddingService.js) generates **384-dimensional dense feature vectors** using character n-gram hashing normalized by Euclidean L2 norm. This enables 100% offline, zero-latency vector generation without requiring heavy external embedding API calls.
- [`vectorStore.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/rag/vectorStore.js) implements **Hybrid Retrieval**:
  $$\text{Score}(q, d) = \alpha \cdot \text{CosineSimilarity}(v_q, v_d) + (1 - \alpha) \cdot \text{LexicalOverlap}(q, d)$$
  with $\alpha = 0.65$.

### C. Knowledge Graph Construction & Multi-Hop Traversal
- [`entityExtractor.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/graph/entityExtractor.js) extracts 5 entity classes: `ASSET`, `LOCATION`, `ISSUE`, `ROLE`, `RULE`.
- Directed relations include: `LOCATED_IN`, `AFFECTS`, `REQUIRES_SKILL`, `GOVERNS`, `CONNECTED_TO`.
- [`graphTraversal.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/graph/graphTraversal.js) performs **Breadth-First Search (BFS)** traversal up to depth $k=3$ with visited node tracking to eliminate cycles.
- [`graphContextBuilder.js`](file:///d:/dineth lakshmi/Documents/projects_/safeHome_rag/backend/src/ai/rag/graphContextBuilder.js) synthesizes the traversed sub-graph into structured Markdown prompt context injected into Claude 3.5 Sonnet.

---

## 7. Implemented vs. Planned Feature Audit

| Subsystem | Feature | Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **Auth & Security** | JWT Authentication & Bcrypt | **Fully Implemented** | `POST /api/auth/login`, bcrypt 10 salt rounds |
| **Auth & Security** | RBAC Role Guard (6 Roles) | **Fully Implemented** | Verified in `permissionGuard.js` & 33 unit tests |
| **Auth & Security** | NoSQL Injection Sanitization | **Fully Implemented** | Strips `$` and `.` in `security.js` |
| **CRM Core** | Ticket Lifecycle Management | **Fully Implemented** | Full CRUD, timeline updates, work orders |
| **CRM Core** | Excel Bulk Resident Onboarding | **Fully Implemented** | `xlsx` parser with header validation |
| **CRM Core** | Automated 15-min SLA Monitor | **Fully Implemented** | `node-cron` background worker in `slaMonitorService.js` |
| **AI / RAG** | Vector Chunking & Hybrid Search | **Fully Implemented** | 512-char chunks, 384-dim hashing vectors |
| **AI / RAG** | RAGAS Evaluation Framework | **Fully Implemented** | Evaluates Faithfulness, Relevance, Precision, Recall |
| **AI / GraphRAG** | Neo4j Client & In-Memory Graph | **Fully Implemented** | Dual-mode Cypher & property graph engine |
| **AI / GraphRAG** | Automated Entity/Relation Extraction | **Fully Implemented** | Claude JSON + Deterministic regex rules |
| **AI / GraphRAG** | Multi-Hop Traversal (Depth 1-3) | **Fully Implemented** | BFS engine with cycle prevention |
| **AI / Vision** | MobileNetV2 Defect Classification | **Implemented (Standalone)** | `ml-vision/train_maintenance_vision.py` evaluated |
| **AI / Vision** | Real-time Frontend Camera Pipeline | **Partially Implemented** | Image upload exists; direct live webcam pipeline planned |
| **DevOps** | Docker / Kubernetes Orchestration | **Planned** | Dockerfile and compose specs not yet checked in |
| **External** | Live SMS / WhatsApp Gateway | **Planned** | Mocked in notification service; production webhook planned |
