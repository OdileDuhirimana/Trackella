import { describe, it, expect, vi, beforeEach } from 'vitest';

function makeMockConnection({ lastHash = null } = {}) {
  return {
    query: vi.fn(async (sql) => {
      if (sql.includes('SELECT hash FROM audit_logs')) return [[{ hash: lastHash }]];
      return [[]];
    }),
    execute: vi.fn(async () => [{}]),
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    release: vi.fn()
  };
}

vi.mock('../../../src/config/database.js', () => ({
  pool: { execute: vi.fn(), query: vi.fn(), getConnection: vi.fn() }
}));

const { pool } = await import('../../../src/config/database.js');
const { AuditLogService, AUDIT_ACTIONS, computeEntryHash } = await import('../../../src/services/auditLogService.js');

beforeEach(() => {
  pool.execute.mockReset();
  pool.query.mockReset();
  pool.getConnection.mockReset();
});

describe('AuditLogService.record', () => {
  it('writes inside a transaction: begin -> lock last row -> insert -> commit -> release', async () => {
    const connection = makeMockConnection({ lastHash: null });
    pool.getConnection.mockResolvedValueOnce(connection);

    await AuditLogService.record({
      userId: 'u1',
      action: AUDIT_ACTIONS.EXPENSE_DELETE,
      targetId: 'e1',
      metadata: { reason: 'user requested' },
      ipAddress: '1.2.3.4',
      requestId: 'req-1'
    });

    expect(connection.beginTransaction).toHaveBeenCalledTimes(1);
    expect(connection.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'));
    expect(connection.execute).toHaveBeenCalledTimes(1);
    expect(connection.commit).toHaveBeenCalledTimes(1);
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(connection.release).toHaveBeenCalledTimes(1);

    const [sql, params] = connection.execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO audit_logs');
    expect(params[0]).toBe('u1');
    expect(params[1]).toBe(AUDIT_ACTIONS.EXPENSE_DELETE);
    expect(params[2]).toBe('e1');
    expect(params[3]).toBe(JSON.stringify({ reason: 'user requested' }));
    // prev_hash (params[7]) is null for the first row in the chain, and
    // hash (params[8]) is a real computed sha256 hex digest.
    expect(params[7]).toBeNull();
    expect(params[8]).toMatch(/^[a-f0-9]{64}$/);
  });

  it('chains off the previous row\'s hash when one exists', async () => {
    const connection = makeMockConnection({ lastHash: 'a'.repeat(64) });
    pool.getConnection.mockResolvedValueOnce(connection);

    await AuditLogService.record({ action: AUDIT_ACTIONS.LOGIN_SUCCESS, userId: 'u1' });

    const [, params] = connection.execute.mock.calls[0];
    expect(params[7]).toBe('a'.repeat(64)); // prev_hash
  });

  it('defaults optional fields to null (supports pre-auth events like a failed login)', async () => {
    const connection = makeMockConnection();
    pool.getConnection.mockResolvedValueOnce(connection);

    await AuditLogService.record({ action: AUDIT_ACTIONS.LOGIN_FAILURE });
    const [, params] = connection.execute.mock.calls[0];
    expect(params.slice(0, 6)).toEqual([null, AUDIT_ACTIONS.LOGIN_FAILURE, null, null, null, null]);
  });

  it('fails open and rolls back when the insert fails mid-transaction', async () => {
    const connection = makeMockConnection();
    connection.execute.mockRejectedValueOnce(new Error('constraint violation'));
    pool.getConnection.mockResolvedValueOnce(connection);

    await expect(AuditLogService.record({ action: AUDIT_ACTIONS.SIGNUP, userId: 'u1' })).resolves.toBeUndefined();
    expect(connection.rollback).toHaveBeenCalledTimes(1);
    expect(connection.release).toHaveBeenCalledTimes(1);
  });

  it('fails open even when the pool cannot hand out a connection at all', async () => {
    pool.getConnection.mockRejectedValueOnce(new Error('pool exhausted'));
    await expect(AuditLogService.record({ action: AUDIT_ACTIONS.SIGNUP, userId: 'u1' })).resolves.toBeUndefined();
  });
});

describe('AuditLogService.verifyChainIntegrity', () => {
  function buildValidChain() {
    const row1CreatedAt = '2024-01-01T00:00:00.000Z';
    const hash1 = computeEntryHash(null, {
      userId: 'u1', action: 'user.signup', targetId: null, metadata: null,
      ipAddress: null, requestId: null, createdAt: row1CreatedAt
    });
    const row2CreatedAt = '2024-01-01T00:01:00.000Z';
    const hash2 = computeEntryHash(hash1, {
      userId: 'u1', action: 'user.login_success', targetId: null, metadata: null,
      ipAddress: null, requestId: null, createdAt: row2CreatedAt
    });
    return [
      { id: 1, user_id: 'u1', action: 'user.signup', target_id: null, metadata: null, ip_address: null, request_id: null, created_at: row1CreatedAt, prev_hash: null, hash: hash1 },
      { id: 2, user_id: 'u1', action: 'user.login_success', target_id: null, metadata: null, ip_address: null, request_id: null, created_at: row2CreatedAt, prev_hash: hash1, hash: hash2 }
    ];
  }

  it('reports valid: true for an untampered chain', async () => {
    pool.query.mockResolvedValueOnce([buildValidChain()]);
    const result = await AuditLogService.verifyChainIntegrity();
    expect(result).toEqual({ valid: true, brokenAtId: null, checked: 2 });
  });

  it('detects tampering: reports the exact row id where the chain first diverges', async () => {
    const rows = buildValidChain();
    rows[1].action = 'user.login_failure'; // tampered after the hash was computed
    pool.query.mockResolvedValueOnce([rows]);

    const result = await AuditLogService.verifyChainIntegrity();
    expect(result.valid).toBe(false);
    expect(result.brokenAtId).toBe(2);
  });

  it('detects a broken prev_hash link even if the row\'s own hash still recomputes for wrong inputs', async () => {
    const rows = buildValidChain();
    rows[1].prev_hash = 'f'.repeat(64); // forged link to a fake predecessor
    pool.query.mockResolvedValueOnce([rows]);

    const result = await AuditLogService.verifyChainIntegrity();
    expect(result.valid).toBe(false);
    expect(result.brokenAtId).toBe(2);
  });

  it('skips pre-chain legacy rows (hash IS NULL) without flagging them as broken', async () => {
    const legacyRow = { id: 1, user_id: 'u1', action: 'user.signup', target_id: null, metadata: null, ip_address: null, request_id: null, created_at: '2023-01-01T00:00:00.000Z', prev_hash: null, hash: null };
    const [chainedRow] = buildValidChain();
    pool.query.mockResolvedValueOnce([[legacyRow, chainedRow]]);

    const result = await AuditLogService.verifyChainIntegrity();
    expect(result).toEqual({ valid: true, brokenAtId: null, checked: 1 });
  });

  it('reports valid: true with zero rows checked for an empty audit log', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const result = await AuditLogService.verifyChainIntegrity();
    expect(result).toEqual({ valid: true, brokenAtId: null, checked: 0 });
  });
});

