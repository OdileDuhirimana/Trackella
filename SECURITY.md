# Security Notes

## Implemented Controls
- JWT auth with refresh-token persistence and rotation. `JWT_SECRET` is read and validated in exactly one place (`src/config/env.js`) and every signer/verifier (`src/middleware/auth.js`) depends on it — there is no independent fallback anywhere in the codebase. The check fails hard (throws, in every environment, not just `NODE_ENV=production`) if the secret is missing or left as the well-known insecure placeholder. See `src/config/env.js` and `src/middleware/auth.js` header comments for the full history of why this is deliberately not scoped to a `NODE_ENV === 'production'` check alone. Every signed token also carries a random `jti` claim so two tokens for the same user minted within the same wall-clock second are never byte-identical (found and fixed via the refresh-token-rotation integration test — see `tests/integration/auth.test.js`).
- Role-based access control (`users.role`, `'user' | 'admin'`). `requireRole()` (`src/middleware/auth.js`) gates `GET /api/admin/audit-logs` and `GET /api/admin/audit-logs/verify-integrity`. There is no HTTP path to grant the admin role to any account — promotion is an operator-only action (`scripts/promoteToAdmin.js`, run with direct database access), never client-controlled input.
- Input validation and sanitization (`express-validator` applied uniformly across all controllers, `xss`, `sanitize-html`). Date fields are validated exactly once per field (the `isISO8601()` chain), not re-validated a second, independent way in the controller body.
- Global and endpoint-specific rate limiting, with an explicit, narrow test-only bypass (`DISABLE_RATE_LIMIT=true`, never set outside `npm run test:integration`) — see `src/middleware/security.js`.
- Helmet security headers and custom security middleware.
- Request size limits and structured request ID tracing.
- Database access through parameterized queries to reduce SQL injection risk.
- Durable, **tamper-evident** audit logging (`audit_logs` table) for security-sensitive actions: signup, login success/failure, logout, token refresh, expense/goal/recurring-rule/chat-session deletion, and data export. Every row is hash-chained (`prev_hash`/`hash`, SHA-256) to the previous row, so an out-of-band edit or deletion (e.g. direct DB access bypassing the application) breaks the chain from that point forward. `AuditLogService.verifyChainIntegrity()` (exposed via `GET /api/admin/audit-logs/verify-integrity`) recomputes the chain and reports exactly where it diverges, if it does. See `src/services/auditLogService.js`'s header comment for the full design and its one honestly-disclosed limit: this detects tampering, it does not prevent a sufficiently privileged attacker from rewriting a consistent-looking chain from their point of compromise forward — real protection against a full DB compromise requires shipping the chain somewhere the attacker doesn't also control (still-open future work, see below). This is separate from the per-request `securityLogger` telemetry, which is console-only and lost on redeploy.
- Error tracking (Sentry, opt-in via `SENTRY_DSN`) and scheduled uptime monitoring (`scripts/healthCheck.js` + `.github/workflows/uptime.yml`) — see `docs/ARCHITECTURE.md`.

## Known Limitations (Honest Disclosure)

- **RBAC is a flat two-role model.** `'user' | 'admin'` only — no per-resource scopes, no role hierarchy. This is a deliberate YAGNI choice (see `docs/ARCHITECTURE.md` Tradeoffs), not an oversight; a real multi-tenant permission model would need more.
- **No CSRF middleware.** Mitigated by bearer-token (non-cookie) JWT auth. `cors({ credentials: true })` is currently unused dead configuration since no cookie-based auth exists — flagged here rather than silently left unexplained.
- **The "financial assistant" chat feature is rule-based keyword matching, not an LLM integration.** It never sends data to an external AI provider. See `docs/ARCHITECTURE.md` Tradeoffs for the full explanation and what a real LLM integration would require (cost/latency tradeoffs, prompt-injection mitigation given it assembles user financial data into a response).
- **The audit log's hash chain is not externally shipped.** It lives in the same MySQL instance as application data. It detects tampering; it does not survive an attacker who compromises the database and rewrites the chain consistently from their point of access forward. Shipping a copy to an independently-controlled store (an external SIEM/log sink) is named as future work, not attempted here.
- **No client-side token refresh in the minimal frontend (`client/`).** The dashboard does not silently rotate the access token when it expires (15 minutes); it detects the resulting 401 and returns the user to the login screen. A production-grade client would implement silent refresh using the stored refresh token.

## Production Checklist
1. Set a strong `JWT_SECRET` (the app refuses to boot without one — see above).
2. Configure `CORS_ORIGINS` to trusted frontends only.
3. Set `NODE_ENV=production`.
4. Use HTTPS at the edge/load balancer.
5. Rotate DB credentials and secrets through your deployment platform.
6. Run `npm run migrate` as part of deployment before starting the app (see `MYSQL_SETUP.md`).
7. Optionally set `SENTRY_DSN` for error tracking, and configure the `HEALTH_CHECK_URL` repository variable (see `.github/workflows/uptime.yml`) once a live URL exists.
8. To grant an account admin access, run `npm run promote:admin -- <email>` with direct access to the production database — never expose this over HTTP.
