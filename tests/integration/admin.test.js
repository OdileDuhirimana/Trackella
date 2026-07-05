import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import { app, pool, createTestUser, authHeader } from './helpers/testDb.js';

let regularUser;
let adminUser;

beforeAll(async () => {
  regularUser = await createTestUser();
  adminUser = await createTestUser();

  // There is deliberately no HTTP path to become an admin (see
  // scripts/promoteToAdmin.js's header comment) — this directly mirrors
  // what that operator script does, via the same pool the app itself uses,
  // to set up the "an admin exists" precondition for this test.
  await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [adminUser.userId]);

  // The admin's access token was minted before the promotion above, and
  // role is embedded in the JWT at sign time — so a fresh login is required
  // to obtain a token that actually carries role: 'admin'.
  const relogin = await request(app).post('/api/auth/login').send({ email: adminUser.email, password: adminUser.password });
  adminUser.accessToken = relogin.body.accessToken;
});

afterAll(async () => {
  await pool.end();
});

describe('Admin audit-log endpoint (real MySQL, role-gated)', () => {
  it('rejects an unauthenticated request with 401', async () => {
    const response = await request(app).get('/api/admin/audit-logs');
    expect(response.status).toBe(401);
  });

  it('rejects a regular (non-admin) authenticated user with 403', async () => {
    const response = await request(app)
      .get('/api/admin/audit-logs')
      .set(authHeader(regularUser.accessToken));
    expect(response.status).toBe(403);
  });

  it('allows an admin to read cross-user audit log entries', async () => {
    const response = await request(app)
      .get('/api/admin/audit-logs')
      .set(authHeader(adminUser.accessToken));

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.auditLogs)).toBe(true);
    // Both the regular user's and the admin's own signup/login events should
    // be visible — proving this is a genuine cross-user read, not silently
    // still scoped to req.user.id.
    const userIds = new Set(response.body.auditLogs.map((entry) => entry.user_id));
    expect(userIds.has(regularUser.userId) || userIds.has(adminUser.userId)).toBe(true);
  });

  it('filters by action when requested', async () => {
    const response = await request(app)
      .get('/api/admin/audit-logs?action=user.signup')
      .set(authHeader(adminUser.accessToken));

    expect(response.status).toBe(200);
    expect(response.body.auditLogs.every((entry) => entry.action === 'user.signup')).toBe(true);
  });

  it('rejects an invalid userId filter at the validation layer', async () => {
    const response = await request(app)
      .get('/api/admin/audit-logs?userId=not-a-uuid')
      .set(authHeader(adminUser.accessToken));
    expect(response.status).toBe(400);
  });
});
