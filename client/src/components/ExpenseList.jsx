import { LoadingSpinner } from './LoadingSpinner.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { EmptyState } from './EmptyState.jsx';

const currencyFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function ExpenseList({ state, expenses, onRetry, onDelete, deletingId }) {
  if (state === 'loading') return <LoadingSpinner label="Loading expenses…" />;
  if (state === 'error') return <ErrorBanner message="Could not load your expenses." onRetry={onRetry} />;
  if (state === 'success' && expenses.length === 0) {
    return <EmptyState message="No expenses yet. Add your first one above." />;
  }

  return (
    <ul className="expense-list">
      {expenses.map((expense) => (
        <li key={expense.id} className="expense-list__item">
          <div>
            <span className="expense-list__amount">{currencyFormatter.format(expense.amount)}</span>
            <span className="expense-list__category">{expense.category}</span>
          </div>
          {expense.description && <p className="expense-list__description">{expense.description}</p>}
          <button
            type="button"
            className="button button--danger button--small"
            onClick={() => onDelete(expense.id)}
            disabled={deletingId === expense.id}
            aria-label={`Delete expense: ${expense.description || expense.category}`}
          >
            {deletingId === expense.id ? 'Deleting…' : 'Delete'}
          </button>
        </li>
      ))}
    </ul>
  );
}
