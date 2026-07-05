import { query } from 'express-validator';
import {
  UserService,
  ExpenseService,
  BudgetService,
  SavingsGoalService,
  AchievementService,
  NotificationService,
  RecurringExpenseService
} from '../services/databaseService.js';
import { handleValidationErrors } from '../middleware/security.js';
import { AuditLogService, AUDIT_ACTIONS } from '../services/auditLogService.js';

function escapeCsv(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function toCsvSection(title, rows) {
  if (!rows.length) return `${title}\nNo data\n`;
  const headers = Object.keys(rows[0]);
  const lines = [
    title,
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => headers.map((key) => escapeCsv(row[key])).join(','))
  ];
  return `${lines.join('\n')}\n`;
}

function normalizeNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

export async function exportUserData(req, res, next) {
  try {
    const format = (req.query.format || 'json').toLowerCase();
    const userId = req.user.id;
    const [user, expenses, budgets, goals, achievements, notifications, recurring] = await Promise.all([
      UserService.findById(userId),
      ExpenseService.findByUserId(userId),
      BudgetService.findByUserId(userId),
      SavingsGoalService.findByUserId(userId),
      AchievementService.findByUserId(userId),
      NotificationService.findByUserId(userId),
      RecurringExpenseService.findByUserId(userId)
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      user: user ? {
        id: user.id,
        email: user.email,
        username: user.username,
        xp: user.xp,
        level: user.level,
        createdAt: user.created_at
      } : null,
      stats: {
        expensesCount: expenses.length,
        budgetsCount: budgets.length,
        goalsCount: goals.length,
        achievementsCount: achievements.length,
        notificationsCount: notifications.length,
        recurringRulesCount: recurring.length,
        totalExpenseAmount: expenses.reduce((sum, expense) => sum + normalizeNumber(expense.amount), 0)
      },
      expenses,
      budgets,
      goals,
      achievements,
      notifications,
      recurring
    };

    await AuditLogService.record({
      userId,
      action: AUDIT_ACTIONS.DATA_EXPORT,
      metadata: { format },
      requestId: req.requestId,
      ipAddress: req.ip
    });

    if (format === 'json') {
      return res.json(payload);
    }

    const csvParts = [
      toCsvSection('User', payload.user ? [payload.user] : []),
      toCsvSection('Stats', [payload.stats]),
      toCsvSection('Expenses', expenses),
      toCsvSection('Budgets', budgets),
      toCsvSection('SavingsGoals', goals),
      toCsvSection('Achievements', achievements),
      toCsvSection('Notifications', notifications),
      toCsvSection('RecurringExpenses', recurring)
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="trackella-export-${Date.now()}.csv"`);
    return res.send(csvParts.join('\n'));
  } catch (e) {
    return next(e);
  }
}

export const validateExportQuery = [
  query('format')
    .optional()
    .isIn(['json', 'csv'])
    .withMessage('format must be json or csv'),
  handleValidationErrors
];
