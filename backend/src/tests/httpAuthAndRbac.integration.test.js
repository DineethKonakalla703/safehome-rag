import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../server.js';
import AmenityBooking from '../models/AmenityBooking.js';
import Resident from '../models/Resident.js';
import Ticket from '../models/Ticket.js';
import User from '../models/User.js';
import Visitor from '../models/Visitor.js';
import WorkOrder from '../models/WorkOrder.js';
import {
  assertIsolatedTestUri,
  connectTestDb,
  disconnectTestDb,
  seedBaselineFixtures,
} from './helpers/testDb.js';

let fx;

before(async () => {
  assert.throws(() => assertIsolatedTestUri('mongodb+srv://prod.example.net/db'), /SAFETY BLOCK/);
  assert.throws(() => assertIsolatedTestUri('mongodb://10.0.0.5:27017/db'), /SAFETY BLOCK/);
  await connectTestDb();
});

beforeEach(async () => {
  fx = await seedBaselineFixtures();
});

after(async () => {
  await disconnectTestDb();
});

test('HTTP Auth: login, /me, expired JWT rejection, and inactive user rejection', async () => {
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email: 'priya@test.safehome.local', password: 'Password@123' });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.body.data.token);
  assert.equal(loginRes.body.data.user.userId, 'U101');

  const meRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${loginRes.body.data.token}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.data.role, 'RESIDENT');

  // Expired JWT
  const expiredToken = jwt.sign(
    { userId: 'U101', role: 'RESIDENT', communityId: 'C001' },
    process.env.JWT_SECRET,
    { expiresIn: -10 }
  );
  const expiredRes = await request(app)
    .get('/api/tickets')
    .set('Authorization', `Bearer ${expiredToken}`);
  assert.equal(expiredRes.status, 401);

  // Inactive user login & token rejection
  const inactiveLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'inactive@test.safehome.local', password: 'Password@123' });
  assert.equal(inactiveLogin.status, 403);

  const inactiveApi = await request(app)
    .get('/api/tickets')
    .set('Authorization', `Bearer ${fx.tokens.U999}`);
  assert.equal(inactiveApi.status, 401);

  // Zod request validation on login
  const badLogin = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' });
  assert.equal(badLogin.status, 400);
});

test('RBAC & Cross-Block / Cross-Resident Isolation: tickets and work orders verified against MongoDB', async () => {
  // Resident U101 (Block A) creates ticket
  const createTkA = await request(app)
    .post('/api/tickets')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      title: 'Water leakage near bathroom switchboard',
      description: 'Pipe leaking right onto electrical outlet in APT001.',
      category: 'Plumbing',
    });
  assert.equal(createTkA.status, 201);
  const tkAId = createTkA.body.data.ticketId;

  // Resident U102 (Block B) creates ticket
  const createTkB = await request(app)
    .post('/api/tickets')
    .set('Authorization', `Bearer ${fx.tokens.U102}`)
    .send({
      title: 'Door hinge loose',
      description: 'Main balcony wooden door hinge squeaking loudly.',
      category: 'Carpentry',
    });
  assert.equal(createTkB.status, 201);
  const tkBId = createTkB.body.data.ticketId;

  // Cross-resident isolation: U101 cannot fetch or view U102 ticket
  const u101GetB = await request(app)
    .get(`/api/tickets/${tkBId}`)
    .set('Authorization', `Bearer ${fx.tokens.U101}`);
  assert.equal(u101GetB.status, 404);

  // Cross-block Sub-Admin isolation: U201 (Block A Sub-Admin) cannot see or assign Block B ticket
  const subList = await request(app)
    .get('/api/tickets')
    .set('Authorization', `Bearer ${fx.tokens.U201}`);
  assert.equal(subList.status, 200);
  assert.ok(subList.body.data.some((t) => t.ticketId === tkAId));
  assert.ok(!subList.body.data.some((t) => t.ticketId === tkBId));

  const crossAssign = await request(app)
    .patch(`/api/tickets/${tkBId}/assign`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ technicianId: 'T002' });
  assert.equal(crossAssign.status, 404);

  // Cross-block technician T002 (Block B) cannot be assigned to Block A ticket tkAId
  const wrongBlockTech = await request(app)
    .patch(`/api/tickets/${tkAId}/assign`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ technicianId: 'T002' });
  assert.equal(wrongBlockTech.status, 400);

  // Assign T001 (Block A) to tkAId -> creates WorkOrder in MongoDB
  const assignOk = await request(app)
    .patch(`/api/tickets/${tkAId}/assign`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ technicianId: 'T001' });
  assert.equal(assignOk.status, 200);
  assert.equal(assignOk.body.data.status, 'Assigned');

  const woInDb = await WorkOrder.findOne({ ticketId: tkAId }).lean();
  assert.ok(woInDb, 'WorkOrder must exist in MongoDB after assignment');
  assert.equal(woInDb.technicianId, 'T001');

  // WorkOrder completion without photo proof / note fails
  const woFail = await request(app)
    .patch(`/api/work-orders/${woInDb.workOrderId}/status`)
    .set('Authorization', `Bearer ${fx.tokens.U301}`)
    .send({ status: 'Completed', completionNote: 'done' });
  assert.equal(woFail.status, 400);

  // Technician uploads completion photo proof + marks WorkOrder Completed
  const tinyPng = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  const uploadProof = await request(app)
    .post(`/api/work-orders/${woInDb.workOrderId}/completion-image`)
    .set('Authorization', `Bearer ${fx.tokens.U301}`)
    .attach('image', tinyPng, { filename: 'proof.png', contentType: 'image/png' });
  assert.equal(uploadProof.status, 200);

  const woComplete = await request(app)
    .patch(`/api/work-orders/${woInDb.workOrderId}/status`)
    .set('Authorization', `Bearer ${fx.tokens.U301}`)
    .send({ status: 'Completed', completionNote: 'Isolated valve and replaced faulty washer seal.' });
  assert.equal(woComplete.status, 200);
  assert.equal(woComplete.body.data.status, 'Completed');

  const tkAfter = await Ticket.findOne({ ticketId: tkAId }).lean();
  assert.equal(tkAfter.status, 'Resolved');
});

