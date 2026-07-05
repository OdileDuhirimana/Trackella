import { describe, it, expect, vi, beforeEach } from 'vitest';

// databaseService.js talks to MySQL exclusively through the `pool` export of
// config/database.js. Mocking that one seam lets every *Service object be
// exercised — including the SQL text it builds, the allow-listed
// sort/pagination clamping, and result-shape normalization — without a live
// database. This is deliberately a *unit* test (see tests/integration/ for
// the real-database counterpart that proves the SQL text these tests assert
// on actually executes against a real MySQL server).
vi.mock('../../../src/config/database.js', () => ({
  pool: {
    execute: vi.fn(),
    query: vi.fn()
  }
}));

const { pool } = await import('../../../src/config/database.js');
const {
  UserService,
  ExpenseService,
  BudgetService,
  TokenService,
  AchievementService,
  NotificationService,
  ChatService,
  SavingsGoalService,
  RecurringExpenseService,
  SystemService
} = await import('../../../src/services/databaseService.js');

beforeEach(() => {
  pool.execute.mockReset();
  pool.query.mockReset();
  pool.execute.mockResolvedValue([[]]);
  pool.query.mockResolvedValue([[]]);
});

describe('UserService', () => {
  it('create() inserts and returns the created user shape (no password hash), defaulting role to "user"', async () => {
    pool.execute.mockResolvedValueOnce([{ insertId: 1 }]);
    const result = await UserService.create({ id: 'u1', email: 'a@b.com', username: 'alice', passwordHash: 'hash' });
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO users'), ['u1', 'a@b.com', 'alice', 'hash', 0, 1, 'user']);
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).toEqual({ id: 'u1', email: 'a@b.com', username: 'alice', xp: 0, level: 1, role: 'user' });
  });

  it('create() never lets the caller pass an admin role through unvalidated (signup never supplies one)', async () => {
    pool.execute.mockResolvedValueOnce([{ insertId: 1 }]);
    // authController.signup never passes a `role` field, so this defaults —
    // this test documents that default rather than trusting caller input.
    const result = await UserService.create({ id: 'u1', email: 'a@b.com', username: 'alice', passwordHash: 'hash' });
    expect(result.role).toBe('user');
  });

  it('findByEmail returns null when no row matches', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    const result = await UserService.findByEmail('missing@b.com');
    expect(result).toBeNull();
  });

  it('findByEmail returns the row when found', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 'u1', email: 'a@b.com' }]]);
    const result = await UserService.findByEmail('a@b.com');
    expect(result).toEqual({ id: 'u1', email: 'a@b.com' });
  });

  it('update() with no fields short-circuits to findById without an UPDATE call', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 'u1' }]]);
    const result = await UserService.update('u1', {});
    expect(pool.execute).toHaveBeenCalledTimes(1);
    expect(pool.execute).toHaveBeenCalledWith('SELECT * FROM users WHERE id = ?', ['u1']);
    expect(result).toEqual({ id: 'u1' });
  });

  it('update() builds a parameterized SET clause from the update object', async () => {
    pool.execute.mockResolvedValueOnce([{}]); // UPDATE
    pool.execute.mockResolvedValueOnce([[{ id: 'u1', xp: 50 }]]); // findById
    await UserService.update('u1', { xp: 50 });
    expect(pool.execute).toHaveBeenNthCalledWith(1, 'UPDATE users SET xp = ? WHERE id = ?', [50, 'u1']);
  });
});

