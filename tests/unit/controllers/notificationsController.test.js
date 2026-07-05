import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  NotificationService: { create: vi.fn(), findByUserId: vi.fn(), markAsRead: vi.fn() },
  BudgetService: { findByUserId: vi.fn() },
  ExpenseService: { findByUserId: vi.fn() }
}));

const { NotificationService, BudgetService, ExpenseService } = await import('../../../src/services/databaseService.js');
const { getNotifications, markNotificationRead, checkBudgetAlerts, createNotification } =
  await import('../../../src/controllers/notificationsController.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getNotifications', () => {
  it('paginates in-memory and forwards sortBy/order to the service', async () => {
    NotificationService.findByUserId.mockResolvedValueOnce([{ id: 'n1' }, { id: 'n2' }]);
    const res = mockRes();
    await getNotifications(mockReq({ query: { limit: '1', sortBy: 'type', order: 'asc' } }), res, mockNext());
    expect(NotificationService.findByUserId).toHaveBeenCalledWith('user-1', { sortBy: 'type', order: 'ASC' });
    expect(res.json.mock.calls[0][0].notifications).toHaveLength(1);
  });
});

describe('markNotificationRead', () => {
  it('returns 404 when nothing was updated', async () => {
    NotificationService.markAsRead.mockResolvedValueOnce(false);
    const res = mockRes();
    await markNotificationRead(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('createNotification (internal helper)', () => {
  it('swallows write failures and returns null rather than throwing', async () => {
    NotificationService.create.mockRejectedValueOnce(new Error('db down'));
    const result = await createNotification('u1', 'budget_alert', 'Title', 'Message');
    expect(result).toBeNull();
  });
});

describe('checkBudgetAlerts', () => {
  it('skips a budget when an alert at the same percentage band already exists', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 90, date: new Date().toISOString() }]);
    NotificationService.findByUserId.mockResolvedValueOnce([
      { type: 'budget_alert', data: { budgetId: 'b1', percentage: 90 } }
    ]);
    const res = mockRes();
    await checkBudgetAlerts(mockReq(), res, mockNext());
    expect(NotificationService.create).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].alerts).toHaveLength(0);
  });

  it('creates a warning notification and reports it when between 80-99%', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 85, date: new Date().toISOString() }]);
    NotificationService.findByUserId.mockResolvedValueOnce([]);
    NotificationService.create.mockResolvedValueOnce({});
    const res = mockRes();
    await checkBudgetAlerts(mockReq(), res, mockNext());
    expect(NotificationService.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'budget_alert' }));
    expect(res.json.mock.calls[0][0].alerts[0].alert).toBe('warning');
  });

  it('creates an exceeded notification when spending is at or above 100%', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 150, date: new Date().toISOString() }]);
    NotificationService.findByUserId.mockResolvedValueOnce([]);
    NotificationService.create.mockResolvedValueOnce({});
    const res = mockRes();
    await checkBudgetAlerts(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].alerts[0].alert).toBe('exceeded');
  });

  it('creates no notification when spending is comfortably under the warning threshold', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 10, date: new Date().toISOString() }]);
    NotificationService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await checkBudgetAlerts(mockReq(), res, mockNext());
    expect(NotificationService.create).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].alerts).toHaveLength(0);
  });
});
