import { User } from '../models/User.js';
import { Expense } from '../models/Expense.js';
import { Budget } from '../models/Budget.js';
import { Achievement } from '../models/Achievement.js';
import {
  UserService,
  ExpenseService,
  BudgetService,
  AchievementService,
  NotificationService
} from './databaseService.js';
import { calculateBudgetStatus } from '../shared/budgetStatus.js';
import { currentMonthKey } from '../shared/dateUtils.js';

// FinancialAssistantService (formerly "AIChatService").
//
// HONESTY NOTE (see docs/ARCHITECTURE.md "Tradeoffs" for the full writeup):
// This service was previously named and documented as "AI-powered" /
// "AI Chat" throughout the codebase (Swagger docs, README, route comments).
// It is not — `generateContextualResponse()` below is deterministic keyword
// matching (`if (query.includes('budget'))`) against hardcoded response
// templates. There is no LLM API call, no prompt, no model inference
// anywhere in this file or its dependency tree. Renaming it and correcting
// every reference to "rule-based" / "template-based" is a deliberate
// portfolio-honesty fix: a technical interviewer who reads this file will
// find exactly what the documentation now says they'll find. See
// docs/ARCHITECTURE.md Future Improvements for what a genuine LLM-backed
// version of this feature would need (a model provider, cost/latency
// tradeoffs, prompt-injection mitigation for the fact that this assembles
// user financial data into a natural-language answer) — that is out of scope
// for this pass and is called out explicitly rather than silently omitted.
export class FinancialAssistantService {
  // Get comprehensive user data for the assistant to reason over
  static async getUserContext(userId) {
    try {
      // Get user profile
      const userData = await UserService.findById(userId);
      const user = new User(userData);

      // Get all expenses with analysis
      const allExpenses = await ExpenseService.findByUserId(userId);
      const expenses = allExpenses.map(expense => new Expense(expense));

      // Get current month expenses
      const currentMonth = currentMonthKey();
      const currentMonthExpenses = expenses.filter(e => e.date.toISOString().startsWith(currentMonth));

      // Get budgets
      const budgetData = await BudgetService.findByUserId(userId);
      const budgets = budgetData.map(budget => new Budget(budget));
      const currentBudgets = budgets.filter(b => b.month === currentMonth);

      // Get achievements
      const achievementData = await AchievementService.findByUserId(userId);
      const achievements = achievementData.map(achievement => new Achievement(achievement));

      // Get notifications
      const notifications = await NotificationService.findByUserId(userId);

      // Calculate spending analytics
      const spendingAnalytics = this.calculateSpendingAnalytics(expenses, currentMonthExpenses);
      const budgetAnalytics = this.calculateBudgetAnalytics(currentBudgets, currentMonthExpenses);
      const behavioralInsights = this.calculateBehavioralInsights(expenses);

      return {
        user: user.toAIJSON(),
        expenses: {
          all: expenses.map(e => e.toAIJSON()),
          currentMonth: currentMonthExpenses.map(e => e.toAIJSON()),
          total: expenses.length,
          currentMonthTotal: currentMonthExpenses.length
        },
        budgets: {
          all: budgets.map(b => b.toAIJSON()),
          current: currentBudgets.map(b => b.toAIJSON()),
          status: budgetAnalytics
        },
        achievements: achievements.map(a => a.toAIJSON()),
        notifications: notifications.filter(n => !n.read_status).length,
        analytics: {
          spending: spendingAnalytics,
          behavioral: behavioralInsights
        },
        context: {
          currentMonth,
          totalSpent: currentMonthExpenses.reduce((sum, e) => sum + e.amount, 0),
          expenseCount: currentMonthExpenses.length,
          averageExpense: currentMonthExpenses.length > 0 ?
            currentMonthExpenses.reduce((sum, e) => sum + e.amount, 0) / currentMonthExpenses.length : 0,
          topCategory: this.getTopCategory(currentMonthExpenses),
          spendingTrend: this.calculateSpendingTrend(expenses),
          budgetStatus: budgetAnalytics.overallStatus
        }
      };
    } catch (error) {
      console.error('Error getting user context:', error);
      throw error;
    }
  }

