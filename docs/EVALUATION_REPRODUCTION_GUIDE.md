# SafeHome-RAG — Environment Setup, Offline Caching & Evaluation Reproduction Guide

This guide documents exact commands, dependency versions, offline cache configuration, safe database migrations, and reproduction steps clearly separated into **Deployed**, **Experimental**, and **Offline Research** components.

---

## 1. Component Classification & Pinned Manifest Versions

| Classification | Components & Paths | Key Pinned Manifest Specs |
| --- | --- | --- |
| **Deployed / Production** | Express `5.1.0` REST API, React `18.3.1` + Vite `8.3.1`, MongoDB + Mongoose `8.19.3` (**37 models**: `32` business, `5` AI), JWT (`jsonwebtoken 9.0.2`), `Xenova/all-MiniLM-L6-v2` 384-d (`@huggingface/transformers 4.3.2`), Claude (`@anthropic-ai/sdk 0.131.0`, `claude-sonnet-4-6`), Expo `~58.0.25` / React Native `0.88.1` | Node.js `v20+` (`v24.16.0` verified), Playwright `1.63.0`, `mongodb-memory-server 12.0.0`, `supertest 7.3.1`, `c8 12.0.0`, `zod 4.6.5` |
| **Disabled / Experimental** | Property graph (`backend/src/ai/graph/`, offline `InMemoryGraph` prototype) — HTTP endpoints (`/api/knowledge/graph/*`) return `403` and ingestion/RAG do not invoke graph traversal | Retained strictly for historical unit tests; no `neo4j-driver`, no Redis, no ChromaDB |
| **Custom Heuristic / Historical** | `backend/src/ai/evaluation/ragasEvaluator.js` (JS lexical-overlap heuristic, **not** Python `ragas`) & `SafeHome_Comparative_Research/` | Historical prototypes separated from active MiniLM benchmark |

---

## 2. Offline Prerequisites & Isolated Test Configuration

Independent audits behind outbound firewalls hit two download requirements: Hugging Face ONNX weights (`Xenova/all-MiniLM-L6-v2`) and `mongodb-memory-server` `mongod` binaries. Configure local caches before offline test execution:

### Pre-Download & Configure Local MiniLM Model Cache
```powershell
cd backend
npm ci
# Pre-download Xenova/all-MiniLM-L6-v2 ONNX assets into a reusable local cache directory
$env:HF_HOME = "$HOME\.cache\huggingface"
$env:TRANSFORMERS_CACHE = "$HOME\.cache\huggingface"
node -e "import('./src/ai/rag/embeddingService.js').then(m => m.createEmbedding('warm up').then(v => console.log('dim:', v.length)))"
```
When running in air-gapped CI/sandboxes after warming, `@huggingface/transformers` reads directly from `HF_HOME` / `TRANSFORMERS_CACHE` (`node_modules/@huggingface/transformers/.cache`). If weights are unreachable, `embeddingService` fails closed (`503`)—it **never** silently substitutes MD5 hash vectors. *(In air-gapped environments without cached weights, `48/49` unit tests pass while the MiniLM embedding test in `ragAndSecurity.test.js` fails honestly.)*

### Pre-Download / Configure Local `mongodb-memory-server` Binary
```powershell
# Option A: Pre-populate cached mongod binary cleanly
$env:MONGOMS_DOWNLOAD_DIR = "$HOME\.cache\mongodb-memory-server"

# Option B: Point to an already-installed local mongod binary (isolated ephemeral data dir)
$env:MONGOMS_SYSTEM_BINARY = "C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe"
```
All backend tests call `assertIsolatedTestUri(uri)` (`testDb.js`) and reject any remote `mongodb+srv://` or non-local host. Never configure `TEST_MONGODB_URI` to a shared/remote database.

---

## 3. Safe Database Migration Procedures (Never Executed Against Remote Prod by Tests)

### A. Preflight & Deduplication for `Bill` & `PaymentAttempt` Unique Indexes
[`Bill.js`](../backend/src/models/Bill.js) and [`PaymentAttempt.js`](../backend/src/models/PaymentAttempt.js) enforce unique indexes on `orderId` and partial unique indexes on `paymentId` (`{ $type: 'string' }`). **Before syncing indexes against any existing pre-hardened database**, run this read-only aggregation preflight in `mongosh`:

```javascript
// Check for duplicate paymentId or orderId strings on existing bills
db.bills.aggregate([
  { $match: { paymentId: { $type: "string" } } },
  { $group: { _id: "$paymentId", count: { $sum: 1 }, billIds: { $push: "$billId" } } },
  { $match: { count: { $gt: 1 } } }
]);

db.bills.aggregate([
  { $match: { orderId: { $type: "string" } } },
  { $group: { _id: "$orderId", count: { $sum: 1 }, billIds: { $push: "$billId" } } },
  { $match: { count: { $gt: 1 } } }
]);
```
If duplicates exist: (1) reconcile the authoritative settled bill, (2) archive duplicate payment proof in `PaymentAttempt` (`DuplicateCapturedNeedsReconciliation`) + `AuditLog`, (3) clear duplicate string values or non-string placeholders, and only then run `await Promise.all([Bill.syncIndexes(), PaymentAttempt.syncIndexes()])`.