describe('ExpenseService', () => {
  it('create() inserts with all fields including mood', async () => {
    await ExpenseService.create({ id: 'e1', userId: 'u1', amount: 10, category: 'Food', description: 'x', date: '2024-01-01', mood: 'happy' });
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO expenses'), ['e1', 'u1', 10, 'Food', 'x', '2024-01-01', 'happy']);
  });

  it('findByUserId applies month+year and category filters together', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { month: 6, year: 2024, category: 'Food' });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('DATE_FORMAT(date, "%Y-%m") = ?');
    expect(sql).toContain('AND category = ?');
    expect(params).toEqual(['u1', '2024-06', 'Food']);
  });

  it('findByUserId falls back to the default sort column for an unrecognized sortBy', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { sortBy: 'password_hash; DROP TABLE users;', order: 'ASC' });
    const [sql] = pool.query.mock.calls[0];
    expect(sql).toContain('ORDER BY date ASC');
    expect(sql).not.toContain('DROP TABLE');
  });

  it('findByUserId accepts an allow-listed sortBy/order', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { sortBy: 'amount', order: 'ASC' });
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY amount ASC');
  });

  it('findByUserId applies LIMIT only for a positive integer, and OFFSET only alongside a positive skip', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { limit: 10, skip: 5 });
    expect(pool.query.mock.calls[0][0]).toMatch(/LIMIT 10 OFFSET 5/);

    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { limit: 10 });
    expect(pool.query.mock.calls[1][0]).not.toContain('OFFSET');

    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserId('u1', { limit: -5 });
    expect(pool.query.mock.calls[2][0]).not.toContain('LIMIT');
  });

  it('count() reuses the same filter clause as findByUserId and returns a number', async () => {
    pool.query.mockResolvedValueOnce([[{ count: '7' }]]);
    const result = await ExpenseService.count('u1', { category: 'Food' });
    expect(result).toBe(7);
    expect(pool.query.mock.calls[0][0]).toContain('SELECT COUNT(*) as count FROM expenses');
  });

  it('count() defaults to 0 when the query returns no rows', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const result = await ExpenseService.count('u1', {});
    expect(result).toBe(0);
  });

  it('findByUserIdInRange builds an inclusive BETWEEN query, optionally filtered by category', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ExpenseService.findByUserIdInRange('u1', '2024-01-01', '2024-01-31', { category: 'Food' });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('BETWEEN ? AND ?');
    expect(sql).toContain('AND category = ?');
    expect(params).toEqual(['u1', '2024-01-01', '2024-01-31', 'Food']);
  });

  it('getCategoryTotalsInRange aggregates via SQL GROUP BY and normalizes numeric types', async () => {
    pool.query.mockResolvedValueOnce([[{ category: 'Food', total: '123.45', count: '3' }]]);
    const result = await ExpenseService.getCategoryTotalsInRange('u1', '2024-01-01', '2024-01-31');
    expect(result).toEqual([{ category: 'Food', total: 123.45, count: 3 }]);
  });

  it('findById scopes by both id and userId (IDOR defense)', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    const result = await ExpenseService.findById('e1', 'u1');
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('WHERE id = ? AND user_id = ?'), ['e1', 'u1']);
    expect(result).toBeNull();
  });

  it('update() with no fields short-circuits to findById', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 'e1' }]]);
    const result = await ExpenseService.update('e1', 'u1', {});
    expect(pool.execute).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: 'e1' });
  });

  it('delete() returns true only when a row was actually affected', async () => {
    pool.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    expect(await ExpenseService.delete('e1', 'u1')).toBe(true);

    pool.execute.mockResolvedValueOnce([{ affectedRows: 0 }]);
    expect(await ExpenseService.delete('missing', 'u1')).toBe(false);
  });

  it('getSummary aggregates totals by category and returns a count', async () => {
    pool.execute.mockResolvedValueOnce([[{ category: 'Food', total: '50.00' }, { category: 'Transport', total: '20.00' }]]);
    pool.execute.mockResolvedValueOnce([[{ count: 2 }]]);
    const result = await ExpenseService.getSummary('u1', 6, 2024);
    expect(result).toEqual({
      month: '2024-06',
      total: 70,
      byCategory: { Food: 50, Transport: 20 },
      count: 2
    });
  });
});

describe('BudgetService', () => {
  it('findByUserId filters by month only when provided', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await BudgetService.findByUserId('u1', '2024-06');
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('AND month = ?');
    expect(params).toEqual(['u1', '2024-06']);
  });

  it('findByUserId applies an allow-listed sort, defaulting to created_at DESC', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await BudgetService.findByUserId('u1', null, { sortBy: 'not-a-real-column' });
    expect(pool.execute.mock.calls[0][0]).toContain('ORDER BY created_at DESC');

    pool.execute.mockResolvedValueOnce([[]]);
    await BudgetService.findByUserId('u1', null, { sortBy: 'limit_amount', order: 'ASC' });
    expect(pool.execute.mock.calls[1][0]).toContain('ORDER BY limit_amount ASC');
  });
});

describe('TokenService', () => {
  it('create() normalizes a non-Date expiresAt into a Date', async () => {
    const result = await TokenService.create({ id: 't1', userId: 'u1', token: 'abc', expiresAt: '2024-01-01T00:00:00.000Z' });
    expect(result.expiresAt).toBeInstanceOf(Date);
  });

  it('findByToken only returns non-expired tokens per the SQL predicate', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await TokenService.findByToken('abc');
    expect(pool.execute.mock.calls[0][0]).toContain('expires_at > NOW()');
  });

  it('deleteExpired returns the number of affected rows', async () => {
    pool.execute.mockResolvedValueOnce([{ affectedRows: 3 }]);
    expect(await TokenService.deleteExpired()).toBe(3);
  });
});

