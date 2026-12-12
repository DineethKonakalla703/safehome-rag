import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import request from 'supertest';
import app from '../server.js';
import KnowledgeChunk from '../models/KnowledgeChunk.js';
import KnowledgeDocument from '../models/KnowledgeDocument.js';
import {
  DEFAULT_EMBEDDING_DIMENSION,
  DEFAULT_EMBEDDING_MODEL,
  createLegacyHashEmbedding,
} from '../ai/rag/embeddingService.js';
import {
  inspectEmbeddingMigrationStatus,
  migrateLegacyEmbeddings,
} from '../services/embeddingMigrationService.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from './helpers/testDb.js';

let fx;

before(async () => {
  await connectTestDb();
});

beforeEach(async () => {
  fx = await seedBaselineFixtures();
});

after(async () => {
  await disconnectTestDb();
});

test('RAG Ingestion, CRUD, Incremental Reindex, and 384-d Semantic Retrieval', async () => {
  const createRes = await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Block A Riser Isolation SOP',
      type: 'SOP',
      category: 'Plumbing',
      content: 'Shut the blue domestic water valve in Block A shaft before touching pump switches.',
    });
  assert.equal(createRes.status, 201);
  const docId = createRes.body.data.documentId;
  assert.equal(createRes.body.data.embeddingModel, DEFAULT_EMBEDDING_MODEL);
  assert.equal(createRes.body.data.embeddingDimension, DEFAULT_EMBEDDING_DIMENSION);

  const chunksInDb = await KnowledgeChunk.find({ documentId: docId }).lean();
  assert.ok(chunksInDb.length >= 1);
  assert.equal(chunksInDb[0].embedding.length, 384);
  assert.equal(chunksInDb[0].embeddingModel, 'Xenova/all-MiniLM-L6-v2');

  // Paraphrased semantic query
  const queryRes = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'How do technicians turn off drinking water in tower A safely?' });
  assert.equal(queryRes.status, 200);
  assert.ok(queryRes.body.data.sources.some((s) => s.documentId === docId));

  // PATCH updates & reindexes
  const updateRes = await request(app)
    .patch(`/api/knowledge/documents/${docId}`)
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      content: 'Turn off the blue domestic water valve and hang a yellow tag in Block A pump shaft.',
    });
  assert.equal(updateRes.status, 200);
  const updatedChunks = await KnowledgeChunk.find({ documentId: docId }).lean();
  assert.match(updatedChunks[0].content, /yellow tag/);

  // DELETE removes document and chunks
  const delRes = await request(app)
    .delete(`/api/knowledge/documents/${docId}`)
    .set('Authorization', `Bearer ${fx.tokens.U001}`);
  assert.equal(delRes.status, 200);
  assert.equal(await KnowledgeDocument.countDocuments({ documentId: docId }), 0);
  assert.equal(await KnowledgeChunk.countDocuments({ documentId: docId }), 0);
});

