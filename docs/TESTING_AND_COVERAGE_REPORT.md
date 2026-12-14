# SafeHome-RAG — Automated Testing, E2E, Coverage & Verification Report

All checks below execute against isolated `mongodb-memory-server` instances (never touching remote Atlas) and verify the full post-rectification codebase (**F1–F9**, **D2**, **D3**, **D5**, and **Payment Concurrency**).

## 1. Test Suite & Static Check Results

| Category | Command | Scope & Environment | Verified Outcome |
| --- | --- | --- | --- |
| **Backend Unit / Helper Tests** | `cd backend; npm run test:unit` | `8` unit/feature suites (`agentCopilot`, `aiFallback`, `graphAndRagas`, `integrationFlows`, `mobileExpoIntegration`, `phase2Features`, `ragAndSecurity`, `residentDashboardFixes`). *Note: in offline environments without cached HF weights, the MiniLM embedding test in `ragAndSecurity` fails cleanly (`48/49`), while cached runs pass `49/49`.* | **49 / 49 passed** |
| **Backend Isolated HTTP + MongoDB Suites** | `cd backend; npm run test:integration` | `7` Supertest + `mongodb-memory-server` suites (`httpAuthAndRbac`, `billingAndPayments`, `ragAndMigration`, `agentAndHitl`, `securityRegression`, `auditRectificationF1F9`, and `targetedD2D3D5Concurrency`) verifying F1–F9, D2/D3/D5 ownership boundaries, and checkout payment concurrency | **28 / 28 passed** |
| **Combined Backend Test Suite** | `cd backend; npm test` | All `15` files under `backend/src/tests/*.test.js` | **77 / 77 passed** (`0` fail, `0` skipped) |
| **Frontend Vite Production Build** | `cd frontend; npm run build` | Vite `8.3.1` bundle compilation (`1,650` modules) | **Passed** |
| **Playwright Chromium E2E** | `cd backend; node scripts/runIsolatedE2E.js` | Headless Chrome (`Playwright 1.63.0`) + built Vite preview + Express + `mongodb-memory-server` (`4` `crm-ai-flows.spec.js` + `3` `verified-fullstack.spec.js`) | **7 / 7 passed** (`0` fail, `0` skipped) |
| **Mobile ESLint & Expo Web Export** | `cd mobile; node node_modules/eslint/bin/eslint.js src` + `npx expo export --platform web` | Expo SDK `58` static ESLint (`0` errors) + `npx expo config --type public` + `24` Expo Router files (`22` screen routes + `2` `_layout.js`) exporting cleanly as `27` Metro web bundles. *Limitation: native iOS/Android runtime on Expo Go / emulator was not executed.* | **Passed** *(static + web bundle only)* |
| **Docker Compose Config** | `docker compose config --quiet` | Static validation of hardened private MongoDB + backend + frontend Compose specification | **Passed** *(Docker daemon unavailable locally)* |

---

## 2. Backend V8 Coverage (`c8 --all`)

Measured via `cd backend; npm run test:coverage` (`c8 --all --include="src/**" --exclude="src/tests/**" --reporter=text --reporter=json-summary npm test`):

- **Lines:** **68.68%** reported by `c8` (`7,903 / 11,506`; conventional rounding: `68.69%`)
- **Statements:** **68.68%** reported by `c8` (`7,903 / 11,506`; conventional rounding: `68.69%`)
- **Functions:** **68.46%** reported by `c8` (`241 / 352`; conventional rounding: `68.47%`)
- **Branches:** **60.22%** (`1,396 / 2,318`; matches conventional rounding)

### Coverage Methodology & Limitations
1. Includes all production files under `backend/src/` (even unimported scripts like `src/seed/seed.js`) with zero cherry-picked exclusions.
2. Under Node V8 `c8`, line coverage and statement coverage report identical granularity (`7,903 / 11,506`). `c8` truncates ratios to two decimals rather than rounding half-up (shown explicitly above).
3. Scope covers backend Node.js code only; React frontend (`frontend/src/`) and Expo mobile (`mobile/src/`) lines are excluded from `c8` metrics (verified separately via Vite build, Playwright E2E, ESLint, and Expo Metro web export).