  // Calculate comprehensive spending analytics
  static calculateSpendingAnalytics(allExpenses, currentMonthExpenses) {
    const currentTotal = currentMonthExpenses.reduce((sum, e) => sum + e.amount, 0);
    const allTimeTotal = allExpenses.reduce((sum, e) => sum + e.amount, 0);

    // Category breakdown
    const categoryBreakdown = {};
    currentMonthExpenses.forEach(expense => {
      categoryBreakdown[expense.category] = (categoryBreakdown[expense.category] || 0) + expense.amount;
    });

    // Daily spending pattern
    const dailySpending = {};
    currentMonthExpenses.forEach(expense => {
      const day = expense.date.toLocaleDateString('en-US', { weekday: 'long' });
      dailySpending[day] = (dailySpending[day] || 0) + expense.amount;
    });

    // Mood correlation
    const moodSpending = {};
    currentMonthExpenses.filter(e => e.mood).forEach(expense => {
      moodSpending[expense.mood] = (moodSpending[expense.mood] || 0) + expense.amount;
    });

    // Weekend vs weekday spending
    const weekendSpending = currentMonthExpenses
      .filter(e => e.isWeekend())
      .reduce((sum, e) => sum + e.amount, 0);
    const weekdaySpending = currentTotal - weekendSpending;

    return {
      currentMonthTotal: currentTotal,
      allTimeTotal: allTimeTotal,
      categoryBreakdown,
      dailySpending,
      moodSpending,
      weekendSpending,
      weekdaySpending,
      averagePerDay: currentMonthExpenses.length > 0 ? currentTotal / new Date().getDate() : 0
    };
  }

  // Calculate budget analytics. Delegates the actual spend/status math to
  // shared/budgetStatus.js — the single canonical implementation — rather
  // than Budget.calculateStatus(), which was a second, divergent
  // implementation of the same percentage-band logic (see
  // shared/budgetStatus.js header comment for the full history).
  static calculateBudgetAnalytics(budgets, expenses) {
    const budgetStatus = budgets.map(budget => {
      const categoryExpenses = expenses.filter(e => e.category === budget.category);
      const spent = categoryExpenses.reduce((sum, e) => sum + e.amount, 0);
      const status = calculateBudgetStatus(budget.limitAmount, spent);
      return {
        ...budget.toAIJSON(),
        ...status
      };
    });

    const totalBudget = budgets.reduce((sum, b) => sum + b.limitAmount, 0);
    const totalSpent = expenses.reduce((sum, e) => sum + e.amount, 0);
    const overallPercentage = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;

    return {
      budgets: budgetStatus,
      totalBudget,
      totalSpent,
      overallPercentage: Math.round(overallPercentage * 100) / 100,
      overallStatus: overallPercentage >= 100 ? 'exceeded' :
                   overallPercentage >= 80 ? 'warning' : 'safe'
    };
  }

