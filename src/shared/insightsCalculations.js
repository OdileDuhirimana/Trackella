// Pure calculation functions extracted from insightsController.js.
//
// WHY this module exists: these functions (financial health scoring, spending
// anomaly detection via z-scores, the monthly "story" narrative) are
// Trackella's actual value proposition — the domain logic a hiring reviewer
// would want to see unit-tested in isolation. Previously they lived as
// module-private functions inside the controller file itself, which meant
// testing them required spinning up Express + a live MySQL connection (there
// is no way to import a non-exported function). Extracting them here with no
// dependency on req/res, Express, or the database makes them directly
// importable by tests/unit/insightsCalculations.test.js with zero mocking.
//
// This is a deliberately partial domain-layer extraction, not a full
// architectural rewrite (see docs/ARCHITECTURE.md "Tradeoffs" — a complete
// Repository/Service/Controller three-layer split across all 13 resources is
// explicitly out of scope for this pass and called out as future work).
// Scope here: pull out logic that is (a) pure, (b) the most reviewer-visible,
// and (c) directly testable without touching architecture elsewhere.

import { toValidDate, monthKey } from './dateUtils.js';

export function toNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

export function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function standardDeviation(values) {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value));
}

export function aggregateByCategory(expenses) {
  const byCategory = {};
  expenses.forEach((expense) => {
    byCategory[expense.category] = (byCategory[expense.category] || 0) + toNumber(expense.amount);
  });
  return byCategory;
}

export function buildStory(expenses) {
  if (expenses.length === 0) {
    return {
      title: 'Your Monthly Story',
      summary: 'No expenses yet this month. A perfect time to set intentions and budgets!'
    };
  }

  const total = expenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
  const byCategory = aggregateByCategory(expenses);
  const topCategory = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];

  const dayTotals = {};
  expenses.forEach((expense) => {
    const date = toValidDate(expense.date);
    if (!date) return;
    const dayName = date.toLocaleDateString('en-US', { weekday: 'long' });
    dayTotals[dayName] = (dayTotals[dayName] || 0) + toNumber(expense.amount);
  });
  const topDay = Object.entries(dayTotals).sort((a, b) => b[1] - a[1])[0];

  return {
    title: 'Your Monthly Story',
    summary: `You spent $${round2(total).toFixed(2)} so far. ${topCategory ? `Most went to ${topCategory[0]}. ` : ''}${topDay ? `Your priciest day tends to be ${topDay[0]}. ` : ''}Keep going with intentional spending.`
  };
}

export function calculateBudgetAdherenceScore(expenses, budgets) {
  if (!budgets.length) {
    return { score: 60, details: 'No budgets set for this month yet.' };
  }

  const perBudgetScores = budgets.map((budget) => {
    const budgetLimit = toNumber(budget.limit_amount);
    const spent = expenses
      .filter((expense) => expense.category === budget.category)
      .reduce((sum, expense) => sum + toNumber(expense.amount), 0);
    const percentage = budgetLimit > 0 ? (spent / budgetLimit) * 100 : 0;

    let score = 100;
    if (percentage > 70 && percentage <= 100) {
      score = 100 - (percentage - 70) * 1.5;
    } else if (percentage > 100) {
      score = 55 - (percentage - 100) * 0.8;
    }

    return clamp(score, 0, 100);
  });

  return {
    score: round2(mean(perBudgetScores)),
    details: `${budgets.length} budgets evaluated`
  };
}

export function calculateConsistencyScore(expenses) {
  const dailyTotals = {};
  expenses.forEach((expense) => {
    const date = toValidDate(expense.date);
    if (!date) return;
    const dayKey = date.toISOString().slice(0, 10);
    dailyTotals[dayKey] = (dailyTotals[dayKey] || 0) + toNumber(expense.amount);
  });

  const totals = Object.values(dailyTotals);
  if (totals.length < 4) {
    return { score: 60, details: 'Not enough daily activity to evaluate stability yet.' };
  }

  const avg = mean(totals);
  const deviation = standardDeviation(totals);
  const cv = avg > 0 ? deviation / avg : 0;
  const score = clamp(100 - cv * 100, 0, 100);

  return {
    score: round2(score),
    details: `Coefficient of variation: ${round2(cv)}`
  };
}

