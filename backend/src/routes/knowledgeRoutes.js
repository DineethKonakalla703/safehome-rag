import { Router } from 'express';
import {
  createKnowledgeDocument,
  updateKnowledgeDocument,
  deleteKnowledgeDocument,
  getKnowledgeChunks,
  getKnowledgeDocument,
  listKnowledgeDocuments,
  queryKnowledge,
  reindexKnowledgeDocument,
  getGraphStats,
  extractGraphEntities,
  queryMultiHopGraph,
  bootstrapGraphFromCrm,
  runRagasEvaluation,
  getLatestRagasEvaluation,
} from '../controllers/knowledgeController.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { knowledgeQuerySchema } from '../validation/schemas.js';

const router = Router();
router.use(authenticate);

// Core Knowledge Document CRUD
router.post('/documents', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'), createKnowledgeDocument);
router.get('/documents', listKnowledgeDocuments);
router.get('/documents/:documentId', getKnowledgeDocument);
router.patch('/documents/:documentId', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'), updateKnowledgeDocument);
router.delete('/documents/:documentId', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'), deleteKnowledgeDocument);
router.post('/documents/:documentId/reindex', authorize('MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'FACILITY_MANAGER'), reindexKnowledgeDocument);
router.get('/chunks/:documentId', getKnowledgeChunks);
router.post('/query', validate(knowledgeQuerySchema), queryKnowledge);

// Experimental Property Graph endpoints (embedded prototype; live Neo4j driver not verified)
router.get('/graph/stats', getGraphStats);
router.post('/graph/extract', extractGraphEntities);
router.post('/graph/query', queryMultiHopGraph);
router.post('/graph/bootstrap', authorize('MAIN_ADMIN', 'FACILITY_MANAGER'), bootstrapGraphFromCrm);

// Custom SafeHome JS Heuristic Evaluation endpoints (not official Python `ragas` library)
router.post('/evaluation/ragas', authorize('MAIN_ADMIN', 'FACILITY_MANAGER'), runRagasEvaluation);
router.get('/evaluation/latest', getLatestRagasEvaluation);

export default router;
