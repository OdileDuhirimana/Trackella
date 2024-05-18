import { ExpenseService, BudgetService } from '../services/databaseService.js';

function toDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function monthKey(dateValue) {
  const date = toDate(dateValue);
  if (!date) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function parseMonthParam(month) {
  if (!month || typeof month !== 'string') return null;
  return /^\d{4}-\d{2}$/.test(month) ? month : null;
}

function getMonthBounds(month) {
  const parsed = parseMonthParam(month);
  const now = new Date();
  const year = parsed ? Number(parsed.slice(0, 4)) : now.getUTCFullYear();
  const monthIndex = parsed ? Number(parsed.slice(5, 7)) - 1 : now.getUTCMonth();

  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
  return { start, end, month: `${year}-${String(monthIndex + 1).padStart(2, '0')}` };
}

function filterByRange(expenses, start, end) {
  const startTs = start.getTime();
  const endTs = end.getTime();
  return expenses.filter((expense) => {
    const date = toDate(expense.date);
    if (!date) return false;
    const ts = date.getTime();
    return ts >= startTs && ts <= endTs;
  });
}

function aggregateByCategory(expenses) {
  const byCategory = {};
  expenses.forEach((expense) => {
    byCategory[expense.category] = (byCategory[expense.category] || 0) + toNumber(expense.amount);
  });
  return byCategory;
}

function buildStory(expenses) {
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
    const date = toDate(expense.date);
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

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values) {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value));
}

