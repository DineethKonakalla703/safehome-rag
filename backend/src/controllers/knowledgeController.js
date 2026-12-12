import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import KnowledgeDocument from '../models/KnowledgeDocument.js';
import KnowledgeChunk from '../models/KnowledgeChunk.js';
import {
  deleteKnowledgeDocumentWithChunks,
  ingestKnowledgeDocument,
} from '../ai/rag/knowledgeIngestion.js';
import { retrieveKnowledge } from '../ai/rag/retriever.js';
import { buildKnowledgeScopeFilter } from '../ai/rag/vectorStore.js';
import { buildGraphContext } from '../ai/rag/graphContextBuilder.js';
import { generateGroundedAnswer } from '../ai/rag/answerGenerator.js';
import { neo4jClient } from '../ai/graph/neo4jClient.js';
import { extractEntitiesAndRelationships } from '../ai/graph/entityExtractor.js';
import { knowledgeGraphPipeline } from '../ai/graph/knowledgeGraphPipeline.js';
import { runRagasBenchmark } from '../ai/evaluation/benchmarkRunner.js';
import { writeAIAudit } from '../ai/aiAuditLogger.js';
import { AppError, asyncHandler, created, nextPublicId, ok, requireFields } from '../utils/http.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDocumentScope(user, body) {
  const communityId =
    user.role === 'MAIN_ADMIN' && body.communityId !== undefined
      ? body.communityId
      : user.communityId || null;
  const blockId =
    user.role === 'BLOCK_SUB_ADMIN'
      ? user.blockId || null
      : body.blockId ?? null;
  const allowedRoles = Array.isArray(body.allowedRoles) ? body.allowedRoles : [];
  return { communityId, blockId, allowedRoles };
}

export const createKnowledgeDocument = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'type', 'content']);
  const documentId = await nextPublicId(KnowledgeDocument, 'documentId', 'KDOC');
  const scope = resolveDocumentScope(req.user, req.body);

  const record = await KnowledgeDocument.create({
    documentId,
    title: req.body.title,
    type: req.body.type,
    category: req.body.category || 'General',
    content: req.body.content,
    fileUrl: req.body.fileUrl || '',
    relatedEntityType: req.body.relatedEntityType || null,
    relatedEntityId: req.body.relatedEntityId || null,
    communityId: scope.communityId,
    blockId: scope.blockId,
    allowedRoles: scope.allowedRoles,
    uploadedBy: req.user.userId,
  });

  const chunks = await ingestKnowledgeDocument(record);
  await writeAIAudit({
    action: 'KNOWLEDGE_DOCUMENT_INGESTED',
    entityType: 'KnowledgeDocument',
    entityId: documentId,
    actorId: req.user.userId,
    message: `${chunks.length} semantic knowledge chunks (${record.embeddingModel}) created.`,
  });
  created(res, { ...record.toObject(), chunkCount: chunks.length });
});

export const updateKnowledgeDocument = asyncHandler(async (req, res) => {
  const scopeFilter = buildKnowledgeScopeFilter(req.user);
  const record = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...scopeFilter });
  if (!record) throw new AppError(404, 'Knowledge document not found.');

  if (req.body.title !== undefined) record.title = req.body.title;
  if (req.body.type !== undefined) record.type = req.body.type;
  if (req.body.category !== undefined) record.category = req.body.category;
  if (req.body.content !== undefined) record.content = req.body.content;
  if (req.body.fileUrl !== undefined) record.fileUrl = req.body.fileUrl;
  if (req.user.role === 'MAIN_ADMIN') {
    if (req.body.communityId !== undefined) record.communityId = req.body.communityId;
    if (req.body.blockId !== undefined) record.blockId = req.body.blockId;
    if (Array.isArray(req.body.allowedRoles)) record.allowedRoles = req.body.allowedRoles;
  }

  await record.save();
  const chunks = await ingestKnowledgeDocument(record, { forceReindex: true });
  await writeAIAudit({
    action: 'KNOWLEDGE_DOCUMENT_UPDATED',
    entityType: 'KnowledgeDocument',
    entityId: record.documentId,
    actorId: req.user.userId,
    message: `Knowledge document updated and re-indexed (${chunks.length} chunks).`,
  });

  ok(res, { ...record.toObject(), chunkCount: chunks.length });
});

export const deleteKnowledgeDocument = asyncHandler(async (req, res) => {
  const scopeFilter = buildKnowledgeScopeFilter(req.user);
  const existing = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...scopeFilter }).lean();
  if (!existing) throw new AppError(404, 'Knowledge document not found.');

  const deleted = await deleteKnowledgeDocumentWithChunks(req.params.documentId);
  await writeAIAudit({
    action: 'KNOWLEDGE_DOCUMENT_DELETED',
    entityType: 'KnowledgeDocument',
    entityId: req.params.documentId,
    actorId: req.user.userId,
    message: `Deleted document and ${deleted?.deletedChunks || 0} indexed chunks.`,
  });

  ok(res, { deleted: true, documentId: req.params.documentId, deletedChunks: deleted?.deletedChunks || 0 });
});

