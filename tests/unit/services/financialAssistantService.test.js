import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Expense } from '../../../src/models/Expense.js';
import { Budget } from '../../../src/models/Budget.js';

vi.mock('../../../src/services/databaseService.js', () => ({
  UserService: { findById: vi.fn() },
  ExpenseService: { findByUserId: vi.fn() },
  BudgetService: { findByUserId: vi.fn() },
  AchievementService: { findByUserId: vi.fn() },
  NotificationService: { findByUserId: vi.fn() }
}));

const { UserService, ExpenseService, BudgetService, AchievementService, NotificationService } =
  await import('../../../src/services/databaseService.js');
const { FinancialAssistantService } = await import('../../../src/services/financialAssistantService.js');

function makeExpenseRow(overrides = {}) {
  return {
    id: 'e1', user_id: 'u1', amount: '25.00', category: 'Food',
    description: 'Lunch', date: new Date().toISOString(), mood: 'happy',
    ...overrides
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  UserService.findById.mockResolvedValue({ id: 'u1', email: 'a@b.com', username: 'alice', xp: 100, level: 1 });
  ExpenseService.findByUserId.mockResolvedValue([makeExpenseRow()]);
  BudgetService.findByUserId.mockResolvedValue([]);
  AchievementService.findByUserId.mockResolvedValue([]);
  NotificationService.findByUserId.mockResolvedValue([]);
});

describe('FinancialAssistantService.getUserContext', () => {
  it('assembles user/expense/budget/achievement data into a single context object', async () => {
    const context = await FinancialAssistantService.getUserContext('u1');
    expect(context.user.email).toBe('a@b.com');
    expect(context.expenses.total).toBe(1);
    expect(context.context).toHaveProperty('totalSpent');
    expect(context.context).toHaveProperty('spendingTrend');
  });

  it('propagates errors from the underlying data fetch rather than swallowing them', async () => {
    ExpenseService.findByUserId.mockRejectedValueOnce(new Error('db down'));
    await expect(FinancialAssistantService.getUserContext('u1')).rejects.toThrow('db down');
  });
});

describe('FinancialAssistantService pure calculators', () => {
  it('calculateBudgetAnalytics reports overallStatus based on total spend vs total budget', () => {
    const budgets = [new Budget({ id: 'b1', category: 'Food', limit_amount: '100', month: '2024-06' })];
    const expenses = [new Expense(makeExpenseRow({ amount: '120' }))];
    const analytics = FinancialAssistantService.calculateBudgetAnalytics(budgets, expenses);
    expect(analytics.overallStatus).toBe('exceeded');
    expect(analytics.budgets[0].isExceeded).toBe(true);
  });

  it('calculateBudgetAnalytics returns safe status and 0% when there are no budgets', () => {
    const analytics = FinancialAssistantService.calculateBudgetAnalytics([], []);
    expect(analytics.overallPercentage).toBe(0);
    expect(analytics.overallStatus).toBe('safe');
  });

  it('getTopCategory returns the highest-spend category, or null with no expenses', () => {
    const expenses = [
      new Expense(makeExpenseRow({ category: 'Food', amount: '10' })),
      new Expense(makeExpenseRow({ category: 'Transport', amount: '50' }))
    ];
    expect(FinancialAssistantService.getTopCategory(expenses).category).toBe('Transport');
    expect(FinancialAssistantService.getTopCategory([])).toBeNull();
  });

  it('calculateSpendingTrend needs at least two distinct months of data', () => {
    expect(FinancialAssistantService.calculateSpendingTrend([])).toBe('insufficient_data');
    const singleMonth = [new Expense(makeExpenseRow())];
    expect(FinancialAssistantService.calculateSpendingTrend(singleMonth)).toBe('insufficient_data');
  });

  it('calculateSpendingTrend classifies >20% swings as increasing/decreasing, else stable', () => {
    const increasing = [
      new Expense(makeExpenseRow({ date: '2024-01-15T00:00:00.000Z', amount: '100' })),
      new Expense(makeExpenseRow({ date: '2024-02-15T00:00:00.000Z', amount: '150' }))
    ];
    expect(FinancialAssistantService.calculateSpendingTrend(increasing)).toBe('increasing');

    const stable = [
      new Expense(makeExpenseRow({ date: '2024-01-15T00:00:00.000Z', amount: '100' })),
      new Expense(makeExpenseRow({ date: '2024-02-15T00:00:00.000Z', amount: '105' }))
    ];
    expect(FinancialAssistantService.calculateSpendingTrend(stable)).toBe('stable');
  });

  it('calculateBehavioralInsights returns zeroed defaults for an empty expense list', () => {
    const insights = FinancialAssistantService.calculateBehavioralInsights([]);
    expect(insights.totalExpenses).toBe(0);
    expect(insights.weekendPercentage).toBe(0);
  });
});

