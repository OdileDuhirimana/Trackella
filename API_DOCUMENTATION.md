# API Documentation

Interactive docs are available at:

`/api-docs`

## New High-Impact Endpoints
- `GET /api/insights/health`
  Returns a weighted financial health score (0-100) with component breakdown and recommendations. Cached per-user for 30s (see Caching below).
- `GET /api/insights/anomalies`
  Detects unusual transactions using statistical baselines (z-scores) — deterministic statistics, not a trained model.
- `GET /api/goals`
  Lists savings goals.
- `POST /api/goals`
  Creates a savings goal.
- `POST /api/goals/:id/contribute`
  Adds savings contributions and auto-completes goals when target is reached.
- `GET /api/goals/summary`
  Returns aggregate progress across all goals.
- `POST /api/recurring`
  Creates recurring expense automation rules.
- `POST /api/recurring/process-due`
  Materializes due recurring rules into actual expenses.
- `GET /api/exports/me?format=json|csv`
  Exports complete user data snapshot in JSON or CSV. Logged to the audit trail (`audit_logs`).
- `GET /api/admin/audit-logs` **(admin only, `role=admin`)**
  Cross-user audit log read with optional `userId`/`action` filters. Regular users get `403`. See `docs/ARCHITECTURE.md`/`SECURITY.md` for how the admin role is granted (never via the API).
- `GET /api/admin/audit-logs/verify-integrity` **(admin only, `role=admin`)**
  Recomputes the audit log's SHA-256 hash chain and reports `{ valid, brokenAtId, checked }`.

## Pagination, Filtering, and Sorting

Every list endpoint (`GET /api/expenses`, `/api/budgets`, `/api/goals`, `/api/recurring`, `/api/notifications`, `/api/chat/sessions`) accepts:

- `limit` (1-100, default 50) and `skip` (default 0) for pagination
- `sortBy`/`order` — **every list endpoint now supports sorting** (previously only `expenses` and `budgets` did; `goals`, `recurring`, `notifications`, and `chat/sessions` were extended to the same allow-listed-column pattern). See each route's Swagger doc for the resource-specific allow-listed fields.
- Resource-specific filters (e.g. `category`/`month`/`year` on expenses, `status` on goals)

All list responses include `{ total, limit, skip, hasMore }` alongside the resource array, computed from a real `SELECT COUNT(*)` rather than the length of the returned page.

## Caching

The read-heavy analytics endpoints (`GET /api/insights/summary`, `/pie`, `/health`, `/anomalies`) are backed by a short (30s), per-user, in-process TTL cache (`src/shared/ttlCache.js`) — a dashboard polling its own insights on every refresh no longer re-runs the underlying SQL aggregation each time. Cache keys include every query parameter that changes the result, so different requested views never collide. Creating/updating/deleting an expense, creating a budget, or materializing recurring expenses invalidates the acting user's cached insights immediately rather than waiting out the TTL. This cache is per-process (not shared across multiple app instances) — see `src/shared/ttlCache.js`'s header comment for the explicit tradeoff and what swapping in Redis would require.

## Financial Assistant (Chat)

`POST /api/chat` and `POST /api/chat/sessions/:id/messages` are answered by `FinancialAssistantService` (`src/services/financialAssistantService.js`) — deterministic keyword matching against the requesting user's own data, populated into response templates. There is no LLM API call anywhere in this path. See `docs/ARCHITECTURE.md` for the full rationale and what a genuine LLM integration would require.

## Minimal Frontend Client

`client/` is a small React + Vite dashboard (login/signup, expense list + add/delete, budget status) consuming this API directly — see `client/README` section in the main `README.md` for how to run it. It is intentionally minimal (no routing library, no state management library) and is not a claim of full-stack product polish, just evidence the API is consumable end to end from a real browser client with loading/error/empty states.
