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
import { buildKnowledgeScopeFilter, buildKnowledgeWriteScopeFilter } from '../ai/rag/vectorStore.js';
import { buildGraphContext } from '../ai/rag/graphContextBuilder.js';
import { generateGroundedAnswer } from '../ai/rag/answerGenerator.js';
import { runRagasBenchmark } from '../ai/evaluation/benchmarkRunner.js';
import { writeAIAudit } from '../ai/aiAuditLogger.js';
import Block from '../models/Block.js';
import { AppError, asyncHandler, created, nextPublicId, ok, requireFields } from '../utils/http.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function resolveDocumentScope(user, body) {
  if (user.role === 'MAIN_ADMIN') {
    return {
      communityId: body.communityId !== undefined ? body.communityId : user.communityId || null,
      blockId: body.blockId ?? null,
      allowedRoles: Array.isArray(body.allowedRoles) ? body.allowedRoles : [],
    };
  }

  if (user.role === 'BLOCK_SUB_ADMIN') {
    if (!user.communityId || !user.blockId) {
      throw new AppError(403, 'Block Sub-Admin must be assigned to a community and block to publish knowledge documents.');
    }
    if (body.communityId !== undefined && body.communityId !== user.communityId) {
      throw new AppError(403, 'Block Sub-Admin cannot publish documents outside their assigned community.');
    }
    if (body.blockId === null || (body.blockId !== undefined && body.blockId !== user.blockId)) {
      throw new AppError(403, 'Block Sub-Admin can only publish block-scoped documents for their assigned block.');
    }
    const requestedRoles = Array.isArray(body.allowedRoles) ? body.allowedRoles : [];
    if (requestedRoles.length > 0 && !requestedRoles.includes('BLOCK_SUB_ADMIN')) {
      throw new AppError(403, 'Cannot assign restricted role visibility outside your role.');
    }
    return {
      communityId: user.communityId,
      blockId: user.blockId,
      allowedRoles: requestedRoles,
    };
  }

  if (user.role === 'FACILITY_MANAGER') {
    if (!user.communityId) {
      throw new AppError(403, 'Facility Manager must belong to a community to publish knowledge documents.');
    }
    if (body.communityId !== undefined && body.communityId !== user.communityId) {
      throw new AppError(403, 'Facility Manager cannot publish documents for another community.');
    }
    let blockId = body.blockId ?? null;
    if (blockId) {
      const targetBlock = await Block.findOne({ blockId, communityId: user.communityId }).lean();
      if (!targetBlock) {
        throw new AppError(403, 'Target block does not belong to your assigned community.');
      }
    }
    const requestedRoles = Array.isArray(body.allowedRoles) ? body.allowedRoles : [];
    if (requestedRoles.length > 0 && !requestedRoles.includes('FACILITY_MANAGER')) {
      throw new AppError(403, 'Cannot assign restricted role visibility outside your role.');
    }
    return {
      communityId: user.communityId,
      blockId,
      allowedRoles: requestedRoles,
    };
  }

  throw new AppError(403, 'You do not have permission to create knowledge documents.');
}