describe('FinancialAssistantService.generateContextualResponse', () => {
  function buildContext(overrides = {}) {
    return {
      user: { level: 2, xp: 150 },
      achievements: [{ badge: 'Saver' }],
      context: {
        totalSpent: 100,
        expenseCount: 4,
        topCategory: { category: 'Food', amount: 40 },
        budgetStatus: 'safe',
        spendingTrend: 'stable'
      },
      budgets: { status: { budgets: [] } },
      analytics: { spending: { weekendSpending: 0 }, behavioral: { moodAnalysis: {} } },
      ...overrides
    };
  }

  it('reports exceeded budgets with a warning type when any budget is over 100%', () => {
    const context = buildContext({
      budgets: { status: { budgets: [{ category: 'Food', spent: 120, limit: 100, isExceeded: true, isWarning: false }] } }
    });
    const response = FinancialAssistantService.generateContextualResponse('how is my budget?', context);
    expect(response.type).toBe('warning');
    expect(response.message).toContain('exceeded');
  });

  it('reports approaching-limit budgets with a caution type when warning but not exceeded', () => {
    const context = buildContext({
      budgets: { status: { budgets: [{ category: 'Food', spent: 85, limit: 100, isExceeded: false, isWarning: true, percentage: 85 }] } }
    });
    const response = FinancialAssistantService.generateContextualResponse('budget check', context);
    expect(response.type).toBe('caution');
  });

  it('reports a success message when all budgets are safe', () => {
    const response = FinancialAssistantService.generateContextualResponse('budget status', buildContext());
    expect(response.type).toBe('success');
  });

  it('answers spending-related queries with the top category and weekend percentage', () => {
    const response = FinancialAssistantService.generateContextualResponse('how much did I spend', buildContext());
    expect(response.type).toBe('info');
    expect(response.message).toContain('Food');
  });

  it('answers achievement-related queries with level/xp/badge summary', () => {
    const response = FinancialAssistantService.generateContextualResponse('show my achievements', buildContext());
    expect(response.message).toContain('level 2');
    expect(response.message).toContain('Saver');
  });

  it('answers mood queries with an insight when mood data exists', () => {
    const context = buildContext({ analytics: { spending: { weekendSpending: 0 }, behavioral: { moodAnalysis: { stressed: { average: 42 } } } } });
    const response = FinancialAssistantService.generateContextualResponse('tell me about my mood', context);
    expect(response.type).toBe('insight');
    expect(response.message).toContain('stressed');
  });

  it('answers mood queries with a data-collection prompt when no mood data exists', () => {
    const response = FinancialAssistantService.generateContextualResponse('what about my mood', buildContext());
    expect(response.type).toBe('info');
    expect(response.message).toMatch(/don't have enough mood data/i);
  });

  it('falls back to general financial advice for unmatched queries', () => {
    const response = FinancialAssistantService.generateContextualResponse('tell me a joke', buildContext());
    expect(response.type).toBe('general');
  });
});

describe('FinancialAssistantService.generateResponse', () => {
  it('returns a structured error object instead of throwing when context assembly fails', async () => {
    ExpenseService.findByUserId.mockRejectedValueOnce(new Error('db down'));
    const result = await FinancialAssistantService.generateResponse('u1', 'how is my budget?');
    expect(result.error).toMatch(/unable to process/i);
  });

  it('returns a contextual response on the happy path', async () => {
    const result = await FinancialAssistantService.generateResponse('u1', 'how much did I spend?');
    expect(result.type).toBe('info');
  });
});
