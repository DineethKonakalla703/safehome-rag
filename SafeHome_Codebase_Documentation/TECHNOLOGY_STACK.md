# Comprehensive Technology Stack Analysis: SafeHome-RAG
**Architectural Roles, Technical Trade-Offs, and Implementation Rationales**

---

## 1. Technology Inventory & Architectural Role

| Technology / Library | Version | Layer / Where Used | Purpose in SafeHome-RAG | Technical Reason & Trade-Off |
|---|:---:|---|---|---|
| **Node.js** | `v24.x` | Backend Runtime | Executes the backend server, asynchronous event loop, and AI orchestration | High-throughput asynchronous I/O; native support for ES Modules and modern stream pipelines |
| **Express.js** | `^4.21.1` | Web Application Framework | Defines REST API routes, middleware stacks, parameter validation, and JSON handling | Minimalist, robust, battle-tested HTTP layer; enables granular custom middleware sequencing |
| **MongoDB & Mongoose** | `^8.7.0` | Primary Document Store / ORM | Stores 26 domain collections (Tickets, Users, SOPs, WorkOrders, Visitors, Bills, etc.) | Flexible JSON document model matches conversational and semi-structured CRM entities; rich aggregation pipeline |
| **MongoDB Atlas Vector Search** | Native Aggregation | Vector Search Subsystem | Performs semantic vector retrieval using indexed chunk embeddings (`$vectorSearch`) | Eliminates external vector database infrastructure overhead by unifying documents and vector indices |
| **Neo4j** | Cypher REST / Bolt | Graph Database Engine | Stores estate topology (Blocks, Units, Assets, Technicians, Incidents) and multi-hop relationships | High-performance graph traversal for indirect dependency analysis (e.g., A102 -> Pipe -> Booster Pump -> Block A) |
| **Embedded Property Graph** | Native Custom (`Map`) | Graph Fallback Engine | In-memory adjacency list providing zero-downtime graph queries when remote Neo4j is offline | Ensures 100% test pass rate and high availability during local development or network partitions |
| **Anthropic Claude 3.5 Sonnet** | API (`@anthropic-ai/sdk`) | LLM Reasoning Engine | Performs complaint triage, grounded RAG synthesis, entity extraction, and chatbot intent routing | State-of-the-art JSON reasoning, rigorous instruction adherence, and low hallucination rate |
| **RAGAS Framework** | Custom Node Port | Quantitative Evaluation | Computes Faithfulness, Answer Relevance, Context Precision, and Context Recall | Standardizes empirical evaluation for academic research paper publication |
| **React** | `^18.3.1` | Frontend Framework | Drives the interactive single-page application (SPA) with declarative UI components | Component modularity, rich state hooks, and fast virtual DOM re-rendering |
| **Vite** | `^5.4.8` | Frontend Build Tool | Bundles JSX/CSS assets, manages HMR development server, and compiles production artifacts | Sub-second cold startup, native ES module bundling, and optimized production rollups |
| **Tailwind CSS & Vanilla CSS** | Custom Tokens | UI Styling & Design System | Enterprise command center design system with responsive layouts, light/dark accents, and badges | Clean aesthetic without heavy third-party component libraries; custom CSS classes for high-performance rendering |
| **Lucide React** | `^0.447.0` | UI Iconography | Provides standardized SVG icons across dashboards, navigation bars, and status cards | Tree-shakeable, lightweight, consistent vector iconography |
| **JSON Web Token (`jsonwebtoken`)** | `^9.0.2` | Authentication & Security | Issues cryptographically signed stateless tokens containing `userId`, `role`, and `communityId` | Stateless, scalable session management; enables multi-tenant authorization guards across API requests |
| **Bcryptjs** | `^2.4.3` | Cryptography & Password Hashing | Salts and hashes user passwords before persistence in MongoDB Atlas | Prevents rainbow table attacks; industry standard for credential protection |
| **Multer** | `^1.4.5-lts.1` | File & Multipart Form Processing | Handles incoming multipart uploads (repair photos, SOP PDFs, bulk Excel spreadsheets) | Memory-efficient streaming of binary attachments to designated storage directories |
| **XLSX (`xlsx`)** | `^0.18.5` | Spreadsheet Parsing | Parses bulk resident onboarding spreadsheets and normalizes header permutations | Enables property managers to onboard entire apartment blocks from existing Excel registers |
| **Helmet & CORS** | `^8.0.0` / `^2.8.5` | Security Headers & Cross-Origin | Sets HTTP security headers (CSP, HSTS, X-Frame) and controls allowed frontend origins | Hardens the REST API against cross-site scripting (XSS), clickjacking, and unauthorized cross-origin requests |
| **Morgan** | `^1.10.0` | HTTP Request Logger | Logs HTTP request methods, response status codes, and execution latency | Real-time traffic monitoring and API latency profiling during load testing |
| **PyTorch & Torchvision** | `^2.0` | ML Vision Pipeline (Python) | Trains MobileNetV2 transfer learning model on residential maintenance damage photos | Lightweight edge inference for classifying water damage, mold, and structural fractures |

---

## 2. Deep Dive: Key Architectural Trade-Offs

### A. Dual Storage Engine: MongoDB + Neo4j vs. Pure Relational Database
- **Why SafeHome-RAG uses both:**
  - **MongoDB Atlas:** Excels at document storage, audit trails, polymorphic AI metadata (e.g. `aiAnalysis.riskType` arrays), and unified vector search via `$vectorSearch`.
  - **Neo4j Property Graph:** Excels at traversing recursive, multi-hop dependencies (e.g., *"Which apartments lose water pressure if Valve V-12 fails?"*). In relational databases, this requires expensive recursive recursive CTE joins that degrade at depth $K ge 3$.
  - **Trade-Off:** Requires synchronization logic between CRM updates and graph nodes (solved by `knowledgeGraphPipeline.bootstrapFromCrm()`).

### B. FastEmbed / Local Embeddings vs. Cloud API Embeddings
- **Design Decision:** SafeHome-RAG provides a hybrid embedding pipeline: generates normalized 384-dimensional dense vectors when API keys are configured, but maintains a deterministic semantic feature vectorizer in `embeddingService.js` when offline.
- **Why:** Guarantees that search queries, unit tests, and CI/CD pipelines never fail due to API rate limits, billing caps, or network disconnects.

### C. Claude 3.5 Sonnet vs. GPT-4o
- **Why Claude was selected:** In benchmark evaluations for facility management, Claude 3.5 Sonnet demonstrated superior adherence to structured JSON schemas and lower hallucination rates on grounded SOP question-answering when provided strict contextual constraints.
