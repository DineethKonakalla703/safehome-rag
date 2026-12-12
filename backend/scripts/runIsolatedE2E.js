import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from '../src/server.js';
import Community from '../src/models/Community.js';
import Block from '../src/models/Block.js';
import Apartment from '../src/models/Apartment.js';
import Resident from '../src/models/Resident.js';
import Technician from '../src/models/Technician.js';
import User from '../src/models/User.js';
import Ticket from '../src/models/Ticket.js';
import KnowledgeDocument from '../src/models/KnowledgeDocument.js';
import { ingestKnowledgeDocument } from '../src/ai/rag/knowledgeIngestion.js';
import { connectTestDb, disconnectTestDb } from '../src/tests/helpers/testDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../../frontend');

async function seedIsolatedE2EData() {
  await Community.create({ communityId: 'C001', name: 'SafeHome E2E Residency', address: 'Test Avenue', totalBlocks: 2 });
  await Block.create([
    { blockId: 'B001', name: 'Block A', communityId: 'C001' },
    { blockId: 'B002', name: 'Block B', communityId: 'C001' },
  ]);
  await Apartment.create([
    { apartmentId: 'APT001', number: 'A-101', floorNumber: '1', blockId: 'B001', communityId: 'C001', status: 'Occupied' },
    { apartmentId: 'APT002', number: 'B-202', floorNumber: '2', blockId: 'B002', communityId: 'C001', status: 'Occupied' },
  ]);
  await Technician.create({
    technicianId: 'T001', name: 'Suresh Elec', skill: 'Electrical', phone: '9876500001', communityId: 'C001', blockId: 'B001', availability: 'Available', rating: 4.9,
  });

  const pw = 'Demo@123';
  await User.create([
    { userId: 'U001', name: 'Main Admin', email: 'admin@safehome.com', password: pw, role: 'MAIN_ADMIN', communityId: 'C001', status: 'Active' },
    { userId: 'U201', name: 'Block A Admin', email: 'blocka.admin@safehome.com', password: pw, role: 'BLOCK_SUB_ADMIN', communityId: 'C001', blockId: 'B001', status: 'Active' },
    { userId: 'U101', name: 'Resident One', email: 'resident1@safehome.com', password: pw, role: 'RESIDENT', communityId: 'C001', blockId: 'B001', apartmentId: 'APT001', phone: '9876543210', status: 'Active' },
    { userId: 'U301', name: 'Tech Suresh', email: 'technician@safehome.com', password: pw, role: 'TECHNICIAN', communityId: 'C001', blockId: 'B001', technicianId: 'T001', status: 'Active' },
    { userId: 'U401', name: 'Facility Manager', email: 'facility@safehome.com', password: pw, role: 'FACILITY_MANAGER', communityId: 'C001', status: 'Active' },
    { userId: 'U501', name: 'Security Officer', email: 'security@safehome.com', password: pw, role: 'SECURITY', communityId: 'C001', blockId: 'B001', status: 'Active' },
  ]);
  await Resident.create({
    residentId: 'U101', name: 'Resident One', email: 'resident1@safehome.com', phone: '9876543210', apartmentId: 'APT001', blockId: 'B001', communityId: 'C001', status: 'Active',
  });
  await Ticket.create({
    ticketId: 'TK001', title: 'Water leakage near main valve', description: 'Steady drip in shaft', residentId: 'U101', apartmentId: 'APT001', blockId: 'B001', communityId: 'C001', category: 'Plumbing', severity: 'High', safetyRisk: false, suggestedAction: 'Inspect riser valve', humanApprovalRequired: false, status: 'New', priority: 'High',
  });
  const doc = await KnowledgeDocument.create({
    documentId: 'KDOC001', title: 'Emergency Shutoff SOP', type: 'SOP', category: 'Plumbing', content: 'Turn off the blue domestic water valve in Block A shaft during emergencies.', uploadedBy: 'U001',
  });
  await ingestKnowledgeDocument(doc);
}

function runProcess(cmd, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit', shell: true });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main() {
  await connectTestDb();
  await seedIsolatedE2EData();

  const backendServer = app.listen(5000);
  await new Promise((resolve) => backendServer.once('listening', resolve));
  console.log('Isolated E2E Backend running on http://localhost:5000');

  const previewProc = spawn('npx', ['vite', 'preview', '--port', '5173', '--strictPort'], {
    cwd: frontendDir,
    stdio: 'pipe',
    shell: true,
  });

  // Wait for frontend preview readiness
  let ready = false;
  for (let i = 0; i < 30; i += 1) {
    try {
      const r = await fetch('http://localhost:5173/login');
      if (r.ok) { ready = true; break; }
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!ready) {
    console.error('Frontend preview failed to start on port 5173.');
    previewProc.kill();
    backendServer.close();
    await disconnectTestDb();
    process.exit(1);
  }
  console.log('Frontend Vite preview running on http://localhost:5173');

  const specArg = process.argv[2];
  const pwArgs = specArg ? ['playwright', 'test', specArg] : ['playwright', 'test'];
  const exitCode = await runProcess('npx', pwArgs, frontendDir);

  previewProc.kill('SIGTERM');
  await new Promise((resolve) => backendServer.close(resolve));
  await disconnectTestDb();
  process.exit(exitCode);
}

main().catch(async (err) => {
  console.error(err);
  await disconnectTestDb().catch(() => {});
  process.exit(1);
});