export const listKnowledgeDocuments = asyncHandler(async (req, res) =>
  ok(res, await KnowledgeDocument.find(buildKnowledgeScopeFilter(req.user)).sort({ createdAt: -1 }).lean())
);

export const getKnowledgeDocument = asyncHandler(async (req, res) => {
  const record = await KnowledgeDocument.findOne({
    documentId: req.params.documentId,
    ...buildKnowledgeScopeFilter(req.user),
  }).lean();
  if (!record) throw new AppError(404, 'Knowledge document not found.');
  ok(res, record);
});

export const queryKnowledge = asyncHandler(async (req, res) => {
  requireFields(req.body, ['question']);
  const limit = Number(req.body.limit || 6);
  const retrieved = await retrieveKnowledge(req.body.question, limit, {
    user: req.user,
    mode: req.body.mode,
  });
  const graphContext = await buildGraphContext(req.user, {
    ticketId: req.body.ticketId,
    question: req.body.question,
  });
  const answer = await generateGroundedAnswer(req.body.question, retrieved, graphContext);

  await writeAIAudit({
    action: 'KNOWLEDGE_QUERY_ANSWERED',
    entityType: 'KnowledgeQuery',
    entityId: req.body.ticketId || 'GENERAL',
    actorId: req.user.userId,
    message: `${answer.sources.length} sources used; confidence ${answer.confidence}; graphContext included: ${Boolean(graphContext.multiHopGraph)}.`,
  });

  ok(res, answer);
});

export const reindexKnowledgeDocument = asyncHandler(async (req, res) => {
  const document = await KnowledgeDocument.findOne({
    documentId: req.params.documentId,
    ...buildKnowledgeScopeFilter(req.user),
  });
  if (!document) throw new AppError(404, 'Knowledge document not found.');
  const chunks = await ingestKnowledgeDocument(document, { forceReindex: true });
  await writeAIAudit({
    action: 'KNOWLEDGE_DOCUMENT_REINDEXED',
    entityType: 'KnowledgeDocument',
    entityId: document.documentId,
    actorId: req.user.userId,
    message: `${chunks.length} chunks re-indexed for ${document.documentId}.`,
  });
  ok(res, {
    success: true,
    documentId: document.documentId,
    chunkCount: chunks.length,
    embeddingModel: document.embeddingModel,
    embeddingDimension: document.embeddingDimension,
    status: 'INDEXED',
  });
});

export const getKnowledgeChunks = asyncHandler(async (req, res) => {
  const chunks = await KnowledgeChunk.find({
    documentId: req.params.documentId,
    ...buildKnowledgeScopeFilter(req.user),
  })
    .select('-embedding')
    .sort({ chunkIndex: 1 })
    .lean();
  ok(res, chunks);
});

export const getGraphStats = asyncHandler(async (req, res) => {
  const health = await neo4jClient.getHealth();
  ok(res, health);
});

export const extractGraphEntities = asyncHandler(async (req, res) => {
  requireFields(req.body, ['text']);
  const result = await extractEntitiesAndRelationships(req.body.text);

  if (req.body.persist === true) {
    await knowledgeGraphPipeline.ingestTextIntoGraph(req.body.text, {
      title: req.body.title || 'manual_extract',
    });
  }

  ok(res, result);
});

export const queryMultiHopGraph = asyncHandler(async (req, res) => {
  requireFields(req.body, ['query']);
  const maxDepth = Number(req.body.maxDepth || 2);
  const result = await knowledgeGraphPipeline.queryGraphForContext(req.body.query, { maxDepth });
  ok(res, result);
});

export const bootstrapGraphFromCrm = asyncHandler(async (req, res) => {
  const result = await knowledgeGraphPipeline.bootstrapFromCrm();
  ok(res, result);
});

export const runRagasEvaluation = asyncHandler(async (req, res) => {
  const customCases = req.body.testCases || null;
  const benchmarkReport = await runRagasBenchmark(customCases);

  await writeAIAudit({
    action: 'HEURISTIC_RAG_EVALUATION_EXECUTED',
    entityType: 'HeuristicEvaluation',
    entityId: `HEUR_${Date.now()}`,
    actorId: req.user?.userId || 'SYSTEM',
    message: `Custom JS heuristic evaluation completed with mean composite ${benchmarkReport.aggregateScores.meanRagasScore}.`,
  });

  ok(res, benchmarkReport);
});

export const getLatestRagasEvaluation = asyncHandler(async (req, res) => {
  const reportPath = path.resolve(__dirname, '../ai/evaluation/heuristic_benchmark_results.json');
  try {
    const raw = await fs.readFile(reportPath, 'utf-8');
    ok(res, JSON.parse(raw));
  } catch {
    const freshReport = await runRagasBenchmark();
    ok(res, freshReport);
  }
});
