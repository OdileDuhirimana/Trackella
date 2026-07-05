import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  ExpenseService: { findByUserIdInRange: vi.fn(), getCategoryTotalsInRange: vi.fn() },
  BudgetService: { findByUserId: vi.fn() }
}));

const { ExpenseService, BudgetService } = await import('../../../src/services/databaseService.js');
const { insightsCache } = await import('../../../src/shared/ttlCache.js');
const {
  getAnalyticsSummary, getAnalyticsPie, getAnalyticsLine, getAIInsights,
  getStory, getFinancialHealth, getSpendingAnomalies
} = await import('../../../src/controllers/insightsController.js');

beforeEach(() => {
  vi.clearAllMocks();
  // These handlers share a module-level TTL cache (src/shared/ttlCache.js);
  // clearing it between tests keeps each test's assertions about how many
  // times the underlying service was called independent of test order.
  insightsCache.clear();
});

describe('getAnalyticsSummary', () => {
  it('computes total/average/topCategory from range-bounded expenses', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([
      { amount: '10', category: 'Food' }, { amount: '30', category: 'Food' }, { amount: '5', category: 'Transport' }
    ]);
    const res = mockRes();
    await getAnalyticsSummary(mockReq({ query: { timeframe: 'weekly' } }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.total).toBe(45);
    expect(payload.count).toBe(3);
    expect(payload.topCategory).toEqual({ category: 'Food', amount: 40 });
  });

  it('returns a null topCategory and 0 average when there are no expenses', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getAnalyticsSummary(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.topCategory).toBeNull();
    expect(payload.average).toBe(0);
  });

  it('serves a second identical request from cache without re-querying the database', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([{ amount: '10', category: 'Food' }]);
    const req = mockReq({ query: { timeframe: 'weekly' } });

    await getAnalyticsSummary(req, mockRes(), mockNext());
    await getAnalyticsSummary(req, mockRes(), mockNext());

    expect(ExpenseService.findByUserIdInRange).toHaveBeenCalledTimes(1);
  });

  it('does not share a cache entry between two different users', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValue([{ amount: '10', category: 'Food' }]);

    await getAnalyticsSummary(mockReq({ user: { id: 'user-1' } }), mockRes(), mockNext());
    await getAnalyticsSummary(mockReq({ user: { id: 'user-2' } }), mockRes(), mockNext());

    expect(ExpenseService.findByUserIdInRange).toHaveBeenCalledTimes(2);
  });

  it('does not share a cache entry between two different timeframes for the same user', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValue([{ amount: '10', category: 'Food' }]);

    await getAnalyticsSummary(mockReq({ query: { timeframe: 'weekly' } }), mockRes(), mockNext());
    await getAnalyticsSummary(mockReq({ query: { timeframe: 'monthly' } }), mockRes(), mockNext());

    expect(ExpenseService.findByUserIdInRange).toHaveBeenCalledTimes(2);
  });
});

describe('getAnalyticsPie', () => {
  it('maps category totals into parallel labels/values/colorScheme arrays', async () => {
    ExpenseService.getCategoryTotalsInRange.mockResolvedValueOnce([{ category: 'Food', total: 40, count: 2 }]);
    const res = mockRes();
    await getAnalyticsPie(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.labels).toEqual(['Food']);
    expect(payload.values).toEqual([40]);
    expect(payload.colorScheme).toHaveLength(1);
  });
});

describe('getAnalyticsLine', () => {
  it('builds a 7-point daily series for the weekly timeframe', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getAnalyticsLine(mockReq({ query: { timeframe: 'weekly' } }), res, mockNext());
    expect(res.json.mock.calls[0][0].data).toHaveLength(7);
  });

  it('builds a 12-point monthly series for the monthly (default) timeframe', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getAnalyticsLine(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].data).toHaveLength(12);
  });
});

describe('getAIInsights', () => {
  it('flags a spending increase when current month is >15% above the prior month', async () => {
    const now = new Date();
    const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const lastMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));

    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([
      { amount: '200', date: now.toISOString() },
      { amount: '100', date: lastMonthDate.toISOString() }
    ]);
    const res = mockRes();
    await getAIInsights(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.insights.some((i) => i.type === 'warning')).toBe(true);
    expect(thisMonth).toBe(payload.month);
  });

  it('reports no insights when there is no spending at all', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getAIInsights(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].insights).toEqual([]);
  });
});

describe('getStory', () => {
  it('delegates to buildStory with the current month\'s expenses', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([{ amount: '10', category: 'Food', date: new Date().toISOString() }]);
    const res = mockRes();
    await getStory(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0]).toHaveProperty('summary');
  });
});

describe('getFinancialHealth', () => {
  it('weights the four component scores into a single overall score with a letter grade', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([{ amount: '10', category: 'Food', date: new Date().toISOString() }]);
    BudgetService.findByUserId.mockResolvedValueOnce([{ category: 'Food', limit_amount: 100 }]);
    const res = mockRes();
    await getFinancialHealth(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(typeof payload.score).toBe('number');
    expect(typeof payload.grade).toBe('string');
    expect(payload.components).toHaveProperty('budgetAdherence');
  });
});

describe('getSpendingAnomalies', () => {
  it('clamps an out-of-range windowDays to the documented maximum', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getSpendingAnomalies(mockReq({ query: { windowDays: '999' } }), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.window.days).toBe(365);
    expect(Array.isArray(payload.anomalies)).toBe(true);
  });

  it('floors a below-minimum minAmount to 1', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([]);
    const res = mockRes();
    await getSpendingAnomalies(mockReq({ query: { minAmount: '0.2' } }), res, mockNext());
    expect(res.json.mock.calls[0][0].thresholds.minAmount).toBe(1);
  });
});
