# Trackella API

Trackella is an Express + MySQL personal finance backend with:
- expense tracking and auto-categorization
- budgets, insights, mood analytics, forecasting, and gamification
- a rule-based financial assistant (deterministic keyword matching over your own data — not an LLM; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#tradeoffs))
- financial intelligence features and savings-goal planning

**Full architecture, problem statement, target users, tradeoffs, and lessons learned:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Architecture at a Glance

```
Routes (validation) → Controllers → Shared domain logic (src/shared/) + Repository (parameterized SQL) → MySQL
```

- **Domain logic worth reading:** `src/shared/insightsCalculations.js` (financial health scoring, anomaly z-score detection), `src/shared/budgetStatus.js` (the single canonical budget-status calculator), `src/shared/dateUtils.js` (UTC month/date bucketing) — these are unit-tested in isolation (`tests/unit/`, 60+ assertions, zero database dependency).
- **Data access:** `src/services/databaseService.js` — parameterized `mysql2` queries, every read/write scoped by `user_id`.
- **Schema:** versioned via [Umzug](https://github.com/sequelize/umzug) migrations in `src/migrations/` (`npm run migrate`), not ad hoc `CREATE TABLE` statements.
- **Security-sensitive actions** (login, logout, signup, deletions, exports) are recorded to a durable `audit_logs` table, not just console output.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#architecture-diagram) for the full request-flow diagram and the reasoning behind every major decision.

## What Was Upgraded

### 1) Financial Intelligence (portfolio-grade)
- `GET /api/insights/health`
  - weighted monthly financial health score (0-100)
  - components: budget adherence, consistency, discretionary balance, tracking discipline
  - actionable recommendations
- `GET /api/insights/anomalies`
  - detects unusual spending transactions with statistical scoring

### 2) Savings Goals Domain
- Full savings-goal management:
  - `POST /api/goals`
  - `GET /api/goals`
  - `GET /api/goals/:id`
  - `PATCH /api/goals/:id`
  - `POST /api/goals/:id/contribute`
  - `DELETE /api/goals/:id`
  - `GET /api/goals/summary`
- Goal auto-completion when contributions reach the target amount

### 3) Recurring Expenses Automation
- Create recurring rules (`daily`, `weekly`, `monthly`)
- Process due recurring items into real expenses (`POST /api/recurring/process-due`)
- Full CRUD lifecycle for recurring plans

### 4) Data Portability Exports
- `GET /api/exports/me?format=json`
- `GET /api/exports/me?format=csv`
- Includes user profile, expenses, budgets, goals, achievements, notifications, recurring rules, and summary stats

### 5.5) Security, Testing & Reliability Hardening (latest pass)
- **Critical fix:** `src/middleware/auth.js` no longer independently re-reads `JWT_SECRET` with its own insecure fallback — it is now the single source of truth in `src/config/env.js`, which fails hard (in every environment, not just production) if the secret is missing or left as the known placeholder.
- **Role-based access control:** a `role` column + `requireRole()` middleware gate a real admin-only endpoint (`GET /api/admin/audit-logs`).
- **Tamper-evident audit log:** SHA-256 hash-chaining across every audit log row, verifiable via `GET /api/admin/audit-logs/verify-integrity`.
- **Test coverage:** 300+ Vitest unit tests (controllers/services via mocked MySQL pool) plus a supertest integration suite against a real database — 85%+ combined statement/line coverage, enforced by `npm run test:coverage`.
- **Sorting extended** to every list endpoint (previously only expenses/budgets).
- **Caching:** a 30-second per-user TTL cache for the analytics endpoints, invalidated on relevant writes.
- **Error tracking & uptime monitoring:** opt-in Sentry integration and a scheduled `/health` check workflow.
- **Minimal frontend client** (`client/`) — see [Frontend](#frontend) below.
- Full details, including two bugs found *while writing tests* (a JWT token-uniqueness issue and a DECIMAL-as-string API inconsistency) and real before/after performance numbers: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### 5) Deployment Hardening
- environment validation (`src/config/env.js`)
- resilient DB bootstrap (`CREATE DATABASE IF NOT EXISTS`)
- readiness endpoint (`GET /ready`) with DB dependency check
- request IDs (`X-Request-Id`) for traceability
- graceful shutdown on `SIGTERM`/`SIGINT`
- production Dockerfile + `docker-compose.yml` + `.dockerignore`
- CI pipeline with MySQL-backed E2E smoke tests (`.github/workflows/ci.yml`)

## Run Locally

1. Install dependencies:
```bash
npm install
```

2. Create env file:
```bash
cp .env.example .env
```

3. Start API:
```bash
npm run dev
```

Server: `http://localhost:3000`

## Frontend

`client/` is a minimal React + Vite dashboard (login/signup, expense list with add/delete, current-month budget status) that consumes this API directly — loading/error/empty states throughout, responsive from mobile up, and keyboard-navigable (native form elements + visible focus rings, no custom widgets that break Tab order). It intentionally has no router or state-management library; it is evidence the API is consumable end to end from a real browser, not a claim of full product polish. See `docs/ARCHITECTURE.md`'s Deployment section for what running this in production would additionally require.

```bash
cd client
npm install
npm run dev      # http://localhost:3001 (falls back to the next free port if taken)
```

By default it talks to `http://localhost:3000` (this API running via `npm run dev` in the repo root). Override with `VITE_API_BASE_URL` if the API runs elsewhere.

## Run with Docker

```bash
docker compose up --build
```

Services:
- API: `http://localhost:3000`
- MySQL: `localhost:3306`

## Deploy on Render

This repository includes `render.yaml` for one-click web-service provisioning.

1. Push repo to GitHub.
2. In Render, create a **Blueprint** and select this repo.
3. Fill secret values in Render for unresolved vars:
   - `DATABASE_URL` (MySQL connection string from your DB provider)
   - `CORS_ORIGINS`
   - `API_BASE_URL`
4. Deploy and verify:
   - `https://<service>.onrender.com/health`
   - `https://<service>.onrender.com/ready`
   - `https://<service>.onrender.com/api-docs`

Notes:
- Trackella expects a MySQL-compatible `DATABASE_URL` (format: `mysql://user:pass@host:3306/dbname`).
- `JWT_SECRET` is generated automatically by Render from `render.yaml`.
- For providers requiring TLS, keep `DB_SSL=true` in Render.

## API Docs

Swagger UI:
- `http://localhost:3000/api-docs`

Additional docs:
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — architecture diagram, problem statement, tradeoffs, lessons learned, future improvements
- `API_DOCUMENTATION.md`
- `MYSQL_SETUP.md`
- `SECURITY.md`

## Health Endpoints

- `GET /health` (liveness)
- `GET /ready` (readiness, validates DB connectivity)

## Scripts

- `npm run dev` — start with nodemon (development)
- `npm start` — start (production)
- `npm test` / `npm run test:unit` — Vitest unit tests (mocked-pool controller/service tests + pure business-logic tests; no database required)
- `npm run test:integration` — supertest-driven integration tests against a real, migrated MySQL database (run `npm run migrate` against your target DB first)
- `npm run test:coverage` — runs the unit + integration suites together and enforces coverage thresholds (70% lines/statements/functions, 60% branches)
- `npm run test:watch` — Vitest in watch mode
- `npm run test:e2e` — black-box smoke test (39 scenarios) against a live server + MySQL
- `npm run migrate` / `npm run migrate:status` / `npm run migrate:down` — schema migrations (see `MYSQL_SETUP.md`)
- `npm run check:syntax` — fast syntax validation of key files
- `npm run healthcheck` — pings a deployed instance's `/health` (set `HEALTH_CHECK_URL`; no-ops without it — see `docs/ARCHITECTURE.md`)
- `npm run promote:admin -- <email>` — operator-only CLI to grant the `admin` role (no HTTP path exists for this — see `SECURITY.md`)
- `node scripts/benchmarkQueries.js [count]` / `node scripts/loadTest.js <baseUrl> <path> [token] [concurrency] [total]` — real, reproducible performance measurement scripts; see `docs/ARCHITECTURE.md`'s "Verified Performance" section for actual numbers

Example integration test run against a disposable local MySQL container:
```bash
DB_HOST=127.0.0.1 DB_PORT=3309 DB_USER=trackella DB_PASSWORD=trackella DB_NAME=trackella_test npm run migrate
DB_HOST=127.0.0.1 DB_PORT=3309 DB_USER=trackella DB_PASSWORD=trackella DB_NAME=trackella_test \
  DISABLE_RATE_LIMIT=true NODE_ENV=test JWT_SECRET=local_test_secret \
  npm run test:coverage
```

Example E2E with custom DB:
```bash
SMOKE_DB_HOST=127.0.0.1 SMOKE_DB_PORT=3307 SMOKE_DB_USER=trackella SMOKE_DB_PASSWORD=trackella SMOKE_DB_NAME=trackella_db npm run test:e2e
```
