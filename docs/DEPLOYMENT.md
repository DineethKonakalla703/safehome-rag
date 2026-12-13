# SafeHome-RAG — Production Deployment Guide

SafeHome-RAG includes a hardened `docker-compose.yml` for private networked container orchestration and an optional `docker-compose.dev.yml` override for loopback-only local MongoDB development.

---

## 1. Secure Deployment Configuration (`docker-compose.yml`)

- **Private MongoDB Isolation:** MongoDB (`mongo:7-jammy`) is kept strictly inside the Docker Compose network (`expose: ['27017']`, **no** public host port `27017:27017` mapping) with root authentication enforced via runtime environment variables.
- **Required Runtime Secrets:** Supply `MONGO_INITDB_ROOT_USERNAME`, `MONGO_INITDB_ROOT_PASSWORD`, and `JWT_SECRET` (minimum 24 random characters) through shell or host secrets—never bake `backend/.env` or credentials into images (enforced by `.dockerignore`, `backend/.dockerignore`, and `frontend/.dockerignore`).
- **Payment & Demo Safety:** Compose sets `NODE_ENV=production`, `PAYMENT_SIMULATION_ENABLED='false'`, and `ALLOW_ISOLATED_DEMO_PAYMENTS='false'`. Backend startup fails closed if unsafe simulation flags are combined with `NODE_ENV=production` or a weak `JWT_SECRET`.

```powershell
# Static Compose validation (substitute secure runtime values when deploying)
docker compose config --quiet

# Build and start authenticated stack cleanly
docker compose up -d --build
```

For local host-port access during development only (`127.0.0.1:27017`):
```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```

---

## 2. Health & Readiness Verification

- `GET /api/health` — Express service status and active MongoDB connection state.
- `GET /api/readiness` — Returns `200` when MongoDB is connected, `503` otherwise.

---

## 3. Production Architecture

```text
[ Clients / Mobile Browsers ]
             │
             ▼ (HTTPS / Reverse Proxy)
┌─────────────────────────────────┐
│     Nginx Reverse Proxy         │ (Static React SPA + /api proxy)
└────────────────┬────────────────┘
                 │
                 ▼ (Internal Docker Network)
┌─────────────────────────────────┐
│    Node.js Express 5 Backend    │
│  - JWT, RBAC & ScopedFilter     │
│  - MiniLM 384-d + 0.45 Gate     │
│  - SLA Cron & PaymentAttempt    │
└────────┬───────────────┬────────┘
         │               │
         ▼               ▼
┌─────────────────┐  ┌───────────────────────┐
│ MongoDB (Auth)  │  │ Anthropic Claude API  │
│ Private Network │  │ claude-sonnet-4-6     │
└─────────────────┘  └───────────────────────┘
```
