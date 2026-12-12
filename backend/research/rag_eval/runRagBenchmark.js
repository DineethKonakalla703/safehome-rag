import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_EMBEDDING_DIMENSION,
  DEFAULT_EMBEDDING_MODEL,
  LEGACY_HASH_MODEL,
  createEmbedding,
  createLegacyHashEmbedding,
} from '../../src/ai/rag/embeddingService.js';
import { RETRIEVAL_CONFIG, rankChunks } from '../../src/ai/rag/vectorStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODES = ['keyword', 'legacy_hash', 'bm25', 'dense', 'hybrid_weighted', 'rrf'];

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function round(val, digits = 4) {
  return Number(Number(val || 0).toFixed(digits));
}

function computeQueryMetrics(retrievedChunkIds, relevantChunkIds, k = 5) {
  const topK = retrievedChunkIds.slice(0, k);
  const relSet = new Set(relevantChunkIds);

  const pAt1 = topK.length > 0 && relSet.has(topK[0]) ? 1 : 0;
  const hitsInK = topK.filter((id) => relSet.has(id)).length;
  const pAt5 = hitsInK / k;
  const hitRateAt5 = hitsInK > 0 ? 1 : 0;
  const recallAt5 = relSet.size > 0 ? hitsInK / relSet.size : 0;

  let mrr = 0;
  for (let i = 0; i < topK.length; i += 1) {
    if (relSet.has(topK[i])) {
      mrr = 1 / (i + 1);
      break;
    }
  }

  let dcg = 0;
  for (let i = 0; i < topK.length; i += 1) {
    if (relSet.has(topK[i])) {
      dcg += 1 / Math.log2(i + 2);
    }
  }
  const idealCount = Math.min(k, relSet.size);
  let idcg = 0;
  for (let i = 0; i < idealCount; i += 1) {
    idcg += 1 / Math.log2(i + 2);
  }
  const ndcgAt5 = idcg > 0 ? dcg / idcg : 0;

  return { pAt1, pAt5, hitRateAt5, recallAt5, mrr, ndcgAt5 };
}

function aggregateRecords(records) {
  const n = records.length;
  if (!n) return null;
  const mean = (key) => round(records.reduce((acc, r) => acc + r[key], 0) / n, 4);
  const scoreLatencies = records.map((r) => r.scoringLatencyMs);
  const totalLatencies = records.map((r) => r.totalLatencyMs);

  return {
    queryCount: n,
    precisionAt1: mean('pAt1'),
    precisionAt5: mean('pAt5'),
    hitRateAt5: mean('hitRateAt5'),
    recallAt5: mean('recallAt5'),
    mrrAt5: mean('mrr'),
    ndcgAt5: mean('ndcgAt5'),
    medianScoringLatencyMs: percentile(scoreLatencies, 50),
    p95ScoringLatencyMs: percentile(scoreLatencies, 95),
    medianTotalLatencyMs: percentile(totalLatencies, 50),
    p95TotalLatencyMs: percentile(totalLatencies, 95),
  };
}

async function runModeOnQueries({
  mode,
  chunks,
  queries,
  denseVectorsByQueryId,
  hashVectorsByQueryId,
  embedLatencyByQueryId,
  modeOptions = {},
}) {
  const answerableResults = [];
  const unanswerableResults = [];

  for (const q of queries) {
    const queryVector =
      mode === 'legacy_hash'
        ? hashVectorsByQueryId.get(q.id)
        : ['dense', 'hybrid_weighted', 'rrf'].includes(mode)
          ? denseVectorsByQueryId.get(q.id)
          : [];

    const t0 = performance.now();
    const ranked = rankChunks({
      chunks,
      query: q.query,
      queryVector,
      limit: 5,
      mode,
      expectedModel: DEFAULT_EMBEDDING_MODEL,
      ...modeOptions,
    });
    const scoringLatencyMs = performance.now() - t0;
    const embedLatencyMs = ['dense', 'hybrid_weighted', 'rrf'].includes(mode)
      ? embedLatencyByQueryId.get(q.id) || 0
      : 0;
    const totalLatencyMs = scoringLatencyMs + embedLatencyMs;

    const topIds = ranked.map((r) => r.chunkId);
    const topScore = ranked[0]?.score ?? 0;
    const topDenseScore = ranked[0]?.denseScore ?? 0;

    if (q.answerable) {
      const metrics = computeQueryMetrics(topIds, q.relevantChunkIds, 5);
      answerableResults.push({
        id: q.id,
        split: q.split,
        category: q.category,
        relevantChunkIds: q.relevantChunkIds,
        retrievedChunkIds: topIds,
        topScore,
        topDenseScore,
        scoringLatencyMs: round(scoringLatencyMs, 3),
        totalLatencyMs: round(totalLatencyMs, 3),
        ...metrics,
      });
    } else {
      unanswerableResults.push({
        id: q.id,
        split: q.split,
        topScore,
        topDenseScore,
        topChunkId: topIds[0] || null,
        returnedCount: ranked.length,
        scoringLatencyMs: round(scoringLatencyMs, 3),
        totalLatencyMs: round(totalLatencyMs, 3),
      });
    }
  }

  return { answerableResults, unanswerableResults };
}