export const createKnowledgeDocument = asyncHandler(async (req, res) => {
  requireFields(req.body, ['title', 'type', 'content']);
  const documentId = await nextPublicId(KnowledgeDocument, 'documentId', 'KDOC');
  const scope = await resolveDocumentScope(req.user, req.body);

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
  const writeFilter = buildKnowledgeWriteScopeFilter(req.user);
  const existingReadable = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...buildKnowledgeScopeFilter(req.user) }).lean();
  const record = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...writeFilter });
  if (!record) {
    if (existingReadable) {
      throw new AppError(403, 'You do not have write permission to modify community-wide or external knowledge documents.');
    }
    throw new AppError(404, 'Knowledge document not found.');
  }

  if (req.user.role !== 'MAIN_ADMIN') {
    if (req.body.communityId !== undefined && req.body.communityId !== record.communityId) {
      throw new AppError(403, 'Only Main Admin can reassign knowledge document communities.');
    }
    if (req.body.allowedRoles !== undefined) {
      throw new AppError(403, 'Only Main Admin can modify knowledge document role restrictions.');
    }
    if (req.user.role === 'BLOCK_SUB_ADMIN' && req.body.blockId !== undefined && req.body.blockId !== record.blockId) {
      throw new AppError(403, 'Block Sub-Admin cannot move or broaden knowledge document block scope.');
    }
    if (req.user.role === 'FACILITY_MANAGER' && req.body.blockId !== undefined && req.body.blockId !== record.blockId) {
      if (req.body.blockId !== null) {
        const validBlock = await Block.findOne({ blockId: req.body.blockId, communityId: req.user.communityId }).lean();
        if (!validBlock) {
          throw new AppError(403, 'Target block does not belong to your assigned community.');
        }
      }
      record.blockId = req.body.blockId;
    }
  }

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
  const writeFilter = buildKnowledgeWriteScopeFilter(req.user);
  const existingReadable = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...buildKnowledgeScopeFilter(req.user) }).lean();
  const existing = await KnowledgeDocument.findOne({ documentId: req.params.documentId, ...writeFilter }).lean();
  if (!existing) {
    if (existingReadable) {
      throw new AppError(403, 'You do not have write permission to delete community-wide or external knowledge documents.');
    }
    throw new AppError(404, 'Knowledge document not found.');
  }

  const deleted = await deleteKnowledgeDocumentWithChunks(req.params.documentId, writeFilter);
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
  const requestedMode = req.body.mode ? String(req.body.mode).toLowerCase() : 'dense';
  const adminModes = ['dense', 'semantic', 'vector', 'bm25', 'keyword', 'hybrid', 'hybrid_weighted', 'rrf'];
  const standardModes = ['dense', 'semantic', 'vector'];
  if (!['MAIN_ADMIN', 'FACILITY_MANAGER'].includes(req.user.role) && !standardModes.includes(requestedMode)) {
    throw new AppError(403, `Retrieval mode "${requestedMode}" is restricted to authorized administrators; use default semantic retrieval.`);
  }
  if (!adminModes.includes(requestedMode)) {
    throw new AppError(400, `Unsupported retrieval mode "${requestedMode}".`);
  }

  const limit = Number(req.body.limit || 6);
  const retrieved = await retrieveKnowledge(req.body.question, limit, {
    user: req.user,
    mode: requestedMode,
  });
  const graphContext = await buildGraphContext(req.user, {
    ticketId: req.body.ticketId,
    question: req.body.question,
  });
  const answer = await generateGroundedAnswer(req.body.question, retrieved, graphContext, { mode: requestedMode });

  await writeAIAudit({
    action: 'KNOWLEDGE_QUERY_ANSWERED',
    entityType: 'KnowledgeQuery',
    entityId: req.body.ticketId || 'GENERAL',
    actorId: req.user.userId,
    message: `${answer.sources.length} sources used; mode ${requestedMode}; answerMode ${answer.answerMode}; confidence ${answer.confidence}; abstained ${Boolean(answer.abstained)}.`,
  });

  ok(res, answer);
});

export const reindexKnowledgeDocument = asyncHandler(async (req, res) => {
  const writeFilter = buildKnowledgeWriteScopeFilter(req.user);
  const existingReadable = await KnowledgeDocument.findOne({
    documentId: req.params.documentId,
    ...buildKnowledgeScopeFilter(req.user),
  }).lean();
  const document = await KnowledgeDocument.findOne({
    documentId: req.params.documentId,
    ...writeFilter,
  });
  if (!document) {
    if (existingReadable) {
      throw new AppError(403, 'You do not have write permission to re-index community-wide or external knowledge documents.');
    }
    throw new AppError(404, 'Knowledge document not found.');
  }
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

const GRAPH_DISABLED_MESSAGE = 'Experimental property-graph endpoints are disabled in this runtime configuration.';

export const getGraphStats = asyncHandler(async () => {
  throw new AppError(403, GRAPH_DISABLED_MESSAGE);
});

export const extractGraphEntities = asyncHandler(async () => {
  throw new AppError(403, GRAPH_DISABLED_MESSAGE);
});

export const queryMultiHopGraph = asyncHandler(async () => {
  throw new AppError(403, GRAPH_DISABLED_MESSAGE);
});

export const bootstrapGraphFromCrm = asyncHandler(async () => {
  throw new AppError(403, GRAPH_DISABLED_MESSAGE);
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
