import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  BudgetService: { create: vi.fn(), findByUserId: vi.fn() },
  ExpenseService: { findByUserId: vi.fn() }
}));

const { BudgetService, ExpenseService } = await import('../../../src/services/databaseService.js');
const { insightsCache } = await import('../../../src/shared/ttlCache.js');
const { createBudget, getBudgets, getBudgetStatus, predictBudget } = await import('../../../src/controllers/budgetsController.js');

beforeEach(() => {
  vi.clearAllMocks();
  insightsCache.clear();
});

describe('createBudget', () => {
  it('creates a budget scoped to the authenticated user', async () => {
    BudgetService.create.mockImplementation(async (data) => data);
    const res = mockRes();
    await createBudget(mockReq({ body: { category: 'Food', limit: 200, month: '2024-06' } }), res, mockNext());
    expect(BudgetService.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', category: 'Food', limit: 200 }));
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('invalidates the cached financial health score for this user (a new budget changes budgetAdherence)', async () => {
    BudgetService.create.mockResolvedValueOnce({});
    insightsCache.set('user-1:health:current', { stale: true });
    await createBudget(mockReq({ body: { category: 'Food', limit: 200, month: '2024-06' } }), mockRes(), mockNext());
    expect(insightsCache.get('user-1:health:current')).toBeUndefined();
  });
});

describe('getBudgets', () => {
  it('pushes sortBy/order down to the service call and returns a pagination envelope', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1' }, { id: 'b2' }]);
    const res = mockRes();
    await getBudgets(mockReq({ query: { sortBy: 'limit_amount', order: 'asc' } }), res, mockNext());
    expect(BudgetService.findByUserId).toHaveBeenCalledWith('user-1', null, { sortBy: 'limit_amount', order: 'ASC' });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ total: 2 }));
  });
});

describe('getBudgetStatus', () => {
  it('maps isExceeded/isWarning into a single `alert` field', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 120 }]);
    const res = mockRes();
    await getBudgetStatus(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.status[0].alert).toBe('exceeded');
  });

  it('reports alert: null for budgets under the caution threshold', async () => {
    BudgetService.findByUserId.mockResolvedValueOnce([{ id: 'b1', category: 'Food', limit_amount: 100 }]);
    ExpenseService.findByUserId.mockResolvedValueOnce([{ category: 'Food', amount: 10 }]);
    const res = mockRes();
    await getBudgetStatus(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].status[0].alert).toBeNull();
  });
});

describe('predictBudget', () => {
  it('returns a zero suggestion with basis "no-data" when the user has no expenses', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await predictBudget(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ suggestedBudget: 0, basis: 'no-data' });
  });

  it('suggests the flat average with a single month of history (no trend adjustment)', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ date: '2024-06-01', amount: '100' }]);
    const res = mockRes();
    await predictBudget(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ suggestedBudget: 100, monthsConsidered: 1 }));
  });

  it('applies an upward trend adjustment when the most recent month is higher than the prior one', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([
      { date: '2024-05-01', amount: '100' },
      { date: '2024-06-01', amount: '200' }
    ]);
    const res = mockRes();
    await predictBudget(mockReq(), res, mockNext());
    // avg = 150, trendAdj = 1.05 -> 157.5 rounds to 158 or 157 depending on rounding; assert it's above the flat average
    const payload = res.json.mock.calls[0][0];
    expect(payload.suggestedBudget).toBeGreaterThan(150);
  });

  it('applies a downward trend adjustment when spending is decreasing', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([
      { date: '2024-05-01', amount: '200' },
      { date: '2024-06-01', amount: '100' }
    ]);
    const res = mockRes();
    await predictBudget(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].suggestedBudget).toBeLessThan(150);
  });
});
