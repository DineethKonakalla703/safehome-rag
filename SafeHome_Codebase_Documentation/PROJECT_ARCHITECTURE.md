# SafeHome-RAG: Complete Application Architecture
**Comprehensive Multi-Tier Architecture, Layer Interactions, and Data Flow Diagrams**

---

## 1. System Architecture Overview

SafeHome-RAG is an enterprise-grade Residential Facility CRM engineered with a dual-engine Artificial Intelligence core:
1. **Conventional Retrieval-Augmented Generation (RAG):** FastEmbed dense embeddings + MongoDB Atlas Vector Search + Cosine Hybrid Ranking.
2. **Graph-Augmented Generation (GraphRAG):** Neo4j Property Graph + BFS Multi-Hop Traversal Engine + CRM Estate Topology.

```mermaid
flowchart TD
    subgraph ClientLayer ["1. Presentation Layer (React 19 + Vite)"]
        UI_Resident["Resident Portal\n(Dashboard, Complaints, Visitors, SOPs)"]
        UI_Admin["Command Center\n(Block Admin, Main Admin, Bulk Onboarding)"]
        UI_Tech["Field Operations\n(Technician Work Orders, Evidence Capture)"]
        UI_Security["Security Desk\n(Pass Verification, In/Out Access Ledger)"]
        UI_Chatbot["AI Chatbot Modal\n(Natural Language Operational Copilot)"]
    end

    subgraph GatewayLayer ["2. API Gateway & Middleware Layer (Express.js)"]
        MW_Cors["CORS & Helmet\nSecurity Headers"]
        MW_Auth["JWT Authenticator\nToken Verification"]
        MW_RBAC["Role-Based Access Control\n(6 Permission Profiles)"]
        MW_Sanitize["NoSQL Injection Sanitizer\nKey Stripping ($ / .)"]
        MW_Upload["Multipart File Guard\nMagic Byte Verification"]
    end

    subgraph ServiceLayer ["3. Business Logic & Controller Layer"]
        Ctrl_Ticket["Ticket Controller\n(Triage & Lifecycle)"]
        Ctrl_WorkOrder["Work Order Controller\n(Field Proof Verification)"]
        Ctrl_Visitor["Operations Controller\n(Gate Pass & QR Verification)"]
        Ctrl_Chatbot["Chatbot Controller\n(Human-in-the-Loop Confirmation)"]
        Ctrl_Knowledge["Knowledge Controller\n(Document Indexing & QA)"]
    end

    subgraph AIEngine ["4. Dual AI Reasoning & GraphRAG Subsystem"]
        AI_Complaint["Complaint Analyzer\n(Safety Risk & Triage)"]
        AI_Incident["Incident Detector\n(Temporal-Spatial Clustering)"]
        AI_SLA["SLA Predictor\n(Workload & Risk Penalty)"]
        
        subgraph RAG_Subsystem ["Conventional RAG"]
            RAG_Embed["Embedding Service\n(FastEmbed 384-d)"]
            RAG_Vector["Vector Store\n(Hybrid 45/55 Ranking)"]
            RAG_Answer["Answer Generator\n(Citation & Safety Alert)"]
        end

        subgraph GraphRAG_Subsystem ["GraphRAG Multi-Hop Engine"]
            GRAPH_Extractor["Entity Extractor\n(Assets, Locations, Rules)"]
            GRAPH_Traversal["BFS Traversal Engine\n(Cycle-Safe Multi-Hop)"]
            GRAPH_Context["Graph Context Builder\n(CRM Topology Sync)"]
        end
    end

    subgraph DataStorage ["5. Dual Storage Engine"]
        DB_Mongo[("MongoDB Atlas\nDocument Store + Vector Index")]
        DB_Neo4j[("Neo4j / Embedded Graph\nProperty Graph Nodes & Relationships")]
        FS_Storage[("Local / Cloud Filesystem\n(/uploads/tickets, /uploads/documents)")]
    end

    %% Connections
    ClientLayer --> GatewayLayer
    GatewayLayer --> ServiceLayer
    ServiceLayer --> AIEngine
    ServiceLayer --> DB_Mongo
    ServiceLayer --> FS_Storage
    AIEngine --> DB_Mongo
    AIEngine --> DB_Neo4j
```

---

## 2. Layer-by-Layer Architectural Breakdown

### Layer 1: Client Presentation Layer
- **Tech Stack:** React 18/19, React Router 7, Vite, Lucide Icons, CSS Custom Properties.
- **Role:** Provides role-tailored workspaces for 6 user personas (`RESIDENT`, `TECHNICIAN`, `SECURITY`, `BLOCK_SUB_ADMIN`, `MAIN_ADMIN`, `FACILITY_MANAGER`).
- **Key Characteristics:** Real-time optimistic UI, client-side input validation (e.g. Indian 10-digit phone regex), and locked verification checklists.

### Layer 2: API Gateway & Middleware Stack
- **Tech Stack:** Express 4.21, Helmet, CORS, Morgan, JSON Web Tokens.
- **Pipeline Order:**
  1. `helmet()`: Sets secure HTTP response headers.
  2. `cors()`: Enforces permitted origin whitelists.
  3. `express.json()`: Parses JSON payloads up to 10MB.
  4. `sanitizeBody`: Traverses request trees recursively to strip dangerous NoSQL characters (`$` and `.`).
  5. `authenticate`: Decodes Bearer JWT, validates signature against `JWT_SECRET`, and attaches `req.user`.
  6. `authorize(...roles)`: Enforces endpoint-level RBAC.
  7. `scopedFilter(user)`: Injects multi-tenant database constraints so residents only see their own apartment/block data.

### Layer 3: Dual Storage Architecture
1. **Document Storage (MongoDB Atlas):** Houses transactional entities across 26 collections.
2. **Property Graph Engine (Neo4j & InMemoryGraph):**
   - Stores domain nodes: `ASSET`, `LOCATION`, `ISSUE`, `ROLE`, `RULE`.
   - Stores directed edges: `LOCATED_IN`, `AFFECTS`, `REQUIRES_SKILL`, `GOVERNS`, `CONNECTED_TO`.
   - Traversed via breadth-first search (BFS) with depth limit $D le 3$ and cycle detection.

---

## 3. The AI Processing Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User as Resident / Admin
    participant Client as React Frontend
    participant API as Express Gateway
    participant RAG as RAG Pipeline
    participant Graph as GraphRAG Engine
    participant LLM as Claude 3.5 Sonnet

    User->>Client: Ask: "What to do if water is leaking near electrical box?"
    Client->>API: POST /api/knowledge/ask
    API->>RAG: retrieveKnowledge(query)
    RAG->>RAG: Hybrid Search (Vector + Keyword)
    API->>Graph: queryGraphForContext(query)
    Graph->>Graph: Extract seed entities (Water Leak, Switchboard)
    Graph->>Graph: 2-Hop BFS Traversal (Find SOP, Electrician, Block A)
    Graph-->>API: Synthesized Graph Context String
    API->>LLM: callClaudeJson(Prompt + Chunks + GraphContext)
    LLM-->>API: Grounded JSON Answer with Citations & Safety Flag
    API-->>Client: HTTP 200 { answer, sources: ["[SOP-01-C0]"], safetyWarning: true }
    Client-->>User: Render Verified Answer + Red Emergency Safety Banner
```
