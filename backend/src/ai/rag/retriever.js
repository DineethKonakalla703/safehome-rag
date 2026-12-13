import KnowledgeDocument from '../../models/KnowledgeDocument.js';
import { AppError } from '../../utils/http.js';
import { DEFAULT_EMBEDDING_DIMENSION, DEFAULT_EMBEDDING_MODEL, createEmbedding } from './embeddingService.js';
import { RETRIEVAL_CONFIG, buildKnowledgeScopeFilter, hybridSearch } from './vectorStore.js';

export function evaluateRetrievalAbstention({
  retrieved = [],
  mode = RETRIEVAL_CONFIG.defaultMode,
  abstentionThreshold = null,
} = {}) {
  const normalizedMode = String(mode || RETRIEVAL_CONFIG.defaultMode).toLowerCase();
  const isLexicalOnly = ['bm25', 'keyword'].includes(normalizedMode);
  const threshold =
    abstentionThreshold !== null && abstentionThreshold !== undefined
      ? Number(abstentionThreshold)
      : normalizedMode === 'bm25'
      ? RETRIEVAL_CONFIG.bm25AbstentionThreshold
      : normalizedMode === 'keyword'
      ? RETRIEVAL_CONFIG.keywordAbstentionThreshold
      : RETRIEVAL_CONFIG.denseAbstentionThreshold;

  if (!Array.isArray(retrieved) || !retrieved.length) {
    return {
      shouldAbstain: true,
      reason: 'NO_AUTHORIZED_PASSAGES',
      threshold,
      topScore: 0,
      acceptedChunks: [],
      rejectedCandidateCount: 0,
    };
  }

  const relevanceValue = (item) => {
    if (normalizedMode === 'bm25') return Number(item.bm25Score ?? item.score ?? 0);
    if (normalizedMode === 'keyword') return Number(item.keywordScore ?? item.score ?? 0);
    // For dense and dense-backed hybrid modes, gate abstention on genuine MiniLM cosine similarity.
    return Number(item.denseScore ?? item.vectorScore ?? item.score ?? 0);
  };

  const acceptedChunks = retrieved.filter((item) => relevanceValue(item) >= threshold);
  const topScore = retrieved.reduce((max, item) => Math.max(max, relevanceValue(item)), 0);

  if (!acceptedChunks.length) {
    return {
      shouldAbstain: true,
      reason: isLexicalOnly ? 'BELOW_LEXICAL_THRESHOLD' : 'BELOW_RELEVANCE_THRESHOLD',
      threshold,
      topScore: Number(topScore.toFixed(4)),
      acceptedChunks: [],
      rejectedCandidateCount: retrieved.length,
    };
  }

  return {
    shouldAbstain: false,
    reason: 'SUFFICIENT_RELEVANCE',
    threshold,
    topScore: Number(topScore.toFixed(4)),
    acceptedChunks,
    rejectedCandidateCount: retrieved.length - acceptedChunks.length,
  };
}

export async function retrieveKnowledge(
  question,
  limit = 6,
  { user = null, mode = RETRIEVAL_CONFIG.defaultMode, allowExperimentalMode = false } = {}
) {
  const normalizedMode = String(mode || RETRIEVAL_CONFIG.defaultMode).toLowerCase();
  if ((normalizedMode === 'legacy_hash' || normalizedMode === 'graph') && !allowExperimentalMode) {
    throw new AppError(403, `Experimental retrieval mode "${normalizedMode}" is disabled in production queries.`);
  }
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
