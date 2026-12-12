# Experimental & Ancillary Modules Notice

This document clarifies the exact implementation status of optional or research-oriented modules in SafeHome-RAG so documentation and interviews reflect verified runtime reality.

## 1. Property Graph Module (`backend/src/ai/graph/`)
- **Status:** Experimental offline prototype (`EMBEDDED_GRAPH_EXPERIMENTAL`).
- **Details:** No official `neo4j-driver` dependency is installed in `backend/package.json`. [`neo4jClient.js`](../backend/src/ai/graph/neo4jClient.js) runs an in-memory property graph (`InMemoryGraph`) and includes an optional unverified HTTP Cypher ping when Neo4j credentials are set. [`graphTraversal.js`](../backend/src/ai/graph/graphTraversal.js) marks live remote Cypher multi-hop traversal unavailable/experimental and runs BFS over `InMemoryGraph`.
- **Runtime Impact:** Live Neo4j is **not** required for any production CRM, RAG, or Agent workflow.

## 2. Custom Heuristic RAG Evaluator (`backend/src/ai/evaluation/`)
- **Status:** Custom internal JavaScript heuristic evaluator (`SafeHome-Custom-JS-Heuristic-v1`), **NOT** the official Python `ragas` library.
- **Details:** [`ragasEvaluator.js`](../backend/src/ai/evaluation/ragasEvaluator.js) computes deterministic word-overlap heuristics (and opt-in Claude claim scoring when `useLlmJudge=true` is explicitly supplied). Legacy historical references to 95.0% factuality and 78.6% RAGAS harmonic scores are unsupported and removed from active claims.

## 3. Cache Service (`backend/src/services/cacheService.js`)
- **Status:** In-process TTL `Map` cache.
- **Details:** `redis` / `ioredis` is not installed and unused Redis configuration was removed from [`docker-compose.yml`](../docker-compose.yml).

## 4. Historical Comparative Research Folders
- Pre-existing historical research files under `SafeHome_Comparative_Research/` and `SafeHome_RAG_Evaluation_Report/` are retained as archived comparative prototypes and should be clearly distinguished from the active `Xenova/all-MiniLM-L6-v2` production RAG pipeline benchmarked in [`docs/RAG_EVALUATION_REPORT.md`](RAG_EVALUATION_REPORT.md).