  // Calculate behavioral insights
  static calculateBehavioralInsights(expenses) {
    if (expenses.length === 0) {
      return {
        timePatterns: {},
        weekendTotal: 0,
        weekdayTotal: 0,
        weekendPercentage: 0,
        moodAnalysis: {},
        totalExpenses: 0,
        averageExpense: 0
      };
    }

    // Spending patterns by time
    const timePatterns = {};
    expenses.forEach(expense => {
      const pattern = expense.getSpendingPattern();
      timePatterns[pattern] = (timePatterns[pattern] || 0) + expense.amount;
    });

    // Weekend vs weekday analysis
    const weekendExpenses = expenses.filter(e => e.isWeekend());
    const weekdayExpenses = expenses.filter(e => !e.isWeekend());

    const weekendTotal = weekendExpenses.reduce((sum, e) => sum + e.amount, 0);
    const weekdayTotal = weekdayExpenses.reduce((sum, e) => sum + e.amount, 0);

    // Mood spending correlation
    const moodExpenses = expenses.filter(e => e.mood);
    const moodAnalysis = {};
    moodExpenses.forEach(expense => {
      if (!moodAnalysis[expense.mood]) {
        moodAnalysis[expense.mood] = { total: 0, count: 0 };
      }
      moodAnalysis[expense.mood].total += expense.amount;
      moodAnalysis[expense.mood].count += 1;
    });

    // Calculate averages
    Object.keys(moodAnalysis).forEach(mood => {
      moodAnalysis[mood].average = moodAnalysis[mood].total / moodAnalysis[mood].count;
    });

    return {
      timePatterns,
      weekendTotal,
      weekdayTotal,
      weekendPercentage: weekendTotal / (weekendTotal + weekdayTotal) * 100,
      moodAnalysis,
      totalExpenses: expenses.length,
      averageExpense: expenses.reduce((sum, e) => sum + e.amount, 0) / expenses.length
    };
  }

  // Get top spending category
  static getTopCategory(expenses) {
    const categoryTotals = {};
    expenses.forEach(expense => {
      categoryTotals[expense.category] = (categoryTotals[expense.category] || 0) + expense.amount;
    });

    const sortedCategories = Object.entries(categoryTotals)
      .sort(([,a], [,b]) => b - a);

    return sortedCategories.length > 0 ? {
      category: sortedCategories[0][0],
      amount: sortedCategories[0][1]
    } : null;
  }

  // Calculate spending trend
  static calculateSpendingTrend(expenses) {
    if (expenses.length < 2) return 'insufficient_data';

    // Group by month
    const monthlySpending = {};
    expenses.forEach(expense => {
      const month = expense.date.toISOString().substring(0, 7);
      monthlySpending[month] = (monthlySpending[month] || 0) + expense.amount;
    });

    const months = Object.keys(monthlySpending).sort();
    if (months.length < 2) return 'insufficient_data';

    const recent = monthlySpending[months[months.length - 1]];
    const previous = monthlySpending[months[months.length - 2]];

    const change = ((recent - previous) / previous) * 100;

    if (change > 20) return 'increasing';
    if (change < -20) return 'decreasing';
    return 'stable';
  }

  // Generate a response based on the user's financial context.
  // NOT an LLM call — see class-level comment.
  static async generateResponse(userId, userQuery) {
    try {
      const userContext = await this.getUserContext(userId);
      return this.generateContextualResponse(userQuery, userContext);
    } catch (error) {
      console.error('Error generating assistant response:', error);
      return {
        error: 'Unable to process your request at this time. Please try again later.'
      };
    }
  }

