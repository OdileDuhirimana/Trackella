import { v4 as uuidv4 } from 'uuid';
import { body, param, query } from 'express-validator';
import { SavingsGoalService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { GOAL_STATUSES } from '../shared/constants.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';
import { AuditLogService, AUDIT_ACTIONS } from '../services/auditLogService.js';

const GOAL_SORT_FIELDS = ['updated_at', 'created_at', 'target_date', 'target_amount', 'current_amount', 'title'];

function normalizeGoal(goal) {
  if (!goal) return goal;
  const targetAmount = parseFloat(goal.target_amount);
  const currentAmount = parseFloat(goal.current_amount);
  const remainingAmount = Math.max(0, targetAmount - currentAmount);
  const progressPercent = targetAmount > 0 ? Math.round((currentAmount / targetAmount) * 10000) / 100 : 0;

  return {
    id: goal.id,
    userId: goal.user_id,
    title: goal.title,
    targetAmount,
    currentAmount,
    remainingAmount,
    progressPercent,
    targetDate: goal.target_date,
    status: goal.status,
    notes: goal.notes,
    createdAt: goal.created_at,
    updatedAt: goal.updated_at
  };
}

export async function createGoal(req, res, next) {
  try {
    const { title, targetAmount, currentAmount = 0, targetDate = null, notes = null } = req.body;
    const normalizedTarget = Number(targetAmount);
    const normalizedCurrent = Number(currentAmount);

    const goal = await SavingsGoalService.create({
      id: uuidv4(),
      userId: req.user.id,
      title,
      targetAmount: normalizedTarget,
      currentAmount: normalizedCurrent,
      status: normalizedCurrent >= normalizedTarget ? 'completed' : 'active',
      targetDate,
      notes
    });

    res.status(201).json({ goal: normalizeGoal(goal) });
  } catch (e) {
    next(e);
  }
}

export async function listGoals(req, res, next) {
  try {
    const { status } = req.query;
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, GOAL_SORT_FIELDS, 'updated_at', 'desc');

    const allGoals = await SavingsGoalService.findByUserId(req.user.id, { status, sortBy, order });
    const page = allGoals.slice(skip, skip + limit);

    res.json({ goals: page.map(normalizeGoal), ...buildPageMeta(allGoals.length, limit, skip) });
  } catch (e) {
    next(e);
  }
}

export async function getGoal(req, res, next) {
  try {
    const { id } = req.params;
    const goal = await SavingsGoalService.findById(id, req.user.id);
    if (!goal) return res.status(404).json({ error: 'Goal not found' });
    res.json({ goal: normalizeGoal(goal) });
  } catch (e) {
    next(e);
  }
}

export async function updateGoal(req, res, next) {
  try {
    const { id } = req.params;
    const { title, targetAmount, targetDate, status, notes } = req.body;

    const updateData = {};
    if (title !== undefined) updateData.title = title;
    if (targetAmount !== undefined) updateData.target_amount = Number(targetAmount);
    if (targetDate !== undefined) updateData.target_date = targetDate;
    if (status !== undefined) updateData.status = status;
    if (notes !== undefined) updateData.notes = notes;

    const goal = await SavingsGoalService.update(id, req.user.id, updateData);
    if (!goal) return res.status(404).json({ error: 'Goal not found' });
    res.json({ goal: normalizeGoal(goal) });
  } catch (e) {
    next(e);
  }
}

export async function contributeToGoal(req, res, next) {
  try {
    const { id } = req.params;
    const { amount } = req.body;

    const goal = await SavingsGoalService.addContribution(id, req.user.id, Number(amount));
    if (!goal) return res.status(404).json({ error: 'Goal not found' });

    res.json({
      goal: normalizeGoal(goal),
      message: goal.status === 'completed'
        ? 'Goal completed. Great work!'
        : 'Contribution recorded successfully'
    });
  } catch (e) {
    next(e);
  }
}

export async function deleteGoal(req, res, next) {
  try {
    const { id } = req.params;
    const deleted = await SavingsGoalService.delete(id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Goal not found' });

    await AuditLogService.record({
      userId: req.user.id,
      action: AUDIT_ACTIONS.GOAL_DELETE,
      targetId: id,
      requestId: req.requestId,
      ipAddress: req.ip
    });

    res.status(204).end();
  } catch (e) {
    next(e);
  }
}

export async function getGoalsSummary(req, res, next) {
  try {
    const summary = await SavingsGoalService.getSummary(req.user.id);
    res.json(summary);
  } catch (e) {
    next(e);
  }
}

export const validateCreateGoal = [
  body('title')
    .isString()
    .isLength({ min: 2, max: 120 })
    .withMessage('Title must be between 2 and 120 characters')
    .trim(),
  body('targetAmount')
    .isFloat({ min: 1, max: 99999999 })
    .withMessage('targetAmount must be between 1 and 99,999,999')
    .toFloat(),
  body('currentAmount')
    .optional()
    .isFloat({ min: 0, max: 99999999 })
    .withMessage('currentAmount must be between 0 and 99,999,999')
    .toFloat(),
  body('targetDate')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .withMessage('targetDate must be a valid date in ISO format'),
  body('notes')
    .optional({ nullable: true })
    .isString()
    .isLength({ max: 1000 })
    .withMessage('notes must be at most 1000 characters')
    .trim(),
  handleValidationErrors
];

export const validateGoalId = [
  param('id')
    .isUUID()
    .withMessage('Goal id must be a valid UUID'),
  handleValidationErrors
];

export const validateListGoals = [
  query('status')
    .optional()
    .isIn(GOAL_STATUSES)
    .withMessage('status must be one of active, completed, paused'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(GOAL_SORT_FIELDS).withMessage(`sortBy must be one of: ${GOAL_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];

export const validateUpdateGoal = [
  body('title')
    .optional()
    .isString()
    .isLength({ min: 2, max: 120 })
    .withMessage('Title must be between 2 and 120 characters')
    .trim(),
  body('targetAmount')
    .optional()
    .isFloat({ min: 1, max: 99999999 })
    .withMessage('targetAmount must be between 1 and 99,999,999')
    .toFloat(),
  body('targetDate')
    .optional({ nullable: true, checkFalsy: true })
    .isISO8601()
    .withMessage('targetDate must be a valid date in ISO format'),
  body('status')
    .optional()
    .isIn(GOAL_STATUSES)
    .withMessage('status must be one of active, completed, paused'),
  body('notes')
    .optional({ nullable: true })
    .isString()
    .isLength({ max: 1000 })
    .withMessage('notes must be at most 1000 characters')
    .trim(),
  handleValidationErrors
];

export const validateContribution = [
  body('amount')
    .isFloat({ min: 0.01, max: 99999999 })
    .withMessage('amount must be between 0.01 and 99,999,999')
    .toFloat(),
  handleValidationErrors
];
