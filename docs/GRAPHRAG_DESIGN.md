# Hybrid RAG & Experimental Graph Design

> **Implementation Notice:** Production retrieval in [`backend/src/ai/rag/`](../backend/src/ai/rag/) uses **`Xenova/all-MiniLM-L6-v2` (384-d)** dense semantic embeddings (`dense` default) with community/block/role authorization filtering applied before ranking. The property-graph modules in [`backend/src/ai/graph/`](../backend/src/ai/graph/) run an **experimental offline `InMemoryGraph` prototype** without a live Neo4j driver dependency.

Manual knowledge documents are stored in MongoDB and split into overlapping chunks (`KnowledgeChunk`). A knowledge query filters authorized chunks for the signed-in user first, ranks them semantically, and passes redacted grounded passages to Claude (`claude-sonnet-4-6`). When Claude is unavailable, the highest-scoring source is returned safely or declined if below threshold.

Responses contain `answer`, `sources`, `confidence`, and `safetyWarning`. Insufficient context produces an explicit knowledge-base limitation rather than invented content.
