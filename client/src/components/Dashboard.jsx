import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api.js';
import { ExpenseForm } from './ExpenseForm.jsx';
import { ExpenseList } from './ExpenseList.jsx';
import { BudgetStatus } from './BudgetStatus.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';

export function Dashboard({ user, onLoggedOut }) {
  const [expensesState, setExpensesState] = useState('loading');
  const [expenses, setExpenses] = useState([]);
  const [budgetState, setBudgetState] = useState('loading');
  const [budgetStatus, setBudgetStatus] = useState([]);
  const [deletingId, setDeletingId] = useState(null);
  const [deleteError, setDeleteError] = useState(null);

  const loadExpenses = useCallback(async () => {
    setExpensesState('loading');
    try {
      const result = await api.getExpenses('?limit=20&sortBy=date&order=desc');
      setExpenses(result.expenses);
      setExpensesState('success');
    } catch {
      setExpensesState('error');
    }
  }, []);

  const loadBudgetStatus = useCallback(async () => {
    setBudgetState('loading');
    try {
      const result = await api.getBudgetStatus();
      setBudgetStatus(result.status);
      setBudgetState('success');
    } catch {
      setBudgetState('error');
    }
  }, []);

  useEffect(() => {
    loadExpenses();
    loadBudgetStatus();
  }, [loadExpenses, loadBudgetStatus]);

  async function handleDelete(id) {
    setDeletingId(id);
    setDeleteError(null);
    try {
      await api.deleteExpense(id);
      await Promise.all([loadExpenses(), loadBudgetStatus()]);
    } catch (err) {
      // A failed delete shouldn't silently disappear the row or leave the
      // user guessing — surface it the same way form submission errors are
      // surfaced elsewhere in this app (an inline banner, not a native
      // alert() dialog, which is jarring and not screen-reader-friendly).
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this expense.');
    } finally {
      setDeletingId(null);
    }
  }

  function handleExpenseCreated() {
    loadExpenses();
    loadBudgetStatus();
  }

  return (
    <div className="dashboard">
      <header className="dashboard__header">
        <h1>Trackella</h1>
        <div className="dashboard__header-right">
          <span>{user.email}</span>
          <button type="button" className="button button--secondary" onClick={onLoggedOut}>
            Log out
          </button>
        </div>
      </header>

      <main className="dashboard__grid">
        <section aria-labelledby="expenses-heading">
          <h2 id="expenses-heading" className="visually-hidden">Expenses</h2>
          <ExpenseForm onCreated={handleExpenseCreated} />
          {deleteError && <ErrorBanner message={deleteError} />}
          <ExpenseList
            state={expensesState}
            expenses={expenses}
            onRetry={loadExpenses}
            onDelete={handleDelete}
            deletingId={deletingId}
          />
        </section>

        <section aria-labelledby="budget-heading">
          <h2 id="budget-heading">This month's budgets</h2>
          <BudgetStatus state={budgetState} status={budgetStatus} onRetry={loadBudgetStatus} />
        </section>
      </main>
    </div>
  );
}
