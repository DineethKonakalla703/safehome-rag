import crypto from 'node:crypto';
import { AppError } from '../../utils/http.js';

export const DEFAULT_EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2';
export const DEFAULT_EMBEDDING_DIMENSION = Number(process.env.EMBEDDING_DIMENSION || 384);
export const LEGACY_HASH_MODEL = 'feature-hash-v1';
export const LEGACY_HASH_DIMENSION = 64;

let extractorPromise = null;
let loadedModelId = null;
let lastLoadError = null;
let isInitialized = false;

/**
 * Legacy MD5 signed random-projection hash baseline (64-d).
 * Retained ONLY for reproducible comparative benchmarking against genuine semantic embeddings.
 * Never used as a silent fallback in production semantic search.
 */
export function createLegacyHashEmbedding(text, dimensions = LEGACY_HASH_DIMENSION) {
  const vector = new Array(dimensions).fill(0);
  const words = String(text || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  if (!words.length) return vector;

  for (const word of words) {
    const hash = crypto.createHash('md5').update(word).digest();
    const index = hash.readUInt16BE(0) % dimensions;
    const sign = hash.readUInt8(2) % 2 === 0 ? 1 : -1;
    vector[index] += sign;
  }

  const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
  return norm > 0 ? vector.map((val) => Number((val / norm).toFixed(6))) : vector;
}

async function getExtractor(modelId = DEFAULT_EMBEDDING_MODEL) {
  if (extractorPromise && loadedModelId === modelId) {
    return extractorPromise;
  }

  loadedModelId = modelId;
  lastLoadError = null;
  extractorPromise = (async () => {
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      if (process.env.HF_LOCAL_FILES_ONLY === 'true') {
        env.allowRemoteModels = false;
      }
      const extractor = await pipeline('feature-extraction', modelId);
      isInitialized = true;
      return extractor;
    } catch (error) {
      extractorPromise = null;
      isInitialized = false;
      lastLoadError = error.message;
      throw new AppError(
        503,
        `Semantic embedding model "${modelId}" failed to initialize: ${error.message}`
      );
    }
  })();

  return extractorPromise;
}

/**
 * Computes a genuine 384-dimensional L2-normalized mean-pooled semantic embedding.
 * Throws explicitly on model/inference error (never silently falls back to MD5 hash vectors).
 */
export async function createEmbedding(text, { model = DEFAULT_EMBEDDING_MODEL } = {}) {
  const normalizedInput = String(text || '').trim();
  if (!normalizedInput) {
    throw new AppError(400, 'Cannot generate embedding for empty text.');
  }

  const extractor = await getExtractor(model);
  try {
    const output = await extractor(normalizedInput, { pooling: 'mean', normalize: true });
    const vector = Array.from(output.data, (val) => Number(val));

    if (vector.length !== DEFAULT_EMBEDDING_DIMENSION || vector.some((val) => !Number.isFinite(val))) {
      throw new AppError(
        500,
        `Unexpected embedding shape from model "${model}": got length ${vector.length}, expected ${DEFAULT_EMBEDDING_DIMENSION}.`
      );
    }
    return vector;
  } catch (error) {
    if (error instanceof AppError) throw error;
    lastLoadError = error.message;
    throw new AppError(503, `Embedding inference failed for model "${model}": ${error.message}`);
  }
}

export async function createEmbeddingsBatch(texts = [], options = {}) {
  const vectors = [];
  for (const text of texts) {
    vectors.push(await createEmbedding(text, options));
  }
  return vectors;
}

export function embeddingStatus() {
  return {
    provider: '@huggingface/transformers',
    model: DEFAULT_EMBEDDING_MODEL,
    dimension: DEFAULT_EMBEDDING_DIMENSION,
    pooling: 'mean',
    normalized: true,
    enabled: true,
    initialized: isInitialized,
    atlasVectorSearchEnabled: process.env.VECTOR_SEARCH_ENABLED === 'true',
    vectorIndex: process.env.MONGODB_VECTOR_INDEX_NAME || 'knowledge_vector_index',
    fallbackToHashDisabled: true,
    legacyBaselineModel: LEGACY_HASH_MODEL,
    lastError: lastLoadError,
    message: isInitialized
      ? `Semantic MiniLM (${DEFAULT_EMBEDDING_MODEL}, ${DEFAULT_EMBEDDING_DIMENSION}-d) initialized.`
      : `Semantic MiniLM (${DEFAULT_EMBEDDING_MODEL}, ${DEFAULT_EMBEDDING_DIMENSION}-d) configured (lazy-loaded on first request).`,
  };
}
