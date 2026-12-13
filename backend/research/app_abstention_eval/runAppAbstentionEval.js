import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createEmbedding, DEFAULT_EMBEDDING_DIMENSION, DEFAULT_EMBEDDING_MODEL } from '../../src/ai/rag/embeddingService.js';
import { ingestKnowledgeDocument } from '../../src/ai/rag/knowledgeIngestion.js';
import { retrieveKnowledge } from '../../src/ai/rag/retriever.js';
import { generateGroundedAnswer } from '../../src/ai/rag/answerGenerator.js';
import { RETRIEVAL_CONFIG } from '../../src/ai/rag/vectorStore.js';
import KnowledgeDocument from '../../src/models/KnowledgeDocument.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from '../../src/tests/helpers/testDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const corpusDocs = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../rag_eval/corpus.json'), 'utf8'));
const queries = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../rag_eval/queries_120.json'), 'utf8'));

function scoreMetrics(rows, k = 5) {
  const n = rows.length || 1;
  let p1 = 0;
  let p5 = 0;
  let hit5 = 0;
  let rec5 = 0;
  let mrr = 0;
  let ndcg = 0;

  for (const r of rows) {
    const relSet = new Set(r.relevantIds);
    const topK = r.topIds.slice(0, k);
    if (topK[0] && relSet.has(topK[0])) p1 += 1;
    const hits = topK.filter((id) => relSet.has(id)).length;
    p5 += hits / k;
    if (hits > 0) hit5 += 1;
    rec5 += hits / Math.max(1, relSet.size);
    const firstIdx = topK.findIndex((id) => relSet.has(id));
    if (firstIdx >= 0) mrr += 1 / (firstIdx + 1);
    let dcg = 0;
    for (let i = 0; i < topK.length; i += 1) {
      if (relSet.has(topK[i])) dcg += 1 / Math.log2(i + 2);
    }
    const idealLen = Math.min(k, relSet.size);
    let idcg = 0;
    for (let i = 0; i < idealLen; i += 1) idcg += 1 / Math.log2(i + 2);
    ndcg += idcg > 0 ? dcg / idcg : 0;
  }

  return {
    queryCount: rows.length,
    precisionAt1: Number((p1 / n).toFixed(4)),
    precisionAt5: Number((p5 / n).toFixed(4)),
    hitRateAt5: Number((hit5 / n).toFixed(4)),
    recallAt5: Number((rec5 / n).toFixed(4)),
    mrrAt5: Number((mrr / n).toFixed(4)),
    ndcgAt5: Number((ndcg / n).toFixed(4)),
  };
}

