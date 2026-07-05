import { LoadingSpinner } from './LoadingSpinner.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { EmptyState } from './EmptyState.jsx';

const currencyFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// BUG FIX (found during exhaustive functional re-verification): this used to
// read `entry.level` against a four-band vocabulary (safe/caution/warning/
// exceeded) that mirrored src/shared/budgetStatus.js's internal calculation.
// That matches what calculateBudgetStatusList() computes internally, but
// GET /api/budgets/status (src/controllers/budgetsController.js#getBudgetStatus)
// deliberately strips `level` out of its response and replaces it with a
// two-band `alert` field (`'exceeded' | 'warning' | null`) — confirmed by
// tests/integration/budgets.test.js, which asserts on `foodStatus.alert`,
// not `foodStatus.level`. `entry.level` was therefore always `undefined` on
// every real response this component ever received: every budget rendered
// with the class `budget-list__item--undefined` and the label fell through
// to displaying the literal string "undefined" instead of a real status.
// Reading `entry.alert` (the field the API actually sends) instead fixes
// this without needing any backend change, since the backend's two-band
// contract is the one already covered by that integration test.
const ALERT_LABEL = {
  exceeded: 'Over budget',
  warning: 'Approaching limit'
};
const DEFAULT_LABEL = 'On track';

export function BudgetStatus({ state, status, onRetry }) {
  if (state === 'loading') return <LoadingSpinner label="Loading budget status…" />;
  if (state === 'error') return <ErrorBanner message="Could not load your budget status." onRetry={onRetry} />;
  if (state === 'success' && status.length === 0) {
    return <EmptyState message="No budgets set for this month yet." />;
  }

  return (
    <ul className="budget-list">
      {status.map((entry) => (
        <li
          key={entry.budget.id}
          className={`budget-list__item${entry.alert ? ` budget-list__item--${entry.alert}` : ''}`}
        >
          <div className="budget-list__header">
            <span>{entry.budget.category}</span>
            <span>{ALERT_LABEL[entry.alert] || DEFAULT_LABEL}</span>
          </div>
          <div className="budget-list__bar" role="progressbar" aria-valuenow={Math.min(100, entry.percentage)} aria-valuemin={0} aria-valuemax={100}>
            <div className="budget-list__bar-fill" style={{ width: `${Math.min(100, entry.percentage)}%` }} />
          </div>
          <p className="budget-list__amounts">
            {currencyFormatter.format(entry.spent)} of {currencyFormatter.format(entry.budget.limit_amount)}
          </p>
        </li>
      ))}
    </ul>
  );
}
