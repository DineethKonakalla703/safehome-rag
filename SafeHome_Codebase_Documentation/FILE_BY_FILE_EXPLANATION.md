# SafeHome-RAG: File-by-File Technical Encyclopedia
**Comprehensive Pedagogical Breakdown of Codebase Files Across AI, Backend, and Frontend**

---

# SECTION 1: AI GRAPHRAG & KNOWLEDGE GRAPH ENGINE

---

## 1. `neo4jClient.js`
- **File Path:** `backend/src/ai/graph/neo4jClient.js`
- **Layer:** Backend / AI Graph Engine
- **Purpose:** Manages the connection to the Neo4j graph database. To guarantee zero-downtime during offline testing or local development, it implements a dual-mode engine: an embedded in-memory property graph (`InMemoryGraph`) paired with a live Cypher HTTP transaction driver.
- **Key Contents:**
  - `InMemoryGraph`: Class implementing an in-memory property graph with adjacency indices (`nodes`, `edges`, `labelIndex`, `edgeTypeIndex`, `outgoing`, `incoming`).
  - `createNode(label, properties)` & `mergeNode(label, keyProperty, properties)`: Idempotent node creation.
  - `createRelationship(fromId, toId, type, properties)` & `mergeRelationship(...)`: Directed edge creation.
  - `getNeighbors(nodeId, direction, edgeType)`: Adjacency traversal returning incoming/outgoing edges.
  - `Neo4jClient`: Unified client routing to remote Neo4j Cypher endpoint or falling back to `InMemoryGraph`.
  - `checkConnection()`: Healthcheck verifying Cypher HTTP ping within 1500ms timeout.
- **Features Implemented:** Dual-mode graph persistence, Cypher transaction execution, automatic fault-tolerant fallback.
- **Technologies Used:** Node.js HTTP/HTTPS, Native `Map` & `Set` data structures, Neo4j Cypher API.
- **Execution Flow:**
  1. `neo4jClient` initializes on server boot and tests remote Cypher connectivity.
  2. If Neo4j is online, operations run Cypher `MERGE` queries.
  3. If offline, operations manipulate the indexed `InMemoryGraph` instance in constant time $O(1)$.
- **Connections:** Used by `knowledgeGraphPipeline.js`, `graphTraversal.js`, and `aiRoutes.js`.
- **Interview Pitch:** *"This file is our resilient graph client. It abstracts Neo4j behind a unified interface with an in-memory property graph fallback, ensuring graph queries always succeed even without a running Neo4j daemon."*
- **Interview Questions:**
  1. *Why did you implement an in-memory graph fallback?* $ightarrow$ To decouple development, automated testing, and CI/CD pipelines from an external Neo4j database service while maintaining identical graph query semantics.
  2. *How do you prevent duplicate nodes in `mergeNode`?* $ightarrow$ By indexing nodes by label and matching on a unique property key before creating a new node ID.
  3. *What is the complexity of neighbor lookups in your in-memory graph?* $ightarrow$ $O(K)$ where $K$ is the degree of the node, using indexed `Map<NodeId, Set<EdgeId>>` adjacency lists.

---

## 2. `entityExtractor.js` (Graph)
- **File Path:** `backend/src/ai/graph/entityExtractor.js`
- **Layer:** Backend / AI Graph Engine
- **Purpose:** Extracts domain-specific entities and semantic relationships from unstructured text (SOPs, complaints, technician reports).
- **Key Contents:**
  - `EXTRACTION_SYSTEM_PROMPT`: System prompt instructing Claude to extract 5 entity types (`ASSET`, `LOCATION`, `ISSUE`, `ROLE`, `RULE`) and 5 directed relations (`LOCATED_IN`, `AFFECTS`, `REQUIRES_SKILL`, `GOVERNS`, `CONNECTED_TO`).
  - `ASSET_PATTERNS`, `LOCATION_PATTERNS`, `ISSUE_PATTERNS`, `ROLE_PATTERNS`, `RULE_PATTERNS`: Deterministic NLP regular expressions.
  - `extractEntitiesAndRelationsRuleBased(text)`: Fast heuristic extractor.
  - `extractEntitiesAndRelationships(text)`: High-level extractor using Claude with fallback to deterministic NLP.
