import { v4 as uuidv4 } from 'uuid';
import { NotificationService, BudgetService, ExpenseService } from '../services/databaseService.js';

function monthKey(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function getNotifications(req, res, next) {
  try {
    const notifications = await NotificationService.findByUserId(req.user.id);
    res.json({ notifications });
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

export async function checkBudgetAlerts(req, res, next) {
  try {
    const now = new Date();
    const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
    
    const userBudgets = await BudgetService.findByUserId(req.user.id, currentMonth);
    const userExpenses = await ExpenseService.findByUserId(req.user.id);
    const monthExpenses = userExpenses.filter(e => monthKey(e.date) === currentMonth);
    
    const alerts = [];
    
    for (const budget of userBudgets) {
      const categoryExpenses = monthExpenses.filter(e => e.category === budget.category);
      const spent = categoryExpenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);
      const percentage = (spent / budget.limit_amount) * 100;
      
      // Check if we need to create an alert
      const existingNotifications = await NotificationService.findByUserId(req.user.id);
      const existingAlert = existingNotifications.find(n => 
        n.type === 'budget_alert' && 
        n.data.budgetId === budget.id &&
        n.data.percentage === Math.floor(percentage / 10) * 10 // Group by 10% intervals
      );
      
      if (percentage >= 80 && percentage < 100 && !existingAlert) {
        await createNotification(
          req.user.id,
          'budget_alert',
          'Budget Warning',
          `You've spent ${Math.round(percentage)}% of your ${budget.category} budget ($${spent.toFixed(2)} of $${budget.limit_amount})`,
          { budgetId: budget.id, percentage: Math.floor(percentage / 10) * 10, category: budget.category }
        );
        alerts.push({ budget: budget.category, percentage: Math.round(percentage), alert: 'warning' });
      } else if (percentage >= 100 && !existingAlert) {
        await createNotification(
          req.user.id,
          'budget_alert',
          'Budget Exceeded',
          `You've exceeded your ${budget.category} budget by $${(spent - budget.limit_amount).toFixed(2)}`,
          { budgetId: budget.id, percentage: 100, category: budget.category }
        );
        alerts.push({ budget: budget.category, percentage: Math.round(percentage), alert: 'exceeded' });
      }
    }
    
    res.json({ alerts, month: currentMonth });
  } catch (e) { next(e); }
}
