import { v4 as uuidv4 } from 'uuid';
import { body, query } from 'express-validator';
import { BudgetService, ExpenseService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { EXPENSE_CATEGORIES } from '../shared/constants.js';
import { currentMonthKey, monthKey } from '../shared/dateUtils.js';
import { calculateBudgetStatusList } from '../shared/budgetStatus.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';
import { insightsCache } from '../shared/ttlCache.js';

const BUDGET_SORT_FIELDS = ['created_at', 'month', 'category', 'limit_amount'];

export async function createBudget(req, res, next) {
  try {
    const { category, limit, month } = req.body;

    const id = uuidv4();
    const budgetData = {
      id,
      userId: req.user.id,
      category,
      limit: Number(limit),
      month
    };

    const budget = await BudgetService.create(budgetData);
    // getFinancialHealth's budgetAdherence component depends on the user's
    // budgets, not just their expenses — a new budget must invalidate the
    // cached health score too.
    insightsCache.invalidateUser(req.user.id);
    res.status(201).json({ budget });
  } catch (e) { next(e); }
}

// Sorting used to be applied in memory here (fetch everything, then
// Array.prototype.sort by field), while every other allow-listed sort in
// this codebase (ExpenseService) pushes the ORDER BY into SQL. Now that
// BudgetService.findByUserId accepts the same sortBy/order contract, this
// does too — one fewer inconsistent pattern between resources.
export async function getBudgets(req, res, next) {
  try {
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, BUDGET_SORT_FIELDS, 'created_at', 'desc');

    const allBudgets = await BudgetService.findByUserId(req.user.id, null, { sortBy, order });
    const page = allBudgets.slice(skip, skip + limit);

    res.json({ budgets: page, ...buildPageMeta(allBudgets.length, limit, skip) });
  } catch (e) { next(e); }
}

export async function getBudgetStatus(req, res, next) {
  try {
    const currentMonth = currentMonthKey();

    const [budgets, expenses] = await Promise.all([
      BudgetService.findByUserId(req.user.id, currentMonth),
      ExpenseService.findByUserId(req.user.id, {
        month: Number(currentMonth.split('-')[1]),
        year: Number(currentMonth.split('-')[0])
      })
    ]);

    const status = calculateBudgetStatusList(budgets, expenses).map(({ level, isWarning, isExceeded, ...rest }) => ({
      ...rest,
      alert: isExceeded ? 'exceeded' : isWarning ? 'warning' : null
    }));

    res.json({ month: currentMonth, status });
  } catch (e) { next(e); }
}

export async function predictBudget(req, res, next) {
  try {
    const userExpenses = await ExpenseService.findByUserId(req.user.id);
    const byMonth = new Map();
    for (const e of userExpenses) {
      const key = monthKey(e.date);
      if (!key) continue;
      byMonth.set(key, (byMonth.get(key) || 0) + parseFloat(e.amount));
    }
    const last3 = Array.from(byMonth.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-3).map(x => x[1]);
    if (last3.length === 0) return res.json({ suggestedBudget: 0, basis: 'no-data' });
    const avg = last3.reduce((s, v) => s + v, 0) / last3.length;
    let trendAdj = 1;
    if (last3.length >= 2) {
      const last = last3[last3.length - 1];
      const prev = last3[last3.length - 2];
      if (last > prev) trendAdj = 1.05;
      else if (last < prev) trendAdj = 0.95;
    }
    const suggested = Math.round(avg * trendAdj);
    res.json({ suggestedBudget: suggested, basis: 'avg-3-months', monthsConsidered: last3.length, raw: last3 });
  } catch (e) { next(e); }
}

export const validateCreateBudget = [
  body('category')
    .isIn(EXPENSE_CATEGORIES)
    .withMessage(`Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`),
  body('limit')
    .isFloat({ min: 1, max: 999999.99 })
    .withMessage('Budget limit must be between $1 and $999,999.99')
    .toFloat(),
  body('month')
    .matches(/^\d{4}-\d{2}$/)
    .withMessage('Month must be in YYYY-MM format'),
  handleValidationErrors
];

export const validateListBudgets = [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(BUDGET_SORT_FIELDS).withMessage(`sortBy must be one of: ${BUDGET_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];