- **Features Implemented:** Named Entity Recognition (NER), Relation Extraction (RE), ontology normalization.
- **Technologies Used:** Regex pattern matching, Claude 3.5 Sonnet JSON mode.
- **Execution Flow:** Ingests raw text $ightarrow$ attempts Claude JSON extraction $ightarrow$ on timeout or failure, parses regex tokens $ightarrow$ outputs standardized nodes and edges.
- **Connections:** Called by `knowledgeGraphPipeline.js` during document ingestion and question context generation.
- **Interview Pitch:** *"This file performs Information Extraction. It converts unstructured maintenance logs and SOPs into structured nodes and edges aligned with our facility management ontology."*

---

## 3. `graphTraversal.js`
- **File Path:** `backend/src/ai/graph/graphTraversal.js`
- **Layer:** Backend / AI Graph Engine
- **Purpose:** Executes multi-hop relationship exploration across graph nodes to uncover indirect physical and procedural connections.
- **Key Contents:**
  - `GraphTraversalEngine`: Class managing breadth-first search (BFS) graph traversal.
  - `traverse({ startIds, maxDepth, direction, allowedTypes, limit })`: Traversal method tracking `visitedNodes` and `visitedEdges`.
  - `formatTraversalResult(...)`: Assembles path narratives and text context for LLM ingestion.
- **Features Implemented:** Multi-hop traversal ($K$-hop), cycle detection, path synthesis, natural language context generation.
- **Technologies Used:** Queue-based BFS algorithm, Set-based visited tracking.
- **Execution Flow:** Takes seed entity IDs (e.g. *"Water Pump"*) $ightarrow$ discovers 1st-hop neighbors (e.g. *"Basement"*) $ightarrow$ traverses 2nd-hop neighbors (e.g. *"Emergency SOP"*, *"Plumber"*) $ightarrow$ formats path into a structured narrative.
- **Connections:** Invoked by `knowledgeGraphPipeline.js` and `graphContextBuilder.js`.
- **Interview Pitch:** *"This engine executes $K$-hop BFS traversal over our property graph with cycle prevention, turning raw graph paths into readable context for our LLM to answer relational queries."*

---

## 4. `knowledgeGraphPipeline.js`
- **File Path:** `backend/src/ai/graph/knowledgeGraphPipeline.js`
- **Layer:** Backend / AI Graph Engine
- **Purpose:** Coordinates the entire GraphRAG lifecycle: document ingestion into graph, live CRM topology synchronization, and question-driven context retrieval.
- **Key Contents:**
  - `KnowledgeGraphPipeline`: Orchestrator class.
  - `ingestTextIntoGraph(text, sourceMetadata, options)`: Extracts and merges nodes/edges into graph.
  - `queryGraphForContext(question, options)`: Identifies seed entities in user queries and triggers multi-hop traversal.
  - `bootstrapFromCrm()`: Queries MongoDB (Blocks, Apartments, Technicians, Tickets) and seeds the estate graph topology.
- **Features Implemented:** Graph population, CRM topology mirroring, multi-hop context retrieval.
- **Technologies Used:** Mongoose async aggregations, Neo4j client integration.
- **Connections:** Imports `neo4jClient.js`, `entityExtractor.js`, `graphTraversal.js`, and Mongoose models.
- **Interview Pitch:** *"The KnowledgeGraphPipeline is the orchestrator of our GraphRAG layer. It synchronizes live CRM records into graph nodes and executes multi-hop querying when users ask complex questions."*

---

# SECTION 2: CONVENTIONAL RAG & VECTOR SEARCH

---

