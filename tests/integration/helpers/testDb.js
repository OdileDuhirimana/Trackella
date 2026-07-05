// Shared helpers for the supertest-driven integration suite.
//
// WHY these tests need real infrastructure (unlike tests/unit/): the goal
// here is to prove the full HTTP → middleware → controller → SQL round trip
// actually works end to end — the exact thing mocked-pool unit tests cannot
// prove, because they assert on the SQL text without ever executing it
// against a real server. This intentionally duplicates a little of what
// tests/smoke-test.js already covers, but as fast, assertion-rich Vitest
// specs that run in the same `npm run test:coverage` pass as everything
// else, rather than a separate black-box script — closing the gap the audit
// flagged (TEST-02 / "Integration Tests") without discarding the smoke test,
// which still serves its own purpose (see vitest.config.js header comment
// and tests/smoke-test.js's own comments).
//
// These tests require:
//   - A reachable, already-migrated MySQL database (see README/CI for the
//     `npm run migrate` step that must run first).
//   - DISABLE_RATE_LIMIT=true, since a handful of tests exercise the
//     5-req/15-min auth rate limiter's endpoints far more than 5 times
//     within one suite run against a single in-process app instance.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import app from '../../../src/app.js';
import { pool } from '../../../src/config/database.js';

export { app, pool };

/**
 * Signs up a fresh, randomly-named user via the real HTTP endpoint (not a
 * direct service call) so every integration test exercises the same signup
 * path a real client would, and returns the tokens plus credentials for
 * follow-up requests.
 */
export async function createTestUser(overrides = {}) {
  const email = overrides.email || `it-${randomUUID()}@example.test`;
  const password = overrides.password || 'Sup3r$ecurePass!';
  const username = overrides.username || `it_user_${randomUUID().slice(0, 8)}`;

  const response = await request(app)
    .post('/api/auth/signup')
    .send({ email, password, username });

  if (response.status !== 201) {
    throw new Error(`Test user signup failed: ${JSON.stringify(response.body)}`);
  }

  return {
    email,
    password,
    username,
    userId: response.body.user.id,
    accessToken: response.body.accessToken,
    refreshToken: response.body.refreshToken
  };
}

export function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}
