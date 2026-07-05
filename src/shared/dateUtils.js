// Canonical date/month-bucketing helpers.
//
// WHY this module exists: prior to this refactor, a near-identical `monthKey()`
// function was reimplemented independently in insightsController.js,
// gamifyController.js, notificationsController.js, budgetsController.js, and
// aiChatService.js. Each copy computed "YYYY-MM" from a date slightly
// differently (some used UTC, some local time), which is exactly the kind of
// silent drift that produces hard-to-reproduce bugs (e.g. a budget alert
// computed against a different month boundary than the analytics endpoint
// reporting it). Centralizing this logic means a correctness fix or timezone
// policy change happens in one place and is guaranteed consistent everywhere.
//
// Policy: all month/day bucketing is done in UTC. This is a deliberate choice
// (documented in docs/ARCHITECTURE.md) — the API has no per-user timezone
// concept, so UTC is the only boundary that is unambiguous and testable.

/**
 * Parses a value into a Date, returning null instead of an Invalid Date.
 * @param {string|number|Date} value
 * @returns {Date|null}
 */
export function toValidDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Returns the "YYYY-MM" bucket key for a date, in UTC.
 * @param {string|number|Date} value
 * @returns {string|null} null if the input does not parse to a valid date
 */
export function monthKey(value) {
  const date = toValidDate(value);
  if (!date) return null;
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Returns the "YYYY-MM-DD" bucket key for a date, in UTC.
 * @param {string|number|Date} value
 * @returns {string|null}
 */
export function dayKey(value) {
  const date = toValidDate(value);
  if (!date) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the current month in "YYYY-MM" format (UTC).
 * @param {Date} [now] injectable for testability
 * @returns {string}
 */
export function currentMonthKey(now = new Date()) {
  return monthKey(now);
}

/**
 * Validates a "YYYY-MM" string.
 * @param {unknown} month
 * @returns {string|null} the string if valid, otherwise null
 */
export function parseMonthParam(month) {
  if (!month || typeof month !== 'string') return null;
  return /^\d{4}-\d{2}$/.test(month) ? month : null;
}

/**
 * Computes UTC start/end Date bounds for a "YYYY-MM" month string, defaulting
 * to the current month when the input is absent or malformed.
 * @param {string} [month]
 * @param {Date} [now] injectable for testability
 * @returns {{start: Date, end: Date, month: string}}
 */
export function getMonthBounds(month, now = new Date()) {
  const parsed = parseMonthParam(month);
  const year = parsed ? Number(parsed.slice(0, 4)) : now.getUTCFullYear();
  const monthIndex = parsed ? Number(parsed.slice(5, 7)) - 1 : now.getUTCMonth();

  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
  return { start, end, month: `${year}-${String(monthIndex + 1).padStart(2, '0')}` };
}

/**
 * Filters an array of records with a `date` field to those within [start, end] inclusive.
 * @param {Array<{date: string|Date}>} records
 * @param {Date} start
 * @param {Date} end
 * @returns {Array}
 */
export function filterByDateRange(records, start, end) {
  const startTs = start.getTime();
  const endTs = end.getTime();
  return records.filter((record) => {
    const date = toValidDate(record.date);
    if (!date) return false;
    const ts = date.getTime();
    return ts >= startTs && ts <= endTs;
  });
}
