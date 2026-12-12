# RAG Upgrade & 120-Query Domain Benchmark Report

## 1. Semantic Embedding & Scope Isolation Architecture

The legacy 64-dimensional MD5 feature-hashing vectorizer has been replaced in [`backend/src/ai/rag/embeddingService.js`](../backend/src/ai/rag/embeddingService.js) with pretrained **`Xenova/all-MiniLM-L6-v2`** via `@huggingface/transformers` in Node.js:
- **Dimensions & Pooling:** 384-dimensional float vectors with `pooling: 'mean'` and `normalize: true` (L2 unit vectors for exact cosine similarity).
- **Fail-Closed Error Handling:** Model initialization or inference failures throw explicit `AppError(503)` errors rather than silently falling back to MD5 hash vectors.
- **Pre-Ranking Authorization Filter:** `buildKnowledgeScopeFilter(user)` and `isChunkAuthorizedForUser(chunk, user)` in [`backend/src/ai/rag/vectorStore.js`](../backend/src/ai/rag/vectorStore.js) exclude restricted communities, foreign blocks, and unauthorized role documents before similarity ranking or LLM prompt construction.
- **Safe Schema Migration:** [`backend/scripts/migrateEmbeddings.js`](../backend/scripts/migrateEmbeddings.js) and [`backend/src/services/embeddingMigrationService.js`](../backend/src/services/embeddingMigrationService.js) upgrade legacy 64-d or empty vectors non-destructively while preserving document contents and refusing accidental writes against non-local URIs unless explicitly confirmed.

## 2. Dataset & Methodology (`120` Synthetic Queries)

- **Corpus:** 24 synthetic PII-free residential maintenance SOPs/policies chunked into **48 passages** ([`backend/research/rag_eval/corpus.json`](../backend/research/rag_eval/corpus.json)). This is a controlled small-scale domain validation benchmark, not a large-scale production corpus.
- **Queries:** **120** total ([`backend/research/rag_eval/queries_120.json`](../backend/research/rag_eval/queries_120.json)) split cleanly into:
  - **Dev split (40):** 36 answerable + 4 unanswerable (used exclusively to compare weighted fusion weights and threshold behavior without tuning on held-out).
  - **Held-out split (80):** 72 answerable + 8 unanswerable.
  - **8 categories:** Factual (18), Troubleshooting (18), Policy (18), Service Request (14), Paraphrased (16), Ambiguous (12), Multi-Passage (12), Unanswerable (12).
- **Production == Benchmark Parity:** [`backend/research/rag_eval/runRagBenchmark.js`](../backend/research/rag_eval/runRagBenchmark.js) invokes the exact production `rankChunks()`, `createEmbedding()`, and `createLegacyHashEmbedding()` functions.

### Metric Denominators
- **Precision@1:** Fraction of answerable queries whose rank-1 chunk is relevant (`denom = N_answerable`).
- **Precision@5:** Mean over answerable queries of `|retrieved@5 ∩ relevant| / 5` (fixed `k = 5`).
- **Hit Rate@5:** Fraction of answerable queries with at least one relevant chunk in top 5.
- **Recall@5:** Mean over answerable queries of `|retrieved@5 ∩ relevant| / |relevant|`.
- **MRR@5 & nDCG@5:** Reciprocal rank of first hit in top 5, and binary-relevance DCG@5 normalized by ideal DCG@5.

## 3. Observed Benchmark Results

Full saved output: [`backend/research/rag_eval/results/rag_benchmark_latest.json`](../backend/research/rag_eval/results/rag_benchmark_latest.json).

### Held-Out Evaluation Split (`N = 72` answerable queries)

