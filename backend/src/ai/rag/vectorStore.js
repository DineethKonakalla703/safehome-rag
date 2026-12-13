import KnowledgeChunk from '../../models/KnowledgeChunk.js';
import { DEFAULT_EMBEDDING_DIMENSION, DEFAULT_EMBEDDING_MODEL } from './embeddingService.js';

const STOPWORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'for', 'to', 'of', 'in', 'and', 'or', 'a', 'an',
  'are', 'was', 'were', 'be', 'been', 'being', 'by', 'with', 'from', 'that', 'this',
  'it', 'as', 'if', 'can', 'do', 'does', 'did', 'how', 'what', 'when', 'where', 'who',
]);

export const RETRIEVAL_CONFIG = {
  // Selected via dev split benchmark (nDCG@5=0.9827, Recall@5=0.9861, P@1=1.0000, zero weight hyperparameters)
  defaultMode: 'dense',
  // Candidate retrieval floor keeps candidates inspectable without altering downstream ranking.
  denseCandidateThreshold: Number(process.env.RAG_CANDIDATE_THRESHOLD || 0.1),
  // Production answer abstention threshold selected strictly on dev split (max unanswerable dense score = 0.4259 -> 0.45 margin).
  denseAbstentionThreshold: Number(process.env.RAG_ABSTENTION_THRESHOLD || 0.45),
  bm25AbstentionThreshold: Number(process.env.RAG_BM25_ABSTENTION_THRESHOLD || 1.2),
  keywordAbstentionThreshold: Number(process.env.RAG_KEYWORD_ABSTENTION_THRESHOLD || 0.3),
  bm25K1: 1.5,
  bm25B: 0.75,
  hybridBm25Weight: 0.25,
  hybridDenseWeight: 0.75,
  rrfK: 60,
  rrfBm25Weight: 1.0,
  rrfDenseWeight: 1.0,
};

export function tokenize(value) {
  const matches = String(value || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  return matches.filter((tok) => (tok.length >= 2 || /^\d+$/.test(tok)) && !STOPWORDS.has(tok));
}

const terms = (value) => new Set(String(value || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []);

export function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || !vecA.length || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dotProduct / denom : 0;
}

/**
 * MongoDB query filter enforcing community, block, and role isolation BEFORE any ranking runs.
 */
export function buildKnowledgeScopeFilter(user) {
  if (!user || user.role === 'MAIN_ADMIN') return {};

  const andClauses = [
    {
      $or: [
        { communityId: null },
        { communityId: { $exists: false } },
        ...(user.communityId ? [{ communityId: user.communityId }] : []),
      ],
    },
    {
      $or: [
        { blockId: null },
        { blockId: { $exists: false } },
        ...(user.blockId ? [{ blockId: user.blockId }] : []),
      ],
    },
    {
      $or: [
        { allowedRoles: { $exists: false } },
        { allowedRoles: { $size: 0 } },
        ...(user.role ? [{ allowedRoles: user.role }] : []),
      ],
    },
  ];

  return { $and: andClauses };
}

/**
 * MongoDB query filter enforcing community, block, and role isolation for WRITE/UPDATE/DELETE operations.
 * Separates read visibility (community-wide SOPs readable by block admins) from write authority:
 * BLOCK_SUB_ADMIN can only mutate documents scoped explicitly to their assigned community + block.
 */
export function buildKnowledgeWriteScopeFilter(user) {
  if (!user) return { _id: null };
  if (user.role === 'MAIN_ADMIN') return {};

  const roleClause = {
    $or: [
      { allowedRoles: { $exists: false } },
      { allowedRoles: { $size: 0 } },
      { allowedRoles: user.role },
    ],
  };

  if (user.role === 'FACILITY_MANAGER') {
    if (!user.communityId) return { _id: null };
    return {
      $and: [
        { communityId: user.communityId },
        roleClause,
      ],
    };
  }

  if (user.role === 'BLOCK_SUB_ADMIN') {
    if (!user.communityId || !user.blockId) return { _id: null };
    return {
      $and: [
        { communityId: user.communityId },
        { blockId: user.blockId },
        roleClause,
      ],
    };
  }

  return { _id: null };
}

/**
 * Equivalent in-memory authorization check so offline benchmarks and unit tests enforce identical isolation.
 */
export function isChunkAuthorizedForUser(chunk, user) {
  if (!user || user.role === 'MAIN_ADMIN') return true;
  if (chunk.communityId && chunk.communityId !== user.communityId) return false;
  if (chunk.blockId && chunk.blockId !== user.blockId) return false;
  const roles = Array.isArray(chunk.allowedRoles) ? chunk.allowedRoles : [];
  if (roles.length > 0 && !roles.includes(user.role)) return false;
  return true;
}

function isCompatibleVector(chunkEmbedding, queryVector, expectedModel = null) {
  if (!Array.isArray(queryVector) || !queryVector.length) return false;
  if (!Array.isArray(chunkEmbedding) || chunkEmbedding.length !== queryVector.length) return false;
  if (expectedModel && chunkEmbedding._model && chunkEmbedding._model !== expectedModel) return false;
  return true;
}

function computeBm25Scores(query, chunks) {
  const queryTokens = tokenize(query);
  if (!queryTokens.length || !chunks.length) return chunks.map(() => 0);

  const uniqueQueryTokens = [...new Set(queryTokens)];
  const docTokensList = chunks.map((c) => tokenize(`${c.sourceTitle || c.metadata?.title || ''} ${c.content || ''}`));
  const docLengths = docTokensList.map((t) => t.length || 1);
  const avgdl = docLengths.reduce((acc, n) => acc + n, 0) / chunks.length || 1;
  const N = chunks.length;

  const df = new Map();
  for (const qt of uniqueQueryTokens) {
    let count = 0;
    for (const dt of docTokensList) {
      if (dt.includes(qt)) count += 1;
    }
    df.set(qt, count);
  }

  const k1 = RETRIEVAL_CONFIG.bm25K1;
  const b = RETRIEVAL_CONFIG.bm25B;

  return docTokensList.map((tokens, idx) => {
    const tf = new Map();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) || 0) + 1);

    let score = 0;
    const dl = docLengths[idx];
    for (const qt of queryTokens) {
      const freq = tf.get(qt) || 0;
      if (!freq) continue;
      const docFreq = df.get(qt) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = freq * (k1 + 1);
      const den = freq + k1 * (1 - b + b * (dl / avgdl));
      score += idf * (num / den);
    }
    return score;
  });
}

