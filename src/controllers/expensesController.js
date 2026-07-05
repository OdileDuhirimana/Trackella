import { v4 as uuidv4 } from 'uuid';
import { body, query, param } from 'express-validator';
import { ExpenseService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { EXPENSE_CATEGORIES, EXPENSE_MOODS } from '../shared/constants.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';
import { currentMonthKey } from '../shared/dateUtils.js';
import { AuditLogService, AUDIT_ACTIONS } from '../services/auditLogService.js';
import { insightsCache } from '../shared/ttlCache.js';

const EXPENSE_SORT_FIELDS = ['date', 'amount', 'category', 'created_at'];

function autoCategory(description = '') {
  const d = description.toLowerCase();
  if (/uber|lyft|taxi|ride|bus|train/.test(d)) return 'Transport';
  if (/netflix|spotify|subscription|prime|hulu|game/.test(d)) return 'Entertainment';
  if (/mcdonald|kfc|burger|restaurant|takeout|food|pizza|coffee|starbucks|grocery|market/.test(d)) return 'Food';
  if (/rent|mortgage|utility|electric|water|gas/.test(d)) return 'Housing';
  if (/gym|health|doctor|pharmacy/.test(d)) return 'Health';
  if (/clothes|shoe|apparel|fashion/.test(d)) return 'Shopping';
  return 'Other';
}

// NOTE on date handling: `date` is validated exclusively by the
// `validateCreateExpense`/`validateUpdateExpense` express-validator chains
// below (`body('date').optional().isISO8601()`), which already run via
// `handleValidationErrors` before these handlers execute. This function used
// to *also* re-parse and re-validate the date with `new Date(date)` +
// `Number.isNaN(...)`, a second, independent validation mechanism for the
// same field that could — in principle — disagree with express-validator's
// ISO8601 check (a real inconsistency the audit flagged, not just
// redundancy). Relying on a single validation source of truth means there is
// exactly one place that decides whether a date string is acceptable.
export async function createExpense(req, res, next) {
  try {
    const { amount, category, description, date, mood } = req.body;
    const amt = Number(amount);
    const expenseDate = date ? new Date(date) : new Date();

    const id = uuidv4();
    const expenseData = {
      id,
      userId: req.user.id,
      amount: amt,
      category: category || autoCategory(description),
      description: description || '',
      date: expenseDate,
      mood: mood || null
    };

    const expense = await ExpenseService.create(expenseData);
    // A new expense can change every cached analytics view for this user
    // (summary/pie/health/anomalies) — invalidate rather than wait out the
    // cache's TTL, so a user who just logged an expense sees it reflected
    // immediately if they check their insights.
    insightsCache.invalidateUser(req.user.id);
    res.status(201).json({ expense });
  } catch (e) { next(e); }
}

// Fetches a page of the user's expenses matching the given filters, along
// with an accurate total count.
//
// FIX: the previous implementation called `ExpenseService.findByUserId` twice
// per request — once with pagination applied to return the page, and once
// again with no LIMIT at all (fetching every matching row into Node memory)
// purely to compute `.length` for the `total` field. For a user with
// thousands of expenses, every single paginated request re-read their entire
// filtered history from MySQL. This now runs one paginated SELECT and one
// SELECT COUNT(*) with the same WHERE clause (see
// ExpenseService._buildFilterClause), which MySQL can satisfy far more
// cheaply than materializing and counting full row data.
export async function getExpenses(req, res, next) {
  try {
    const { month, year, category } = req.query;
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, EXPENSE_SORT_FIELDS, 'date', 'desc');

    const filters = {
      month: month ? parseInt(month, 10) : null,
      year: year ? parseInt(year, 10) : null,
      category
    };

    const [expenses, total] = await Promise.all([
      ExpenseService.findByUserId(req.user.id, { ...filters, limit, skip, sortBy, order }),
      ExpenseService.count(req.user.id, filters)
    ]);

    res.json({ expenses, ...buildPageMeta(total, limit, skip) });
  } catch (e) { next(e); }
}

