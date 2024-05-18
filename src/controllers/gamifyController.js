import { ExpenseService, AchievementService, BudgetService } from '../services/databaseService.js';

function monthKey(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function computeStats(expenses) {
  const total = expenses.reduce((s,e)=>s+parseFloat(e.amount),0);
  const count = expenses.length;
  const uniqueDays = new Set(expenses.map(e=>new Date(e.date).toISOString().slice(0,10))).size;
  const xp = count * 10 + Math.max(0, 50 - Math.floor(total / 100));
  const level = Math.max(1, Math.floor(xp / 100));
  const achievements = [];
  if (total < 500 && count > 0) achievements.push('The Budget Ninja');
  if (expenses.length > 0 && !expenses.find(e=> (e.mood||'').toLowerCase()==='bored')) achievements.push('Emotional Spender Reformed');
  if (uniqueDays >= 10) achievements.push('Consistency Streak');
  return { xp, level, achievements, total, count, uniqueDays };
}

export async function getStats(req, res, next) {
  try {
    const now = new Date();
    const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
    const userExpenses = await ExpenseService.findByUserId(req.user.id);
    const monthExpenses = userExpenses.filter(e => monthKey(e.date) === ym);
    res.json(computeStats(monthExpenses));
  } catch (e) { next(e); }
}

export async function getAchievements(req, res, next) {
  try {
    const achievements = await AchievementService.findByUserId(req.user.id);
    res.json({ achievements });
  } catch (e) { next(e); }
}

export async function checkAndAwardAchievements(req, res, next) {
  try {
    const userId = req.user.id;
    const now = new Date();
    const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
    
    const userExpenses = await ExpenseService.findByUserId(userId);
    const monthExpenses = userExpenses.filter(e => monthKey(e.date) === currentMonth);
    
    const newAchievements = [];
    
    // Check for various achievements
    const totalExpenses = userExpenses.length;
    const monthTotal = monthExpenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);
    const uniqueDays = new Set(monthExpenses.map(e => new Date(e.date).toISOString().slice(0,10))).size;
    
    // First Expense Achievement
    if (totalExpenses === 1 && !(await AchievementService.findByUserIdAndBadge(userId, 'First Step'))) {
      newAchievements.push({
        id: `achievement_${Date.now()}`,
        userId,
        badge: 'First Step',
        description: 'Added your first expense'
      });
    }
    
    // Consistency Streak (7 days in a row)
    if (uniqueDays >= 7 && !(await AchievementService.findByUserIdAndBadge(userId, 'Consistency Streak'))) {
      newAchievements.push({
        id: `achievement_${Date.now()}`,
        userId,
        badge: 'Consistency Streak',
        description: 'Tracked expenses for 7 consecutive days'
      });
    }
    
    // Budget Master (stayed under budget)
    const userBudgets = await BudgetService.findByUserId(userId, currentMonth);
    const budgetStatus = userBudgets.map(budget => {
      const categoryExpenses = monthExpenses.filter(e => e.category === budget.category);
      const spent = categoryExpenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);
      return { budget, spent, percentage: (spent / budget.limit_amount) * 100 };
    });
    
    const allUnderBudget = budgetStatus.length > 0 && budgetStatus.every(bs => bs.percentage < 100);
    if (allUnderBudget && !(await AchievementService.findByUserIdAndBadge(userId, 'Budget Master'))) {
      newAchievements.push({
        id: `achievement_${Date.now()}`,
        userId,
        badge: 'Budget Master',
        description: 'Stayed under all budgets this month'
      });
    }
    
    // Saver (low spending month)
    if (monthTotal < 500 && monthExpenses.length > 0 && !(await AchievementService.findByUserIdAndBadge(userId, 'Saver'))) {
      newAchievements.push({
        id: `achievement_${Date.now()}`,
        userId,
        badge: 'Saver',
        description: 'Spent less than $500 this month'
      });
    }
    
    // Add new achievements to database
    for (const achievement of newAchievements) {
      await AchievementService.create(achievement);
    }
    
    const allAchievements = await AchievementService.findByUserId(userId);
    res.json({ newAchievements, total: allAchievements.length });
  } catch (e) { next(e); }
}