  // Generates a response via deterministic keyword matching against the
  // user's financial context, then fills a hardcoded template with real
  // numbers from that context. This is intentionally simple rule-based logic,
  // not a machine-learned or generative model — see class-level comment.
  static generateContextualResponse(query, context) {
    const lowerQuery = query.toLowerCase();

    // Budget-related queries
    if (lowerQuery.includes('budget') || lowerQuery.includes('limit')) {
      const exceededBudgets = context.budgets.status.budgets.filter(b => b.isExceeded);
      const warningBudgets = context.budgets.status.budgets.filter(b => b.isWarning);

      if (exceededBudgets.length > 0) {
        return {
          message: `You've exceeded ${exceededBudgets.length} budget(s): ${exceededBudgets.map(b => `${b.category} ($${b.spent.toFixed(2)} of $${b.limit})`).join(', ')}. Consider reviewing your spending in these categories.`,
          type: 'warning',
          suggestions: [
            'Review your recent expenses in these categories',
            'Consider adjusting your budget limits for next month',
            'Look for ways to reduce spending in these areas'
          ]
        };
      } else if (warningBudgets.length > 0) {
        return {
          message: `You're approaching the limit on ${warningBudgets.length} budget(s): ${warningBudgets.map(b => `${b.category} (${b.percentage.toFixed(1)}% used)`).join(', ')}. Keep an eye on your spending.`,
          type: 'caution',
          suggestions: [
            'Monitor your spending in these categories',
            'Consider reducing non-essential expenses',
            'You still have room in your budget, but be mindful'
          ]
        };
      } else {
        return {
          message: `Great job! You're staying within all your budgets. You've spent $${context.context.totalSpent.toFixed(2)} this month with an overall budget status of ${context.context.budgetStatus}.`,
          type: 'success',
          suggestions: [
            'Keep up the good work with your budgeting',
            'Consider setting additional savings goals',
            'Your financial discipline is paying off'
          ]
        };
      }
    }

    // Spending analysis queries
    if (lowerQuery.includes('spend') || lowerQuery.includes('expense') || lowerQuery.includes('money')) {
      const topCategory = context.context.topCategory;
      const weekendPercentage = context.context.totalSpent > 0
        ? (context.analytics.spending.weekendSpending / context.context.totalSpent * 100)
        : 0;

      return {
        message: `This month you've spent $${context.context.totalSpent.toFixed(2)} across ${context.context.expenseCount} expenses. Your top category is ${topCategory?.category || 'None'} ($${topCategory?.amount.toFixed(2) || 0}). You spend ${weekendPercentage.toFixed(1)}% of your money on weekends.`,
        type: 'info',
        suggestions: [
          weekendPercentage > 50 ? 'Consider planning more budget-friendly weekend activities' : 'Your weekend spending looks balanced',
          topCategory ? `Focus on reducing ${topCategory.category} expenses if needed` : 'Your spending is well-distributed',
          'Track your daily expenses to maintain awareness'
        ]
      };
    }

    // Achievement queries
    if (lowerQuery.includes('achievement') || lowerQuery.includes('badge') || lowerQuery.includes('level')) {
      return {
        message: `You're at level ${context.user.level} with ${context.user.xp} XP and have earned ${context.achievements.length} achievements. Recent badges: ${context.achievements.slice(0, 3).map(a => a.badge).join(', ') || 'None'}.`,
        type: 'info',
        suggestions: [
          'Keep tracking expenses to earn more XP',
          'Try to stay within your budgets to earn the Budget Master badge',
          'Consistent daily tracking can earn you the Consistency Streak badge'
        ]
      };
    }

    // Mood correlation queries
    if (lowerQuery.includes('mood') || lowerQuery.includes('emotion') || lowerQuery.includes('feeling')) {
      const moodAnalysis = context.analytics.behavioral.moodAnalysis;
      const topMood = Object.keys(moodAnalysis).sort((a,b) => moodAnalysis[b].average - moodAnalysis[a].average)[0];

      if (topMood) {
        return {
          message: `Your spending patterns show that you tend to spend more when feeling ${topMood} (average: $${moodAnalysis[topMood].average.toFixed(2)} per expense). This could indicate emotional spending patterns.`,
          type: 'insight',
          suggestions: [
            'Consider finding alternative ways to cope with emotions',
            'Set a spending limit for emotional purchases',
            'Practice mindfulness before making purchases when feeling strong emotions'
          ]
        };
      } else {
        return {
          message: "I don't have enough mood data to analyze your emotional spending patterns. Try adding mood tags to your expenses for better insights.",
          type: 'info',
          suggestions: [
            'Start tagging your expenses with mood indicators',
            'This will help identify emotional spending patterns',
            'Mood tracking can reveal important spending insights'
          ]
        };
      }
    }

    // General financial advice
    return {
      message: `Based on your current financial situation: You've spent $${context.context.totalSpent.toFixed(2)} this month with a ${context.context.budgetStatus} budget status. Your spending trend is ${context.context.spendingTrend}.`,
      type: 'general',
      suggestions: [
        'Continue tracking your expenses daily',
        'Review your budgets regularly',
        'Consider setting financial goals for next month',
        'Use the insights to make informed spending decisions'
      ]
    };
  }
}
