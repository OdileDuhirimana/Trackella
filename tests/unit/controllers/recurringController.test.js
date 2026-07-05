import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockReq, mockRes, mockNext } from '../../helpers/expressMocks.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  RecurringExpenseService: { create: vi.fn(), findByUserId: vi.fn(), findById: vi.fn(), update: vi.fn(), delete: vi.fn() },
  ExpenseService: { create: vi.fn() }
}));
vi.mock('../../../src/services/auditLogService.js', () => ({
  AuditLogService: { record: vi.fn() },
  AUDIT_ACTIONS: { RECURRING_DELETE: 'recurring.delete' }
}));

const { RecurringExpenseService, ExpenseService } = await import('../../../src/services/databaseService.js');
const { AuditLogService } = await import('../../../src/services/auditLogService.js');
const { insightsCache } = await import('../../../src/shared/ttlCache.js');
const {
  createRecurringExpense, listRecurringExpenses, getRecurringExpense,
  updateRecurringExpense, deleteRecurringExpense, processDueRecurringExpenses
} = await import('../../../src/controllers/recurringController.js');

function recurringRow(overrides = {}) {
  return {
    id: 'r1', user_id: 'user-1', amount: '10.00', category: 'Food', description: '',
    mood: null, cadence: 'daily', start_date: '2020-01-01', end_date: null,
    is_active: true, last_generated_at: null, created_at: 't1', updated_at: 't2',
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  ExpenseService.create.mockResolvedValue({});
  RecurringExpenseService.update.mockResolvedValue(recurringRow());
  insightsCache.clear();
});

describe('createRecurringExpense', () => {
  it('normalizes start/end dates to date-only strings and computes nextDueDate', async () => {
    RecurringExpenseService.create.mockResolvedValueOnce(recurringRow());
    const res = mockRes();
    await createRecurringExpense(mockReq({
      body: { amount: 10, category: 'Food', cadence: 'daily', startDate: '2020-01-01T15:30:00.000Z' }
    }), res, mockNext());
    expect(RecurringExpenseService.create).toHaveBeenCalledWith(expect.objectContaining({ startDate: '2020-01-01' }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json.mock.calls[0][0].recurring).toHaveProperty('nextDueDate');
  });
});

describe('listRecurringExpenses', () => {
  it('returns null nextDueDate for an inactive rule', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([recurringRow({ is_active: false })]);
    const res = mockRes();
    await listRecurringExpenses(mockReq(), res, mockNext());
    expect(res.json.mock.calls[0][0].recurring[0].nextDueDate).toBeNull();
  });

  it('passes sortBy/order through to the service', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([]);
    await listRecurringExpenses(mockReq({ query: { sortBy: 'amount', order: 'asc' } }), mockRes(), mockNext());
    expect(RecurringExpenseService.findByUserId).toHaveBeenCalledWith('user-1', { sortBy: 'amount', order: 'ASC' });
  });
});

describe('getRecurringExpense', () => {
  it('returns 404 for a missing rule', async () => {
    RecurringExpenseService.findById.mockResolvedValueOnce(null);
    const res = mockRes();
    await getRecurringExpense(mockReq({ params: { id: 'missing' } }), res, mockNext());
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('updateRecurringExpense', () => {
  it('coerces isActive to a boolean and normalizes provided dates', async () => {
    RecurringExpenseService.update.mockResolvedValueOnce(recurringRow({ is_active: false }));
    await updateRecurringExpense(mockReq({ params: { id: 'r1' }, body: { isActive: false, endDate: '2024-01-01T00:00:00.000Z' } }), mockRes(), mockNext());
    expect(RecurringExpenseService.update).toHaveBeenCalledWith('r1', 'user-1', { is_active: false, end_date: '2024-01-01' });
  });
});

describe('deleteRecurringExpense', () => {
  it('audits successful deletions', async () => {
    RecurringExpenseService.delete.mockResolvedValueOnce(true);
    const res = mockRes();
    await deleteRecurringExpense(mockReq({ params: { id: 'r1' } }), res, mockNext());
    expect(AuditLogService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'recurring.delete' }));
    expect(res.status).toHaveBeenCalledWith(204);
  });
});

describe('processDueRecurringExpenses', () => {
  it('reports zero activity when the user has no active rules', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([]);
    const res = mockRes();
    await processDueRecurringExpenses(mockReq(), res, mockNext());
    expect(res.json).toHaveBeenCalledWith({ processedRules: 0, totalCreated: 0, generated: [] });
  });

  it('caps generation at 120 events per rule to bound the work done inside one HTTP request', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([recurringRow({ start_date: '2000-01-01' })]);
    const res = mockRes();
    await processDueRecurringExpenses(mockReq(), res, mockNext());
    const payload = res.json.mock.calls[0][0];
    expect(payload.totalCreated).toBe(120);
    expect(payload.generated[0].count).toBe(120);
    expect(RecurringExpenseService.update).toHaveBeenCalledWith('r1', 'user-1', expect.objectContaining({ last_generated_at: expect.any(String) }));
  });

  it('generates nothing once a rule has already been generated through its end_date', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([
      recurringRow({ start_date: '2019-01-01', end_date: '2019-01-05', last_generated_at: '2019-01-05' })
    ]);
    const res = mockRes();
    await processDueRecurringExpenses(mockReq(), res, mockNext());
    expect(ExpenseService.create).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].totalCreated).toBe(0);
  });

  it('invalidates cached insights only when new expenses were actually generated', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([recurringRow({ start_date: '2019-01-01', end_date: '2019-01-05', last_generated_at: '2019-01-05' })]);
    insightsCache.set('user-1:summary:monthly', { stale: true });
    await processDueRecurringExpenses(mockReq(), mockRes(), mockNext());
    expect(insightsCache.get('user-1:summary:monthly')).toEqual({ stale: true });
  });

  it('invalidates cached insights when at least one expense was generated', async () => {
    RecurringExpenseService.findByUserId.mockResolvedValueOnce([recurringRow({ start_date: '2000-01-01' })]);
    insightsCache.set('user-1:summary:monthly', { stale: true });
    await processDueRecurringExpenses(mockReq(), mockRes(), mockNext());
    expect(insightsCache.get('user-1:summary:monthly')).toBeUndefined();
  });
});
