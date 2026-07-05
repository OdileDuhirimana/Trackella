import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { app, pool, createTestUser, authHeader } from './helpers/testDb.js';
import { AuditLogService } from '../../src/services/auditLogService.js';

afterAll(async () => {
  await pool.end();
});

describe('Audit log hash-chain integrity (real MySQL)', () => {
  it('reports a valid chain after real signup/login activity writes real chained rows', async () => {
    const user = await createTestUser();
    await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });

    const result = await AuditLogService.verifyChainIntegrity();
    expect(result.valid).toBe(true);
    expect(result.checked).toBeGreaterThan(0);
  });

  it('detects tampering when a row is modified directly in the database, bypassing the app', async () => {
    const user = await createTestUser();

    const [rows] = await pool.query(
      "SELECT id, action FROM audit_logs WHERE user_id = ? AND action = 'user.signup' ORDER BY id DESC LIMIT 1",
      [user.userId]
    );
    const { id: targetId, action: originalAction } = rows[0];

    // Simulate exactly the threat model this feature defends against: an
    // attacker (or operator error) with direct DB access editing a row
    // without going through AuditLogService.record(). The row is restored
    // in `finally` — this shared test database is a long-lived fixture
    // across the whole integration suite (and across local re-runs), so a
    // tampering test must not leave the audit trail permanently broken for
    // every test that runs after it.
    try {
      await pool.execute("UPDATE audit_logs SET action = 'user.login_success' WHERE id = ?", [targetId]);

      const result = await AuditLogService.verifyChainIntegrity();
      expect(result.valid).toBe(false);
      expect(result.brokenAtId).toBeLessThanOrEqual(targetId);
    } finally {
      await pool.execute('UPDATE audit_logs SET action = ? WHERE id = ?', [originalAction, targetId]);
    }

    const healedResult = await AuditLogService.verifyChainIntegrity();
    expect(healedResult.valid).toBe(true);
  });

  it('is reachable end to end via the admin-gated HTTP endpoint', async () => {
    const admin = await createTestUser();
    await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [admin.userId]);
    const relogin = await request(app).post('/api/auth/login').send({ email: admin.email, password: admin.password });

    const response = await request(app)
      .get('/api/admin/audit-logs/verify-integrity')
      .set(authHeader(relogin.body.accessToken));

    expect(response.status).toBe(200);
    expect(typeof response.body.valid).toBe('boolean');
    expect(typeof response.body.checked).toBe('number');
  });
});
