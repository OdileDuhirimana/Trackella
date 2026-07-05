import { v4 as uuidv4 } from 'uuid';
import { param, query } from 'express-validator';
import { NotificationService, BudgetService, ExpenseService } from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { currentMonthKey, filterByDateRange, getMonthBounds } from '../shared/dateUtils.js';
import { calculateBudgetStatus, sumExpensesByCategory } from '../shared/budgetStatus.js';
import { parsePagination, parseSort, buildPageMeta } from '../shared/pagination.js';

const NOTIFICATION_SORT_FIELDS = ['created_at', 'read_status', 'type'];

export async function getNotifications(req, res, next) {
  try {
    const { limit, skip } = parsePagination(req.query);
    const { sortBy, order } = parseSort(req.query, NOTIFICATION_SORT_FIELDS, 'created_at', 'desc');
    const notifications = await NotificationService.findByUserId(req.user.id, { sortBy, order });

    const page = notifications.slice(skip, skip + limit);
    res.json({ notifications: page, ...buildPageMeta(notifications.length, limit, skip) });
  } catch (e) { next(e); }
}

export async function markNotificationRead(req, res, next) {
  try {
    const { id } = req.params;
    const updated = await NotificationService.markAsRead(id, req.user.id);
    if (!updated) return res.status(404).json({ error: 'Notification not found' });

    res.json({ message: 'Notification marked as read' });
  } catch (e) { next(e); }
}

export async function createNotification(userId, type, title, message, data = {}) {
  try {
    const notification = await NotificationService.create({
      id: uuidv4(),
      userId,
      type,
      title,
      message,
      data
    });
    return notification;
  } catch (e) {
    console.error('Failed to create notification:', e);
    return null;
  }
}

// Checks each of the user's current-month budgets for warning/exceeded
// thresholds and creates a notification for any newly-crossed threshold.
//
// N+1 FIX: the previous implementation called
// `NotificationService.findByUserId(req.user.id)` once per budget inside the
// loop, purely to check "does an alert at this percentage band already
// exist." For a user with N budgets that was N redundant full-table reads of
// their own notification history on every single alert check. Since the
// notification list does not change *during* this loop (new notifications
// are only inserted, and we only need to see state as of loop start to avoid
// duplicate alerts within this single run), the fetch is hoisted above the
// loop and reused for every budget — one query instead of N.
export async function checkBudgetAlerts(req, res, next) {
  try {
    const currentMonth = currentMonthKey();
    const monthBounds = getMonthBounds(currentMonth);

    const [userBudgets, userExpenses, existingNotifications] = await Promise.all([
      BudgetService.findByUserId(req.user.id, currentMonth),
      ExpenseService.findByUserId(req.user.id),
      NotificationService.findByUserId(req.user.id)
    ]);

    const monthExpenses = filterByDateRange(userExpenses, monthBounds.start, monthBounds.end);
    const alerts = [];

    for (const budget of userBudgets) {
      const spent = sumExpensesByCategory(monthExpenses, budget.category);
      const status = calculateBudgetStatus(budget.limit_amount, spent);
      const bandFloor = Math.floor(status.percentage / 10) * 10;

      const existingAlert = existingNotifications.find((notification) =>
        notification.type === 'budget_alert' &&
        notification.data?.budgetId === budget.id &&
        notification.data?.percentage === bandFloor
      );

      if (existingAlert) continue;

      if (status.level === 'warning') {
        await createNotification(
          req.user.id,
          'budget_alert',
          'Budget Warning',
          `You've spent ${Math.round(status.percentage)}% of your ${budget.category} budget ($${status.spent.toFixed(2)} of $${budget.limit_amount})`,
          { budgetId: budget.id, percentage: bandFloor, category: budget.category }
        );
        alerts.push({ budget: budget.category, percentage: Math.round(status.percentage), alert: 'warning' });
      } else if (status.level === 'exceeded') {
        await createNotification(
          req.user.id,
          'budget_alert',
          'Budget Exceeded',
          `You've exceeded your ${budget.category} budget by $${(status.spent - budget.limit_amount).toFixed(2)}`,
          { budgetId: budget.id, percentage: 100, category: budget.category }
        );
        alerts.push({ budget: budget.category, percentage: Math.round(status.percentage), alert: 'exceeded' });
      }
    }

    res.json({ alerts, month: currentMonth });
  } catch (e) { next(e); }
}

export const validateNotificationId = [
  param('id').isUUID().withMessage('Notification id must be a valid UUID'),
  handleValidationErrors
];

export const validateListNotifications = [
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('skip').optional().isInt({ min: 0 }).withMessage('skip must be a non-negative integer'),
  query('sortBy').optional().isIn(NOTIFICATION_SORT_FIELDS).withMessage(`sortBy must be one of: ${NOTIFICATION_SORT_FIELDS.join(', ')}`),
  query('order').optional().isIn(['asc', 'desc']).withMessage('order must be asc or desc'),
  handleValidationErrors
];