test('RAG Authorization Isolation: cross-block & role-restricted knowledge excluded BEFORE ranking', async () => {
  // Block B restricted doc
  await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Block B Confidential Rooftop Locker Key Code',
      type: 'Security',
      blockId: 'B002',
      content: 'The confidential Block B pump room keypad passcode is SECRET-99881.',
    });

  // Admin-only doc
  await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Management Committee Audit Banking Procedure',
      type: 'Finance',
      allowedRoles: ['MAIN_ADMIN'],
      content: 'RWA reserve signatory authorization key is ADMIN-VAULT-441.',
    });

  // Community-wide doc visible to Resident U101 (Block B001)
  await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Community Gym Hours',
      type: 'Policy',
      content: 'Clubhouse gym opens daily from 6 AM to 10 PM.',
    });

  // Resident U101 (Block A) queries about Block B confidential passcode -> must NOT retrieve Block B doc or secret
  const crossBlockQuery = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'What is the Block B pump room keypad passcode?' });
  assert.equal(crossBlockQuery.status, 200);
  assert.ok(
    crossBlockQuery.body.data.sources.every((s) => s.title !== 'Block B Confidential Rooftop Locker Key Code'),
    'Block B restricted doc must never be returned to Block A resident'
  );
  assert.doesNotMatch(crossBlockQuery.body.data.answer, /SECRET-99881/);

  // Resident U101 lists documents -> sees only Gym Hours (community-wide), NOT Block B or Admin-only
  const listRes = await request(app)
    .get('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U101}`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.length, 1);
  assert.equal(listRes.body.data[0].title, 'Community Gym Hours');

  // Resident U102 (Block B) CAN retrieve Block B doc, still NOT Admin-only doc
  const bResQuery = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U102}`)
    .send({ question: 'What is the Block B pump room keypad passcode?' });
  assert.equal(bResQuery.status, 200);
  assert.ok(
    bResQuery.body.data.sources.some((s) => s.title === 'Block B Confidential Rooftop Locker Key Code')
  );

  const adminVaultQuery = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U102}`)
    .send({ question: 'What is the RWA reserve signatory authorization key?' });
  assert.equal(adminVaultQuery.status, 200);
  assert.ok(
    adminVaultQuery.body.data.sources.every((s) => s.title !== 'Management Committee Audit Banking Procedure')
  );
  assert.doesNotMatch(adminVaultQuery.body.data.answer, /ADMIN-VAULT-441/);
});

test('Safe Embedding Migration: upgrades legacy 64-d MD5 hash vectors to 384-d MiniLM without data loss', async () => {
  await KnowledgeDocument.create({
    documentId: 'KDOC_LEG_1',
    title: 'Legacy Generator Rules',
    type: 'Policy',
    content: 'Generator runs weekly on Wednesdays at 11 AM.',
    uploadedBy: 'U001',
    indexingStatus: 'INDEXED',
    embeddingModel: 'feature-hash-v1',
    embeddingDimension: 64,
    chunkCount: 1,
  });

  const legacyVec = createLegacyHashEmbedding('Generator runs weekly on Wednesdays at 11 AM.');
  assert.equal(legacyVec.length, 64);

  await KnowledgeChunk.create({
    chunkId: 'KCH_LEG_1',
    documentId: 'KDOC_LEG_1',
    chunkIndex: 0,
    content: 'Generator runs weekly on Wednesdays at 11 AM.',
    embedding: legacyVec,
    embeddingModel: 'feature-hash-v1',
    embeddingDimension: 64,
    sourceTitle: 'Legacy Generator Rules',
    sourceType: 'Policy',
  });

  const beforeStatus = await inspectEmbeddingMigrationStatus();
  assert.equal(beforeStatus.migrationRequired, true);
  assert.equal(beforeStatus.legacyOrInvalidChunks, 1);

  const dryRunReport = await migrateLegacyEmbeddings({ dryRun: true });
  assert.equal(dryRunReport.scanned, 1);
  assert.equal(dryRunReport.migrated, 0);
  assert.deepEqual(dryRunReport.legacyDimensionsFound, [64]);

  const migReport = await migrateLegacyEmbeddings({ dryRun: false });
  assert.equal(migReport.migrated, 1);
  assert.equal(migReport.failed, 0);

  const upgradedChunk = await KnowledgeChunk.findOne({ chunkId: 'KCH_LEG_1' }).lean();
  assert.equal(upgradedChunk.content, 'Generator runs weekly on Wednesdays at 11 AM.');
  assert.equal(upgradedChunk.embeddingModel, 'Xenova/all-MiniLM-L6-v2');
  assert.equal(upgradedChunk.embeddingDimension, 384);
  assert.equal(upgradedChunk.embedding.length, 384);

  const afterStatus = await inspectEmbeddingMigrationStatus();
  assert.equal(afterStatus.migrationRequired, false);
  assert.equal(afterStatus.currentChunks, 1);
});
