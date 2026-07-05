// Global Vitest setup, loaded before every test file (see vitest.config.js
// `test.setupFiles`).
//
// WHY this exists: src/config/env.js now hard-fails (by design — see its
// header comment and src/middleware/auth.js) if JWT_SECRET is unset or left
// as the well-known insecure placeholder, in every environment including
// tests. Any test that imports (directly or transitively) auth.js, app.js,
// or a controller that signs/verifies tokens needs a real-looking secret
// present before that import happens. Centralizing it here means individual
// test files never need to remember to set it themselves, and never risk
// using a value that collides with the actual insecure placeholder the
// production guard checks for.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit_test_secret_never_used_outside_ci_or_local_tests';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS || 'http://localhost:3000';