describe('AchievementService', () => {
  it('createMany short-circuits to an empty array without querying when given no achievements', async () => {
    const result = await AchievementService.createMany([]);
    expect(result).toEqual([]);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('createMany issues a single multi-row INSERT', async () => {
    const achievements = [
      { id: 'a1', userId: 'u1', badge: 'First Step', description: 'd1' },
      { id: 'a2', userId: 'u1', badge: 'Saver', description: 'd2' }
    ];
    await AchievementService.createMany(achievements);
    expect(pool.query).toHaveBeenCalledTimes(1);
    const [sql, [values]] = pool.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO achievements');
    expect(values).toHaveLength(2);
  });

  it('findByUserIdAndBadge returns null when no match exists', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    expect(await AchievementService.findByUserIdAndBadge('u1', 'Saver')).toBeNull();
  });
});

describe('NotificationService', () => {
  it('findByUserId parses JSON string `data` fields and passes through object/null data', async () => {
    pool.query.mockResolvedValueOnce([[
      { id: 'n1', data: JSON.stringify({ a: 1 }) },
      { id: 'n2', data: null },
      { id: 'n3', data: 'not-json' }
    ]]);
    const result = await NotificationService.findByUserId('u1');
    expect(result[0].data).toEqual({ a: 1 });
    expect(result[1].data).toBeNull();
    expect(result[2].data).toBeNull(); // malformed JSON degrades to null rather than throwing
  });

  it('findByUserId applies an allow-listed sort', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await NotificationService.findByUserId('u1', { sortBy: 'type', order: 'ASC' });
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY type ASC');
  });

  it('markAsRead scopes the UPDATE by id and userId', async () => {
    pool.execute.mockResolvedValueOnce([{ affectedRows: 1 }]);
    expect(await NotificationService.markAsRead('n1', 'u1')).toBe(true);
    expect(pool.execute.mock.calls[0][0]).toContain('WHERE id = ? AND user_id = ?');
  });
});

describe('ChatService', () => {
  it('findSessionsByUserId applies an allow-listed sort', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await ChatService.findSessionsByUserId('u1', { sortBy: 'title', order: 'ASC' });
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY title ASC');
  });

  it('updateSession with no fields short-circuits to findSessionById', async () => {
    pool.execute.mockResolvedValueOnce([[{ id: 's1' }]]);
    const result = await ChatService.updateSession('s1', 'u1', {});
    expect(pool.execute).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: 's1' });
  });

  it('findMessagesBySessionId orders by created_at ASC (chronological conversation order)', async () => {
    pool.execute.mockResolvedValueOnce([[]]);
    await ChatService.findMessagesBySessionId('s1', 'u1');
    expect(pool.execute.mock.calls[0][0]).toContain('ORDER BY created_at ASC');
  });
});

describe('SavingsGoalService', () => {
  it('findByUserId filters by status and applies an allow-listed sort', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await SavingsGoalService.findByUserId('u1', { status: 'active', sortBy: 'target_amount', order: 'ASC' });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('AND status = ?');
    expect(sql).toContain('ORDER BY target_amount ASC');
    expect(params).toEqual(['u1', 'active']);
  });

  it('addContribution marks the goal completed only once current+amount reaches the target', async () => {
    pool.execute.mockResolvedValueOnce([{}]);
    pool.execute.mockResolvedValueOnce([[{ id: 'g1', status: 'completed' }]]);
    const result = await SavingsGoalService.addContribution('g1', 'u1', 50);
    expect(pool.execute.mock.calls[0][0]).toContain("WHEN current_amount + ? >= target_amount THEN 'completed'");
    expect(result.status).toBe('completed');
  });

  it('getSummary computes completionPercent safely when totalTarget is 0', async () => {
    pool.execute.mockResolvedValueOnce([[{ total_goals: 0, completed_goals: 0, total_target_amount: 0, total_saved_amount: 0 }]]);
    const summary = await SavingsGoalService.getSummary('u1');
    expect(summary.completionPercent).toBe(0);
  });

  it('getSummary computes a real completion percentage', async () => {
    pool.execute.mockResolvedValueOnce([[{ total_goals: 2, completed_goals: 1, total_target_amount: '1000', total_saved_amount: '250' }]]);
    const summary = await SavingsGoalService.getSummary('u1');
    expect(summary.completionPercent).toBe(25);
  });
});

describe('RecurringExpenseService', () => {
  it('findByUserId applies activeOnly filter and an allow-listed sort together', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await RecurringExpenseService.findByUserId('u1', { activeOnly: true, sortBy: 'amount', order: 'ASC' });
    const sql = pool.query.mock.calls[0][0];
    expect(sql).toContain('AND is_active = TRUE');
    expect(sql).toContain('ORDER BY amount ASC');
  });

  it('findByUserId falls back to created_at DESC for an unrecognized sortBy', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    await RecurringExpenseService.findByUserId('u1', { sortBy: 'nope' });
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY created_at DESC');
  });
});

describe('SystemService', () => {
  it('ping() returns true only when the DB responds with the expected sentinel row', async () => {
    pool.query.mockResolvedValueOnce([[{ ok: 1 }]]);
    expect(await SystemService.ping()).toBe(true);
  });

  it('ping() returns false for an unexpected/empty result', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    expect(await SystemService.ping()).toBe(false);
  });
});
