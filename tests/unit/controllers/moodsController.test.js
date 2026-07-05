import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  ExpenseService: { findByUserId: vi.fn() }
}));

const { ExpenseService } = await import('../../../src/services/databaseService.js');
const { getAnalytics } = await import('../../../src/controllers/moodsController.js');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getAnalytics', () => {
  it('groups spend by mood, defaulting missing moods to "unknown"', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([
      { amount: '10', mood: 'happy' },
      { amount: '20', mood: 'happy' },
      { amount: '5', mood: null }
    ]);
    const res = mockRes();
    await getAnalytics(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.byMood.happy).toEqual({ count: 2, total: 30 });
    expect(payload.byMood.unknown).toEqual({ count: 1, total: 5 });
    expect(payload.insight).toContain('happy');
  });

  it('returns a "no data" insight when the user has no expenses', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await getAnalytics(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].insight).toBe('No mood data yet.');
  });

  it('forwards errors to next()', async () => {
    ExpenseService.findByUserId.mockRejectedValueOnce(new Error('db down'));
    const next = mockNext();
    await getAnalytics(mockReq(), mockRes(), next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });
});
