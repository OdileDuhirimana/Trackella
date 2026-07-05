import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  ExpenseService: {
    create: vi.fn(),
    findByUserId: vi.fn(),
    count: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    getSummary: vi.fn()
  }
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: { EXPENSE_DELETE: 'expense.delete' }
}));

const { ExpenseService } = await import('../../../src/services/databaseService.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const { insightsCache } = await import('../../../src/shared/ttlCache.js');
const {
  createExpense, getExpenses, getExpense, updateExpense, deleteExpense, getSummary
} = await import('../../../src/controllers/expensesController.js');

beforeEach(() => {
  vi.clearAllMocks();
  insightsCache.clear();
});

describe('createExpense', () => {
  it('auto-categorizes based on description keywords when category is omitted', async () => {
    ExpenseService.create.mockImplementation(async (data) => data);
    const req = mockReq({ body: { amount: 12, description: 'Uber ride home' } });
    const res = mockRes();
    await createExpense(req, res, mockNext());
    expect(ExpenseService.create).toHaveBeenCalledWith(expect.objectContaining({ category: 'Transport' }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('uses the explicit category when provided, skipping auto-categorization', async () => {
    ExpenseService.create.mockImplementation(async (data) => data);
    const req = mockReq({ body: { amount: 12, category: 'Housing', description: 'Uber ride' } });
    await createExpense(req, mockRes(), mockNext());
    expect(ExpenseService.create).toHaveBeenCalledWith(expect.objectContaining({ category: 'Housing' }));
  });

  it('defaults to "Other" for an unrecognized description', async () => {
    ExpenseService.create.mockImplementation(async (data) => data);
    const req = mockReq({ body: { amount: 5, description: 'xyz' } });
    await createExpense(req, mockRes(), mockNext());
    expect(ExpenseService.create).toHaveBeenCalledWith(expect.objectContaining({ category: 'Other' }));
  });

  it('forwards unexpected errors to next()', async () => {
    ExpenseService.create.mockRejectedValueOnce(new Error('db error'));
    const next = mockNext();
    await createExpense(mockReq({ body: { amount: 5, description: 'x' } }), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });

  it('invalidates the requesting user\'s cached insights on success', async () => {
    ExpenseService.create.mockResolvedValueOnce({});
    insightsCache.set('user-1:summary:monthly', { stale: true });
    await createExpense(mockReq({ body: { amount: 5, description: 'x' } }), mockRes(), mockNext());
    expect(insightsCache.get('user-1:summary:monthly')).toBeUndefined();
  });
});

describe('getExpenses', () => {
  it('runs the list and count queries in parallel and returns a pagination envelope', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ id: 'e1' }]);
    ExpenseService.count.mockResolvedValueOnce(1);
    const res = mockRes();
    await getExpenses(mockReq({ query: { limit: '10' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ expenses: [{ id: 'e1' }], total: 1, hasMore: false }));
  });
});

describe('getExpense', () => {
  it('returns 404 when the expense does not exist for this user', async () => {
    ExpenseService.findById.mockResolvedValueOnce(null);
    const res = mockRes();
    await getExpense(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('returns the expense when found', async () => {
    ExpenseService.findById.mockResolvedValueOnce({ id: 'e1' });
    const res = mockRes();
    await getExpense(mockReq({ params: { id: 'e1' } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ expense: { id: 'e1' } });
  });
});

describe('updateExpense', () => {
  it('only includes fields explicitly present in the request body', async () => {
    ExpenseService.update.mockImplementation(async (id, userId, data) => ({ id, ...data }));
    const res = mockRes();
    await updateExpense(mockReq({ params: { id: 'e1' }, body: { amount: 20 } }), res, mockNext());
    expect(ExpenseService.update).toHaveBeenCalledWith('e1', 'user-1', { amount: 20 });
  });

  it('returns 404 when the update targets a nonexistent/foreign expense', async () => {
    ExpenseService.update.mockResolvedValueOnce(null);
    const res = mockRes();
    await updateExpense(mockReq({ params: { id: 'missing' }, body: {} }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('does not invalidate the cache when the update target was not found', async () => {
    ExpenseService.update.mockResolvedValueOnce(null);
    insightsCache.set('user-1:summary:monthly', { stale: true });
    await updateExpense(mockReq({ params: { id: 'missing' }, body: {} }), mockRes(), mockNext());
    expect(insightsCache.get('user-1:summary:monthly')).toEqual({ stale: true });
  });
});

describe('deleteExpense', () => {
  it('records an audit log entry only on successful deletion', async () => {
    ExpenseService.delete.mockResolvedValueOnce(true);
    const res = mockRes();
    await deleteExpense(mockReq({ params: { id: 'e1' } }), res, mockNext());
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'expense.delete', targetId: 'e1' }));
    expect(res.json).toHaveBeenCalledWith({ message: 'Expense deleted successfully' });
  });

  it('does not write an audit log entry when nothing was deleted', async () => {
    ExpenseService.delete.mockResolvedValueOnce(false);
    const res = mockRes();
    await deleteExpense(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
    expect(AuditLogService.record).not.toHaveBeenCalled();
  });
});

describe('getSummary', () => {
  it('returns the current-month summary for the authenticated user', async () => {
    ExpenseService.getSummary.mockResolvedValueOnce({ month: '2024-06', total: 100, byCategory: {}, count: 2 });
    const res = mockRes();
    await getSummary(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ total: 100 }));
  });
});
