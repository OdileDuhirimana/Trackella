import { describe, it, expect } from 'vitest';
import {
  calculateBudgetStatus,
  sumExpensesByCategory,
  calculateBudgetStatusList
} from '../../src/shared/budgetStatus.js';

describe('calculateBudgetStatus', () => {
  it('classifies spend under 60% as safe', () => {
    const status = calculateBudgetStatus(500, 100);
    expect(status.level).toBe('safe');
    expect(status.percentage).toBe(20);
    expect(status.isWarning).toBe(false);
    expect(status.isExceeded).toBe(false);
  });

  it('classifies spend at 60-79% as caution', () => {
    const status = calculateBudgetStatus(500, 350);
    expect(status.level).toBe('caution');
    expect(status.percentage).toBe(70);
  });

  it('classifies spend at 80-99% as warning', () => {
    const status = calculateBudgetStatus(500, 450);
    expect(status.level).toBe('warning');
    expect(status.isWarning).toBe(true);
    expect(status.isExceeded).toBe(false);
  });

  it('classifies spend at 100%+ as exceeded', () => {
    const status = calculateBudgetStatus(500, 600);
    expect(status.level).toBe('exceeded');
    expect(status.isExceeded).toBe(true);
    expect(status.remaining).toBe(-100);
  });

  it('treats exactly 100% as exceeded, not warning (boundary case)', () => {
    const status = calculateBudgetStatus(200, 200);
    expect(status.level).toBe('exceeded');
  });

  it('treats exactly 80% as warning, not caution (boundary case)', () => {
    const status = calculateBudgetStatus(100, 80);
    expect(status.level).toBe('warning');
  });

  it('defensively handles a non-positive limit without throwing or returning NaN', () => {
    const zeroLimit = calculateBudgetStatus(0, 50);
    expect(zeroLimit.level).toBe('exceeded');
    expect(Number.isNaN(zeroLimit.percentage)).toBe(false);

    const noSpendZeroLimit = calculateBudgetStatus(0, 0);
    expect(noSpendZeroLimit.level).toBe('safe');
  });

  it('treats a missing/non-numeric spent amount as zero rather than NaN', () => {
    const status = calculateBudgetStatus(100, undefined);
    expect(status.spent).toBe(0);
    expect(status.percentage).toBe(0);
  });
});

describe('sumExpensesByCategory', () => {
  const expenses = [
    { category: 'Food', amount: '20.50' },
    { category: 'Food', amount: 15 },
    { category: 'Transport', amount: 40 }
  ];

  it('sums only expenses matching the given category', () => {
    expect(sumExpensesByCategory(expenses, 'Food')).toBeCloseTo(35.5);
  });

  it('returns 0 for a category with no matching expenses', () => {
    expect(sumExpensesByCategory(expenses, 'Housing')).toBe(0);
  });
});

describe('calculateBudgetStatusList', () => {
  it('pairs each budget with its own category spend and status', () => {
    const budgets = [
      { id: 'b1', category: 'Food', limit_amount: 100 },
      { id: 'b2', category: 'Transport', limit_amount: 50 }
    ];
    const expenses = [
      { category: 'Food', amount: 90 },
      { category: 'Transport', amount: 60 }
    ];

    const result = calculateBudgetStatusList(budgets, expenses);

    expect(result).toHaveLength(2);
    expect(result[0].budget.id).toBe('b1');
    expect(result[0].level).toBe('warning');
    expect(result[1].budget.id).toBe('b2');
    expect(result[1].level).toBe('exceeded');
  });

  it('returns an empty array when there are no budgets', () => {
    expect(calculateBudgetStatusList([], [{ category: 'Food', amount: 10 }])).toEqual([]);
  });
});
