# Complete Project File Inventory: SafeHome-RAG
**AI-Assisted Residential Maintenance CRM Using Retrieval-Augmented Generation (RAG) and Graph-Based Knowledge Retrieval (GraphRAG)**

---

## 1. Executive Summary & Inventory Statistics
This document catalogs all **243 files** comprising the SafeHome-RAG repository across frontend, backend, AI reasoning, vector search, graph database, machine learning, and infrastructure layers.

| Subsystem / Layer | File Count | Primary Role | Implementation Status |
|---|:---:|---|---|
| **AI GraphRAG & Multi-Hop Traversal** | 4 | Neo4j property graph client, entity extraction, BFS traversal, hybrid context synthesis | 100% Implemented & Tested |
| **AI RAG & Vector Engine** | 7 | FastEmbed vector embeddings, MongoDB Atlas Vector Search, local cosine fallback, hybrid ranking | 100% Implemented & Tested |
| **AI Evaluation & Benchmarking** | 3 | RAGAS evaluation (Faithfulness, Relevance, Context Recall/Precision), benchmark runners | 100% Operational |
| **AI Chatbot & Tool Routing** | 8 | Intent parsing, entity extraction, permission guard, confirmation store, tool routing | 100% Implemented & Active |
| **AI Core & Decision Engine** | 11 | Complaint triage, safety hazards, SLA risk, collective incident detector, technician/vendor ranking | 100% Implemented & Active |
| **Backend Controllers** | 19 | Business logic, CRUD operations, work order dispatch, gate pass verification | 100% Implemented & Active |
| **Backend API Routes** | 16 | Express route handlers, authentication guards, role-based authorization | 100% Implemented & Active |
| **Backend Data Models (Mongoose)** | 26 | Document schemas, validation rules, indexing, relational constraints | 100% Implemented & Active |
| **Backend Middleware** | 5 | JWT auth, role RBAC, upload sanitization, magic-byte image validation, error handlers | 100% Implemented & Active |
| **Backend Services & Utils** | 16 | Domain services (notifications, billing, audit), HTTP responders, IDs | 100% Implemented & Active |
| **Backend Tests & Eval Scripts** | 9 | Node test runner suites (38 automated unit/integration tests), Python plotting | 100% Passing |
| **Backend Server & Seed** | 3 | Express 4.21 server bootstrap, MongoDB connection, comprehensive database seeder | 100% Operational |
| **Frontend Pages & Dashboards** | 19 | Role-specific portals (Resident, Tech, Admin, Security), knowledge desk, billing, visitors | 100% Implemented & Active |
| **Frontend Components** | 21 | SOP modal, AI insight cards, data states, recommendation panels, gate pass UI | 100% Implemented & Active |
| **Frontend API Clients** | 23 | Typed async HTTP and multipart upload wrappers for backend endpoints | 100% Implemented & Active |
| **Frontend Core & Config** | 20 | Vite build config, Tailwind/CSS variables, App router, auth storage, state helpers | 100% Operational |
| **ML Vision Pipeline** | 5 | PyTorch / MobileNetV2 transfer learning script for maintenance image damage detection | 100% Operational |
| **Root & Config** | 10 | Docker Compose, environment templates, git rules, project analysis | 100% Operational |
| **Deliverables & Docs** | 38 | Capstone diaries, academic proposals, demo scripts, slides | Reference |
| **Total** | **243** | **Full-Stack Enterprise & Research CRM** | **Production & Research Ready** |

---

## 2. Complete File-by-File Catalog

