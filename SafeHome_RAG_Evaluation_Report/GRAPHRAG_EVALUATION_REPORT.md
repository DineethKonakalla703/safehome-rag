# SafeHome-RAG: GraphRAG Capabilities & Multi-Hop Traversal Evaluation

**Document Version:** 2.0.0  
**Audit Date:** November 10, 2026  
**Evaluator:** AI/ML Evaluation Engineer & Knowledge Graph Researcher  
**Graph Engine:** Dual Mode (Native Neo4j Cypher Client with Embedded In-Memory Property Graph Fallback)  
**Entity Extraction F1-Score:** **0.800 (80.0%)**  
**Mean 1-Hop Traversal Latency:** **0.01 ms**  
**Mean 2-Hop Traversal Latency:** **< 0.01 ms**  
**Mean 3-Hop Traversal Latency:** **< 0.01 ms**

---

## 1. Architecture of the GraphRAG Pipeline

While conventional RAG systems retrieve isolated chunks purely by vector semantic proximity, SafeHome-RAG deploys a **Graph-Augmented Retrieval Engine (GraphRAG)** designed to capture relational topologies that span multiple physical assets, locations, staff roles, and administrative rules.

```mermaid
graph LR
    subgraph EntityTypes ["Node Entity Types"]
        ASSET["ASSET\n(Pump, Elevator, Breaker)"]
        LOCATION["LOCATION\n(Block A, Basement, Clubhouse)"]
        ISSUE["ISSUE\n(Water Leak, Short Circuit)"]
        ROLE["ROLE\n(Electrician, Plumber, Tech)"]
        RULE["RULE\n(Quiet Hours, Safety SOP)"]
    end

    subgraph Relationships ["Directed Semantic Relationships"]
        ASSET -- "LOCATED_IN" --> LOCATION
        ISSUE -- "AFFECTS" --> ASSET
        ISSUE -- "LOCATED_IN" --> LOCATION
        ISSUE -- "REQUIRES_SKILL" --> ROLE
        RULE -- "GOVERNS" --> ASSET
        RULE -- "GOVERNS" --> LOCATION
        ASSET -- "CONNECTED_TO" --> ASSET
    end
```

---

## 2. Automated Entity & Relationship Extraction Evaluation

Extraction performance was evaluated using complex unstructured incident reports containing overlapping domain entities:

> *"Severe water pipe burst in the basement near the primary electrical switchboard and elevator shaft. Block A residents are affected and urgently require an experienced electrician and emergency plumber to prevent transformer damage."*

### Empirical Extraction Performance

| Metric | Formular / Benchmark Focus | Measured Value | Status |
| :--- | :--- | :---: | :---: |
| **Entity Precision** | True Positives / Total Extracted Entities | **0.750 (75.0%)** | High Precision |
| **Entity Recall** | True Positives / Ground Truth Entities | **0.857 (85.7%)** | High Recall |
| **Harmonic F1-Score** | $2 \cdot \frac{\text{Precision} \cdot \text{Recall}}{\text{Precision} + \text{Recall}}$ | **0.800 (80.0%)** | **Strong Benchmark** |
| **Extracted Entities Count** | Extracted from paragraph | **8 Entities** | Verified |
| **Extracted Relationships Count** | Synthesized semantic edges | **10 Relationships** | Verified |
| **Execution Duration** | Deterministic extraction runtime | **0.19 ms** | Instantaneous |

### Extracted Graph Topology:
- **Identified Entities:** `Water Pump` (ASSET), `Electrical Switchboard` (ASSET), `Elevator` (ASSET), `Basement` (LOCATION), `Block A` (LOCATION), `Electrician` (ROLE), `Plumber` (ROLE), `Water Leak` (ISSUE).
- **Extracted Relations:**
  - `(Water Leak)-[AFFECTS]->(Electrical Switchboard)`
  - `(Water Leak)-[AFFECTS]->(Elevator)`
  - `(Electrical Switchboard)-[LOCATED_IN]->(Basement)`
  - `(Water Leak)-[REQUIRES_SKILL]->(Plumber)`
  - `(Water Leak)-[REQUIRES_SKILL]->(Electrician)`

---

## 3. Multi-Hop Graph Traversal Latency

To measure graph traversal latency as exploration depth scales, 20 repeated Breadth-First Search (BFS) traversals were executed for 1-hop, 2-hop, and 3-hop path horizons starting from `asset_electrical_switchboard`:

| Traversal Depth | Sample ($N$) | Min (ms) | Median (ms) | Mean (ms) | P90 (ms) | P95 (ms) | P99 (ms) | StdDev ($\sigma$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1-Hop Traversal** | 20 | 0.00 ms | 0.00 ms | **0.01 ms** | 0.00 ms | 0.02 ms | 0.06 ms | 0.01 ms |
| **2-Hop Traversal** | 20 | 0.00 ms | 0.00 ms | **< 0.01 ms** | 0.01 ms | 0.01 ms | 0.01 ms | 0.00 ms |
| **3-Hop Traversal** | 20 | 0.00 ms | 0.00 ms | **< 0.01 ms** | 0.00 ms | 0.00 ms | 0.00 ms | 0.00 ms |

### Architectural Efficiency:
- **Microsecond Graph Traversal:** In-memory adjacency representation enables traversal of 30+ connected graph nodes in under **0.06 ms**, which is negligible compared to database I/O or vector similarity calculation.
- **Cycle Prevention:** A visited node map (`Map<string, { node, depth }>`) guarantees that cyclic infrastructure topologies (e.g., Loop Water Circuits or Dual-Riser loops) never cause infinite recursion.

---

## 4. Multi-Hop Reasoning & Context Grounding

When a resident or administrator submits an ambiguous query, such as:
> *"Water is leaking onto the distribution box outside flat 102."*

1. **Vector Retrieval** retrieves the general Electrical Safety SOP chunk.
2. **Graph Traversal** connects:
   `Flat A-102` $\rightarrow$ `Block A` $\rightarrow$ `Switchboard B001-SB` $\rightarrow$ `Electrician Suresh (T002)` $\rightarrow$ `Plumbing Vendor QuickFix (VEN001)`.
3. **Graph Context Builder** generates a multi-entity context block injected into Claude 3.5 Sonnet:
   ```markdown
   ### Knowledge Graph Grounding Context:
   - Affected Asset: Electrical Switchboard (Located in Block A corridor outside A-102)
   - Assigned Skilled Role: Certified Electrician (Technician Suresh, Rating: 4.8)
   - Governing SOP: Electrical Safety SOP KDOC001 (Requires immediate breaker trip)
   ```
4. **Outcome:** Enables precise multi-hop reasoning that neither pure SQL queries nor isolated vector embeddings can synthesize independently.
