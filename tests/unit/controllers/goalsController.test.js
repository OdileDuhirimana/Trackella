import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  SavingsGoalService: {
    create: vi.fn(), findByUserId: vi.fn(), findById: vi.fn(),
    update: vi.fn(), addContribution: vi.fn(), delete: vi.fn(), getSummary: vi.fn()
  }
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: { GOAL_DELETE: 'goal.delete' }
}));

const { SavingsGoalService } = await import('../../../src/services/databaseService.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const {
  createGoal, listGoals, getGoal, updateGoal, contributeToGoal, deleteGoal, getGoalsSummary
} = await import('../../../src/controllers/goalsController.js');

function goalRow(overrides = {}) {
  return {
    id: 'g1', user_id: 'user-1', title: 'Emergency Fund', target_amount: '1000.00',
    current_amount: '100.00', target_date: null, status: 'active', notes: null,
    created_at: 't1', updated_at: 't2', ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createGoal', () => {
  it('marks the goal completed immediately if the initial contribution already meets the target', async () => {
    SavingsGoalService.create.mockResolvedValueOnce(goalRow({ current_amount: '1000', status: 'completed' }));
    const res = mockRes();
    await createGoal(mockReq({ body: { title: 'Fund', targetAmount: 1000, currentAmount: 1000 } }), res, mockNext());
    expect(SavingsGoalService.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
  });

  it('defaults status to active for a partial initial contribution', async () => {
    SavingsGoalService.create.mockResolvedValueOnce(goalRow());
    await createGoal(mockReq({ body: { title: 'Fund', targetAmount: 1000 } }), mockRes(), mockNext());
    expect(SavingsGoalService.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', currentAmount: 0 }));
  });
});

describe('listGoals / normalizeGoal', () => {
  it('computes remainingAmount and progressPercent from the raw row', async () => {
    SavingsGoalService.findByUserId.mockResolvedValueOnce([goalRow()]);
    const res = mockRes();
    await listGoals(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.goals[0]).toMatchObject({ remainingAmount: 900, progressPercent: 10 });
  });

  it('passes sortBy/order through to the service call', async () => {
    SavingsGoalService.findByUserId.mockResolvedValueOnce([]);
    await listGoals(mockReq({ query: { sortBy: 'target_amount', order: 'asc' } }), mockRes(), mockNext());
    expect(SavingsGoalService.findByUserId).toHaveBeenCalledWith('user-1', { status: undefined, sortBy: 'target_amount', order: 'ASC' });
  });
});

describe('getGoal', () => {
  it('returns 404 for a missing goal', async () => {
    SavingsGoalService.findById.mockResolvedValueOnce(null);
    const res = mockRes();
    await getGoal(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('updateGoal', () => {
  it('maps camelCase body fields to snake_case columns', async () => {
    SavingsGoalService.update.mockResolvedValueOnce(goalRow({ title: 'New title' }));
    await updateGoal(mockReq({ params: { id: 'g1' }, body: { targetAmount: 2000 } }), mockRes(), mockNext());
    expect(SavingsGoalService.update).toHaveBeenCalledWith('g1', 'user-1', { target_amount: 2000 });
  });
});

describe('contributeToGoal', () => {
  it('returns a completion message when the contribution finishes the goal', async () => {
    SavingsGoalService.addContribution.mockResolvedValueOnce(goalRow({ status: 'completed' }));
    const res = mockRes();
    await contributeToGoal(mockReq({ params: { id: 'g1' }, body: { amount: 900 } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Goal completed. Great work!' }));
  });

  it('returns a generic confirmation message when the goal is still in progress', async () => {
    SavingsGoalService.addContribution.mockResolvedValueOnce(goalRow({ status: 'active' }));
    const res = mockRes();
    await contributeToGoal(mockReq({ params: { id: 'g1' }, body: { amount: 50 } }), res, mockNext());
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Contribution recorded successfully' }));
  });

  it('returns 404 when contributing to a nonexistent goal', async () => {
    SavingsGoalService.addContribution.mockResolvedValueOnce(null);
    const res = mockRes();
    await contributeToGoal(mockReq({ params: { id: 'missing' }, body: { amount: 50 } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('deleteGoal', () => {
  it('writes an audit log entry and responds 204 on success', async () => {
    SavingsGoalService.delete.mockResolvedValueOnce(true);
    const res = mockRes();
    await deleteGoal(mockReq({ params: { id: 'g1' } }), res, mockNext());
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'goal.delete' }));
    expect(res.status).toHaveBeenCalledWith(204);
  });
});

describe('getGoalsSummary', () => {
  it('returns the aggregate summary from the service', async () => {
    SavingsGoalService.getSummary.mockResolvedValueOnce({ totalGoals: 3 });
    const res = mockRes();
    await getGoalsSummary(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ totalGoals: 3 });
  });
});
