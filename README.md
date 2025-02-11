# Trackella API

Trackella is an Express + MySQL personal finance backend with:
- expense tracking and auto-categorization
- budgets, insights, mood analytics, forecasting, and gamification
- AI-style contextual financial assistant
- new financial intelligence features and savings-goal planning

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
- `API_DOCUMENTATION.md`
- `MYSQL_SETUP.md`
- `SECURITY.md`

## Health Endpoints

- `GET /health` (liveness)
- `GET /ready` (readiness, validates DB connectivity)

## Scripts

- `npm run dev`
- `npm start`
- `npm test` (smoke test, requires database)
- `npm run test:e2e` (same as smoke test)
- `npm run test:simple`
- `npm run test:swagger`
- `npm run check:syntax`

Example E2E with custom DB:
```bash
SMOKE_DB_HOST=127.0.0.1 SMOKE_DB_PORT=3307 SMOKE_DB_USER=trackella SMOKE_DB_PASSWORD=trackella SMOKE_DB_NAME=trackella_db npm run test:e2e
```
