import { v4 as uuidv4 } from 'uuid';
import { ExpenseService, AchievementService, BudgetService } from '../services/databaseService.js';
import { currentMonthKey, filterByDateRange, getMonthBounds } from '../shared/dateUtils.js';
import { calculateBudgetStatusList } from '../shared/budgetStatus.js';

function computeStats(expenses) {
  const total = expenses.reduce((s, e) => s + parseFloat(e.amount), 0);
  const count = expenses.length;
  const uniqueDays = new Set(expenses.map(e => new Date(e.date).toISOString().slice(0, 10))).size;
  const xp = count * 10 + Math.max(0, 50 - Math.floor(total / 100));
  const level = Math.max(1, Math.floor(xp / 100));
  const achievements = [];
  if (total < 500 && count > 0) achievements.push('The Budget Ninja');
  if (expenses.length > 0 && !expenses.find(e => (e.mood || '').toLowerCase() === 'bored')) achievements.push('Emotional Spender Reformed');
  if (uniqueDays >= 10) achievements.push('Consistency Streak');
  return { xp, level, achievements, total, count, uniqueDays };
}

// N+1/full-scan FIX: this previously called `ExpenseService.findByUserId(req.user.id)`
// with no date bound — fetching a user's *entire* expense history into
// memory on every single stats request, then filtering down to the current
// month in JavaScript. That is the exact anti-pattern `insightsController.js`
// and `ExpenseService.findByUserIdInRange` were introduced to fix elsewhere
// in this codebase (see that file's header comment); this was the one
// sibling call site the original remediation pass missed. It now pushes the
// month boundary into the SQL query via the same bounded-range helper, so
// only the current month's rows are ever transferred from MySQL.
export async function getStats(req, res, next) {
  try {
    const monthBounds = getMonthBounds(currentMonthKey());
    const monthExpenses = await ExpenseService.findByUserIdInRange(req.user.id, monthBounds.start, monthBounds.end);
    res.json(computeStats(monthExpenses));
  } catch (e) { next(e); }
}

export async function getAchievements(req, res, next) {
  try {
    const achievements = await AchievementService.findByUserId(req.user.id);
    res.json({ achievements });
  } catch (e) { next(e); }
}

// Evaluates a fixed set of achievement rules against the user's current
// month and awards any newly-earned badges.
//
// N+1 FIX: the previous implementation called
// `AchievementService.findByUserIdAndBadge(userId, <badge>)` once per
// candidate badge (4 separate queries) to check "has this been earned
// already," then issued one `AchievementService.create()` INSERT per new
// badge sequentially, then re-fetched the *entire* achievement list a final
// time just to report a count. All of that is replaced by: one fetch of the
// user's existing achievements up front, an in-memory Set membership check
// per candidate (no DB round-trip), one batch INSERT for everything newly
// earned, and the final count computed from data already in memory instead
// of a second full re-fetch.
export async function checkAndAwardAchievements(req, res, next) {
  try {
    const userId = req.user.id;
    const currentMonth = currentMonthKey();
    const monthBounds = getMonthBounds(currentMonth);

    const [userExpenses, existingAchievements, userBudgets] = await Promise.all([
      ExpenseService.findByUserId(userId),
      AchievementService.findByUserId(userId),
      BudgetService.findByUserId(userId, currentMonth)
    ]);

    const earnedBadges = new Set(existingAchievements.map((achievement) => achievement.badge));
    const monthExpenses = filterByDateRange(userExpenses, monthBounds.start, monthBounds.end);

    const totalExpenses = userExpenses.length;
    const monthTotal = monthExpenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);
    const uniqueDays = new Set(monthExpenses.map(e => new Date(e.date).toISOString().slice(0, 10))).size;

    const candidates = [];

    if (totalExpenses === 1 && !earnedBadges.has('First Step')) {
      candidates.push({ badge: 'First Step', description: 'Added your first expense' });
    }

    if (uniqueDays >= 7 && !earnedBadges.has('Consistency Streak')) {
      candidates.push({ badge: 'Consistency Streak', description: 'Tracked expenses for 7 consecutive days' });
    }

    const budgetStatusList = calculateBudgetStatusList(userBudgets, monthExpenses);
    const allUnderBudget = budgetStatusList.length > 0 && budgetStatusList.every((entry) => entry.percentage < 100);
    if (allUnderBudget && !earnedBadges.has('Budget Master')) {
      candidates.push({ badge: 'Budget Master', description: 'Stayed under all budgets this month' });
    }

    if (monthTotal < 500 && monthExpenses.length > 0 && !earnedBadges.has('Saver')) {
      candidates.push({ badge: 'Saver', description: 'Spent less than $500 this month' });
    }

    const newAchievements = candidates.map((candidate) => ({
      id: uuidv4(),
      userId,
      badge: candidate.badge,
      description: candidate.description
    }));

    await AchievementService.createMany(newAchievements);

    res.json({ newAchievements, total: existingAchievements.length + newAchievements.length });
  } catch (e) { next(e); }
}
