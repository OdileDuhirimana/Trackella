import { useState } from 'react';
import { api, loginSucceeded, ApiError } from '../api.js';

// Client-side checks below (required fields, minlength) are a UX
// convenience only — they never substitute for server-side validation.
// The real authority is the backend's express-validator chains
// (src/middleware/security.js, src/controllers/authController.js); every
// field here is re-validated there regardless of what this form allows
// through, and this component surfaces whatever error the server actually
// returns (see the catch block) rather than assuming its own checks were
// sufficient.
export function LoginForm({ onLoggedIn, onSwitchToSignup }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.login(email, password);
      loginSucceeded(result);
      onLoggedIn(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="auth-form" aria-label="Log in">
      <h1>Trackella</h1>
      <p className="auth-form__subtitle">Log in to your account</p>

      {error && (
        <p className="form-error" role="alert">{error}</p>
      )}

      <label htmlFor="login-email">Email</label>
      <input
        id="login-email"
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        disabled={submitting}
      />

      <label htmlFor="login-password">Password</label>
      <input
        id="login-password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={submitting}
      />

      <button type="submit" className="button button--primary" disabled={submitting}>
        {submitting ? 'Logging in…' : 'Log in'}
      </button>

      <button type="button" className="button button--link" onClick={onSwitchToSignup} disabled={submitting}>
        Need an account? Sign up
      </button>
    </form>
  );
}
