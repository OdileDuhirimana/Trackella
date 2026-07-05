import { query } from 'express-validator';
import { ExpenseService, BudgetService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { monthKey, getMonthBounds, currentMonthKey } from '../shared/dateUtils.js';
import { insightsCache } from '../shared/ttlCache.js';
import {
  toNumber,
  round2,
  aggregateByCategory,
  buildStory,
  calculateBudgetAdherenceScore,
  calculateConsistencyScore,
  calculateDiscretionaryScore,
  calculateTrackingScore,
  scoreToGrade,
  recommendationsFromComponents,
  calculateAnomalies
} from '../shared/insightsCalculations.js';

function getTimeframeStart(timeframe, now) {
  if (timeframe === 'weekly') {
    const start = new Date(now);
    start.setUTCDate(now.getUTCDate() - 6);
    start.setUTCHours(0, 0, 0, 0);
    return start;
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

// PERF FIX (DB-07/PERF-01): every handler in this file previously called
// `ExpenseService.findByUserId(req.user.id)` with no filters — fetching a
// user's *entire* expense history into Node memory on every single request —
// then filtered/aggregated it with array methods. As a user's expense count
// grows into the thousands, that cost scales linearly per request regardless
// of how narrow the requested window (a single week) actually is. Every
// handler below now calls `ExpenseService.findByUserIdInRange`, which pushes
// the date-range filter into SQL (using the existing idx_user_date index)
// so only the rows relevant to the request are ever transferred or held in
// memory.
//
// CACHING (PERF-04/SCALE-01): these endpoints are also wrapped in a short
// (30s) per-user TTL cache (src/shared/ttlCache.js) — a dashboard polling
// its own summary/health/pie endpoints on refresh was recomputing the exact
// same aggregation from a fresh SQL query every time. Cache keys include
// every query parameter that changes the result (timeframe/month/etc.) so
// two different requested views for the same user never collide. Mutating
// endpoints (create/update/delete expense or budget) call
// `insightsCache.invalidateUser(req.user.id)` so a change is visible on the
// user's very next read rather than waiting out the TTL.

export async function getAnalyticsSummary(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const cacheKey = `${req.user.id}:summary:${timeframe}`;

    const payload = await insightsCache.getOrCompute(cacheKey, async () => {
      const now = new Date();
      const start = getTimeframeStart(timeframe, now);

      const filteredExpenses = await ExpenseService.findByUserIdInRange(req.user.id, start, now);
      const total = filteredExpenses.reduce((sum, expense) => sum + toNumber(expense.amount), 0);
      const count = filteredExpenses.length;
      const average = count > 0 ? total / count : 0;
      const byCategory = aggregateByCategory(filteredExpenses);
      const topCategory = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];

      return {
        timeframe,
        total: round2(total),
        count,
        average: round2(average),
        topCategory: topCategory ? { category: topCategory[0], amount: round2(topCategory[1]) } : null
      };
    });

    res.json(payload);
  } catch (e) {
    next(e);
  }
}

export async function getAnalyticsPie(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const cacheKey = `${req.user.id}:pie:${timeframe}`;

    const payload = await insightsCache.getOrCompute(cacheKey, async () => {
      const now = new Date();
      const start = getTimeframeStart(timeframe, now);

      const categoryTotals = await ExpenseService.getCategoryTotalsInRange(req.user.id, start, now);
      const labels = categoryTotals.map((entry) => entry.category);
      const values = categoryTotals.map((entry) => round2(entry.total));

      const colorScheme = [
        '#0A9396', '#EE9B00', '#AE2012', '#005F73', '#CA6702',
        '#94D2BD', '#BB3E03', '#001219', '#E9D8A6', '#9B2226'
      ];

      return {
        labels,
        values,
        colorScheme: colorScheme.slice(0, labels.length)
      };
    });

    res.json(payload);
  } catch (e) {
    next(e);
  }
}