describe('AuditLogService.findByUserId', () => {
  it('parses JSON metadata strings back into objects', async () => {
    pool.query.mockResolvedValueOnce([[
      { id: 1, user_id: 'u1', action: 'user.login_success', metadata: JSON.stringify({ ip: '1.2.3.4' }) }
    ]]);
    const rows = await AuditLogService.findByUserId('u1');
    expect(rows[0].metadata).toEqual({ ip: '1.2.3.4' });
  });

  it('passes through non-string (already-object/null) metadata unchanged', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1, metadata: null }]]);
    const rows = await AuditLogService.findByUserId('u1');
    expect(rows[0].metadata).toBeNull();
  });

  it('clamps an out-of-range limit to the safe maximum of 200', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await AuditLogService.findByUserId('u1', { limit: 999999 });
    expect(pool.query.mock.calls[0][0]).toContain('LIMIT 200');
  });

  it('falls back to the default limit of 50 for a non-positive or non-integer limit', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await AuditLogService.findByUserId('u1', { limit: -5 });
    expect(pool.query.mock.calls[0][0]).toContain('LIMIT 50');
  });
});

describe('AuditLogService.findAll (admin cross-user read)', () => {
  it('queries with no WHERE clause at all when no filters are given', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await AuditLogService.findAll({});
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).not.toContain('WHERE');
    expect(params).toEqual([]);
  });

  it('applies userId and action filters together, keeping list/count queries in sync', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await AuditLogService.findAll({ userId: 'u1', action: 'user.login_failure' });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('WHERE user_id = ? AND action = ?');
    expect(params).toEqual(['u1', 'user.login_failure']);
  });

  it('parses JSON metadata in cross-user results the same way findByUserId does', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1, metadata: JSON.stringify({ x: 1 }) }]]);
    const rows = await AuditLogService.findAll({});
    expect(rows[0].metadata).toEqual({ x: 1 });
  });
});

describe('AuditLogService.countAll', () => {
  it('reuses the same filter clause builder as findAll', async () => {
    pool.query.mockResolvedValueOnce([[{ count: '12' }]]);
    const count = await AuditLogService.countAll({ userId: 'u1' });
    expect(count).toBe(12);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE user_id = ?');
  });
});