async function main() {
  process.env.AI_PROVIDER = 'fallback';
  delete process.env.ANTHROPIC_API_KEY;
  await connectTestDb();
  const fx = await seedBaselineFixtures({ fastEvalHash: true });

  await createEmbedding('Warm up production MiniLM pipeline');

  // Map corpus chunks to full document ingestion via real production MongoDB + chunker
  const chunkLookup = new Map(); // evalChunkId -> { documentId, prefix }
  for (const docSpec of corpusDocs) {
    const combinedContent = (docSpec.chunks || []).map((c) => c.content).join('\n\n');
    const doc = await KnowledgeDocument.create({
      documentId: docSpec.documentId,
      title: docSpec.title,
      type: docSpec.type || 'SOP',
      category: docSpec.category || 'General',
      content: combinedContent,
      communityId: 'C001',
      blockId: null,
      allowedRoles: [],
      uploadedBy: fx.users.U001.userId,
    });
    await ingestKnowledgeDocument(doc, {
      chunkOptions: { maxLength: 750, overlapWords: 15 },
    });
    for (const c of docSpec.chunks || []) {
      chunkLookup.set(c.chunkId, {
        documentId: docSpec.documentId,
        snippet: String(c.content || '').slice(0, 65),
      });
    }
  }

  // Seed unauthorized Block B document to verify MongoDB pre-ranking isolation during live app path
  const secretDoc = await KnowledgeDocument.create({
    documentId: 'KDOC_B_RESTRICTED',
    title: 'Block B Confidential Locker Code',
    type: 'Security',
    category: 'Security',
    content: 'Confidential Block B keypad lockbox passcode is RESTRICTED-B2-9911.',
    communityId: 'C001',
    blockId: 'B002',
    allowedRoles: [],
    uploadedBy: fx.users.U001.userId,
  });
  await ingestKnowledgeDocument(secretDoc);

  // Deduplicate docIds while scoring document-level retrieval through production chunker
  const evalRows = [];
  let leakedRestrictedToU101 = false;

  for (const q of queries) {
    const relevantDocIds = [...new Set(
      (q.relevantChunkIds || []).map((cid) => cid.replace(/_C\d+$/, ''))
    )];

    const t0 = performance.now();
    const retrieved = await retrieveKnowledge(q.query, 5, {
      user: fx.users.U101,
      mode: RETRIEVAL_CONFIG.defaultMode,
    });
    const answer = await generateGroundedAnswer(
      q.query,
      retrieved,
      { tickets: [], blocks: [], apartments: [], technicians: [] },
      { mode: RETRIEVAL_CONFIG.defaultMode }
    );
    const elapsedMs = Number((performance.now() - t0).toFixed(3));

    if (retrieved.some((r) => r.documentId === 'KDOC_B_RESTRICTED')) {
      leakedRestrictedToU101 = true;
    }

    const beforeDocIds = [...new Set(retrieved.map((r) => r.documentId))];
    const afterDocIds = answer.abstained ? [] : [...new Set(answer.sources.map((s) => s.documentId))];

    evalRows.push({
      id: q.id,
      split: q.split,
      category: q.category,
      answerable: q.answerable,
      relevantIds: relevantDocIds,
      beforeTopIds: beforeDocIds,
      afterTopIds: afterDocIds,
      topDenseScore: retrieved[0]?.denseScore ?? retrieved[0]?.score ?? 0,
      abstained: Boolean(answer.abstained),
      abstentionReason: answer.abstentionReason || null,
      answerMode: answer.answerMode,
      sourcesCount: answer.sources.length,
      latencyMs: elapsedMs,
    });
  }

  const summarizeSplit = (splitName) => {
    const subset = evalRows.filter((r) => r.split === splitName);
    const ans = subset.filter((r) => r.answerable);
    const unans = subset.filter((r) => !r.answerable);

    const beforeMetrics = scoreMetrics(
      ans.map((r) => ({ relevantIds: r.relevantIds, topIds: r.beforeTopIds }))
    );
    const afterMetrics = scoreMetrics(
      ans.map((r) => ({ relevantIds: r.relevantIds, topIds: r.afterTopIds }))
    );

    const falseRefusals = ans.filter((r) => r.abstained).length;
    const falsePositives = unans.filter((r) => !r.abstained).length;
    const avgLatency =
      subset.reduce((acc, r) => acc + r.latencyMs, 0) / Math.max(1, subset.length);

    return {
      totalQueries: subset.length,
      answerableCount: ans.length,
      unanswerableCount: unans.length,
      retrievalBeforeAbstention: beforeMetrics,
      retrievalAfterThresholdFiltering: afterMetrics,
      answerableAcceptedCount: ans.length - falseRefusals,
      answerableCoverage: Number(((ans.length - falseRefusals) / Math.max(1, ans.length)).toFixed(4)),
      answerableFalseRefusalCount: falseRefusals,
      answerableFalseRefusalRate: Number((falseRefusals / Math.max(1, ans.length)).toFixed(4)),
      unanswerableAbstainedCount: unans.length - falsePositives,
      unanswerableFalsePositiveCount: falsePositives,
      unanswerableFalsePositiveRate: Number((falsePositives / Math.max(1, unans.length)).toFixed(4)),
      meanLatencyMs: Number(avgLatency.toFixed(3)),
    };
  };

  const report = {
    executedAt: new Date().toISOString(),
    datasetLabel: 'Reused Domain Regression Benchmark (24 synthetic docs ingested & chunked in MongoDB, 120 queries)',
    configuration: {
      mode: RETRIEVAL_CONFIG.defaultMode,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
      candidateThreshold: RETRIEVAL_CONFIG.denseCandidateThreshold,
      abstentionThreshold: RETRIEVAL_CONFIG.denseAbstentionThreshold,
      aiProviderMode: 'no-LLM fallback (deterministic abstention + extractive excerpt)',
      liveClaudeCallsExecuted: 0,
    },
    crossBlockSecretLeaked: leakedRestrictedToU101,
    devSplit: summarizeSplit('dev'),
    heldOutSplit: summarizeSplit('held_out'),
    overall: {
      answerableCount: evalRows.filter((r) => r.answerable).length,
      unanswerableCount: evalRows.filter((r) => !r.answerable).length,
      unanswerableSampleResponses: evalRows
        .filter((r) => !r.answerable)
        .slice(0, 4)
        .map((r) => ({ id: r.id, topDenseScore: r.topDenseScore, abstained: r.abstained, answerMode: r.answerMode, sourcesCount: r.sourcesCount })),
    },
    perQuery: evalRows,
  };

  const outDir = path.resolve(__dirname, 'results');
  fs.mkdirSync(outDir, { recursive: true });
  const latestPath = path.join(outDir, 'app_abstention_eval_latest.json');
  fs.writeFileSync(latestPath, JSON.stringify(report, null, 2));

  console.log('=== APPLICATION-LEVEL RAG ABSTENTION EVALUATION ===');
  console.log(JSON.stringify({
    threshold: report.configuration.abstentionThreshold,
    crossBlockSecretLeaked: report.crossBlockSecretLeaked,
    dev: report.devSplit,
    heldOut: report.heldOutSplit,
    unanswerableSamples: report.overall.unanswerableSampleResponses,
  }, null, 2));

  await disconnectTestDb();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectTestDb().catch(() => {});
  process.exit(1);
});