## 5. `vectorStore.js`
- **File Path:** `backend/src/ai/rag/vectorStore.js`
- **Layer:** Backend / AI RAG Pipeline
- **Purpose:** Handles hybrid document retrieval combining keyword lexical matching with dense vector similarity.
- **Key Contents:**
  - `cosineSimilarity(vecA, vecB)`: Calculates normalized dot product: $\frac{A \cdot B}{\|A\| \|B\|}$.
  - `keywordSearch(query, limit)`: Lexical token overlap search.
  - `vectorSearch(embedding, limit)`: MongoDB Atlas `$vectorSearch` aggregation with local cosine fallback.
  - `hybridSearch({ query, queryVector, limit })`: Computes weighted hybrid score: $(0.45 \times \text{Keyword}) + (0.55 \times \text{Vector})$.
- **Features Implemented:** Hybrid search (sparse + dense), vector similarity math, Atlas vector query runner.
- **Interview Pitch:** *"This file implements our hybrid retrieval engine. It balances lexical keyword precision with semantic vector recall using a 45/55 weighted ranking algorithm."*

---

## 6. `answerGenerator.js`
- **File Path:** `backend/src/ai/rag/answerGenerator.js`
- **Layer:** Backend / AI RAG Pipeline
- **Purpose:** Synthesizes final, grounded answers from retrieved document chunks and multi-hop graph context.
- **Key Contents:**
  - `formatCitations(retrieved)`: Generates formatted citations (e.g. `[DOC-01-C0]`).
  - `generateGroundedAnswer(question, retrieved, graphContext)`: Constructs the prompt payload containing knowledge chunks and graph topology, calling Claude in JSON mode.
  - Safety hazard regex scanning: Detects emergency keywords (electrical, gas, fire, lift) and enforces safety banners.
- **Features Implemented:** Grounded synthesis, citation formatting, hallucination prevention, safety hazard flagging.
- **Connections:** Called by `knowledgeController.js` and chatbot tool router.

---

# SECTION 3: FIELD OPERATIONS & WORK ORDER AUTHENTICATION

---

## 7. `workOrderController.js`
- **File Path:** `backend/src/controllers/workOrderController.js`
- **Layer:** Backend / API Controller
- **Purpose:** Manages the field operations lifecycle and enforces mandatory photo and resolution proof authentication.
- **Key Contents:**
  - `listWorkOrders`: Returns work orders scoped by role, enriched with ticket severity and location.
  - `createWorkOrder`: Generates work orders and assigns technicians.
  - `updateWorkOrderStatus`: Updates status; when status is `'Completed'`, strictly requires existing photo proof and $\ge 10$ character notes.
  - `uploadWorkOrderCompletionImage`: Validates 16-byte magic number image signatures, saves photo, updates work order and ticket to `'Resolved'`, and triggers resident notifications.
- **Features Implemented:** Mandatory completion authentication, magic byte file validation, automatic ticket resolution, audit logging.
- **Connections:** Connects to `WorkOrder.js`, `Ticket.js`, `imageUpload.js`, and `notificationService.js`.
- **Interview Pitch:** *"This controller prevents phantom maintenance completions. It enforces a strict policy where work cannot be marked complete without verified image evidence and descriptive resolution notes."*

---

## 8. `TechnicianDashboard.jsx`
- **File Path:** `frontend/src/pages/TechnicianDashboard.jsx`
- **Layer:** Frontend / Presentation View
- **Purpose:** Field technician operational dashboard for managing tasks, staging repair photos, and submitting completion evidence.
- **Key Contents:**
  - Task filter tabs: All Tasks, Pending/In Progress, Completed.
  - Live Completion Authentication Checklist: Displays real-time validation badges for photo attachment and resolution note length ($X/10$ chars).
  - Locked Button State: `Complete & Submit Proof` button is disabled with a lock icon until both criteria are met.
  - Missing Proof Alert: Highlights historical tasks lacking verification with an inline upload and reopen tool.
- **Features Implemented:** Real-time form validation, photo preview dropzone, responsive task cards, full-resolution image lightbox modal.
- **Technologies Used:** React state hooks, Lucide icons, async API wrappers.
