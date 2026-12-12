import KnowledgeChunk from '../models/KnowledgeChunk.js';
import KnowledgeDocument from '../models/KnowledgeDocument.js';
import {
  DEFAULT_EMBEDDING_DIMENSION,
  DEFAULT_EMBEDDING_MODEL,
  createEmbedding,
} from '../ai/rag/embeddingService.js';

/**
 * Inspects stored KnowledgeChunk & KnowledgeDocument records for legacy 64-d or un-indexed vectors.
 */
export async function inspectEmbeddingMigrationStatus() {
  const [totalDocs, totalChunks, legacyChunks, currentChunks] = await Promise.all([
    KnowledgeDocument.countDocuments(),
    KnowledgeChunk.countDocuments(),
    KnowledgeChunk.countDocuments({
      $or: [
        { embeddingModel: { $ne: DEFAULT_EMBEDDING_MODEL } },
        { embeddingDimension: { $ne: DEFAULT_EMBEDDING_DIMENSION } },
        { 'embedding.0': { $exists: false } },
      ],
    }),
    KnowledgeChunk.countDocuments({
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
    }),
  ]);

  return {
    targetModel: DEFAULT_EMBEDDING_MODEL,
    targetDimension: DEFAULT_EMBEDDING_DIMENSION,
    totalDocuments: totalDocs,
    totalChunks,
    currentChunks,
    legacyOrInvalidChunks: legacyChunks,
    migrationRequired: legacyChunks > 0,
  };
}

/**
 * Non-destructively migrates legacy/empty chunk embeddings to 384-d MiniLM embeddings,
 * preserving document content, chunkIds, documentIds, and authorization metadata.
 */
export async function migrateLegacyEmbeddings({ dryRun = false, batchSize = 25, onProgress = null } = {}) {
  const filter = {
    $or: [
      { embeddingModel: { $ne: DEFAULT_EMBEDDING_MODEL } },
      { embeddingDimension: { $ne: DEFAULT_EMBEDDING_DIMENSION } },
      { 'embedding.0': { $exists: false } },
    ],
  };

  const candidates = await KnowledgeChunk.find(filter).sort({ documentId: 1, chunkIndex: 1 }).lean();
  const report = {
    dryRun,
    targetModel: DEFAULT_EMBEDDING_MODEL,
    targetDimension: DEFAULT_EMBEDDING_DIMENSION,
    scanned: candidates.length,
    migrated: 0,
    failed: 0,
    errors: [],
    legacyDimensionsFound: [...new Set(candidates.map((c) => (Array.isArray(c.embedding) ? c.embedding.length : 0)))],
  };

  if (dryRun || !candidates.length) {
    return report;
  }

  const touchedDocumentIds = new Set();
  for (let i = 0; i < candidates.length; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    for (const chunk of slice) {
      try {
        const vector = await createEmbedding(chunk.content, { model: DEFAULT_EMBEDDING_MODEL });
        await KnowledgeChunk.updateOne(
          { _id: chunk._id },
          {
            $set: {
              embedding: vector,
              embeddingModel: DEFAULT_EMBEDDING_MODEL,
              embeddingDimension: vector.length,
            },
          }
        );
        touchedDocumentIds.add(chunk.documentId);
        report.migrated += 1;
      } catch (error) {
        report.failed += 1;
        report.errors.push({ chunkId: chunk.chunkId, error: error.message });
      }
    }
    if (typeof onProgress === 'function') {
      onProgress({ processed: Math.min(i + batchSize, candidates.length), total: candidates.length });
    }
  }

  if (touchedDocumentIds.size > 0) {
    await KnowledgeDocument.updateMany(
      { documentId: { $in: [...touchedDocumentIds] } },
      {
        $set: {
          embeddingModel: DEFAULT_EMBEDDING_MODEL,
          embeddingDimension: DEFAULT_EMBEDDING_DIMENSION,
          indexingStatus: 'INDEXED',
          indexingError: null,
          indexedAt: new Date(),
        },
      }
    );
  }

  return report;
}
