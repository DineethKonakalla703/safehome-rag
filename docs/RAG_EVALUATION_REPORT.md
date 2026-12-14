# RAG Retrieval, Production Abstention & Evaluation Report

## 1. Semantic Embedding, Scope Isolation & Production Abstention Policy

- **Model:** [`embeddingService.js`](../backend/src/ai/rag/embeddingService.js) computes **384-dimensional** mean-pooled L2-normalized vectors using `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers` inside Node.js. Model failures throw `AppError(503)` without silent hash fallbacks.
- **Pre-Ranking Isolation:** [`buildKnowledgeScopeFilter`](../backend/src/ai/rag/vectorStore.js) restricts candidate chunks by `communityId`, `blockId`, and `allowedRoles` **before** ranking. Disabled experimental graph calls are removed from [`knowledgeIngestion.js`](../backend/src/ai/rag/knowledgeIngestion.js), [`graphContextBuilder.js`](../backend/src/ai/rag/graphContextBuilder.js), and [`answerGenerator.js`](../backend/src/ai/rag/answerGenerator.js).
- **Mode Governance:** [`retriever.js`](../backend/src/ai/rag/retriever.js) and [`knowledgeQuerySchema`](../backend/src/validation/schemas.js) reject `legacy_hash` and `graph` in HTTP queries; standard users default strictly to `dense`.
- **Two-Stage Candidate vs Final Abstention Gate:**
  1. `denseCandidateThreshold = 0.1` (`RAG_CANDIDATE_THRESHOLD`) retains candidate passages in `rankChunks` for top-k scoring.
  2. `evaluateRetrievalAbstention()` enforces **`denseAbstentionThreshold = 0.45`** (`RAG_ABSTENTION_THRESHOLD`, selected using the **dev split** where max unanswerable cosine score is `0.4259`, providing `0%` dev unanswerable FPR plus margin rather than tuning on held-out).
  3. When no authorized passage meets `0.45`, **BOTH** Claude synthesis and no-LLM fallback return `abstained: true`, `answerMode: 'ABSTAINED'`, `sources: []`—never returning an unrelated chunk excerpt. When an answerable chunk clears `0.45` without an API key, `answerMode: 'EXTRACTIVE_FALLBACK'` prefixes `'Extractive excerpt (AI generation unavailable): ...'` to distinguish extractive fallback from `LLM_GENERATED` synthesis.

---

## 2. Frozen Domain Retrieval Benchmark (`24` Synthetic Docs, `48` Chunks, `120` Queries)

Saved frozen results: [`rag_benchmark_latest.json`](../backend/research/rag_eval/results/rag_benchmark_latest.json).
- **Small Synthetic Corpus Note:** Uses `24` synthetic residential SOPs (`48` pre-chunked passages) and `120` queries (`40` dev: `36` ans / `4` unans; `80` held-out: `72` ans / `8` unans). Do **not** extrapolate as a large-scale production benchmark or answer-generation accuracy metric.

### Held-Out Pre-Chunked Retrieval Split (`N = 72` Answerable Queries)

| Retrieval Mode | P@1 | P@5 | Hit Rate@5 | Recall@5 | MRR@5 | nDCG@5 |
| --- | --- | --- | --- | --- | --- | --- |
| `legacy_hash` (64-d MD5 baseline) | 0.4167 | 0.1333 | 0.6389 | **0.5787** | 0.4979 | 0.4971 |
| `keyword` (lexical overlap) | 0.8611 | 0.2250 | 0.9861 | 0.9282 | 0.9113 | 0.8921 |
| `bm25` (fair lexical baseline) | 0.8889 | 0.2333 | 1.0000 | **0.9583** | 0.9444 | 0.9297 |
| `dense` (`all-MiniLM-L6-v2` 384-d, **Default**) | **0.9167** | **0.2500** | **1.0000** | **0.9931** | **0.9583** | **0.9611** |
| `rrf` (Reciprocal Rank Fusion, `k=60`) | 0.9444 | 0.2444 | 1.0000 | 0.9815 | 0.9722 | 0.9600 |
| `hybrid_weighted` (0.25 BM25 + 0.75 Dense) | **1.0000** | **0.2500** | **1.0000** | **0.9931** | **1.0000** | **0.9907** |

*(Selection on dev split `N=36`: `dense` achieved `nDCG@5 = 0.9827, Recall@5 = 0.9861` vs `hybrid_weighted` `0.9722`, establishing `dense` cleanly as production default without peeking at held-out scores.)*

---

## 3. Live Application-Level Ingestion, MongoDB Filter & `0.45` Abstention Evaluation

Executed via [`runAppAbstentionEval.js`](../backend/research/app_abstention_eval/runAppAbstentionEval.js) and saved to [`app_abstention_eval_latest.json`](../backend/research/app_abstention_eval/results/app_abstention_eval_latest.json).

> **Benchmark Reuse Notice:** Reuses the existing `24` synthetic documents and `120` queries as a **reused regression benchmark**, now ingested through production `ingestKnowledgeDocument()` chunking into `mongodb-memory-server`, filtered per user (`U101` Block A + seeded Block B secret doc `KDOC_B_RESTRICTED`), and evaluated end-to-end through `retrieveKnowledge()` + `generateGroundedAnswer()` (`dense`, threshold `0.45`, no-LLM fallback). Document-level relevance is measured before and after abstention.

| Split | Pre-Abstention Retrieval (`before`) | Post-`0.45` Retrieval (`after`) | Answerable Coverage | Answerable False-Refusal Rate (`FNR`) | Unanswerable False-Positive Rate (`FPR`) | Mean App Latency |
| --- | --- | --- | --- | --- | --- | --- |
| **Dev (`N=36` ans / `4` unans)** | `P@1=0.9444`, `Rec@5=0.9769`, `nDCG@5=0.9606` | `P@1=0.7778`, `Rec@5=0.7639`, `nDCG@5=0.7670` | **77.78%** (`28/36`) | **22.22%** (`8/36`) | **0.00%** (`0/4`) | 12.973 ms |
| **Held-Out (`N=72` ans / `8` unans)** | `P@1=0.9722`, `Rec@5=0.9954`, `nDCG@5=0.9809` | `P@1=0.7083`, `Rec@5=0.6991`, `nDCG@5=0.7010` | **70.83%** (`51/72`) | **29.17%** (`21/72`) | **0.00%** (`0/8`) | 12.551 ms |

- **Cross-Block Secret Isolation:** `crossBlockSecretLeaked = false` (`KDOC_B_RESTRICTED` blocked 100%).
- **Unanswerable Behavior Verified (Reported Separately & Combined):** **`4 / 4`** dev unanswerable queries (`0/4` = `0.00%` FPR) + **`8 / 8`** held-out unanswerable queries (`0/8` = `0.00%` FPR) (`12 / 12` combined) returned `{ abstained: true, answerMode: 'ABSTAINED', sources: [] }`.
- **Empirical Tradeoff Explanation:** On pre-chunked passages (`corpus.json`), cutoff `0.45` gave `13.89%` dev / `18.06%` held-out false refusal. When `ingestKnowledgeDocument` chunks whole multi-paragraph documents at `maxLength=750`, longer merged passages dilute sentence cosine similarity slightly (`all-MiniLM-L6-v2`), increasing `0.45` answerable false refusal to `22.22%` dev / `29.17%` held-out while keeping unanswerable false positives at **`0%`**. Operators can tune `RAG_ABSTENTION_THRESHOLD` (e.g. `0.40` vs `0.45`) explicitly depending on precision vs recall tolerance.
