# SafeHome-RAG — Automated Testing, E2E & Coverage Report

All checks below ran after source edits in isolated test environments (`mongodb-memory-server` for backend/E2E; static checks and web bundle export for frontend/mobile) without modifying remote databases.

## 1. Test Suite Separation & Verified Results

| Test Category | Command | Scope & Environment | Observed Result |
| --- | --- | --- | --- |
| **Unit / Helper & Schema Tests** | `cd backend; npm run test:unit` | Original 8 unit/feature suites (`agentCopilot`, `aiFallback`, `graphAndRagas`, `integrationFlows`, `mobileExpoIntegration`, `phase2Features`, `ragAndSecurity`, `residentDashboardFixes`) | **49 / 49 passed** (`2.99s`) |
| **HTTP + Isolated MongoDB Integration Suites** | `cd backend; npm run test:integration` | 5 Supertest + `mongodb-memory-server` suites (`httpAuthAndRbac`, `billingAndPayments`, `ragAndMigration`, `agentAndHitl`, `securityRegression`) covering JWT expiry/inactive, RBAC, cross-block/resident isolation, work-order proof, checkout race / unique index / HMAC webhook / audit log, MiniLM ingestion/migration/isolation, atomic HITL replay/concurrency/tampered `argsHash`/demotion/provider `429`, PII redaction, SSE | **15 / 15 passed** (`18.14s`) |
| **Combined Backend Test Suite** | `cd backend; npm test` | All 13 test files (`src/tests/*.test.js`) | **64 / 64 passed** (`0` fail, `0` skipped) |
| **Frontend Vite Production Build** | `cd frontend; npm run build` | Vite 8 bundle compilation (`1,650` modules) | **Passed** |
| **Full-Stack Playwright Browser E2E** | `cd backend; node scripts/runIsolatedE2E.js` | Real headless Chrome (`Playwright 1.63.0`) + Vite preview (`:5173`) + Express (`:5000`) + `mongodb-memory-server` (`4` updated `crm-ai-flows.spec.js` + `3` `verified-fullstack.spec.js`) | **7 / 7 passed** (`11.0s`, `0` failed, `0` skipped) |
| **Mobile ESLint & Expo Bundler Smoke Check** | `cd mobile; node node_modules/eslint/bin/eslint.js src` + `npx expo export --platform web` | Expo SDK 58 static ESLint (`0` errors) + `npx expo config --type public` + Metro web bundle (`949` modules, `27` route bundles, cleaned `.expo_smoke_tmp`) | **Passed** *(no native device/emulator runtime test executed)* |

## 2. Production Code Coverage (`c8 --all`)

Measured via `cd backend; npm run test:coverage` (`c8 --all --include="src/**" --exclude="src/tests/**" --reporter=text --reporter=json-summary npm test`), including all unimported files in `backend/src/` without artificial exclusions:

- **Statements:** **66.29%** (`6,509 / 9,818`)
- **Lines:** **66.29%** (`6,509 / 9,818`) *(Node V8 coverage reports statement and line metrics at equal granularity)*
- **Functions:** **63.17%** (`199 / 315`)
- **Branches:** **59.70%** (`1,040 / 1,742`)

Summary artifact: `backend/coverage/coverage-summary.json` (excluded from git via `.gitignore`).