function calculateBudgetAdherenceScore(expenses, budgets) {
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

function calculateConsistencyScore(expenses) {
  const dailyTotals = {};
  expenses.forEach((expense) => {
    const date = toDate(expense.date);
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

function calculateDiscretionaryScore(expenses) {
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

function calculateTrackingScore(expenses, monthBounds) {
  const uniqueDays = new Set(
    expenses
      .map((expense) => toDate(expense.date))
      .filter(Boolean)
      .map((date) => date.toISOString().slice(0, 10))
  ).size;

  const currentMonth = monthKey(new Date());
  const isCurrentMonth = monthBounds.month === currentMonth;
  const totalDays = isCurrentMonth
    ? new Date().getUTCDate()
    : new Date(monthBounds.end).getUTCDate();

  const score = totalDays > 0 ? clamp((uniqueDays / totalDays) * 100, 0, 100) : 0;

  return {
    score: round2(score),
    details: `${uniqueDays} active tracking days out of ${totalDays}`
  };
}

function scoreToGrade(score) {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'E';
}

function recommendationsFromComponents(components) {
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

function calculateAnomalies(expenses, minAmount = 20) {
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
        date: toDate(expense.date)?.toISOString() || null,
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

export async function getAnalyticsSummary(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const now = new Date();

    let start;
    if (timeframe === 'weekly') {
      start = new Date(now);
      start.setUTCDate(now.getUTCDate() - 6);
      start.setUTCHours(0, 0, 0, 0);
    } else {
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    }

    const expenses = await ExpenseService.findByUserId(req.user.id);
    const filteredExpenses = filterByRange(expenses, start, now);
    const total = filteredExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
    const count = filteredExpenses.length;
    const average = count > 0 ? total / count : 0;
    const byCategory = aggregateByCategory(filteredExpenses);
    const topCategory = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];

    res.json({
      timeframe,
      total: round2(total),
      count,
      average: round2(average),
      topCategory: topCategory ? { category: topCategory[0], amount: round2(topCategory[1]) } : null
    });
  } catch (e) {
    next(e);
  }
}

export async function getAnalyticsPie(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const now = new Date();

    let start;
    if (timeframe === 'weekly') {
      start = new Date(now);
      start.setUTCDate(now.getUTCDate() - 6);
      start.setUTCHours(0, 0, 0, 0);
    } else {
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    }

    const expenses = await ExpenseService.findByUserId(req.user.id);
    const filteredExpenses = filterByRange(expenses, start, now);
    const byCategory = aggregateByCategory(filteredExpenses);
    const labels = Object.keys(byCategory);
    const values = Object.values(byCategory).map((value) => round2(value));

    const colorScheme = [
      '#0A9396', '#EE9B00', '#AE2012', '#005F73', '#CA6702',
      '#94D2BD', '#BB3E03', '#001219', '#E9D8A6', '#9B2226'
    ];

    res.json({
      labels,
      values,
      colorScheme: colorScheme.slice(0, labels.length)
    });
  } catch (e) {
    next(e);
  }
}

export async function getAnalyticsLine(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const now = new Date();
    const expenses = await ExpenseService.findByUserId(req.user.id);
    const data = [];

    if (timeframe === 'weekly') {
      for (let i = 6; i >= 0; i -= 1) {
        const day = new Date(now);
        day.setUTCDate(now.getUTCDate() - i);
        day.setUTCHours(0, 0, 0, 0);
        const dayKey = day.toISOString().slice(0, 10);

        const total = expenses
          .filter((expense) => toDate(expense.date)?.toISOString().slice(0, 10) === dayKey)
          .reduce((sum, expense) => sum + toNumber(expense.amount), 0);

        data.push({ date: dayKey, total: round2(total) });
      }
    } else {
      for (let i = 11; i >= 0; i -= 1) {
        const monthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        const monthStr = `${monthDate.getUTCFullYear()}-${String(monthDate.getUTCMonth() + 1).padStart(2, '0')}`;

        const total = expenses
          .filter((expense) => monthKey(expense.date) === monthStr)
          .reduce((sum, expense) => sum + toNumber(expense.amount), 0);

        data.push({ month: monthStr, total: round2(total) });
      }
    }

    res.json({ data, timeframe });
  } catch (e) {
    next(e);
  }
}

export async function getAIInsights(req, res, next) {
  try {
    const now = new Date();
    const currentMonth = monthKey(now);
    const lastMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const lastMonth = monthKey(lastMonthDate);

    const expenses = await ExpenseService.findByUserId(req.user.id);
    const currentExpenses = expenses.filter((expense) => monthKey(expense.date) === currentMonth);
    const lastMonthExpenses = expenses.filter((expense) => monthKey(expense.date) === lastMonth);

    const currentTotal = currentExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
    const lastMonthTotal = lastMonthExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
    const insights = [];

    if (lastMonthTotal > 0) {
      const changePercent = ((currentTotal - lastMonthTotal) / lastMonthTotal) * 100;
      if (changePercent > 15) {
        insights.push({
          type: 'warning',
          title: 'Spending Increase Detected',
          message: `Your spending increased by ${Math.round(changePercent)}% compared to last month.`
        });
      } else if (changePercent < -15) {
        insights.push({
          type: 'success',
          title: 'Great Job on Saving',
          message: `You reduced your spending by ${Math.round(Math.abs(changePercent))}% compared to last month.`
        });
      }
    }

    const weekendTotal = currentExpenses
      .filter((expense) => {
        const day = toDate(expense.date)?.getUTCDay();
        return day === 0 || day === 6;
      })
      .reduce((sum, expense) => sum + toNumber(expense.amount), 0);
    const weekendPercent = currentTotal > 0 ? (weekendTotal / currentTotal) * 100 : 0;
    if (weekendPercent > 40) {
      insights.push({
        type: 'info',
        title: 'Weekend Spending Pattern',
        message: `You spend ${Math.round(weekendPercent)}% of your monthly spend on weekends.`
      });
    }

    const moodTotals = {};
    currentExpenses
      .filter((expense) => expense.mood)
      .forEach((expense) => {
        moodTotals[expense.mood] = (moodTotals[expense.mood] || 0) + toNumber(expense.amount);
      });
    const topMood = Object.entries(moodTotals).sort((a, b) => b[1] - a[1])[0];
    if (topMood) {
      insights.push({
        type: 'info',
        title: 'Mood-Spending Correlation',
        message: `Your highest spending mood this month appears to be ${topMood[0]}.`
      });
    }

    res.json({
      month: currentMonth,
      insights,
      summary: {
        currentTotal: round2(currentTotal),
        lastMonthTotal: round2(lastMonthTotal),
        changePercent: lastMonthTotal > 0 ? Math.round(((currentTotal - lastMonthTotal) / lastMonthTotal) * 100) : 0
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function getStory(req, res, next) {
  try {
    const currentMonth = monthKey(new Date());
    const expenses = await ExpenseService.findByUserId(req.user.id);
    const monthExpenses = expenses.filter((expense) => monthKey(expense.date) === currentMonth);
    res.json(buildStory(monthExpenses));
  } catch (e) {
    next(e);
  }
}

export async function getFinancialHealth(req, res, next) {
  try {
    const { month } = req.query;
    const monthBounds = getMonthBounds(month);
    const expenses = await ExpenseService.findByUserId(req.user.id);
    const budgets = await BudgetService.findByUserId(req.user.id, monthBounds.month);
    const monthExpenses = filterByRange(expenses, monthBounds.start, monthBounds.end);

    const budgetAdherence = calculateBudgetAdherenceScore(monthExpenses, budgets);
    const consistency = calculateConsistencyScore(monthExpenses);
    const discretionaryBalance = calculateDiscretionaryScore(monthExpenses);
    const trackingDiscipline = calculateTrackingScore(monthExpenses, monthBounds);

    const overall = round2(
      budgetAdherence.score * 0.35 +
      consistency.score * 0.25 +
      discretionaryBalance.score * 0.2 +
      trackingDiscipline.score * 0.2
    );

    const totalSpent = monthExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);

    res.json({
      month: monthBounds.month,
      score: overall,
      grade: scoreToGrade(overall),
      components: {
        budgetAdherence,
        consistency,
        discretionaryBalance,
        trackingDiscipline
      },
      monthlySnapshot: {
        totalSpent: round2(totalSpent),
        transactionCount: monthExpenses.length,
        budgetCount: budgets.length
      },
      recommendations: recommendationsFromComponents({
        budgetAdherence,
        consistency,
        discretionaryBalance,
        trackingDiscipline
      })
    });
  } catch (e) {
    next(e);
  }
}

export async function getSpendingAnomalies(req, res, next) {
  try {
    const windowDays = Math.min(365, Math.max(7, Number(req.query.windowDays) || 90));
    const minAmount = Math.max(1, Number(req.query.minAmount) || 20);

    const end = new Date();
    const start = new Date(end);
    start.setUTCDate(end.getUTCDate() - (windowDays - 1));
    start.setUTCHours(0, 0, 0, 0);

    const expenses = await ExpenseService.findByUserId(req.user.id);
    const windowExpenses = filterByRange(expenses, start, end);
    const anomalies = calculateAnomalies(windowExpenses, minAmount);

    res.json({
      window: {
        days: windowDays,
        start: start.toISOString(),
        end: end.toISOString()
      },
      thresholds: { minAmount },
      stats: {
        transactionsAnalyzed: windowExpenses.length,
        anomaliesFound: anomalies.length
      },
      anomalies
    });
  } catch (e) {
    next(e);
  }
}
