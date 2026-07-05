// Canonical budget-status calculator.
//
// WHY this module exists: prior to this refactor, "how much of a budget has a
// user used, and what alert level does that represent" was implemented three
// separate times with different percentage-band definitions:
//   - Budget.calculateStatus() (src/models/Budget.js) used bands at 60/80/100
//     ('safe' / 'caution' / 'warning' / 'exceeded')
//   - BudgetService.getStatus() (src/services/databaseService.js) used bands
//     at 80/100 only ('warning' / 'exceeded', no 'caution'/'safe' distinction)
//   - AIChatService.calculateBudgetAnalytics() (src/services/aiChatService.js)
//     used yet another two-band scheme ('safe' / 'warning' / 'exceeded')
// A user could see "80% used, warning" from one endpoint and "80% used, safe"
// from another for the exact same budget, which is a correctness bug, not
// just a style inconsistency. This module is now the single implementation;
// every call site maps its own field-naming needs onto this shared result
// rather than re-deriving the percentage bands itself.
//
// The four-band scheme (safe/caution/warning/exceeded) was kept because it is
// the most granular of the three prior implementations and loses no
// information for callers that only need a two-band view (they can treat
// 'safe'/'caution' as "not yet alerting" and 'warning'/'exceeded' as
// "alerting").

/**
 * @typedef {'safe'|'caution'|'warning'|'exceeded'} BudgetAlertLevel
 */

/**
 * Computes the spend status for a single budget against an amount already spent.
 *
 * @param {number} limitAmount - the budget's limit (must be > 0 to produce a
 *   meaningful percentage; a non-positive limit is treated defensively as
 *   fully exceeded to avoid Infinity/NaN propagating into API responses).
 * @param {number} spentAmount
 * @returns {{
 *   spent: number,
 *   remaining: number,
 *   percentage: number,
 *   level: BudgetAlertLevel,
 *   isWarning: boolean,
 *   isExceeded: boolean
 * }}
 */
export function calculateBudgetStatus(limitAmount, spentAmount) {
  const limit = Number(limitAmount);
  const spent = Number.isFinite(Number(spentAmount)) ? Number(spentAmount) : 0;

  if (!Number.isFinite(limit) || limit <= 0) {
    return {
      spent,
      remaining: -spent,
      percentage: spent > 0 ? Infinity : 0,
      level: spent > 0 ? 'exceeded' : 'safe',
      isWarning: false,
      isExceeded: spent > 0
    };
  }

  const percentage = Math.round((spent / limit) * 10000) / 100;
  const remaining = Math.round((limit - spent) * 100) / 100;

  let level = 'safe';
  if (percentage >= 100) level = 'exceeded';
  else if (percentage >= 80) level = 'warning';
  else if (percentage >= 60) level = 'caution';

  return {
    spent: Math.round(spent * 100) / 100,
    remaining,
    percentage,
    level,
    isWarning: level === 'warning',
    isExceeded: level === 'exceeded'
  };
}

/**
 * Computes spend-by-category for a set of expenses, used by every caller that
 * needs "how much was spent against this budget's category this period."
 *
 * @param {Array<{category: string, amount: number|string}>} expenses
 * @param {string} category
 * @returns {number}
 */
export function sumExpensesByCategory(expenses, category) {
  return expenses
    .filter((expense) => expense.category === category)
    .reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
}

/**
 * Computes full budget-status rows for a list of budgets against a list of
 * (already period-filtered) expenses. This is the shape consumed by
 * GET /api/budgets/status and by the budget-alert/achievement checks.
 *
 * @param {Array<{id: string, category: string, limit_amount: number}>} budgets
 * @param {Array<{category: string, amount: number|string}>} periodExpenses
 * @returns {Array<{budget: object} & ReturnType<typeof calculateBudgetStatus>>}
 */
export function calculateBudgetStatusList(budgets, periodExpenses) {
  return budgets.map((budget) => {
    const spent = sumExpensesByCategory(periodExpenses, budget.category);
    return {
      budget,
      ...calculateBudgetStatus(budget.limit_amount, spent)
    };
  });
}