export async function getExpense(req, res, next) {
  try {
    const { id } = req.params;
    const expense = await ExpenseService.findById(id, req.user.id);
    if (!expense) return res.status(404).json({ error: 'Expense not found' });
    res.json({ expense });
  } catch (e) { next(e); }
}

export async function updateExpense(req, res, next) {
  try {
    const { id } = req.params;
    const { amount, category, description, date, mood } = req.body;

    const updateData = {};
    if (amount !== undefined) updateData.amount = Number(amount);
    if (category !== undefined) updateData.category = category;
    if (description !== undefined) updateData.description = description;
    // See the header comment on createExpense(): date format is validated
    // exclusively by validateUpdateExpense's isISO8601() chain, not re-parsed
    // here.
    if (date !== undefined) {
      updateData.date = new Date(date);
    }
    if (mood !== undefined) updateData.mood = mood;

    const expense = await ExpenseService.update(id, req.user.id, updateData);
    if (!expense) return res.status(404).json({ error: 'Expense not found' });

    insightsCache.invalidateUser(req.user.id);
    res.json({ expense });
  } catch (e) { next(e); }
}

export async function deleteExpense(req, res, next) {
  try {
    const { id } = req.params;
    const deleted = await ExpenseService.delete(id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Expense not found' });

    await AuditLogService.record({
      userId: req.user.id,
      action: AUDIT_ACTIONS.EXPENSE_DELETE,
      targetId: id,
      requestId: req.requestId,
      ipAddress: req.ip
    });

    insightsCache.invalidateUser(req.user.id);
    res.json({ message: 'Expense deleted successfully' });
  } catch (e) { next(e); }
}

export async function getSummary(req, res, next) {
  try {
    const currentMonth = currentMonthKey();
    const [year, month] = currentMonth.split('-').map(Number);

    const summary = await ExpenseService.getSummary(req.user.id, month, year);
    res.json(summary);
  } catch (e) { next(e); }
}

export const validateCreateExpense = [
  body('amount')
    .isFloat({ min: 0.01, max: 999999.99 })
    .withMessage('Amount must be between $0.01 and $999,999.99')
    .toFloat(),
  body('category')
    .optional()
    .isIn(EXPENSE_CATEGORIES)
    .withMessage(`Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`),
  body('description')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('Description must be at most 500 characters'),
  body('date')
    .optional()
    .isISO8601()
    .withMessage('Date must be in ISO 8601 format'),
  body('mood')
    .optional({ nullable: true })
    .isIn(EXPENSE_MOODS)
    .withMessage(`Mood must be one of: ${EXPENSE_MOODS.join(', ')}`),
  handleValidationErrors
];

export const validateUpdateExpense = [
  body('amount')
    .optional()
    .isFloat({ min: 0.01, max: 999999.99 })
    .withMessage('Amount must be between $0.01 and $999,999.99'),
  body('category')
    .optional()
    .isIn(EXPENSE_CATEGORIES)
    .withMessage(`Category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`),
  body('description')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('Description must be at most 500 characters'),
  body('date')
    .optional()
    .isISO8601()
    .withMessage('Date must be in ISO 8601 format'),
  body('mood')
    .optional({ nullable: true })
    .isIn(EXPENSE_MOODS)
    .withMessage(`Mood must be one of: ${EXPENSE_MOODS.join(', ')}`),
  handleValidationErrors
];

export const validateExpenseId = [
  param('id').isUUID().withMessage('Expense id must be a valid UUID'),
  handleValidationErrors
];

export const validateListExpenses = [
  query('month').optional().isInt({ min: 1, max: 12 }).withMessage('month must be between 1 and 12'),
  query('year').optional().isInt({ min: 2000, max: 2100 }).withMessage('year must be a valid 4-digit year'),
  query('category').optional().isIn(EXPENSE_CATEGORIES).withMessage(`category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(EXPENSE_SORT_FIELDS).withMessage(`sortBy must be one of: ${EXPENSE_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];
