# Trackella — Architecture & Engineering Narrative

This document exists to answer the questions a technical reviewer actually asks: what problem does this solve, how is it built, what did the author deliberately choose *not* to do, and why. It supersedes the feature-changelog style of the main `README.md` for anything architectural.

## Table of Contents

- [Problem Statement](#problem-statement)
- [Target Users](#target-users)
- [Success Metrics](#success-metrics)
- [Competitive Analysis](#competitive-analysis)
- [Architecture Overview](#architecture-overview)
- [Architecture Diagram](#architecture-diagram)
- [Request Flow](#request-flow)
- [Tradeoffs](#tradeoffs)
- [Challenges](#challenges)
- [Lessons Learned](#lessons-learned)
- [Technical Debt (Self-Disclosed)](#technical-debt-self-disclosed)
- [Future Improvements](#future-improvements)
- [Deployment](#deployment)

---

## Problem Statement

Most personal-finance tracking is either too shallow (a spreadsheet that only sums numbers) or too heavy (a full budgeting suite that demands linking bank accounts and trusting a third party with financial credentials). People who want to understand *why* they overspend — not just *that* they did — are underserved by both: a spreadsheet won't tell you your spending correlates with feeling stressed, and a bank-linked app won't let you self-host your data or inspect exactly how a "budget health score" is computed.

Trackella is a self-hosted-friendly expense tracking API that combines manual expense entry with statistically-grounded insights (financial health scoring, anomaly detection, mood-spending correlation) — without requiring a bank integration, and with every calculation open to inspection in the source (see [Tradeoffs](#tradeoffs) on why this deliberately avoids over-claiming "AI").

## Target Users

- **Primary:** privacy-conscious individuals who want expense tracking with real analytical depth (budget adherence trends, anomaly flags, mood correlation) but do not want to connect bank credentials to a third-party service.
- **Secondary:** developers evaluating this repository as a portfolio/reference implementation of a secured Express + MySQL API — the intended audience for this document specifically.

## Success Metrics

Since this is a portfolio/reference project rather than a production SaaS with real users, "success" is measured differently than a live product would be:

- **Correctness:** all documented endpoints behave as specified, verified by an end-to-end smoke test (`npm run test:e2e`, 39 scenarios against a live MySQL instance), 300+ Vitest unit tests (mocked-pool controller/service tests plus the original pure business-logic tests, `npm run test:unit`), and a supertest-driven integration suite exercising real HTTP requests against a real, migrated MySQL database (`npm run test:integration`). Combined, `npm run test:coverage` reports 85%+ statement/line coverage and 78%+ branch coverage — measured and enforced (the build fails under the threshold), not asserted without evidence.
- **Engineering honesty:** every claim in documentation matches the actual implementation (see [Tradeoffs](#tradeoffs) — this was a direct response to an internal audit that found "AI-powered" language describing keyword-matching logic).
- **Operability:** a fresh clone can go from `git clone` to a running, migrated, tested API in under 10 minutes following `MYSQL_SETUP.md`.

If this were a live product instead of a reference implementation, the metrics that would matter are user retention after 30 days, % of users who set at least one budget, and % of financial-health-score alerts that a user acts on — none of which are measurable without real users, so they are named here as *what would be tracked*, not claimed as achieved.

## Competitive Analysis

| | Trackella | Spreadsheet | Mint / YNAB-style apps |
|---|---|---|---|
| Setup cost | Low (manual entry) | Low | Medium (bank linking, OAuth) |
| Data ownership | Full (self-hostable, own MySQL) | Full | Low (third-party custody) |
| Statistical insights (anomaly detection, health scoring) | Yes, transparent/inspectable | No (manual formulas only) | Yes, but opaque/proprietary |
| Automatic transaction import | No (deliberately out of scope) | No | Yes |
| Mood/behavioral correlation | Yes | No | Rare |
| Cost | Free / self-hosted | Free | Often subscription |

The deliberate gap: Trackella trades automatic bank-transaction import (which requires trusting a third-party aggregator like Plaid with bank credentials) for full data ownership and inspectable logic. This is a scope decision, not an oversight — see [Tradeoffs](#tradeoffs).

---

## Architecture Overview

Trackella is a **layered Express API** with three effective layers:

```
Routes (validation wiring, Swagger docs)
   ↓
Controllers (request/response shaping, orchestration)
   ↓
Shared domain logic (src/shared/*.js — pure functions)  +  Repository layer (databaseService.js — parameterized SQL)
```

This is an honest three-layer split for the logic that has been extracted (budget-status calculation, date/month bucketing, financial-health scoring, anomaly detection, pagination/sorting) — but it is **not** a complete, uniform domain layer across every one of the 13 resource controllers. Simpler CRUD controllers (goals, recurring expenses, notifications) still mix light business logic into the controller directly. This is a deliberate, disclosed scope boundary: see [Technical Debt](#technical-debt-self-disclosed).

**What moved into `src/shared/`:**

| Module | Responsibility | Why it was extracted |
|---|---|---|
| `dateUtils.js` | UTC month/day bucketing, date-range filtering | Was reimplemented with subtly different logic in 5 files |
| `budgetStatus.js` | Budget percentage bands → alert level | Was implemented 3 different ways with different thresholds |
| `insightsCalculations.js` | Financial health scoring, anomaly z-scores, story narrative | The actual value-proposition logic; needed to be unit-testable without a live database |
| `constants.js` | Category/mood/cadence/status enums | Was duplicated as literal arrays across validators, controllers, and Swagger config |
| `pagination.js` | Limit/skip/sort normalization + SQL-safe sort-field allow-listing | Needed once, consistently, everywhere a list endpoint exists |

**Repository layer (`databaseService.js`):** every table has a corresponding `*Service` object (e.g. `ExpenseService`, `BudgetService`) with parameterized `mysql2` queries. All per-user data access is scoped by `user_id` at the SQL level, which is the primary IDOR defense.

## Architecture Diagram

```mermaid
flowchart TD
    Client["Client (HTTP)"]

    subgraph Express["Express App (src/app.js)"]
        MW["Middleware chain:<br/>request-id → helmet → CORS →<br/>security headers → sanitize →<br/>rate limit → express.json"]
        Routes["Routes (src/routes/*.js)<br/>+ express-validator chains"]
        Controllers["Controllers (src/controllers/*.js)<br/>request/response shaping"]
        Shared["src/shared/*.js<br/>pure domain logic<br/>(dateUtils, budgetStatus,<br/>insightsCalculations, pagination)"]
        Repo["databaseService.js<br/>parameterized SQL, per-user scoped"]
        Audit["auditLogService.js<br/>security-sensitive action log"]
    end

    DB[("MySQL<br/>(mysql2 pool)")]
    Migrations["Umzug migrations<br/>(src/migrations/*.js)"]

    Client --> MW --> Routes --> Controllers
    Controllers --> Shared
    Controllers --> Repo
    Controllers --> Audit
    Repo --> DB
    Audit --> DB
    Migrations -.->|schema versioning| DB
```

## Request Flow

Example: `POST /api/expenses` (create an expense)

1. **Middleware chain** (`src/app.js`): request ID assigned → Helmet CSP headers → CORS origin check → custom security headers → input sanitization (`xss`/`sanitize-html`) → global rate limit (100 req/15min) → JSON body parsing.
2. **Route** (`src/routes/expenses.js`): `authRequired` middleware verifies the JWT and attaches `req.user`; `validateCreateExpense` (express-validator chain) rejects malformed amount/category/mood/date before the controller ever runs.
3. **Controller** (`src/controllers/expensesController.js`): applies auto-categorization if no category given, calls `ExpenseService.create()`.
4. **Repository** (`databaseService.js`): parameterized `INSERT`, scoped implicitly by the authenticated `req.user.id`.
5. **Response**: `201` with the created expense, or a `400` with field-level validation errors, or a `500` funneled through the centralized error handler (which logs `requestId` for traceability).

## Tradeoffs

This section documents deliberate engineering decisions and what was traded away, in the spirit of an honest ADR (Architecture Decision Record) rather than a marketing pitch.

### 1. Raw `mysql2` over an ORM

**Decision:** hand-written parameterized SQL via `mysql2/promise`, no Sequelize/Prisma/TypeORM.
**Why:** for a project this size (13 resources, no complex relational graph beyond simple foreign keys), an ORM's abstraction overhead (migration DSLs, model definitions duplicating the schema, N+1-prone lazy loading by default) outweighs its benefit. Every query is visible and its cost is inspectable.
**Cost:** no automatic eager-loading, no schema-from-model generation — the schema is defined once in migration files and models are separate DTOs (see [Technical Debt](#technical-debt-self-disclosed) on why the DTOs and the DB access layer are still disconnected).

### 2. Hand-rolled smoke test *and* a real unit test framework, not one or the other

**Decision:** keep `tests/smoke-test.js` (39-scenario black-box HTTP test against a live server + MySQL) as `npm run test:e2e`, and add Vitest (`npm test`) for pure business-logic unit tests.
**Why:** these test different things. The smoke test proves the wired-up system works end-to-end (auth, rate limiting, real SQL, real HTTP) — valuable signal a pure-unit suite can't provide. Vitest proves the actual scoring/anomaly-detection math is correct in isolation, fast, and without infrastructure — valuable signal the smoke test can't provide (it only sees "did the endpoint return 200," not "is the z-score threshold logic actually correct at the boundary").
**Cost:** two test-running mental models in one repo instead of one. Mitigated by keeping them clearly separated (`test:e2e` vs `test`/`test:unit`) and documented here.

### 3. The "financial assistant" chat feature is rule-based, not LLM-backed

**Decision:** `FinancialAssistantService` (`src/services/financialAssistantService.js`) answers user questions via deterministic keyword matching (`if (query.includes('budget'))`) against hardcoded response templates populated with the user's real numbers.
**Why this is disclosed here:** this project's code previously described this feature as "AI-powered" / "AI Chat" throughout Swagger docs, README, and route comments. It is not — there is no LLM API call, no prompt, no model inference anywhere in the dependency tree. That mismatch was flagged in an internal audit and has been corrected everywhere the claim appeared (Swagger tags/descriptions, README, test names, this document). The current implementation is legitimate, working, rule-based logic — the fix was to describe it accurately, not to remove it.
**What a genuine LLM integration would require** (deliberately out of scope for this pass): a model provider (e.g. via an AI SDK), a cost/latency tradeoff analysis (financial context assembled into a prompt on every message has a real per-request cost), and explicit prompt-injection mitigation — since the assistant already ingests user-controlled expense `description` text, a real LLM integration would need to treat that text as untrusted input to a prompt, not just untrusted input to SQL.

### 4. Statistical anomaly detection, not machine learning

**Decision:** `calculateAnomalies()` (`src/shared/insightsCalculations.js`) flags transactions using z-scores (global and per-category) against a fixed threshold (2.2 standard deviations, 3.0 for "high" severity).
**Why:** this is simple, explainable, and testable — a reviewer can verify the exact threshold and reasoning for every flagged transaction, which a trained model would obscure. For the transaction volumes a personal finance tracker actually sees per user (hundreds to low thousands), a trained anomaly model would be both overkill and less auditable.
**Cost:** requires at least 5 transactions in the analysis window to produce any signal, and is sensitive to a single extreme outlier inflating the population standard deviation it's measured against (documented and tested in `tests/unit/insightsCalculations.test.js`).

### 5. Partial domain-layer extraction, not a full Repository/Service/Controller rewrite

**Decision:** extract the most duplicated and most reviewer-visible business logic (budget status, date bucketing, financial-health/anomaly scoring) into `src/shared/`, but leave simpler CRUD controllers (goals, recurring expenses, chat sessions) with their light logic still inline.
**Why:** a full architectural rewrite (Repository interfaces + dependency injection across all 13 resources) is a multi-week undertaking with real regression risk for logic that, in the simpler controllers, has no duplication problem to fix. Effort was directed at the highest-value extraction (fixing actual bugs and actual duplication) rather than uniform abstraction for its own sake.
**Cost:** the codebase is not uniformly layered. This is called out explicitly rather than presented as more architecturally consistent than it is — see [Technical Debt](#technical-debt-self-disclosed).

### 6. Migrations added alongside, not instead of, boot-time schema application

**Decision:** `initializeDatabase()` still runs automatically on app boot, but now delegates to the Umzug migration runner instead of inlining `CREATE TABLE IF NOT EXISTS` statements.
**Why:** this preserves the "clone and run" developer experience (no separate migration step required for local dev) while giving CI/production an explicit, auditable, versioned migration path (`npm run migrate`) with a real up/down/status history in the `schema_migrations` table.
**Cost:** schema changes must now be added as new migration files rather than edited in place — a deliberate constraint, not an oversight (editing an already-applied migration would desync environments that already ran it).

### 7. RBAC: a flat two-role model, not a general permissions system

**Decision (superseded from an earlier "no RBAC" tradeoff):** ownership-based scoping (`WHERE user_id = ?`) remains the primary authorization mechanism for every user-owned resource — it is not replaced by roles. A `role` column (`'user' | 'admin'`, migration `003_add_user_role`) and `requireRole()` middleware (`src/middleware/auth.js`) add exactly one admin-gated surface: the cross-user audit log viewer (`GET /api/admin/audit-logs`, `GET /api/admin/audit-logs/verify-integrity`).
**Why still deliberately minimal:** this codebase's own stated principle is "no unnecessary abstraction layers" (`MAIN-05`). A general-purpose permissions system (per-resource scopes, a role hierarchy) has no current feature that needs it — the one real need (an admin being able to see cross-user audit data without giving every admin raw DB access) is satisfied by the flat two-role model. Extending this to a richer model if a real feature needs it is a non-breaking additive change (more `ENUM` values, more `requireRole()` call sites), not a rewrite.
**Why role is embedded in the JWT rather than checked against the DB on every request:** `requireRole()` reads `req.user.role` from the already-signature-verified access token, not a fresh DB lookup. Cost: a role change takes effect on the user's next token refresh (≤15 minutes), not instantly. Benefit: no extra query on every authenticated request just to re-confirm a claim already inside a cryptographically verified token.
**Why there is no HTTP path to become an admin:** `authController.signup` never accepts or forwards a `role` field — `UserService.create()` defaults it to `'user'` regardless of what a client sends. The only way to create an admin is `scripts/promoteToAdmin.js`, run with direct database access. This mirrors "never trust client input for authorization," applied to the role itself, not just to ownership checks.

### 8. In-memory TTL cache, not Redis

**Decision:** `src/shared/ttlCache.js` provides a 30-second, per-process, per-user TTL cache for the read-heavy analytics endpoints (`insightsController.js`), invalidated eagerly on the mutations that would change their result (new/updated/deleted expense, new budget, materialized recurring expenses).
**Why:** consistent with [Tradeoff #1](#1-raw-mysql2-over-an-orm)'s "fewer moving parts" reasoning — this project has exactly one external runtime dependency (MySQL) by design. Adding Redis for a single-instance deployment's dashboard-refresh caching would be infrastructure the project's actual scale doesn't yet justify.
**Cost, stated plainly:** this cache does not survive a process restart and is not shared across multiple instances behind a load balancer. The moment this app runs as more than one instance, this needs to become Redis (or a similar shared cache) — the `get`/`set`/`getOrCompute`/`invalidateUser` interface is deliberately narrow so that swap touches one file, not every call site that uses it today.

---

## Challenges

- **Reconciling three divergent budget-status implementations without changing observable API behavior.** `Budget.calculateStatus()`, `BudgetService.getStatus()`, and `AIChatService.calculateBudgetAnalytics()` used different percentage-band thresholds (some had a `caution` tier at 60%, some didn't). Consolidating into one `calculateBudgetStatus()` required picking the most granular scheme (four bands) as canonical and verifying every call site's response shape was preserved via the existing smoke test before and after.
- **Fixing the N+1 in `checkBudgetAlerts` without changing alert semantics.** The original code re-fetched the user's entire notification list inside a `for` loop over budgets, using it only to detect "was this alert already sent." Hoisting the fetch above the loop is safe only because no notification created *during* the loop needs to be visible to a later iteration of the *same* loop — a subtlety worth stating explicitly since a naive "just hoist it" refactor could silently change behavior if that assumption were wrong.
- **Pushing insights queries into bounded SQL date ranges without breaking the anomaly detection window semantics.** The anomaly/health-score endpoints previously fetched a user's *entire* expense history and filtered in JavaScript. Replacing that with `ExpenseService.findByUserIdInRange()` required confirming the exact inclusive/exclusive boundary behavior of the old `filterByRange()` helper (inclusive on both ends) and matching it exactly in the new SQL `BETWEEN` query, then verifying via the smoke test and new unit tests that scores didn't shift.

## Verified Performance

Numbers below are real, reproducible measurements from scripts in this repository (`scripts/benchmarkQueries.js`, `scripts/loadTest.js`) — not estimates. k6 was not available in the environment this pass was done in, so `scripts/loadTest.js` is the "simpler concurrent-request script" fallback; this is disclosed rather than presented as a k6 run.

**SQL-pushdown fix, before/after (`node scripts/benchmarkQueries.js <count>`):** this benchmarks the two real functions in `databaseService.js` that represent the "before" (fetch everything, filter in JS) and "after" (bounded SQL date range) patterns — `ExpenseService.findByUserId` still exists and is still legitimately used elsewhere, it is not deleted-then-reconstructed code.

| Seeded expenses | `findByUserId` (before) avg | `findByUserIdInRange` (after) avg | Speedup | Rows transferred (after vs before) |
|---|---|---|---|---|
| 5,000 | 92.40ms | 2.39ms | 38.6x | 23 vs 5,000 (99.5% fewer) |
| 20,000 | 177.86ms | 4.39ms | 40.5x | 100 vs 20,000 (99.5% fewer) |

The absolute "before" latency roughly doubles as history doubles (92ms → 178ms); the "after" latency stays close to flat (2.4ms → 4.4ms) because it's bounded by "rows in the current month," not "total rows ever." That gap widens, not narrows, as a real user's history grows — the exact scaling problem the fix targets.

**Concurrent-request load test (`node scripts/loadTest.js`), against a locally running instance with a seeded user:**

| Endpoint | Concurrency | Requests | Throughput | Avg latency | p95 latency |
|---|---|---|---|---|---|
| `GET /health` | 50 | 500 | 179.7 req/s | 139ms | 483ms |
| `GET /api/insights/summary` | 20 | 200 | 85.3 req/s | 149ms | 439ms |
| `GET /api/expenses` | 20 | 200 | 24.5 req/s | 604ms | 2,436ms |

All requests returned `200` in every run (zero errors) — the numbers above are latency/throughput under load, not a failure/error-rate finding. The `/api/expenses` result surfaced a real, honestly-reported scalability observation, not a fabricated clean result: `src/config/database.js`'s MySQL pool is configured with `connectionLimit: 10` (see that file), and at concurrency 20 against an endpoint that runs two queries per request (the paginated `SELECT` plus the `COUNT(*)`, see `ExpenseService.findByUserId`/`count`), requests queue for a pooled connection once more than 10 are in flight — visible in the wide gap between p50 and p95 latency. Raising `connectionLimit` (and/or reducing per-request query count) is the concrete next step this data points to, named here rather than silently tuned away without evidence.

## Lessons Learned

- **A codebase can have strong security fundamentals and weak domain-logic discipline at the same time** — this project's parameterized-SQL/auth/rate-limiting hygiene was consistently solid, while the actual differentiating logic (scoring, anomaly detection) was the least-tested, most-duplicated part. The lesson: security checklist items are necessary but not sufficient signals of overall code quality; the domain logic deserves the same rigor.
- **"It works" and "it's honestly described" are different bars, and the second one is easy to silently fail.** The "AI" mislabeling wasn't a lie in the sense of intentional deception — it's the natural drift that happens when a feature is scaffolded with an ambitious name early on and the implementation never catches up (or the name never gets revisited once the implementation is understood to be simpler). Treating documentation claims as a thing that needs its own review pass — separate from "does the code work" — is the actual lesson.
- **Decorative tests are worse than no tests.** `simple-test.js` and the two swagger-test scripts printed unconditional success messages regardless of actual behavior. A green CI checkmark from those scripts was actively misleading. Deleting them and replacing with real assertions (or a real framework) was a net trust improvement even though the total "test count" temporarily looked smaller mid-migration.
- **Writing a real integration test found a real bug that a mocked unit test never could have.** The refresh-token-rotation integration test (`tests/integration/auth.test.js`) initially failed with the "new" refresh token being byte-identical to the "old" one — `jwt.sign()` had no unique claim, so two tokens minted for the same user within the same wall-clock second were literally the same string, silently defeating rotation's actual security purpose. A unit test mocking `jsonwebtoken` would never have exercised the real timing behavior that surfaced this; only a test hitting the real signing function twice in quick succession could. Fixed by adding a random `jti` claim (`src/middleware/auth.js`). The broader lesson: integration tests earn their cost not just by covering more code, but by exercising real timing/concurrency behavior that a mock, by construction, cannot reproduce.
- **A "requires a live database" testing gap and a coverage-number gap are the same problem wearing two names.** The prior remediation pass's `tests/unit/` suite was genuinely well-built but scoped to `src/shared/*` specifically *because* the controllers/services required a live database to exercise. Once that constraint was addressed with `vi.mock()` at the module boundary (not a DI rewrite — see Technical Debt), both problems resolved together: coverage went from ~12% to 85%+ without needing infrastructure changes to unlock it.

## Technical Debt (Self-Disclosed)

This list exists so nobody has to discover these limitations by reading every file — they are named here on purpose. Items resolved in the most recent remediation pass are marked **(closed)** rather than deleted, so the history of what was fixed is visible, not just the current state.

- **No uniform Repository/Service/Controller layering.** `src/shared/` holds the highest-value extracted logic; simpler controllers (goals, recurring, chat sessions, notifications) still have light logic inline. See [Tradeoff #5](#5-partial-domain-layer-extraction-not-a-full-repositoryservicecontroller-rewrite). **Still open** — not attempted in this pass; see Future Improvements.
- **No dependency injection.** The MySQL pool and `JWT_SECRET` are module-level values imported directly, not injected. **Still open.** What *did* change: controller/service unit testing no longer requires a live database — `vi.mock()` against the `databaseService.js`/`config/database.js` module boundaries unlocks fast, isolated controller tests (see `tests/unit/controllers/*.test.js`) without needing a DI container. True DI (constructor injection or a container) remains future work for the specific goal of testing without any mocking at all; it was not required to reach the current test coverage.
- **`category`/`mood`/`cadence` are `VARCHAR`, not SQL `ENUM`, at the database layer.** Enforcement is at the application layer only (`src/shared/constants.js` + express-validator). A direct/raw SQL write (outside the API) could bypass this. **Still open** — not done in this pass, for the same "avoid an additional risky schema change" reasoning as before.
- **No RBAC (closed).** A `role` column and `requireRole()` middleware now exist — see [Tradeoff #7](#7-rbac-a-flat-two-role-model-not-a-general-permissions-system). Scope note: this is a flat two-role model (`user`/`admin`), not a general permissions system — see that tradeoff for why that's still the right amount of abstraction.
- **No caching layer (closed).** See [Tradeoff #8](#8-in-memory-ttl-cache-not-redis). Scope note: in-memory/per-process, not Redis/shared — an explicitly accepted limitation for this project's single-instance target, not a full solution for a multi-instance deployment.
- **No background job runner.** `POST /api/recurring/process-due` runs synchronously inside the HTTP request; a user with many recurring rules and a long-unprocessed backlog will experience a slow response rather than an async job. **Still open.**
- **Audit log has no tamper-evidence (closed) or external shipping (still open).** Hash-chaining (`src/services/auditLogService.js`, migration `004_add_audit_log_hash_chain`) now makes undetected tampering with historical rows impossible without breaking a verifiable chain (`GET /api/admin/audit-logs/verify-integrity`). Shipping a copy outside this database (an external SIEM) — the only real defense against a full DB compromise rewriting the chain from an attacker's point of access forward — remains future work; see `SECURITY.md`.
- **No live deployed instance is currently linked in the README.** `render.yaml` is configured and ready (see [Deployment](#deployment)), but this repository does not claim a live URL that hasn't been verified reachable. **Still open** — explicitly out of reach for this pass (see Future Improvements).
- **The minimal frontend (`client/`) has no automated tests.** The backend has 300+ Vitest tests plus integration coverage; the React client (login/signup, expense list, budget status) was verified via a production build (`vite build`) and manual code review, not an automated test suite. Adding component tests (e.g. Vitest + Testing Library) is reasonable next-pass work if the client grows beyond its current minimal scope.
- **No client-side silent token refresh.** See `SECURITY.md`.

## Future Improvements

Roughly ordered by expected impact-to-effort ratio for a *next* pass, deliberately not attempted in this one:

1. **Full Repository/Service/Controller layering with dependency injection**, enabling true unit tests of controllers with zero mocking (a DI container like `awilix` or manual constructor injection). Partially superseded in practice by mocked-module unit tests (see Technical Debt above), but real DI remains the more architecturally complete answer.
2. **A real LLM-backed version of the financial assistant**, with an explicit cost/latency budget and prompt-injection mitigation for user-controlled expense text — see [Tradeoff #3](#3-the-financial-assistant-chat-feature-is-rule-based-not-llm-backed).
3. **Background job runner** (even a simple in-process queue) for `process-due` recurring-expense materialization and budget-alert checks.
4. **Promote `category`/`mood`/`cadence` to real SQL `ENUM` columns**, closing the gap between application-layer and database-layer enforcement.
5. **Ship the audit log's hash chain (or the whole log) to an external, independently-controlled store**, closing the one remaining gap in the tamper-evidence design — see `SECURITY.md`.
6. **A genuinely separate staging environment** on Render (or equivalent), and an actual, verified live deployment — both explicitly out of reach in this pass (no infrastructure access to provision one; see [Deployment](#deployment)).
7. **Redis-backed caching** if/when this app runs as more than one instance — see [Tradeoff #8](#8-in-memory-ttl-cache-not-redis).
8. **Component tests for the minimal frontend client**, and a proper client-side session-refresh flow instead of the current "detect 401, bounce to login" handling.

## Deployment

This repository includes a ready-to-use `render.yaml` Blueprint (Render web service, `npm ci` build, `npm start` run, health check on `/health`, `JWT_SECRET` auto-generated, `DATABASE_URL`/`CORS_ORIGINS` left for manual configuration). See `README.md` "Deploy on Render" for the exact steps.

As of this pass, deployment was verified structurally (the Render Blueprint config is valid and the app boots correctly against a real MySQL instance locally, including running migrations on startup — see [Challenges](#challenges) and the CI pipeline in `.github/workflows/ci.yml`, which now also runs `npm run migrate` and a full integration-test-plus-coverage gate against a live MySQL service container). No live public URL is asserted here — provisioning an actual Render account/service is an infrastructure step outside this codebase change and is intentionally not claimed as done. Anyone forking this repository can reach a live deployment by following the three steps in `README.md`.

**Operational tooling added this pass, also not yet exercised against a live deployment for the same reason:**
- **Error tracking:** `src/config/sentry.js` initializes `@sentry/node` if `SENTRY_DSN` is set; unconfigured, it is a documented no-op (see that file). Never tested against a real Sentry project — there is no live deployment to generate real errors from yet.
- **Uptime monitoring:** `scripts/healthCheck.js` + `.github/workflows/uptime.yml` (a 15-minute cron) ping `/health`. Without a `HEALTH_CHECK_URL` repository variable configured, the workflow runs and exits successfully having done nothing — again, disclosed as real-but-inactive infrastructure rather than a check faked to pass against a URL that doesn't exist.

**Minimal frontend client (`client/`):** a React + Vite dashboard consuming this API — see `README.md`'s Frontend section. It has no deployment story of its own yet (it would need its own static hosting, e.g. Vercel/Netlify/a Render static site, and a `VITE_API_BASE_URL` pointed at wherever the API ends up); this was out of scope for this pass alongside the API's own deployment gap.