test('Security: NoSQL operator injection, regex injection on verifyGatePass, and Resident AmenityBooking approval workflow', async () => {
  // NoSQL query operator blocked
  const nosqlQuery = await request(app)
    .get('/api/tickets?status[$ne]=New')
    .set('Authorization', `Bearer ${fx.tokens.U101}`);
  assert.equal(nosqlQuery.status, 400);

  // Seed Visitor in B001
  await Visitor.create({
    visitorId: 'VIS001',
    name: 'Delivery Guest',
    phone: '9876501234',
    purpose: 'Package drop',
    residentId: 'U101',
    apartmentId: 'APT001',
    blockId: 'B001',
    communityId: 'C001',
    passCode: 'GP-9001',
    status: 'Approved',
  });

  // Regex metacharacters in passCode must be escaped (not match GP-9001 via .*)
  const regexAttack = await request(app)
    .get('/api/visitors/verify-pass?passCode=.*')
    .set('Authorization', `Bearer ${fx.tokens.U501}`);
  assert.equal(regexAttack.status, 404);

  const validPass = await request(app)
    .get('/api/visitors/verify-pass?passCode=GP-9001')
    .set('Authorization', `Bearer ${fx.tokens.U501}`);
  assert.equal(validPass.status, 200);
  assert.equal(validPass.body.data.visitorId, 'VIS001');

  // Resident cannot self-approve AmenityBooking even when passing status: 'Approved' or charge: 0
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
  const bookingRes = await request(app)
    .post('/api/amenity-bookings')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      amenityId: 'AM001',
      date: tomorrow,
      timeSlot: '18:00-19:00',
      status: 'Approved',
      charge: 0,
    });
  assert.equal(bookingRes.status, 201);
  assert.equal(bookingRes.body.data.status, 'Pending');
  assert.equal(bookingRes.body.data.charge, 250);

  // Double-booking same slot fails cleanly with 409
  const clashRes = await request(app)
    .post('/api/amenity-bookings')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      amenityId: 'AM001',
      date: tomorrow,
      timeSlot: '18:00-19:00',
    });
  assert.equal(clashRes.status, 409);

  // Resident cannot approve own booking via PATCH status
  const resApprove = await request(app)
    .patch(`/api/amenity-bookings/${bookingRes.body.data.bookingId}/status`)
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ status: 'Approved' });
  assert.equal(resApprove.status, 403);

  // Resident creation sync generates cryptographically random pending password instead of Demo@123
  const createRes = await request(app)
    .post('/api/residents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      name: 'New Tenant Ravi',
      email: 'ravi.new@test.safehome.local',
      phone: '9876511122',
      apartmentId: 'APT003',
      blockId: 'B001',
      communityId: 'C001',
    });
  assert.equal(createRes.status, 201);
  const createdUser = await User.findOne({ email: 'ravi.new@test.safehome.local' }).select('+password');
  assert.ok(createdUser);
  assert.equal(createdUser.activationStatus, 'PENDING');
  assert.equal(createdUser.mustChangePassword, true);
  assert.equal(await createdUser.comparePassword('Demo@123'), false);
  await Resident.deleteOne({ email: 'ravi.new@test.safehome.local' });
  await AmenityBooking.deleteMany({});
});
