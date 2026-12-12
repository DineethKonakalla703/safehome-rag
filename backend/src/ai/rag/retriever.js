import KnowledgeDocument from '../../models/KnowledgeDocument.js';
import { DEFAULT_EMBEDDING_DIMENSION, DEFAULT_EMBEDDING_MODEL, createEmbedding } from './embeddingService.js';
import { RETRIEVAL_CONFIG, buildKnowledgeScopeFilter, hybridSearch } from './vectorStore.js';

export async function retrieveKnowledge(question, limit = 6, { user = null, mode = RETRIEVAL_CONFIG.defaultMode } = {}) {
  const normalizedMode = String(mode || RETRIEVAL_CONFIG.defaultMode).toLowerCase();
  const needsEmbedding = !['keyword', 'bm25'].includes(normalizedMode);

  let queryVector = [];
  if (needsEmbedding) {
    queryVector = await createEmbedding(question, { model: DEFAULT_EMBEDDING_MODEL });
  }

  const chunks = await hybridSearch({
    query: question,
    queryVector,
    user,
    limit,
    mode: normalizedMode,
  });

  if (!chunks.length) return [];

  const ids = [...new Set(chunks.map((item) => item.documentId))];
  const documents = await KnowledgeDocument.find({
    documentId: { $in: ids },
    ...buildKnowledgeScopeFilter(user),
  }).lean();
  const documentMap = new Map(documents.map((item) => [item.documentId, item]));

  return chunks
    .map((chunk) => ({
      ...chunk,
      embeddingModel: chunk.embeddingModel || DEFAULT_EMBEDDING_MODEL,
      embeddingDimension: chunk.embeddingDimension || DEFAULT_EMBEDDING_DIMENSION,
      document: documentMap.get(chunk.documentId),
    }))
    .filter((item) => item.document);
}
