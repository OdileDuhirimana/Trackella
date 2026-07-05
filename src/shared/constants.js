// Single source of truth for domain enums shared across controllers, validators,
// and Swagger documentation. Prior to this module, these lists were duplicated as
// literal arrays in src/middleware/security.js, individual controllers, and
// src/config/swagger.js, which meant a category/mood addition required hunting
// across files with no guarantee every copy stayed in sync.
//
// The database still stores these as VARCHAR rather than SQL ENUM (see
// src/migrations for the rationale/tradeoff), so this module is the actual
// enforcement point for valid values at the application layer.

export const EXPENSE_CATEGORIES = Object.freeze([
  'Food',
  'Transport',
  'Entertainment',
  'Housing',
  'Health',
  'Shopping',
  'Other'
]);

export const EXPENSE_MOODS = Object.freeze([
  'happy',
  'sad',
  'stressed',
  'excited',
  'bored',
  'anxious',
  'calm',
  'frustrated'
]);

export const RECURRING_CADENCES = Object.freeze(['daily', 'weekly', 'monthly']);

export const GOAL_STATUSES = Object.freeze(['active', 'completed', 'paused']);

export const CHAT_SESSION_STATUSES = Object.freeze(['active', 'closed', 'archived']);

export const SORT_ORDERS = Object.freeze(['asc', 'desc']);

// Pagination defaults shared by every list endpoint so behavior is uniform
// across resources (expenses, budgets, goals, recurring rules, notifications, etc).
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;
export const DEFAULT_PAGE_SKIP = 0;
