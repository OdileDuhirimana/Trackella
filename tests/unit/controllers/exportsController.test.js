import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  UserService: { findById: vi.fn() },
  ExpenseService: { findByUserId: vi.fn() },
  BudgetService: { findByUserId: vi.fn() },
  SavingsGoalService: { findByUserId: vi.fn() },
  AchievementService: { findByUserId: vi.fn() },
  NotificationService: { findByUserId: vi.fn() },
  RecurringExpenseService: { findByUserId: vi.fn() }
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: { DATA_EXPORT: 'user.data_export' }
}));

const {
  UserService, ExpenseService, BudgetService, SavingsGoalService,
  AchievementService, NotificationService, RecurringExpenseService
} = await import('../../../src/services/databaseService.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const { exportUserData } = await import('../../../src/controllers/exportsController.js');

beforeEach(() => {
  vi.clearAllMocks();
  UserService.findById.mockResolvedValue({ id: 'u1', email: 'a@b.com', username: 'a', xp: 0, level: 1, created_at: 't1' });
  ExpenseService.findByUserId.mockResolvedValue([{ id: 'e1', amount: '10.00' }]);
  BudgetService.findByUserId.mockResolvedValue([]);
  SavingsGoalService.findByUserId.mockResolvedValue([]);
  AchievementService.findByUserId.mockResolvedValue([]);
  NotificationService.findByUserId.mockResolvedValue([]);
  RecurringExpenseService.findByUserId.mockResolvedValue([]);
});

describe('exportUserData', () => {
  it('returns a JSON payload with computed stats by default', async () => {
    const res = mockRes();
    await exportUserData(mockReq({ query: {} }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.stats.expensesCount).toBe(1);
    expect(payload.stats.totalExpenseAmount).toBe(10);
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'user.data_export', metadata: { format: 'json' } }));
  });

  it('returns a CSV payload with a section per resource when format=csv', async () => {
    const res = mockRes();
    await exportUserData(mockReq({ query: { format: 'csv' } }), res, mockNext());
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    const csv = res.send.mock.calls[0][0];
    expect(csv).toContain('Expenses');
    expect(csv).toContain('Stats');
  });

  it('handles a user with no expenses without dividing by zero or throwing', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await exportUserData(mockReq({ query: { format: 'csv' } }), res, mockNext());
    expect(res.send.mock.calls[0][0]).toContain('No data');
  });

  it('forwards unexpected errors to next()', async () => {
    UserService.findById.mockRejectedValueOnce(new Error('db down'));
    const next = mockNext();
    await exportUserData(mockReq({ query: {} }), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});
