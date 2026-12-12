import KnowledgeChunk from '../../models/KnowledgeChunk.js';
import KnowledgeDocument from '../../models/KnowledgeDocument.js';
import { nextPublicId } from '../../utils/http.js';
import {
  DEFAULT_EMBEDDING_DIMENSION,
  DEFAULT_EMBEDDING_MODEL,
  createEmbedding,
} from './embeddingService.js';
import { computeContentHash, splitText } from './textExtractor.js';
import { knowledgeGraphPipeline } from '../graph/knowledgeGraphPipeline.js';

export async function ingestKnowledgeDocument(document, options = {}) {
  const contentHash = computeContentHash(document.content);
  const existingCount = await KnowledgeChunk.countDocuments({
    documentId: document.documentId,
    embeddingModel: DEFAULT_EMBEDDING_MODEL,
    embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
  });

  // Incremental re-index guard: skip re-embedding when contentHash and model match unless forced.
  if (
    !options.forceReindex &&
    document.indexingStatus === 'INDEXED' &&
    document.contentHash === contentHash &&
    document.embeddingModel === DEFAULT_EMBEDDING_MODEL &&
    document.embeddingDimension === DEFAULT_EMBEDDING_DIMENSION &&
    existingCount > 0
  ) {
    return KnowledgeChunk.find({ documentId: document.documentId }).sort({ chunkIndex: 1 }).lean();
  }

  const textChunks = splitText(document.content, options.chunkOptions || { maxLength: 750, overlapWords: 20 });
  if (!textChunks.length) {
    document.indexingStatus = 'FAILED';
    document.indexingError = 'Document content produced zero indexable chunks.';
    await document.save();
    return [];
  }

  try {
    // Generate all embeddings BEFORE deleting existing chunks so partial failures don't destroy indexed data.
    const prepared = [];
    for (let i = 0; i < textChunks.length; i += 1) {
      const content = textChunks[i];
      const embedding = await createEmbedding(content);
      prepared.push({
        chunkIndex: i,
        content,
        chunkHash: computeContentHash(content),
        tokenCount: (content.match(/[a-z0-9]+/gi) || []).length,
        embedding,
        embeddingModel: DEFAULT_EMBEDDING_MODEL,
        embeddingDimension: embedding.length,
        metadata: {
          title: document.title,
          category: document.category,
          type: document.type,
          communityId: document.communityId || null,
          blockId: document.blockId || null,
          allowedRoles: Array.isArray(document.allowedRoles) ? document.allowedRoles : [],
        },
        sourceTitle: document.title,
        sourceType: document.type,
        communityId: document.communityId || null,
        blockId: document.blockId || null,
        allowedRoles: Array.isArray(document.allowedRoles) ? document.allowedRoles : [],
      });
    }

    await KnowledgeChunk.deleteMany({ documentId: document.documentId });
    const createdChunks = [];
    for (const item of prepared) {
      const chunkId = await nextPublicId(KnowledgeChunk, 'chunkId', 'KCH');
      createdChunks.push(
        await KnowledgeChunk.create({
          chunkId,
          documentId: document.documentId,
          ...item,
        })
      );
    }

    document.contentHash = contentHash;
    document.indexingStatus = 'INDEXED';
    document.indexingError = null;
    document.indexedAt = new Date();
    document.chunkCount = createdChunks.length;
    document.embeddingModel = DEFAULT_EMBEDDING_MODEL;
    document.embeddingDimension = DEFAULT_EMBEDDING_DIMENSION;
    await document.save();

    try {
      await knowledgeGraphPipeline.ingestTextIntoGraph(document.content, document, options);
    } catch (err) {
      console.warn(`Experimental knowledge graph extraction skipped: ${err.message}`);
    }

    return createdChunks;
  } catch (error) {
    document.indexingStatus = 'FAILED';
    document.indexingError = error.message;
    await document.save();
    throw error;
  }
}

export async function deleteKnowledgeDocumentWithChunks(documentId) {
  const doc = await KnowledgeDocument.findOneAndDelete({ documentId });
  if (!doc) return null;
  const chunkRes = await KnowledgeChunk.deleteMany({ documentId });
  return { document: doc, deletedChunks: chunkRes.deletedCount || 0 };
}
