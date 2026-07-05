import { useState } from 'react';
import { api, loginSucceeded, ApiError } from '../api.js';

export function SignupForm({ onLoggedIn, onSwitchToLogin }) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await api.signup(email, password, username || undefined);
      loginSucceeded(result);
      onLoggedIn(result.user);
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        // The backend's validation error shape is { field, message, value }
        // per entry (src/middleware/security.js handleValidationErrors) —
        // map it onto per-field messages instead of one generic banner, so
        // the user knows exactly which input to fix.
        const byField = {};
        for (const detail of err.details) {
          byField[detail.field] = detail.message;
        }
        setFieldErrors(byField);
      } else {
        setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="auth-form" aria-label="Sign up">
      <h1>Trackella</h1>
      <p className="auth-form__subtitle">Create an account</p>

      {error && <p className="form-error" role="alert">{error}</p>}

      <label htmlFor="signup-email">Email</label>
      <input
        id="signup-email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        disabled={submitting}
        aria-invalid={Boolean(fieldErrors.email)}
        aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
      />
      {fieldErrors.email && <p id="signup-email-error" className="field-error">{fieldErrors.email}</p>}

      <label htmlFor="signup-username">Username (optional)</label>
      <input
        id="signup-username"
        type="text"
        autoComplete="username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        disabled={submitting}
      />

      <label htmlFor="signup-password">Password</label>
      <input
        id="signup-password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={submitting}
        aria-invalid={Boolean(fieldErrors.password)}
        aria-describedby={fieldErrors.password ? 'signup-password-error' : undefined}
      />
      {fieldErrors.password && <p id="signup-password-error" className="field-error">{fieldErrors.password}</p>}
      <p className="field-hint">At least 8 characters, with uppercase, lowercase, a number, and a symbol.</p>

      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting ? 'Creating account…' : 'Sign up'}
      </button>

      <button type="button" className="button button--link" onClick={onSwitchToLogin} disabled={submitting}>
        Already have an account? Log in
      </button>
    </form>
  );
}