#### Legacy `Bill.orderId` Backfill & Rollback Procedure
`verifyCheckoutPayment` and `handlePaymentWebhook` both retain a read fallback to `Bill.orderId` when a legacy bill has zero `PaymentAttempt` rows. However, **backfilling pre-existing `Bill.orderId` values into `PaymentAttempt` is required before production rollout** so that (a) pre-existing settled bills enforce DB-level cross-bill uniqueness on historical `paymentId`s in `PaymentAttempt`, and (b) creating a second checkout order on a previously created unpaid `Bill.orderId` preserves earlier-order lookup:

```javascript
// Safe idempotent backfill (run against a staged snapshot first; never uninspected prod)
const cursor = db.bills.find({ orderId: { $type: "string", $ne: "" } });
let seq = 1;
while (cursor.hasNext()) {
  const b = cursor.next();
  if (!db.paymentattempts.findOne({ orderId: b.orderId })) {
    db.paymentattempts.insertOne({
      attemptId: `PA_BF_${String(seq++).padStart(5, "0")}`,
      billId: b.billId,
      residentId: b.residentId,
      orderId: b.orderId,
      paymentId: typeof b.paymentId === "string" && b.paymentId ? b.paymentId : undefined,
      amountPaise: Math.round((b.totalAmount || 0) * 100),
      currency: "INR",
      mode: String(b.orderId).startsWith("order_sim_") ? "simulation" : "live",
      status: b.paymentStatus === "Paid" ? "Captured" : "Created",
      capturedAt: b.paidAt || undefined,
      reconciliationNote: "BACKFILLED_FROM_LEGACY_BILL",
      createdAt: b.createdAt || new Date(),
      updatedAt: new Date()
    });
  }
}

// Rollback procedure (removes only backfilled markers; leaves new runtime attempts untouched):
// db.paymentattempts.deleteMany({ reconciliationNote: "BACKFILLED_FROM_LEGACY_BILL" });
```

### B. Legacy Multi-Community `communityId` Ownership Backfill (`D5`)
Because secondary collections (`Amenity`, `AmenityBooking`, `Document`, `InventoryItem`, `Notice`, `ParkingSlot`, `Vehicle`, `Visitor`, `Notification`) fail closed for non-`MAIN_ADMIN` roles when `communityId` is `null`, **backfill pre-existing production records strictly from validated parent entities before rollout**:
1. `ParkingSlot` <- lookup `Block.findOne({ blockId })` -> assign `block.communityId`.
2. `Visitor`, `Vehicle`, `AmenityBooking` <- lookup `Block.findOne({ blockId })` / `Resident.findOne({ residentId })` (verifying parent consistency) -> assign `communityId`.
3. `Notice`, `Document` <- lookup referenced `Block` / `Ticket` -> assign `communityId`.
4. **Do NOT auto-assign ambiguous or unlinked legacy records** (`Amenity`, `InventoryItem`, or community-wide notices/documents lacking verifiable parent linkage). Quarantine or review them explicitly under `MAIN_ADMIN` before manually assigning `communityId`. Never execute uninspected backfill scripts against remote MongoDB Atlas.

### C. Safe Embedding Migration (`64`-d MD5 -> `384`-d MiniLM)
```powershell
cd backend
# Dry-run first (refuses non-local URIs unless ALLOW_REMOTE_MIGRATION=true is explicitly set)
npm run migrate:embeddings -- --dry-run
```

---

## 4. Verification, Benchmark & Build Commands

```powershell
# 1. Backend tests & full V8 coverage across backend/src/**
cd backend
npm run test:unit           # 49 unit/feature tests (8 files)
npm run test:integration    # 28 isolated Supertest + mongodb-memory-server tests (7 files)
npm test                    # Combined 77 tests
npm run test:coverage       # c8 --all coverage report -> coverage/coverage-summary.json

# 2. Retrieval & application-level abstention benchmarks ($0 API cost; MiniLM inference only)
npm run eval:rag                                                  # 120-query frozen benchmark (pre-chunked)
node research/app_abstention_eval/runAppAbstentionEval.js         # Full ingestion + MongoDB + 0.45 abstention path

# 3. Mocked 60-case agent orchestration evaluation ($0 API cost)
npm run eval:agent

# 4. Bounded live Claude evaluation (uses Anthropic credits; DO NOT rerun casually)
# Saved 18-request ($0.176437) run resides at research/live_claude_eval/results/live_claude_eval_latest.json
node research/live_claude_eval/runLiveClaudeEval.js

# 5. Frontend build & Playwright full-stack Chromium E2E (7 specs against isolated MongoDB)
cd ../frontend
npm run build
cd ../backend
node scripts/runIsolatedE2E.js

# 6. Mobile ESLint & Expo Web Bundler Smoke Export (native device runtime requires Expo Go / emulator)
cd ../mobile
node node_modules/eslint/bin/eslint.js src
npx expo config --type public
npx expo export --platform web --output-dir .expo_smoke_tmp --clear
Remove-Item -Recurse -Force .expo_smoke_tmp
```