export function calculateDiscretionaryScore(expenses) {
  if (!expenses.length) {
    return { score: 70, details: 'No spending data this month yet.' };
  }

  const discretionaryCategories = new Set(['Entertainment', 'Shopping', 'Other']);
  const total = expenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
  const discretionary = expenses
    .filter((expense) => discretionaryCategories.has(expense.category))
    .reduce((sum, expense) => sum + toNumber(expense.amount), 0);

  const ratio = total > 0 ? discretionary / total : 0;
  return {
    score: round2(clamp(100 - ratio * 100, 0, 100)),
    details: `Discretionary share: ${round2(ratio * 100)}%`
  };
}

export function calculateTrackingScore(expenses, monthBounds, now = new Date()) {
  const uniqueDays = new Set(
    expenses
      .map((expense) => toValidDate(expense.date))
      .filter(Boolean)
      .map((date) => date.toISOString().slice(0, 10))
  ).size;

  const currentMonth = monthKey(now);
  const isCurrentMonth = monthBounds.month === currentMonth;
  const totalDays = isCurrentMonth
    ? now.getUTCDate()
    : new Date(monthBounds.end).getUTCDate();

  const score = totalDays > 0 ? clamp((uniqueDays / totalDays) * 100, 0, 100) : 0;

  return {
    score: round2(score),
    details: `${uniqueDays} active tracking days out of ${totalDays}`
  };
}

export function scoreToGrade(score) {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'E';
}

export function recommendationsFromComponents(components) {
  const recommendations = [];

  if (components.budgetAdherence.score < 65) {
    recommendations.push('Reduce spending in categories where budget usage is near or above 100%.');
  }
  if (components.consistency.score < 60) {
    recommendations.push('Stabilize weekly spending with category caps to reduce expense spikes.');
  }
  if (components.discretionaryBalance.score < 60) {
    recommendations.push('Lower discretionary spending (Entertainment/Shopping/Other) to boost savings capacity.');
  }
  if (components.trackingDiscipline.score < 50) {
    recommendations.push('Track expenses more consistently to improve insight quality and control.');
  }

  if (!recommendations.length) {
    recommendations.push('Maintain current habits and consider increasing savings goals for faster progress.');
  }

  return recommendations;
}

// Flags statistically unusual transactions using z-scores computed both
// against the user's overall spending and against their per-category
// spending, whichever signal is stronger. This is deliberately simple,
// explainable statistics (mean/standard-deviation thresholding) — not a
// trained anomaly-detection model — which is called out explicitly in
// docs/ARCHITECTURE.md so nobody mistakes "statistical scoring" for "ML."
export function calculateAnomalies(expenses, minAmount = 20) {
  if (expenses.length < 5) {
    return [];
  }

  const allAmounts = expenses.map((expense) => toNumber(expense.amount));
  const amountMean = mean(allAmounts);
  const amountStd = standardDeviation(allAmounts);

  const categoryStats = {};
  expenses.forEach((expense) => {
    const category = expense.category || 'Other';
    categoryStats[category] = categoryStats[category] || [];
    categoryStats[category].push(toNumber(expense.amount));
  });

  const categoryMeanStd = Object.fromEntries(
    Object.entries(categoryStats).map(([category, amounts]) => [
      category,
      { mean: mean(amounts), std: standardDeviation(amounts) }
    ])
  );

  const anomalies = [];

  expenses.forEach((expense) => {
    const amount = toNumber(expense.amount);
    if (amount < minAmount) return;

    const globalZ = amountStd > 0 ? (amount - amountMean) / amountStd : 0;
    const stats = categoryMeanStd[expense.category] || { mean: 0, std: 0 };
    const categoryZ = stats.std > 0 ? (amount - stats.mean) / stats.std : 0;

    if (globalZ >= 2.2 || categoryZ >= 2.2) {
      const severity = globalZ >= 3 || categoryZ >= 3 ? 'high' : 'medium';
      anomalies.push({
        id: expense.id,
        amount: round2(amount),
        category: expense.category,
        description: expense.description || '',
        date: toValidDate(expense.date)?.toISOString() || null,
        severity,
        score: round2(Math.max(globalZ, categoryZ)),
        reason: globalZ >= categoryZ
          ? `Amount is unusually high vs your overall average ($${round2(amountMean)}).`
          : `Amount is unusually high within ${expense.category} spending.`
      });
    }
  });

  return anomalies.sort((a, b) => b.score - a.score);
}
