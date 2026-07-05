import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  ExpenseService: { findByUserIdInRange: vi.fn(), findByUserId: vi.fn() },
  AchievementService: { findByUserId: vi.fn(), createMany: vi.fn() },
  BudgetService: { findByUserId: vi.fn() }
}));

const { ExpenseService, AchievementService, BudgetService } = await import('../../../src/services/databaseService.js');
const { getStats, getAchievements, checkAndAwardAchievements } = await import('../../../src/controllers/gamifyController.js');

function todayIso() {
  return new Date().toISOString();
}

beforeEach(() => {
  vi.clearAllMocks();
  AchievementService.createMany.mockResolvedValue([]);
});

describe('getStats', () => {
  it('queries only the current month via the bounded range helper (N+1/full-scan fix)', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([{ amount: '50', date: todayIso(), mood: 'happy' }]);
    const res = mockRes();
    await getStats(mockReq(), res, mockNext());
    expect(ExpenseService.findByUserIdInRange).toHaveBeenCalledWith('user-1', expect.any(Date), expect.any(Date));
    const payload = res.json.mock.calls[0][0];
    expect(payload.total).toBe(50);
    expect(payload.count).toBe(1);
  });

  it('awards "The Budget Ninja" only for a genuinely low, non-empty spend', async () => {
    ExpenseService.findByUserIdInRange.mockResolvedValueOnce([{ amount: '50', date: todayIso(), mood: 'calm' }]);
    const res = mockRes();
    await getStats(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].achievements).toContain('The Budget Ninja');
  });
});

describe('getAchievements', () => {
  it('returns the achievements list for the user', async () => {
    AchievementService.findByUserId.mockResolvedValueOnce([{ badge: 'Saver' }]);
    const res = mockRes();
    await getAchievements(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ achievements: [{ badge: 'Saver' }] });
  });
});

describe('checkAndAwardAchievements', () => {
  it('awards "First Step" exactly once, on the very first expense', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ amount: '10', date: todayIso() }]);
    AchievementService.findByUserId.mockResolvedValueOnce([]);
    BudgetService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await checkAndAwardAchievements(mockReq(), res, mockNext());
    const [newAchievements] = AchievementService.createMany.mock.calls[0];
    expect(newAchievements.map((a) => a.badge)).toContain('First Step');
  });

  it('does not re-award a badge the user has already earned', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ amount: '10', date: todayIso() }]);
    AchievementService.findByUserId.mockResolvedValueOnce([{ badge: 'First Step' }]);
    BudgetService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await checkAndAwardAchievements(mockReq(), res, mockNext());
    const [newAchievements] = AchievementService.createMany.mock.calls[0];
    expect(newAchievements.map((a) => a.badge)).not.toContain('First Step');
  });

  it('awards "Budget Master" only when every budget is strictly under 100%', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ amount: '10', category: 'Food', date: todayIso() }]);
    AchievementService.findByUserId.mockResolvedValueOnce([]);
    BudgetService.findByUserId.mockResolvedValueOnce([{ category: 'Food', limit_amount: 100 }]);
    const res = mockRes();
    await checkAndAwardAchievements(mockReq(), res, mockNext());
    const [newAchievements] = AchievementService.createMany.mock.calls[0];
    expect(newAchievements.map((a) => a.badge)).toContain('Budget Master');
  });

  it('does not award "Budget Master" if any budget is at or over 100%', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ amount: '150', category: 'Food', date: todayIso() }]);
    AchievementService.findByUserId.mockResolvedValueOnce([]);
    BudgetService.findByUserId.mockResolvedValueOnce([{ category: 'Food', limit_amount: 100 }]);
    const res = mockRes();
    await checkAndAwardAchievements(mockReq(), res, mockNext());
    const [newAchievements] = AchievementService.createMany.mock.calls[0];
    expect(newAchievements.map((a) => a.badge)).not.toContain('Budget Master');
  });

  it('reports the correct running total combining existing + newly-earned achievements', async () => {
    ExpenseService.findByUserId.mockResolvedValueOnce([{ amount: '10', date: todayIso() }]);
    AchievementService.findByUserId.mockResolvedValueOnce([{ badge: 'Saver' }]);
    BudgetService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await checkAndAwardAchievements(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.total).toBe(1 + payload.newAchievements.length);
  });
});
