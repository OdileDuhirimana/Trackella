import { v4 as uuidv4 } from 'uuid';
import { body, param, query } from 'express-validator';
import { RecurringExpenseService, ExpenseService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { EXPENSE_CATEGORIES, EXPENSE_MOODS, RECURRING_CADENCES } from '../shared/constants.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';
import { AuditLogService, AUDIT_ACTIONS } from '../services/auditLogService.js';
import { insightsCache } from '../shared/ttlCache.js';

const RECURRING_SORT_FIELDS = ['created_at', 'start_date', 'amount', 'category'];

function toDateOnly(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function toDateOnlyString(value) {
  const date = toDateOnly(value);
  return date ? date.toISOString().slice(0, 10) : null;
}

function addCadence(date, cadence) {
  const next = new Date(date);
  if (cadence === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (cadence === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

function normalizeRecurring(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    amount: Number(row.amount),
    category: row.category,
    description: row.description || '',
    mood: row.mood,
    cadence: row.cadence,
    startDate: row.start_date,
    endDate: row.end_date,
    isActive: !!row.is_active,
    lastGeneratedAt: row.last_generated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function getNextDueDate(row) {
  if (!row.is_active) return null;
  const start = toDateOnly(row.start_date);
  const end = row.end_date ? toDateOnly(row.end_date) : null;
  const today = toDateOnly(new Date());

  let cursor = row.last_generated_at
    ? addCadence(toDateOnly(row.last_generated_at), row.cadence)
    : start;

  if (!cursor) return null;
  if (end && cursor > end) return null;
  if (cursor < today) return cursor.toISOString().slice(0, 10);
  return cursor.toISOString().slice(0, 10);
}

export async function createRecurringExpense(req, res, next) {
  try {
    const {
      amount,
      category,
      description = '',
      mood = null,
      cadence,
      startDate,
      endDate = null
    } = req.body;

    const created = await RecurringExpenseService.create({
      id: uuidv4(),
      userId: req.user.id,
      amount: Number(amount),
      category,
      description,
      mood,
      cadence,
      startDate: toDateOnlyString(startDate),
      endDate: endDate ? toDateOnlyString(endDate) : null
    });

    const recurring = normalizeRecurring(created);
    recurring.nextDueDate = getNextDueDate(created);
    res.status(201).json({ recurring });
  } catch (e) {
    next(e);
  }
}

export async function listRecurringExpenses(req, res, next) {
  try {
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, RECURRING_SORT_FIELDS, 'created_at', 'desc');
    const rows = await RecurringExpenseService.findByUserId(req.user.id, { sortBy, order });
    const page = rows.slice(skip, skip + limit).map((row) => ({
      ...normalizeRecurring(row),
      nextDueDate: getNextDueDate(row)
    }));
    res.json({ recurring: page, ...buildPageMeta(rows.length, limit, skip) });
  } catch (e) {
    next(e);
  }
}

export async function getRecurringExpense(req, res, next) {
  try {
    const row = await RecurringExpenseService.findById(req.params.id, req.user.id);
    if (!row) return res.status(404).json({ error: 'Recurring expense not found' });
    res.json({
      recurring: {
        ...normalizeRecurring(row),
        nextDueDate: getNextDueDate(row)
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function updateRecurringExpense(req, res, next) {
  try {
    const { amount, category, description, mood, cadence, startDate, endDate, isActive } = req.body;
    const updateData = {};

    if (amount !== undefined) updateData.amount = Number(amount);
    if (category !== undefined) updateData.category = category;
    if (description !== undefined) updateData.description = description;
    if (mood !== undefined) updateData.mood = mood;
    if (cadence !== undefined) updateData.cadence = cadence;
    if (startDate !== undefined) updateData.start_date = toDateOnlyString(startDate);
    if (endDate !== undefined) updateData.end_date = endDate ? toDateOnlyString(endDate) : null;
    if (isActive !== undefined) updateData.is_active = !!isActive;

    const updated = await RecurringExpenseService.update(req.params.id, req.user.id, updateData);
    if (!updated) return res.status(404).json({ error: 'Recurring expense not found' });

    res.json({
      recurring: {
        ...normalizeRecurring(updated),
        nextDueDate: getNextDueDate(updated)
      }
    });
  } catch (e) {
    next(e);
  }
}

export async function deleteRecurringExpense(req, res, next) {
  try {
    const deleted = await RecurringExpenseService.delete(req.params.id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Recurring expense not found' });

    await AuditLogService.record({
      userId: req.user.id,
      action: AUDIT_ACTIONS.RECURRING_DELETE,
      targetId: req.params.id,
      requestId: req.requestId,
      ipAddress: req.ip
    });

    res.status(204).end();
  } catch (e) {
    next(e);
  }
}

export async function processDueRecurringExpenses(req, res, next) {
  try {
    const activeRecurring = await RecurringExpenseService.findByUserId(req.user.id, { activeOnly: true });
    const today = toDateOnly(new Date());
    const maxEventsPerRule = 120;

    const generated = [];
    let totalCreated = 0;

    for (const rule of activeRecurring) {
      const start = toDateOnly(rule.start_date);
      const end = rule.end_date ? toDateOnly(rule.end_date) : null;
      let cursor = rule.last_generated_at
        ? addCadence(toDateOnly(rule.last_generated_at), rule.cadence)
        : start;

      let createdForRule = 0;
      let lastGeneratedDate = null;
      const createdDates = [];

      while (
        cursor &&
        cursor <= today &&
        (!end || cursor <= end) &&
        createdForRule < maxEventsPerRule
      ) {
        await ExpenseService.create({
          id: uuidv4(),
          userId: req.user.id,
          amount: Number(rule.amount),
          category: rule.category,
          description: rule.description || '',
          date: new Date(cursor),
          mood: rule.mood
        });

        const dateStr = cursor.toISOString().slice(0, 10);
        createdDates.push(dateStr);
        lastGeneratedDate = dateStr;
        createdForRule += 1;
        totalCreated += 1;

        cursor = addCadence(cursor, rule.cadence);
      }

      if (lastGeneratedDate) {
        await RecurringExpenseService.update(rule.id, req.user.id, {
          last_generated_at: lastGeneratedDate
        });
      }

      if (createdForRule > 0) {
        generated.push({
          recurringId: rule.id,
          count: createdForRule,
          dates: createdDates
        });
      }
    }

    if (totalCreated > 0) {
      insightsCache.invalidateUser(req.user.id);
    }

    res.json({
      processedRules: activeRecurring.length,
      totalCreated,
      generated
    });
  } catch (e) {
    next(e);
  }
}

export const validateCreateRecurring = [
  body('amount')
    .isFloat({ min: 0.01, max: 999999.99 })
    .withMessage('amount must be between 0.01 and 999999.99')
    .toFloat(),
  body('category')
    .isIn(EXPENSE_CATEGORIES)
    .withMessage('Invalid category'),
  body('cadence')
    .isIn(RECURRING_CADENCES)
    .withMessage('cadence must be daily, weekly, or monthly'),
  body('startDate')
    .isISO8601()
    .withMessage('startDate must be a valid ISO date'),
  body('endDate')
    .optional({ nullable: true })
    .isISO8601()
    .withMessage('endDate must be a valid ISO date'),
  body('description')
    .optional()
    .isString()
    .isLength({ max: 1000 })
    .withMessage('description max length is 1000'),
  body('mood')
    .optional({ nullable: true })
    .isIn(EXPENSE_MOODS)
    .withMessage('Invalid mood'),
  handleValidationErrors
];

export const validateRecurringId = [
  param('id').isUUID().withMessage('id must be a valid UUID'),
  handleValidationErrors
];

export const validateListRecurring = [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(RECURRING_SORT_FIELDS).withMessage(`sortBy must be one of: ${RECURRING_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];

export const validateUpdateRecurring = [
  body('amount')
    .optional()
    .isFloat({ min: 0.01, max: 999999.99 })
    .withMessage('amount must be between 0.01 and 999999.99')
    .toFloat(),
  body('category')
    .optional()
    .isIn(EXPENSE_CATEGORIES)
    .withMessage('Invalid category'),
  body('cadence')
    .optional()
    .isIn(RECURRING_CADENCES)
    .withMessage('cadence must be daily, weekly, or monthly'),
  body('startDate')
    .optional()
    .isISO8601()
    .withMessage('startDate must be a valid ISO date'),
  body('endDate')
    .optional({ nullable: true })
    .isISO8601()
    .withMessage('endDate must be a valid ISO date'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be boolean')
    .toBoolean(),
  body('description')
    .optional()
    .isString()
    .isLength({ max: 1000 })
    .withMessage('description max length is 1000'),
  body('mood')
    .optional({ nullable: true })
    .isIn(EXPENSE_MOODS)
    .withMessage('Invalid mood'),
  handleValidationErrors
];