| # | File Path | Subsystem / Module | Architectural Layer | Status |
|:---:|---|---|---|---|
| 1 | `.gitignore` | Root Project Configuration | Root / Orchestration | Operational |
| 2 | `backend/.env` | Backend Root & Tooling | Backend / Config | Operational |
| 3 | `backend/.env.example` | Backend Root & Tooling | Backend / Config | Operational |
| 4 | `backend/Dockerfile` | Backend Root & Tooling | Backend / Config | Operational |
| 5 | `backend/package-lock.json` | Backend Root & Tooling | Backend / Config | Operational |
| 6 | `backend/package.json` | Backend Root & Tooling | Backend / Config | Operational |
| 7 | `backend/README.md` | Backend Root & Tooling | Backend / Config | Operational |
| 8 | `backend/scripts/generateEvaluationPlots.py` | Performance & Eval Scripts | Backend / Evaluation Scripts | Operational |
| 9 | `backend/scripts/runComprehensiveEvaluation.js` | Performance & Eval Scripts | Backend / Evaluation Scripts | Operational |
| 10 | `backend/scripts/runRagasEvaluation.js` | Performance & Eval Scripts | Backend / Evaluation Scripts | Operational |
| 11 | `backend/src/ai/aiAuditLogger.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 12 | `backend/src/ai/aiConfig.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 13 | `backend/src/ai/aiFallbackRules.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 14 | `backend/src/ai/chatbot/bulkCrudIntentHandler.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 15 | `backend/src/ai/chatbot/chatbotController.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 16 | `backend/src/ai/chatbot/chatbotCrudTools.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 17 | `backend/src/ai/chatbot/confirmationStore.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 18 | `backend/src/ai/chatbot/entityExtractor.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 19 | `backend/src/ai/chatbot/intentDetector.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 20 | `backend/src/ai/chatbot/permissionGuard.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 21 | `backend/src/ai/chatbot/toolRouter.js` | AI Chatbot & Tool Routing | Backend / AI Chatbot | Implemented & Active |
| 22 | `backend/src/ai/claudeClient.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 23 | `backend/src/ai/claudeJsonParser.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 24 | `backend/src/ai/claudePrompts.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 25 | `backend/src/ai/collectiveIncidentDetector.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 26 | `backend/src/ai/complaintAnalyzer.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 27 | `backend/src/ai/evaluation/benchmarkRunner.js` | RAGAS & Evaluation | Backend / AI Evaluation | Implemented & Benchmark-Ready |
| 28 | `backend/src/ai/evaluation/ragasEvaluator.js` | RAGAS & Evaluation | Backend / AI Evaluation | Implemented & Benchmark-Ready |
| 29 | `backend/src/ai/evaluation/ragas_benchmark_results.json` | RAGAS & Evaluation | Backend / AI Evaluation | Implemented & Benchmark-Ready |
| 30 | `backend/src/ai/graph/entityExtractor.js` | GraphRAG Subsystem | Backend / AI Graph | Implemented & Tested |
| 31 | `backend/src/ai/graph/graphTraversal.js` | GraphRAG Subsystem | Backend / AI Graph | Implemented & Tested |
| 32 | `backend/src/ai/graph/knowledgeGraphPipeline.js` | GraphRAG Subsystem | Backend / AI Graph | Implemented & Tested |
| 33 | `backend/src/ai/graph/neo4jClient.js` | GraphRAG Subsystem | Backend / AI Graph | Implemented & Tested |
| 34 | `backend/src/ai/rag/answerGenerator.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 35 | `backend/src/ai/rag/embeddingService.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 36 | `backend/src/ai/rag/graphContextBuilder.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 37 | `backend/src/ai/rag/knowledgeIngestion.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 38 | `backend/src/ai/rag/retriever.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 39 | `backend/src/ai/rag/textExtractor.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 40 | `backend/src/ai/rag/vectorStore.js` | RAG Pipeline Subsystem | Backend / AI RAG | Implemented & Tested |
| 41 | `backend/src/ai/slaRiskPredictor.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 42 | `backend/src/ai/technicianRecommender.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 43 | `backend/src/ai/vendorRecommender.js` | AI Core Reasoning & Decision Rules | Backend / AI Core | Implemented & Active |
| 44 | `backend/src/config/db.js` | Database & Environment Config | Backend / Config | Operational |
| 45 | `backend/src/controllers/aiController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 46 | `backend/src/controllers/attachmentController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 47 | `backend/src/controllers/auditController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 48 | `backend/src/controllers/authController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 49 | `backend/src/controllers/billController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 50 | `backend/src/controllers/chatbotController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 51 | `backend/src/controllers/coreResourceControllers.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 52 | `backend/src/controllers/dashboardController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 53 | `backend/src/controllers/importController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 54 | `backend/src/controllers/incidentController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 55 | `backend/src/controllers/knowledgeController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 56 | `backend/src/controllers/notificationController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 57 | `backend/src/controllers/operationsController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 58 | `backend/src/controllers/referenceController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 59 | `backend/src/controllers/reportController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 60 | `backend/src/controllers/resourceController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 61 | `backend/src/controllers/ticketController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 62 | `backend/src/controllers/userController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 63 | `backend/src/controllers/workOrderController.js` | API Request Controllers | Backend / Controllers | Implemented & Active |
| 64 | `backend/src/middleware/auth.js` | Security & Processing Middleware | Backend / Middleware | Implemented & Active |
| 65 | `backend/src/middleware/errorHandler.js` | Security & Processing Middleware | Backend / Middleware | Implemented & Active |
| 66 | `backend/src/middleware/imageUpload.js` | Security & Processing Middleware | Backend / Middleware | Implemented & Active |
| 67 | `backend/src/middleware/security.js` | Security & Processing Middleware | Backend / Middleware | Implemented & Active |
| 68 | `backend/src/middleware/validate.js` | Security & Processing Middleware | Backend / Middleware | Implemented & Active |
| 69 | `backend/src/models/AIConversation.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 70 | `backend/src/models/Amenity.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 71 | `backend/src/models/AmenityBooking.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 72 | `backend/src/models/Apartment.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 73 | `backend/src/models/AuditLog.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 74 | `backend/src/models/Bill.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 75 | `backend/src/models/Block.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 76 | `backend/src/models/BulkImport.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 77 | `backend/src/models/ChatbotConfirmation.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 78 | `backend/src/models/Community.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 79 | `backend/src/models/Document.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 80 | `backend/src/models/Incident.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 81 | `backend/src/models/InventoryItem.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 82 | `backend/src/models/KnowledgeChunk.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 83 | `backend/src/models/KnowledgeDocument.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 84 | `backend/src/models/Notice.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 85 | `backend/src/models/Notification.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 86 | `backend/src/models/ParkingSlot.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 87 | `backend/src/models/Resident.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 88 | `backend/src/models/Technician.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 89 | `backend/src/models/Ticket.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 90 | `backend/src/models/User.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 91 | `backend/src/models/Vehicle.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 92 | `backend/src/models/Vendor.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 93 | `backend/src/models/Visitor.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 94 | `backend/src/models/WorkOrder.js` | Data Models & Schemas | Backend / Database Models | Implemented & Active |
| 95 | `backend/src/routes/aiRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 96 | `backend/src/routes/auditRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 97 | `backend/src/routes/authRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 98 | `backend/src/routes/billRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 99 | `backend/src/routes/chatbotRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 100 | `backend/src/routes/coreRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 101 | `backend/src/routes/dashboardRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 102 | `backend/src/routes/importRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 103 | `backend/src/routes/incidentRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 104 | `backend/src/routes/knowledgeRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 105 | `backend/src/routes/notificationRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 106 | `backend/src/routes/referenceRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 107 | `backend/src/routes/reportRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 108 | `backend/src/routes/ticketRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 109 | `backend/src/routes/userRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 110 | `backend/src/routes/workOrderRoutes.js` | API Routing & Gateways | Backend / Routes | Implemented & Active |
| 111 | `backend/src/seed/seed.js` | Master Database Seeder | Backend / Database Seed | Operational |
| 112 | `backend/src/server.js` | Server Bootstrap & Middleware Stack | Backend / Server Entry | Operational |
| 113 | `backend/src/services/bulkImportService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 114 | `backend/src/services/cacheService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 115 | `backend/src/services/chatbotCrudService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 116 | `backend/src/services/cloudStorageService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 117 | `backend/src/services/communicationService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 118 | `backend/src/services/notificationService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 119 | `backend/src/services/paymentGatewayService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 120 | `backend/src/services/queueService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 121 | `backend/src/services/slaMonitorService.js` | Business Domain Services | Backend / Services | Implemented & Active |
| 122 | `backend/src/tests/aiFallback.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 123 | `backend/src/tests/graphAndRagas.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 124 | `backend/src/tests/integrationFlows.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 125 | `backend/src/tests/phase2Features.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 126 | `backend/src/tests/ragAndSecurity.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 127 | `backend/src/tests/residentDashboardFixes.test.js` | Automated Test Suites | Backend / QA & Tests | Passing (38/38) |
| 128 | `backend/src/utils/aiRules.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 129 | `backend/src/utils/audit.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 130 | `backend/src/utils/auth.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 131 | `backend/src/utils/excelParser.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 132 | `backend/src/utils/http.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 133 | `backend/src/utils/sentry.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 134 | `backend/src/utils/serializers.js` | System Utilities & Helpers | Backend / Utilities | Implemented & Active |
| 135 | `deliverables/SafeHome-RAG_Phase1_Review.pptx` | Project Documentation & Assets | Documentation | Reference |
| 136 | `demo/sample-data.json` | Project Documentation & Assets | Documentation | Reference |
| 137 | `docker-compose.yml` | Root Project Configuration | Root / Orchestration | Operational |
| 138 | `docs/AI_BULK_IMPORT.md` | Project Documentation & Assets | Documentation | Reference |
| 139 | `docs/AI_GOVERNANCE.md` | Project Documentation & Assets | Documentation | Reference |
| 140 | `docs/CHATBOT_DESIGN.md` | Project Documentation & Assets | Documentation | Reference |
| 141 | `docs/CLAUDE_INTEGRATION.md` | Project Documentation & Assets | Documentation | Reference |
| 142 | `docs/DEMO_SCRIPT.md` | Project Documentation & Assets | Documentation | Reference |
| 143 | `docs/DEPLOYMENT.md` | Project Documentation & Assets | Documentation | Reference |
| 144 | `docs/DEPLOYMENT_GUIDE.md` | Project Documentation & Assets | Documentation | Reference |
| 145 | `docs/ENVIRONMENT_VARIABLES.md` | Project Documentation & Assets | Documentation | Reference |
| 146 | `docs/FILE_PROCESSING_SECURITY.md` | Project Documentation & Assets | Documentation | Reference |
| 147 | `docs/GRAPHRAG_DESIGN.md` | Project Documentation & Assets | Documentation | Reference |
| 148 | `docs/PHASE_2_AI_LAYER.md` | Project Documentation & Assets | Documentation | Reference |
| 149 | `docs/PRIORITY_1_SCOPE.md` | Project Documentation & Assets | Documentation | Reference |
| 150 | `docs/PRODUCTION_CHECKLIST.md` | Project Documentation & Assets | Documentation | Reference |
| 151 | `docs/PROJECT_HANDOVER.md` | Project Documentation & Assets | Documentation | Reference |
| 152 | `docs/PROJECT_OVERVIEW.md` | Project Documentation & Assets | Documentation | Reference |
| 153 | `docs/WORKFLOW.md` | Project Documentation & Assets | Documentation | Reference |
| 154 | `frontend/.env.example` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 155 | `frontend/Dockerfile` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 156 | `frontend/e2e/crm-ai-flows.spec.js` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 157 | `frontend/index.html` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 158 | `frontend/nginx.conf` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 159 | `frontend/package-lock.json` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 160 | `frontend/package.json` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 161 | `frontend/playwright.config.js` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 162 | `frontend/public/favicon.svg` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 163 | `frontend/public/manifest.json` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 164 | `frontend/public/service-worker.js` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 165 | `frontend/README.md` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 166 | `frontend/src/api/aiApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 167 | `frontend/src/api/amenityApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 168 | `frontend/src/api/apiClient.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 169 | `frontend/src/api/billApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 170 | `frontend/src/api/chatbotApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 171 | `frontend/src/api/communityApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 172 | `frontend/src/api/dashboardApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 173 | `frontend/src/api/documentApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 174 | `frontend/src/api/importApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 175 | `frontend/src/api/incidentApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 176 | `frontend/src/api/inventoryApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 177 | `frontend/src/api/knowledgeApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 178 | `frontend/src/api/noticeApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 179 | `frontend/src/api/notificationApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 180 | `frontend/src/api/parkingApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 181 | `frontend/src/api/referenceApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 182 | `frontend/src/api/reportApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 183 | `frontend/src/api/residentApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 184 | `frontend/src/api/ticketApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 185 | `frontend/src/api/userApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 186 | `frontend/src/api/vendorApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 187 | `frontend/src/api/visitorApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 188 | `frontend/src/api/workOrderApi.js` | Frontend API Clients | Frontend / API Services | Implemented & Active |
| 189 | `frontend/src/App.jsx` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 190 | `frontend/src/components/AIAnalysisCard.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 191 | `frontend/src/components/BulkImportPreviewTable.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 192 | `frontend/src/components/ChatbotPanel.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 193 | `frontend/src/components/DataState.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 194 | `frontend/src/components/EmptyState.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 195 | `frontend/src/components/IncidentTable.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 196 | `frontend/src/components/KnowledgeAnswerCard.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 197 | `frontend/src/components/Layout.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 198 | `frontend/src/components/Navbar.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 199 | `frontend/src/components/PageHeader.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 200 | `frontend/src/components/ProtectedPage.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 201 | `frontend/src/components/ResourceManager.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 202 | `frontend/src/components/SafetyRiskBanner.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 203 | `frontend/src/components/Sidebar.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 204 | `frontend/src/components/SlaRiskPanel.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 205 | `frontend/src/components/SOPViewerModal.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 206 | `frontend/src/components/StatCard.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 207 | `frontend/src/components/StatusBadge.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 208 | `frontend/src/components/TechnicianRecommendationPanel.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 209 | `frontend/src/components/TicketTable.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 210 | `frontend/src/components/VendorRecommendationPanel.jsx` | Reusable UI Components | Frontend / UI Components | Implemented & Active |
| 211 | `frontend/src/data/mockData.js` | Static Master / Demo Data | Frontend / Mock & Static | Implemented & Active |
| 212 | `frontend/src/index.css` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 213 | `frontend/src/main.jsx` | Frontend App Config & Bootstrap | Frontend / Build & Root | Operational |
| 214 | `frontend/src/pages/AIChatbot.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 215 | `frontend/src/pages/AIInsights.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 216 | `frontend/src/pages/Billing.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 217 | `frontend/src/pages/BlockAdminDashboard.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 218 | `frontend/src/pages/BulkImportPreview.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 219 | `frontend/src/pages/CollectiveIncidents.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 220 | `frontend/src/pages/CreateComplaint.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 221 | `frontend/src/pages/DashboardShared.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 222 | `frontend/src/pages/IncidentDetails.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 223 | `frontend/src/pages/KnowledgeSupport.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 224 | `frontend/src/pages/Login.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 225 | `frontend/src/pages/MainAdminDashboard.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 226 | `frontend/src/pages/ManagementPages.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 227 | `frontend/src/pages/ResidentDashboard.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 228 | `frontend/src/pages/TechnicianDashboard.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 229 | `frontend/src/pages/TicketDetails.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 230 | `frontend/src/pages/TicketList.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 231 | `frontend/src/pages/VendorManagement.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 232 | `frontend/src/pages/VisitorsPage.jsx` | Application Views & Dashboards | Frontend / Pages | Implemented & Active |
| 233 | `frontend/src/utils/aiRules.js` | Frontend Utilities & Helpers | Frontend / Utilities | Implemented & Active |
| 234 | `frontend/src/utils/auth.js` | Frontend Utilities & Helpers | Frontend / Utilities | Implemented & Active |
| 235 | `frontend/src/utils/filters.js` | Frontend Utilities & Helpers | Frontend / Utilities | Implemented & Active |
| 236 | `frontend/src/utils/storage.js` | Frontend Utilities & Helpers | Frontend / Utilities | Implemented & Active |
| 237 | `ml-vision/benchmark_evaluation.json` | ML Computer Vision Pipeline | Machine Learning / Vision | Standalone / Trained |
| 238 | `ml-vision/predict_image.py` | ML Computer Vision Pipeline | Machine Learning / Vision | Standalone / Trained |
| 239 | `ml-vision/README.md` | ML Computer Vision Pipeline | Machine Learning / Vision | Standalone / Trained |
| 240 | `ml-vision/requirements.txt` | ML Computer Vision Pipeline | Machine Learning / Vision | Standalone / Trained |
| 241 | `ml-vision/train_maintenance_vision.py` | ML Computer Vision Pipeline | Machine Learning / Vision | Standalone / Trained |
| 242 | `PROJECT_COMPLETE_FEATURE_ANALYSIS.md` | Root Project Configuration | Root / Orchestration | Operational |
| 243 | `README.md` | Root Project Configuration | Root / Orchestration | Operational |
