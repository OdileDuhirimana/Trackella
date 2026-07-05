import { describe, it, expect } from 'vitest';
import {
  mean,
  standardDeviation,
  clamp,
  calculateBudgetAdherenceScore,
  calculateDiscretionaryScore,
  scoreToGrade,
  recommendationsFromComponents,
  calculateAnomalies,
  buildStory
} from '../../src/shared/insightsCalculations.js';

describe('mean', () => {
  it('computes the arithmetic mean', () => {
    expect(mean([10, 20, 30])).toBe(20);
  });

  it('returns 0 for an empty array', () => {
    expect(mean([])).toBe(0);
  });
});

describe('standardDeviation', () => {
  it('returns 0 for fewer than 2 values', () => {
    expect(standardDeviation([])).toBe(0);
    expect(standardDeviation([42])).toBe(0);
  });

  it('computes population standard deviation', () => {
    // Values: 2, 4, 4, 4, 5, 5, 7, 9 -> population stddev = 2
    const values = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(standardDeviation(values)).toBeCloseTo(2, 5);
  });
});

describe('clamp', () => {
  it('leaves in-range values untouched', () => {
    expect(clamp(50)).toBe(50);
  });

  it('clamps values above the max', () => {
    expect(clamp(150)).toBe(100);
  });

  it('clamps values below the min', () => {
    expect(clamp(-10)).toBe(0);
  });
});

describe('calculateBudgetAdherenceScore', () => {
  it('returns a neutral default score when there are no budgets', () => {
    const result = calculateBudgetAdherenceScore([], []);
    expect(result.score).toBe(60);
  });

  it('scores well under budget as close to 100', () => {
    const budgets = [{ category: 'Food', limit_amount: 500 }];
    const expenses = [{ category: 'Food', amount: 100 }];
    const result = calculateBudgetAdherenceScore(expenses, budgets);
    expect(result.score).toBe(100);
  });

  it('penalizes spending that exceeds the budget', () => {
    const budgets = [{ category: 'Food', limit_amount: 100 }];
    const expenses = [{ category: 'Food', amount: 150 }];
    const result = calculateBudgetAdherenceScore(expenses, budgets);
    // percentage = 150%, score = 55 - (150-100)*0.8 = 15
    expect(result.score).toBe(15);
  });
});

describe('calculateDiscretionaryScore', () => {
  it('returns a neutral default when there is no spending data', () => {
    expect(calculateDiscretionaryScore([]).score).toBe(70);
  });

  it('scores 100 when no spending is discretionary', () => {
    const expenses = [{ category: 'Housing', amount: 1000 }];
    expect(calculateDiscretionaryScore(expenses).score).toBe(100);
  });

  it('scores lower as discretionary share increases', () => {
    const allDiscretionary = [{ category: 'Entertainment', amount: 100 }];
    const halfDiscretionary = [
      { category: 'Entertainment', amount: 50 },
      { category: 'Housing', amount: 50 }
    ];
    const allScore = calculateDiscretionaryScore(allDiscretionary).score;
    const halfScore = calculateDiscretionaryScore(halfDiscretionary).score;
    expect(allScore).toBeLessThan(halfScore);
  });
});

describe('scoreToGrade', () => {
  it.each([
    [90, 'A'],
    [85, 'A'],
    [75, 'B'],
    [60, 'C'],
    [45, 'D'],
    [10, 'E']
  ])('maps score %i to grade %s', (score, expected) => {
    expect(scoreToGrade(score)).toBe(expected);
  });
});

describe('recommendationsFromComponents', () => {
  it('recommends maintaining habits when every component scores well', () => {
    const components = {
      budgetAdherence: { score: 90 },
      consistency: { score: 90 },
      discretionaryBalance: { score: 90 },
      trackingDiscipline: { score: 90 }
    };
    const recommendations = recommendationsFromComponents(components);
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatch(/maintain/i);
  });

  it('flags each weak component with a targeted recommendation', () => {
    const components = {
      budgetAdherence: { score: 10 },
      consistency: { score: 10 },
      discretionaryBalance: { score: 10 },
      trackingDiscipline: { score: 10 }
    };
    const recommendations = recommendationsFromComponents(components);
    expect(recommendations).toHaveLength(4);
  });
});

describe('calculateAnomalies', () => {
  it('returns no anomalies when there are fewer than 5 expenses', () => {
    const expenses = [
      { id: '1', category: 'Food', amount: 10000 },
      { id: '2', category: 'Food', amount: 10 }
    ];
    expect(calculateAnomalies(expenses)).toEqual([]);
  });

  it('flags a statistical outlier against a consistent baseline', () => {
    // A single dominant outlier inflates its own z-score's denominator
    // (population standard deviation), so the baseline needs enough points
    // for the outlier to clear the z >= 2.2 threshold without also
    // dominating the variance it's being measured against.
    const expenses = [
      { id: '1', category: 'Food', amount: 20 },
      { id: '2', category: 'Food', amount: 21 },
      { id: '3', category: 'Food', amount: 19 },
      { id: '4', category: 'Food', amount: 20 },
      { id: '5', category: 'Food', amount: 22 },
      { id: '6', category: 'Food', amount: 21 },
      { id: '7', category: 'Food', amount: 20 },
      { id: '8', category: 'Food', amount: 150 }
    ];
    const anomalies = calculateAnomalies(expenses, 20);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0].id).toBe('8');
    expect(anomalies[0].severity).toBe('medium');
  });

  it('ignores amounts below the minAmount threshold even if statistically unusual', () => {
    const expenses = [
      { id: '1', category: 'Food', amount: 1 },
      { id: '2', category: 'Food', amount: 1 },
      { id: '3', category: 'Food', amount: 1 },
      { id: '4', category: 'Food', amount: 1 },
      { id: '5', category: 'Food', amount: 15 }
    ];
    const anomalies = calculateAnomalies(expenses, 20);
    expect(anomalies).toEqual([]);
  });
});

describe('buildStory', () => {
  it('returns an empty-state summary when there are no expenses', () => {
    const story = buildStory([]);
    expect(story.summary).toMatch(/no expenses/i);
  });

  it('names the top category in the summary', () => {
    const expenses = [
      { category: 'Food', amount: 100, date: '2024-06-03T00:00:00Z' },
      { category: 'Transport', amount: 10, date: '2024-06-04T00:00:00Z' }
    ];
    const story = buildStory(expenses);
    expect(story.summary).toContain('Food');
  });
});
