# Security Notes

## Implemented Controls
- JWT auth with refresh-token persistence and rotation.
- Input validation and sanitization (`express-validator`, `xss`, `sanitize-html`).
- Global and endpoint-specific rate limiting.
- Helmet security headers and custom security middleware.
- Request size limits and structured request ID tracing.
- Database access through parameterized queries to reduce SQL injection risk.

## Production Checklist
1. Set a strong `JWT_SECRET`.
2. Configure `CORS_ORIGINS` to trusted frontends only.
3. Set `NODE_ENV=production`.
4. Use HTTPS at the edge/load balancer.
5. Rotate DB credentials and secrets through your deployment platform.