/**
 * Pure ranking engine used identically by BOTH production retrieval and the evaluation harness.
 */
export function rankChunks({
  chunks = [],
  query = '',
  queryVector = [],
  user = null,
  limit = 6,
  mode = RETRIEVAL_CONFIG.defaultMode,
  expectedModel = DEFAULT_EMBEDDING_MODEL,
  bm25Weight = RETRIEVAL_CONFIG.hybridBm25Weight,
  denseWeight = RETRIEVAL_CONFIG.hybridDenseWeight,
  rrfK = RETRIEVAL_CONFIG.rrfK,
} = {}) {
  const authorizedChunks = user ? chunks.filter((chunk) => isChunkAuthorizedForUser(chunk, user)) : chunks;
  if (!authorizedChunks.length) return [];

  const normalizedMode = String(mode || RETRIEVAL_CONFIG.defaultMode).toLowerCase();
  const queryTerms = terms(query);
  const hasVector = Array.isArray(queryVector) && queryVector.length > 0;
  const bm25Raw = computeBm25Scores(query, authorizedChunks);
  const maxBm25 = Math.max(0, ...bm25Raw);

  const scored = authorizedChunks.map((chunk, idx) => {
    const contentTerms = terms(chunk.content);
    const lexicalMatches = [...queryTerms].filter((t) => contentTerms.has(t)).length;
    const keywordScore = queryTerms.size ? lexicalMatches / queryTerms.size : 0;
    const bm25Score = bm25Raw[idx];
    const bm25Normalized = maxBm25 > 0 ? bm25Score / maxBm25 : 0;

    let denseScore = 0;
    const chunkVec = normalizedMode === 'legacy_hash' ? chunk.legacyHashEmbedding : chunk.embedding;
    const modelCompatible =
      normalizedMode === 'legacy_hash'
        ? isCompatibleVector(chunkVec, queryVector)
        : isCompatibleVector(chunkVec, queryVector) &&
          (!chunk.embeddingDimension || chunk.embeddingDimension === queryVector.length) &&
          (!expectedModel || !chunk.embeddingModel || chunk.embeddingModel === expectedModel);

    if (hasVector && modelCompatible) {
      denseScore = Math.max(0, cosineSimilarity(queryVector, chunkVec));
    }

    return {
      ...chunk,
      keywordScore: Number(keywordScore.toFixed(6)),
      bm25Score: Number(bm25Score.toFixed(6)),
      bm25Normalized: Number(bm25Normalized.toFixed(6)),
      vectorScore: Number(denseScore.toFixed(6)),
      denseScore: Number(denseScore.toFixed(6)),
      rawScore: 0,
      score: 0,
      matchType: normalizedMode,
    };
  });

  if (normalizedMode === 'keyword') {
    return scored
      .map((item) => ({ ...item, score: Number(item.keywordScore.toFixed(4)) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  if (normalizedMode === 'bm25') {
    return scored
      .map((item) => ({ ...item, score: Number(item.bm25Score.toFixed(4)) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  if (normalizedMode === 'legacy_hash' || normalizedMode === 'dense' || normalizedMode === 'semantic' || normalizedMode === 'vector') {
    const candidateThreshold = normalizedMode === 'legacy_hash' ? 0.01 : RETRIEVAL_CONFIG.denseCandidateThreshold;
    return scored
      .map((item) => ({ ...item, score: Number(item.denseScore.toFixed(4)) }))
      .filter((item) => item.score > candidateThreshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  if (normalizedMode === 'hybrid_weighted' || normalizedMode === 'hybrid') {
    return scored
      .map((item) => {
        const combined = hasVector
          ? bm25Weight * item.bm25Normalized + denseWeight * item.denseScore
          : item.bm25Normalized;
        return {
          ...item,
          score: Number(combined.toFixed(4)),
          matchType: item.bm25Score > 0 && item.denseScore > 0 ? 'hybrid_weighted' : item.denseScore > 0 ? 'dense' : 'bm25',
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  // Default: Reciprocal Rank Fusion (RRF) across BM25 and Dense MiniLM rankings
  const bm25Ranked = [...scored]
    .filter((item) => item.bm25Score > 0)
    .sort((a, b) => b.bm25Score - a.bm25Score);
  const bm25RankMap = new Map(bm25Ranked.map((item, idx) => [item.chunkId, idx + 1]));

  const denseRanked = [...scored]
    .filter((item) => item.denseScore > 0.05)
    .sort((a, b) => b.denseScore - a.denseScore);
  const denseRankMap = new Map(denseRanked.map((item, idx) => [item.chunkId, idx + 1]));

  return scored
    .map((item) => {
      const rBm25 = bm25RankMap.get(item.chunkId);
      const rDense = denseRankMap.get(item.chunkId);
      const rrfScore =
        (rBm25 ? RETRIEVAL_CONFIG.rrfBm25Weight / (rrfK + rBm25) : 0) +
        (rDense ? RETRIEVAL_CONFIG.rrfDenseWeight / (rrfK + rDense) : 0);
      return {
        ...item,
        bm25Rank: rBm25 || null,
        denseRank: rDense || null,
        score: Number(rrfScore.toFixed(6)),
        matchType: rBm25 && rDense ? 'rrf_hybrid' : rDense ? 'rrf_dense' : 'rrf_bm25',
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export async function keywordSearch(query, limit = 6, { user = null } = {}) {
  const chunks = await KnowledgeChunk.find(buildKnowledgeScopeFilter(user)).lean();
  return rankChunks({ chunks, query, user, limit, mode: 'keyword' });
}

export async function vectorSearch(embedding, limit = 6, { user = null } = {}) {
  if (!Array.isArray(embedding) || !embedding.length) return [];
  const indexName = process.env.MONGODB_VECTOR_INDEX_NAME || 'knowledge_vector_index';
  const atlasEnabled = process.env.VECTOR_SEARCH_ENABLED === 'true';
  const scopeFilter = buildKnowledgeScopeFilter(user);

  if (atlasEnabled) {
    try {
      const results = await KnowledgeChunk.aggregate([
        {
          $vectorSearch: {
            index: indexName,
            path: 'embedding',
            queryVector: embedding,
            numCandidates: limit * 10,
            limit: limit * 3,
          },
        },
        ...(Object.keys(scopeFilter).length ? [{ $match: scopeFilter }] : []),
        {
          $match: {
            embeddingDimension: embedding.length,
          },
        },
        { $limit: limit },
      ]);
      return results.map((r) => ({ ...r, vectorScore: r.score || 0.85, score: r.score || 0.85, matchType: 'atlas-vector' }));
    } catch (error) {
      console.warn(`Atlas vector search failed (${error.message}); using scoped in-memory cosine similarity.`);
    }
  }

  const chunks = await KnowledgeChunk.find({
    ...scopeFilter,
    embeddingDimension: embedding.length,
    'embedding.0': { $exists: true },
  }).lean();

  return rankChunks({ chunks, queryVector: embedding, user, limit, mode: 'dense' });
}

export async function hybridSearch({
  query,
  queryVector = [],
  user = null,
  limit = 6,
  mode = RETRIEVAL_CONFIG.defaultMode,
} = {}) {
  const chunks = await KnowledgeChunk.find(buildKnowledgeScopeFilter(user)).lean();
  if (!chunks.length) return [];
  return rankChunks({
    chunks,
    query,
    queryVector,
    user,
    limit,
    mode,
    expectedModel: DEFAULT_EMBEDDING_MODEL,
  });
}
