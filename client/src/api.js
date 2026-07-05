// Thin fetch wrapper around the Trackella API.
//
// WHY this exists as a single module rather than inline fetch() calls
// scattered across components: it is the one place that knows the API base
// URL, attaches the bearer token, and normalizes error handling — the same
// "one source of truth" principle applied throughout the backend (see
// src/shared/pagination.js, src/shared/constants.js). Every component below
// calls these functions rather than `fetch` directly.
//
// Auth storage: the access token lives in memory (a module-level variable)
// plus localStorage as a refresh-on-reload convenience. It is deliberately
// NOT a cookie — this app authenticates purely via a Bearer token in the
// Authorization header, matching the backend's bearer-token-only design
// (see ../SECURITY.md: "CSRF is not applicable given bearer-token auth").

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000';
const STORAGE_KEY = 'trackella.auth';

let authState = loadAuthFromStorage();

function loadAuthFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function persistAuth(auth) {
  authState = auth;
  if (auth) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

export function getCurrentAuth() {
  return authState;
}

export function clearAuth() {
  persistAuth(null);
}

/** Thrown for any non-2xx API response, carrying the parsed error body when available. */
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && authState?.accessToken) {
    headers.Authorization = `Bearer ${authState.accessToken}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (networkError) {
    // Distinguish "server unreachable" from "server returned an error" —
    // callers render these two states differently (see ErrorBanner usage).
    throw new ApiError(0, 'Could not reach the Trackella API. Is the server running?', null);
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    // A 401 on an authenticated request means the access token expired or
    // was rejected (this app does not implement silent refresh-token
    // rotation on the client — see the header comment's scope note). Rather
    // than leaving every component stuck showing a generic "could not load"
    // error forever, broadcast a single event the top-level App listens for
    // to force a clean return to the login screen.
    if (response.status === 401 && auth) {
      clearAuth();
      window.dispatchEvent(new CustomEvent('trackella:session-expired'));
    }
    throw new ApiError(response.status, payload?.error || `Request failed (${response.status})`, payload?.details);
  }

  return payload;
}

export const api = {
  signup: (email, password, username) => request('/api/auth/signup', { method: 'POST', body: { email, password, username }, auth: false }),
  login: (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  logout: (refreshToken) => request('/api/auth/logout', { method: 'POST', body: { refreshToken }, auth: false }),

  getExpenses: (query = '') => request(`/api/expenses${query}`),
  createExpense: (data) => request('/api/expenses', { method: 'POST', body: data }),
  deleteExpense: (id) => request(`/api/expenses/${id}`, { method: 'DELETE' }),

  getBudgetStatus: () => request('/api/budgets/status'),
  createBudget: (data) => request('/api/budgets', { method: 'POST', body: data })
};

export function loginSucceeded({ user, accessToken, refreshToken }) {
  persistAuth({ user, accessToken, refreshToken });
}
