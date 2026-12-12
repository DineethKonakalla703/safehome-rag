import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Amenity from '../../models/Amenity.js';
import Apartment from '../../models/Apartment.js';
import Block from '../../models/Block.js';
import Community from '../../models/Community.js';
import Resident from '../../models/Resident.js';
import Technician from '../../models/Technician.js';
import User from '../../models/User.js';
import { signToken } from '../../utils/auth.js';

let mongod = null;

/**
 * Safety guard ensuring automated test suites NEVER connect to remote Atlas or production DBs.
 */
export function assertIsolatedTestUri(uri) {
  if (!uri || typeof uri !== 'string') {
    throw new Error('Test database URI is missing.');
  }
  if (/mongodb\+srv:/i.test(uri)) {
    throw new Error('SAFETY BLOCK: Refusing to connect test suite to a remote SRV/Atlas database.');
  }
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(uri)) {
    throw new Error(`SAFETY BLOCK: Non-local MongoDB URI rejected for tests: ${uri}`);
  }
}

export async function connectTestDb() {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'safehome_isolated_test_jwt_secret_key_1234567890';
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.AI_PROVIDER = 'fallback';
  delete process.env.ANTHROPIC_API_KEY;

  if (mongoose.connection.readyState === 1) {
    assertIsolatedTestUri(mongoose.connection.client?.s?.url || process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1/');
    return mongoose.connection;
  }

  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('safehome_rag_test');
  assertIsolatedTestUri(uri);
  process.env.TEST_MONGODB_URI = uri;

  mongoose.set('strictQuery', false);
  await mongoose.connect(uri);
  return mongoose.connection;
}

export async function clearTestDb() {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function disconnectTestDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongod) {
    await mongod.stop();
    mongod = null;
  }
}

let cachedEvalHash = null;

export async function seedBaselineFixtures({ fastEvalHash = false } = {}) {
  await clearTestDb();

  await Community.create({
    communityId: 'C001',
    name: 'Emerald Heights Synthetic',
    address: '100 Test Boulevard, Bengaluru',
    totalBlocks: 2,
  });

  await Block.create([
    { blockId: 'B001', name: 'Block A', communityId: 'C001' },
    { blockId: 'B002', name: 'Block B', communityId: 'C001' },
  ]);

  await Apartment.create([
    { apartmentId: 'APT001', number: 'A-101', floorNumber: '1', blockId: 'B001', communityId: 'C001', status: 'Occupied' },
    { apartmentId: 'APT002', number: 'B-202', floorNumber: '2', blockId: 'B002', communityId: 'C001', status: 'Occupied' },
    { apartmentId: 'APT003', number: 'A-102', floorNumber: '1', blockId: 'B001', communityId: 'C001', status: 'Vacant' },
  ]);

  await Technician.create([
    { technicianId: 'T001', name: 'Suresh Plumber', skill: 'Plumbing', phone: '9876500001', communityId: 'C001', blockId: 'B001', availability: 'Available', rating: 4.8 },
    { technicianId: 'T002', name: 'Ramesh Electrician', skill: 'Electrical', phone: '9876500002', communityId: 'C001', blockId: 'B002', availability: 'Available', rating: 4.6 },
  ]);

  await Amenity.create({
    amenityId: 'AM001',
    name: 'Tennis Court',
    location: 'Clubhouse Rooftop',
    charge: 250,
    capacity: 4,
    status: 'Available',
    communityId: 'C001',
  });

  const userSpecs = [
    { userId: 'U001', name: 'Admin Maya', email: 'admin@test.safehome.local', password: 'Password@123', role: 'MAIN_ADMIN', communityId: 'C001', status: 'Active' },
    { userId: 'U201', name: 'SubAdmin Arjun', email: 'subadmin.a@test.safehome.local', password: 'Password@123', role: 'BLOCK_SUB_ADMIN', communityId: 'C001', blockId: 'B001', status: 'Active' },
    { userId: 'U101', name: 'Resident Priya', email: 'priya@test.safehome.local', password: 'Password@123', role: 'RESIDENT', communityId: 'C001', blockId: 'B001', apartmentId: 'APT001', phone: '9876543210', status: 'Active' },
    { userId: 'U102', name: 'Resident Kabir', email: 'kabir@test.safehome.local', password: 'Password@123', role: 'RESIDENT', communityId: 'C001', blockId: 'B002', apartmentId: 'APT002', phone: '9876543211', status: 'Active' },
    { userId: 'U301', name: 'Tech Suresh', email: 'suresh@test.safehome.local', password: 'Password@123', role: 'TECHNICIAN', communityId: 'C001', blockId: 'B001', technicianId: 'T001', status: 'Active' },
    { userId: 'U401', name: 'Manager Kiran', email: 'manager@test.safehome.local', password: 'Password@123', role: 'FACILITY_MANAGER', communityId: 'C001', status: 'Active' },
    { userId: 'U501', name: 'Guard Vikram', email: 'guard@test.safehome.local', password: 'Password@123', role: 'SECURITY', communityId: 'C001', blockId: 'B001', status: 'Active' },
    { userId: 'U999', name: 'Inactive User', email: 'inactive@test.safehome.local', password: 'Password@123', role: 'RESIDENT', communityId: 'C001', blockId: 'B001', apartmentId: 'APT003', status: 'Inactive' },
  ];

  let users;
  if (fastEvalHash) {
    if (!cachedEvalHash) {
      const bcrypt = (await import('bcryptjs')).default;
      cachedEvalHash = await bcrypt.hash('Password@123', 10);
    }
    users = await User.insertMany(userSpecs.map((u) => ({ ...u, password: cachedEvalHash })));
  } else {
    users = await User.create(userSpecs);
  }

  await Resident.create([
    { residentId: 'U101', name: 'Resident Priya', email: 'priya@test.safehome.local', phone: '9876543210', apartmentId: 'APT001', blockId: 'B001', communityId: 'C001', status: 'Active' },
    { residentId: 'U102', name: 'Resident Kabir', email: 'kabir@test.safehome.local', phone: '9876543211', apartmentId: 'APT002', blockId: 'B002', communityId: 'C001', status: 'Active' },
  ]);

  const byId = Object.fromEntries(users.map((u) => [u.userId, u]));
  const tokens = Object.fromEntries(users.map((u) => [u.userId, signToken(u)]));

  return { users: byId, tokens };
}