| Retrieval Mode | P@1 | P@5 | Hit Rate@5 | Recall@5 | MRR@5 | nDCG@5 | Median Scoring (ms) | Median Total (ms) | P95 Total (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `legacy_hash` (64-d MD5 baseline) | 0.4167 | 0.1333 | 0.6389 | 0.5787 | 0.4979 | 0.4971 | 0.883 | 0.883 | 1.335 |
| `keyword` (lexical overlap) | 0.8611 | 0.2250 | 0.9861 | 0.9282 | 0.9113 | 0.8921 | 0.881 | 0.881 | 1.275 |
| `bm25` (BM25 Okapi) | 0.8889 | 0.2333 | 1.0000 | 0.9583 | 0.9444 | 0.9297 | 0.896 | 0.896 | 1.206 |
| `dense` (`all-MiniLM-L6-v2` 384-d, **Default**) | 0.9167 | 0.2500 | 1.0000 | 0.9931 | 0.9583 | 0.9611 | 0.952 | 6.779 | 8.452 |
| `hybrid_weighted` (0.25 BM25 + 0.75 Dense) | **1.0000** | **0.2500** | **1.0000** | **0.9931** | **1.0000** | **0.9907** | 0.882 | 6.745 | 8.407 |
| `rrf` (Reciprocal Rank Fusion, `k=60`) | 0.9444 | 0.2444 | 1.0000 | 0.9815 | 0.9722 | 0.9600 | 0.910 | 6.836 | 8.423 |

### Development Split Selection (`N = 36` answerable queries)
- On the dev split, standalone `dense` (`P@1=1.0000, Rec@5=0.9861, nDCG@5=0.9827`) outperformed `hybrid_weighted` (`P@1=0.9722, Rec@5=0.9722, nDCG@5=0.9722`), `rrf` (`nDCG@5=0.9597`), `bm25` (`nDCG@5=0.9464`), `keyword` (`nDCG@5=0.8790`), and `legacy_hash` (`nDCG@5=0.4478`).
- Following pre-registered selection policy (selecting production default on dev-split metrics + simplicity/maintainability without tuning against held-out), `dense` (`Xenova/all-MiniLM-L6-v2` 384-d) remains `RETRIEVAL_CONFIG.defaultMode`, while experimental `hybrid_weighted` and `rrf` remain selectable via `RAG_RETRIEVAL_MODE` or API `mode`.
- Across all **Paraphrased** queries (`N=16`), genuine MiniLM `dense` improved `P@1` from `0.0000` (`legacy_hash`) and `0.5000` (`keyword`) to **`0.9375`** (`hybrid_weighted` reached `1.0000`).

### Unanswerable Threshold Tradeoff: False Positives vs False Refusals (`dense`)

Across all `108` answerable vs `12` unanswerable queries under `dense`, mean top cosine similarity was `0.5652` (`min = 0.3515`) on answerable vs `0.3243` (`max = 0.4259`) on unanswerable. Threshold selection exposes a direct precision/abstention tradeoff evaluated separately on `dev` (`36` ans / `4` unans) and `heldOut` (`72` ans / `8` unans):

| Cutoff (`dense` top cosine) | Dev Unans FPR (`N=4`) | Dev Ans False-Refusal FNR (`N=36`) | Held-Out Unans FPR (`N=8`) | Held-Out Ans False-Refusal FNR (`N=72`) |
| --- | --- | --- | --- | --- |
| `0.35` | `50.00%` (`2/4`) | `0.00%` (`0/36`) | `25.00%` (`2/8`) | `0.00%` (`0/72`) |
| `0.40` | `25.00%` (`1/4`) | `5.56%` (`2/36`) | `12.50%` (`1/8`) | `6.94%` (`5/72`) |
| `0.43` | `0.00%` (`0/4`) | `13.89%` (`5/36`) | `0.00%` (`0/8`) | `12.50%` (`9/72`) |
| `0.45` | `0.00%` (`0/4`) | `13.89%` (`5/36`) | `0.00%` (`0/8`) | `18.06%` (`13/72`) |

Selecting a strict `0.45` refusal cutoff eliminates unanswerable false positives (`0/12`) at the cost of refusing `13.89%` (`5/36`) dev / `18.06%` (`13/72`) held-out low-similarity answerable queries; lowering to `0.35` restores `0%` answerable refusal while permitting `33.33%` (`4/12`) unanswerable hits to reach prompt grounding.
