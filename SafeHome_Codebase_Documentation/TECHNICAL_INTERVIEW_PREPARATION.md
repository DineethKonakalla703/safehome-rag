# SafeHome-RAG: Technical Interview Preparation & Defense Master
**Comprehensive Questions, Architectural Justifications, and Implementation-Grounded Answers**

---

## 1. The 2-Minute Project Elevator Pitch

> *"SafeHome-RAG is an AI-assisted residential facility management CRM designed to solve the critical challenges of traditional property management: slow response times, lack of verified repair accountability, and static, hard-to-navigate emergency guidelines.*
>
> *I engineered a dual AI core: first, a **Conventional RAG pipeline** using FastEmbed dense vector embeddings and MongoDB Atlas Vector Search with a 45/55 hybrid keyword-vector ranking algorithm. Second, a **GraphRAG engine** built on Neo4j and a custom in-memory property graph with multi-hop BFS traversal. This enables the system to answer complex multi-hop questions like connecting physical infrastructure (e.g. water booster pumps) to impacted apartments and governing safety SOPs.*
>
> *On the operational side, I implemented strict security and compliance controls: role-based access control across 6 user roles, human-in-the-loop confirmation for chatbot operations, and mandatory field-verification authentication where technicians cannot mark work completed without uploading a magic-byte verified photo proof and descriptive resolution notes.*
>
> *The entire system is backed by 38 automated test cases, real-time RAGAS evaluations (measuring Faithfulness, Answer Relevance, and Context Recall), and runs on a modern React 19 and Express 4.21 stack."*

---

## 2. Core Technical Interview Questions & High-Impact Answers

### Architecture & System Design

#### Q1: What is the fundamental architectural difference between your Conventional RAG and your GraphRAG implementations?
**Answer:**
Conventional RAG is *document-centric*: it splits static text documents into linear chunks, generates dense vector embeddings, and performs cosine similarity or hybrid search to retrieve isolated text passages. While effective for direct factual queries (*"What are the clubhouse timings?"*), it fails on structural, relational, or multi-hop dependencies.

GraphRAG is *entity- and relationship-centric*: it extracts domain entities (`ASSET`, `LOCATION`, `ISSUE`, `ROLE`, `RULE`) and directed semantic edges (`LOCATED_IN`, `AFFECTS`, `REQUIRES_SKILL`, `GOVERNS`, `CONNECTED_TO`). When a user asks: *"If water leaks near the switchboard in Block A, who should fix it and what SOP applies?"*, GraphRAG performs a multi-hop BFS traversal starting from the seed entities, traversing through the physical estate topology and linking the asset to the certified technician and the governing emergency SOP. The synthesized graph path is fed directly into Claude's context window alongside retrieved document chunks.

#### Q2: How does your system handle external service failures or offline environments?
**Answer:**
SafeHome-RAG is designed with multi-tiered graceful degradation:
1. **Neo4j Graph Database:** If the remote Neo4j instance is unreachable, [neo4jClient.js](file:///backend/src/ai/graph/neo4jClient.js) automatically falls back to an embedded `InMemoryGraph` adjacency list engine that executes BFS traversals locally with zero downtime.
2. **LLM & Embeddings:** If the Anthropic Claude API is unconfigured or rate-limited, deterministic rule engines in [aiFallbackRules.js](file:///backend/src/ai/aiFallbackRules.js) handle complaint classification, hazard scanning, and entity extraction. The embedding pipeline generates 384-dimensional feature vectors locally so vector search never fails.
3. **Database & Search:** If MongoDB Atlas `$vectorSearch` is unavailable, [vectorStore.js](file:///backend/src/ai/rag/vectorStore.js) falls back to local in-memory cosine similarity calculation.

#### Q3: How do you prevent AI hallucinations in safety-critical residential maintenance situations?
**Answer:**
We employ three strict layers of defense:
1. **Strict Context Grounding:** The prompt in [answerGenerator.js](file:///backend/src/ai/rag/answerGenerator.js) explicitly constrains Claude to *only* state facts contained in the provided `knowledgeChunks` and `authorizedCrmContext`. If information is missing, it is instructed to return: *"The knowledge base does not contain enough information to answer this question."*
2. **Explicit Source Citations:** Every returned statement is tagged with a deterministic source citation token (e.g. `[DOC-C0]`) mapped to the exact document and chunk ID.
3. **Automated RAGAS Faithfulness Verification:** Using our RAGAS evaluator in [ragasEvaluator.js](file:///backend/src/ai/evaluation/ragasEvaluator.js), we calculate the factual entailment ratio between answer sentences and context chunks, flagging any output with Faithfulness $< 0.85$.

#### Q4: How is Multi-Tenancy and Authorization enforced in the backend?
**Answer:**
Security is enforced at two distinct stages:
1. **Endpoint-Level RBAC:** The `authorize(...roles)` middleware in [auth.js](file:///backend/src/middleware/auth.js) validates that the user's decoded JWT role belongs to the permitted set for that endpoint.
2. **Data-Level Scoped Filtering:** In [auth.js](file:///backend/src/middleware/auth.js), `scopedFilter(user)` injects tenant boundaries into Mongoose queries:
   - `RESIDENT` queries are automatically scoped by `{ residentId: user.userId, apartmentId: user.apartmentId }`.
   - `BLOCK_SUB_ADMIN` queries are scoped by `{ blockId: user.blockId }`.
   - `TECHNICIAN` queries are scoped by `{ assignedTechnicianId: user.userId }`.
   - `MAIN_ADMIN` queries have community-wide visibility.
This prevents Horizontal Privilege Escalation (BOLA) even if an attacker manipulates URL parameters.

#### Q5: Explain the technical implementation of the Work Order Completion Verification.
**Answer:**
To eliminate "phantom resolutions" where technicians mark jobs complete without doing the work, we enforce verification at both frontend and backend layers:
- **Frontend ([TechnicianDashboard.jsx](file:///frontend/src/pages/TechnicianDashboard.jsx)):** The *"Complete & Submit Proof"* button is locked and disabled via React state unless two conditions are met: (1) a photo file is selected and staged, and (2) resolution notes contain $ge 10$ characters. A dynamic checklist provides visual feedback.
- **Backend ([workOrderController.js](file:///backend/src/controllers/workOrderController.js)):** When `PATCH /api/work-orders/:id/status` or `POST /api/work-orders/:id/completion-image` receives `status: 'Completed'`, it inspects the file's first 16 bytes using [imageUpload.js](file:///backend/src/middleware/imageUpload.js) to verify magic numbers (`0xFFD8FF` for JPEG, `0x89504E47` for PNG, `RIFF....WEBP`). If either the photo proof is missing or notes are $< 10$ characters, the transaction is aborted with HTTP 400.