export async function getAnalyticsLine(req, res, next) {
  try {
    const { timeframe = 'monthly' } = req.query;
    const now = new Date();
    const data = [];

    if (timeframe === 'weekly') {
      const rangeStart = new Date(now);
      rangeStart.setUTCDate(now.getUTCDate() - 6);
      rangeStart.setUTCHours(0, 0, 0, 0);
      const expenses = await ExpenseService.findByUserIdInRange(req.user.id, rangeStart, now);

      for (let i = 6; i >= 0; i -= 1) {
        const day = new Date(now);
        day.setUTCDate(now.getUTCDate() - i);
        day.setUTCHours(0, 0, 0, 0);
        const dayKey = day.toISOString().slice(0, 10);

        const total = expenses
          .filter((expense) => new Date(expense.date).toISOString().slice(0, 10) === dayKey)
          .reduce((sum, expense) => sum + toNumber(expense.amount), 0);

        data.push({ date: dayKey, total: round2(total) });
      }
    } else {
      const rangeStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
      const expenses = await ExpenseService.findByUserIdInRange(req.user.id, rangeStart, now);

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

    const rangeStart = new Date(Date.UTC(lastMonthDate.getUTCFullYear(), lastMonthDate.getUTCMonth(), 1));
    const expenses = await ExpenseService.findByUserIdInRange(req.user.id, rangeStart, now);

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
        const day = new Date(expense.date).getUTCDay();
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
    const monthBounds = getMonthBounds(currentMonthKey());
    const monthExpenses = await ExpenseService.findByUserIdInRange(req.user.id, monthBounds.start, monthBounds.end);
    res.json(buildStory(monthExpenses));
  } catch (e) {
    next(e);
  }
}

export async function getFinancialHealth(req, res, next) {
  try {
    const { month } = req.query;
    const cacheKey = `${req.user.id}:health:${month || 'current'}`;

    const payload = await insightsCache.getOrCompute(cacheKey, async () => {
      const monthBounds = getMonthBounds(month);

      const [monthExpenses, budgets] = await Promise.all([
        ExpenseService.findByUserIdInRange(req.user.id, monthBounds.start, monthBounds.end),
        BudgetService.findByUserId(req.user.id, monthBounds.month)
      ]);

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

      return {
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
      };
    });

    res.json(payload);
  } catch (e) {
    next(e);
  }
}

export async function getSpendingAnomalies(req, res, next) {
  try {
    const windowDays = Math.min(365, Math.max(7, Number(req.query.windowDays) || 90));
    const minAmount = Math.max(1, Number(req.query.minAmount) || 20);
    const cacheKey = `${req.user.id}:anomalies:${windowDays}:${minAmount}`;

    const payload = await insightsCache.getOrCompute(cacheKey, async () => {
      const end = new Date();
      const start = new Date(end);
      start.setUTCDate(end.getUTCDate() - (windowDays - 1));
      start.setUTCHours(0, 0, 0, 0);

      const windowExpenses = await ExpenseService.findByUserIdInRange(req.user.id, start, end);
      const anomalies = calculateAnomalies(windowExpenses, minAmount);

      return {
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
      };
    });

    res.json(payload);
  } catch (e) {
    next(e);
  }
}

export const validateTimeframeQuery = [
  query('timeframe').optional().isIn(['weekly', 'monthly']).withMessage('timeframe must be weekly or monthly'),
  handleValidationErrors
];

export const validateHealthQuery = [
  query('month').optional().matches(/^\d{4}-\d{2}$/).withMessage('month must be in YYYY-MM format'),
  handleValidationErrors
];

export const validateAnomaliesQuery = [
  query('windowDays').optional().isInt({ min: 7, max: 365 }).withMessage('windowDays must be between 7 and 365'),
  query('minAmount').optional().isFloat({ min: 1 }).withMessage('minAmount must be at least 1'),
  handleValidationErrors
];
