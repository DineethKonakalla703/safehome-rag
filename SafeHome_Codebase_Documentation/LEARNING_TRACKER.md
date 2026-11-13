# SafeHome-RAG: Codebase Learning & Interview Mastery Tracker
**Structured Study Plan, File Verification Checklist, and Technical Interview Milestones**

---

## 1. Study Roadmap & Milestones

Use this tracker to track your understanding of each layer of the SafeHome-RAG architecture before your technical interviews and research paper presentations.

```
[1. AI & GraphRAG Core] ──> [2. RAG & Vector Engine] ──> [3. Chatbot & Tool Routing] ──> [4. Backend API & Auth]
         │                                                                                      │
         ▼                                                                                      ▼
[5. Mongoose Data Models] ──> [6. Field Ops & Work Orders] ──> [7. Visitor Security] ──> [8. Frontend UI / React]
```

---

## 2. Module Checklist & Confidence Scorecard

### Module 1: AI Reasoning & GraphRAG Subsystem
- [ ] **neo4jClient.js**: Understand dual-mode architecture (HTTP Cypher transaction ping + in-memory adjacency list fallback).
- [ ] **entityExtractor.js (Graph)**: Understand 5 entity types (Asset, Location, Issue, Role, Rule) and 5 directed relations.
- [ ] **graphTraversal.js**: Understand BFS multi-hop algorithm, cycle prevention (`visitedNodes`), and path string synthesis.
- [ ] **knowledgeGraphPipeline.js**: Understand `ingestTextIntoGraph`, `queryGraphForContext`, and `bootstrapFromCrm`.
- [ ] **ragasEvaluator.js**: Understand 4 RAGAS metrics: Faithfulness, Answer Relevance, Context Precision, Context Recall.

### Module 2: Conventional RAG & Vector Search Subsystem
- [ ] **vectorStore.js**: Understand Cosine Similarity calculation and Hybrid Search weighting (45% keyword, 55% vector).
- [ ] **embeddingService.js**: Understand embedding generation and local 384-dimensional fallback vectors.
- [ ] **knowledgeIngestion.js**: Understand sliding window chunking, `KnowledgeChunk` insertion, and graph ingest trigger.
- [ ] **retriever.js**: Understand document metadata joining with chunk scoring.
- [ ] **answerGenerator.js**: Understand prompt payload formatting, citation injection (`[DOC-C0]`), and safety alert scanning.
- [ ] **graphContextBuilder.js**: Understand tenant-scoped CRM context aggregation linked with graph topology.

### Module 3: AI Natural Language Chatbot & Tool Router
- [ ] **chatbotController.js**: Understand human-in-the-loop state machine for sensitive actions.
- [ ] **confirmationStore.js**: Understand staged intent tokens and confirmation expiry.
- [ ] **permissionGuard.js**: Understand role-based chatbot execution matrix (`canUseIntent` & `sensitiveIntent`).
- [ ] **toolRouter.js**: Understand dynamic dispatching across Tickets, Bills, Work Orders, and Graph context.
- [ ] **chatbotCrudTools.js**: Understand atomic database write handlers for chatbot-driven actions.

### Module 4: Backend Security, RBAC & Core Infrastructure
- [ ] **auth.js (Middleware)**: Understand JWT extraction, token verification, and `scopedFilter` multi-tenancy enforcement.
- [ ] **server.js**: Understand middleware pipeline (Helmet, CORS, Morgan, BodyParser, Route Mounting, Error Handler).
- [ ] **imageUpload.js**: Understand Multer storage and magic-byte signature validation (JPEG, PNG, WebP).
- [ ] **sanitize.js**: Understand recursive NoSQL injection stripping ($ and . characters).
- [ ] **errorHandler.js**: Understand centralized `AppError` normalization and HTTP response shaping.

### Module 5: Field Operations & Technician Workflow
- [ ] **workOrderController.js**: Understand work order creation, assignment, and mandatory completion proof rules.
- [ ] **TechnicianDashboard.jsx**: Understand locked completion button, dynamic checklist, and photo evidence upload.
- [ ] **WorkOrder.js**: Understand WorkOrder schema, completion evidence metadata, and lifecycle states.

### Module 6: Visitor Management & Security Guard Desk
- [ ] **operationsController.js**: Understand `createVisitorPass`, `verifyPassCode`, and `recordVisitorExit`.
- [ ] **coreRoutes.js**: Understand route order precedence (why `/verify-pass` must precede `/:id`).
- [ ] **Visitor.js**: Understand Indian 10-digit mobile number validation regex and gate pass code generator.
- [ ] **VisitorsPage.jsx & SecurityDashboard.jsx**: Understand live gate pass verification and entry/exit actions.

### Module 7: Master Data, Billing & Incident Clustering
- [ ] **collectiveIncidentDetector.js**: Understand temporal-spatial clustering (3+ complaints within 72h across shared floors).
- [ ] **slaRiskPredictor.js**: Understand multi-factor risk weighting (severity, technician availability, remaining SLA hours).
- [ ] **technicianRecommender.js**: Understand skill-matching algorithm (skills, workload penalty, rating bonus).
- [ ] **billController.js**: Understand utility billing, breakdown calculation, and payment status updates.

### Module 8: Frontend Architecture & Client State
- [ ] **App.jsx**: Understand React Router 7 setup, ProtectedRoute guards, and navigation hierarchy.
- [ ] **apiClient.js**: Understand centralized Fetch wrapper with automatic JWT injection and 401 redirection.
- [ ] **KnowledgeSupport.jsx & SOPViewerModal.jsx**: Understand interactive SOP drawer, SLA pill, and grounded citation reader.
- [ ] **ResidentDashboard.jsx**: Understand unified resident portal (complaints, gate passes, bills, safety SOP cards).

---

## 3. Interview Readiness Evaluation Matrix

| Topic Area | Theory Mastered | Code Inspected | Able to Explain Architecture | Ready for Interview Questions |
|---|:---:|:---:|:---:|:---:|
| 1. High-Level Architecture & Tech Stack | [ ] | [ ] | [ ] | [ ] |
| 2. GraphRAG vs Traditional RAG | [ ] | [ ] | [ ] | [ ] |
| 3. Multi-Hop BFS Graph Traversal | [ ] | [ ] | [ ] | [ ] |
| 4. Hybrid Search (Keyword + Vector) | [ ] | [ ] | [ ] | [ ] |
| 5. Human-in-the-Loop Chatbot Confirmation | [ ] | [ ] | [ ] | [ ] |
| 6. RBAC & Scoped Data Filtering | [ ] | [ ] | [ ] | [ ] |
| 7. Field Proof Work Order Completion | [ ] | [ ] | [ ] | [ ] |
| 8. Collective Incident Detection Engine | [ ] | [ ] | [ ] | [ ] |
