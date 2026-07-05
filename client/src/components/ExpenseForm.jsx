import { useState } from 'react';
import { api, ApiError } from '../api.js';

const CATEGORIES = ['Food', 'Transport', 'Entertainment', 'Housing', 'Health', 'Shopping', 'Other'];

export function ExpenseForm({ onCreated }) {
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.createExpense({
        amount: Number(amount),
        category: category || undefined,
        description
      });
      setAmount('');
      setCategory('');
      setDescription('');
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the expense. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="expense-form" aria-label="Add expense">
      <h2>Add an expense</h2>
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="expense-form__row">
        <div className="field">
          <label htmlFor="expense-amount">Amount ($)</label>
          <input
            id="expense-amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="field">
          <label htmlFor="expense-category">Category</label>
          <select
            id="expense-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={submitting}
          >
            <option value="">Auto-detect from description</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="field">
        <label htmlFor="expense-description">Description</label>
        <input
          id="expense-description"
          type="text"
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
        />
      </div>

      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting ? 'Adding…' : 'Add expense'}
      </button>
    </form>
  );
}