async function main() {
  const corpusRaw = await fs.readFile(path.resolve(__dirname, 'corpus.json'), 'utf8');
  const queriesRaw = await fs.readFile(path.resolve(__dirname, 'queries_120.json'), 'utf8');
  const docs = JSON.parse(corpusRaw);
  const queries = JSON.parse(queriesRaw);

  console.log(`Loaded ${docs.length} synthetic documents and ${queries.length} evaluation queries.`);

  // Warm up MiniLM once before measuring query embedding latencies
  await createEmbedding('warmup residential maintenance query');

  const chunks = [];
  for (const doc of docs) {
    for (let idx = 0; idx < doc.chunks.length; idx += 1) {
      const c = doc.chunks[idx];
      const embedding = await createEmbedding(c.content);
      const legacyHashEmbedding = createLegacyHashEmbedding(c.content);
      chunks.push({
        chunkId: c.chunkId,
        documentId: doc.documentId,
        chunkIndex: idx,
        content: c.content,
        embedding,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
        embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
        legacyHashEmbedding,
        metadata: { title: doc.title, category: doc.category, type: doc.type },
        sourceTitle: doc.title,
        sourceType: doc.type,
        communityId: null,
        blockId: null,
        allowedRoles: [],
      });
    }
  }

  const denseVectorsByQueryId = new Map();
  const hashVectorsByQueryId = new Map();
  const embedLatencyByQueryId = new Map();

  for (const q of queries) {
    const t0 = performance.now();
    const denseVec = await createEmbedding(q.query);
    const embedMs = performance.now() - t0;
    denseVectorsByQueryId.set(q.id, denseVec);
    hashVectorsByQueryId.set(q.id, createLegacyHashEmbedding(q.query));
    embedLatencyByQueryId.set(q.id, embedMs);
  }

  // 1. Tune hybrid weights / rrfK strictly on DEV split only
  const devQueries = queries.filter((q) => q.split === 'dev');
  const hybridGrid = [
    { bm25Weight: 0.25, denseWeight: 0.75 },
    { bm25Weight: 0.35, denseWeight: 0.65 },
    { bm25Weight: 0.5, denseWeight: 0.5 },
  ];
  const devTuning = [];
  for (const weights of hybridGrid) {
    const run = await runModeOnQueries({
      mode: 'hybrid_weighted',
      chunks,
      queries: devQueries,
      denseVectorsByQueryId,
      hashVectorsByQueryId,
      embedLatencyByQueryId,
      modeOptions: weights,
    });
    devTuning.push({
      params: weights,
      devMetrics: aggregateRecords(run.answerableResults),
    });
  }
  devTuning.sort((a, b) => b.devMetrics.ndcgAt5 - a.devMetrics.ndcgAt5 || b.devMetrics.recallAt5 - a.devMetrics.recallAt5);
  const chosenHybridWeights = devTuning[0].params;

  // 2. Run all 6 retrieval modes once across Dev, Held-out, and Full datasets
  const modeReports = {};
  const perQueryByMode = {};

  for (const mode of MODES) {
    const opts = mode === 'hybrid_weighted' ? chosenHybridWeights : {};
    const { answerableResults, unanswerableResults } = await runModeOnQueries({
      mode,
      chunks,
      queries,
      denseVectorsByQueryId,
      hashVectorsByQueryId,
      embedLatencyByQueryId,
      modeOptions: opts,
    });

    const devAns = answerableResults.filter((r) => r.split === 'dev');
    const heldOutAns = answerableResults.filter((r) => r.split === 'held_out');
    const categories = [...new Set(answerableResults.map((r) => r.category))];
    const byCategory = Object.fromEntries(
      categories.map((cat) => [
        cat,
        aggregateRecords(answerableResults.filter((r) => r.category === cat)),
      ])
    );

    const devUnans = unanswerableResults.filter((u) => u.split === 'dev');
    const heldUnans = unanswerableResults.filter((u) => u.split === 'held_out');
    const evalThresholds = [0.35, 0.4, 0.43, 0.45];

    const buildSplitThresholdStats = (ansArr, unansArr) =>
      Object.fromEntries(
        evalThresholds.map((th) => {
          const fpCount = unansArr.filter((u) => u.topDenseScore >= th).length;
          const fnCount = ansArr.filter((a) => a.topDenseScore < th).length;
          return [
            String(th),
            {
              threshold: th,
              falsePositiveCount: fpCount,
              unanswerableTotal: unansArr.length,
              falsePositiveRate: unansArr.length ? round(fpCount / unansArr.length, 4) : 0,
              falseNegativeRefusalCount: fnCount,
              answerableTotal: ansArr.length,
              falseNegativeRefusalRate: ansArr.length ? round(fnCount / ansArr.length, 4) : 0,
            },
          ];
        })
      );

    const unansDenseScores = unanswerableResults.map((u) => u.topDenseScore);
    const ansTopDenseScores = answerableResults.map((a) => a.topDenseScore);

    modeReports[mode] = {
      modeOptions: opts,
      overallAnswerable: aggregateRecords(answerableResults),
      devAnswerable: aggregateRecords(devAns),
      heldOutAnswerable: aggregateRecords(heldOutAns),
      byCategory,
      unanswerableEvaluation: {
        totalUnanswerable: unanswerableResults.length,
        devUnanswerableCount: devUnans.length,
        heldOutUnanswerableCount: heldUnans.length,
        meanTopDenseScoreOnUnanswerable: unanswerableResults.length
          ? round(unansDenseScores.reduce((a, b) => a + b, 0) / unansDenseScores.length, 4)
          : 0,
        maxTopDenseScoreOnUnanswerable: unansDenseScores.length ? round(Math.max(...unansDenseScores), 4) : 0,
        meanTopDenseScoreOnAnswerable: answerableResults.length
          ? round(ansTopDenseScores.reduce((a, b) => a + b, 0) / ansTopDenseScores.length, 4)
          : 0,
        minTopDenseScoreOnAnswerable: answerableResults.length
          ? round(Math.min(...ansTopDenseScores), 4)
          : 0,
        byThreshold: {
          dev: buildSplitThresholdStats(devAns, devUnans),
          heldOut: buildSplitThresholdStats(heldOutAns, heldUnans),
          overall: buildSplitThresholdStats(answerableResults, unanswerableResults),
        },
      },
    };

    perQueryByMode[mode] = { answerable: answerableResults, unanswerable: unanswerableResults };
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const resultsDir = path.resolve(__dirname, 'results');
  await fs.mkdir(resultsDir, { recursive: true });

  const fullReport = {
    generatedAt: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
      legacyBaselineModel: LEGACY_HASH_MODEL,
      configuredProductionDefaultMode: RETRIEVAL_CONFIG.defaultMode,
    },
    datasetStats: {
      documentCount: docs.length,
      chunkCount: chunks.length,
      totalQueries: queries.length,
      devQueries: devQueries.length,
      heldOutQueries: queries.filter((q) => q.split === 'held_out').length,
      answerableQueries: queries.filter((q) => q.answerable).length,
      unanswerableQueries: queries.filter((q) => !q.answerable).length,
      categoryDistribution: Object.fromEntries(
        [...new Set(queries.map((q) => q.category))].map((c) => [c, queries.filter((q) => q.category === c).length])
      ),
      metricDefinitions: {
        precisionAt1: 'Fraction of answerable queries with relevant chunk at rank 1 (denominator = answerable query count)',
        precisionAt5: 'Mean(|retrieved@5 ∩ relevant| / 5) over answerable queries (fixed k=5 denominator)',
        hitRateAt5: 'Fraction of answerable queries with >= 1 relevant chunk in top 5',
        recallAt5: 'Mean(|retrieved@5 ∩ relevant| / |relevant|) over answerable queries',
        mrrAt5: 'Mean reciprocal rank (1/rank of first relevant chunk in top 5, else 0)',
        ndcgAt5: 'Binary-relevance nDCG@5 normalized by ideal DCG up to min(5, |relevant|)',
      },
    },
    devTuningSelection: {
      criterion: 'Selected on dev split only without reading held-out scores.',
      candidates: devTuning,
      chosenHybridWeights,
    },
    modes: modeReports,
    perQueryByMode,
  };

  const tsPath = path.join(resultsDir, `rag_benchmark_results_${timestamp}.json`);
  const latestPath = path.join(resultsDir, 'rag_benchmark_latest.json');
  await fs.writeFile(tsPath, JSON.stringify(fullReport, null, 2), 'utf8');
  await fs.writeFile(latestPath, JSON.stringify(fullReport, null, 2), 'utf8');

  console.log('\n=== HELD-OUT SPLIT RESULTS (N=72 answerable) ===');
  for (const mode of MODES) {
    const m = modeReports[mode].heldOutAnswerable;
    console.log(
      `${mode.padEnd(16)} | P@1=${m.precisionAt1} P@5=${m.precisionAt5} Hit@5=${m.hitRateAt5} Rec@5=${m.recallAt5} MRR=${m.mrrAt5} nDCG@5=${m.ndcgAt5} | medScore=${m.medianScoringLatencyMs}ms medTot=${m.medianTotalLatencyMs}ms p95Tot=${m.p95TotalLatencyMs}ms`
    );
  }
  console.log(`\nSaved benchmark results to ${tsPath}`);
}

main().catch((err) => {
  console.error('RAG benchmark failed:', err);
  process.exit(1);
});
