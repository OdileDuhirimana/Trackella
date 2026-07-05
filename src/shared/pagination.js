import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, DEFAULT_PAGE_SKIP, SORT_ORDERS } from './constants.js';

// Shared pagination/sorting normalization so every list endpoint exposes the
// same `limit`/`skip`/`sortBy`/`order` contract instead of each controller
// inventing (or omitting) its own. Centralizing the clamping logic also
// closes a real security/stability gap: without a hard MAX_PAGE_LIMIT, a
// client could request `limit=999999999` and force an unbounded result set
// into memory.

/**
 * Normalizes raw `req.query` pagination fields into safe, bounded integers.
 * @param {Record<string, unknown>} query
 * @returns {{ limit: number, skip: number }}
 */
export function parsePagination(query = {}) {
  const rawLimit = Number.parseInt(query.limit, 10);
  const rawSkip = Number.parseInt(query.skip, 10);

  const limit = Number.isInteger(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, MAX_PAGE_LIMIT)
    : DEFAULT_PAGE_LIMIT;

  const skip = Number.isInteger(rawSkip) && rawSkip >= 0
    ? rawSkip
    : DEFAULT_PAGE_SKIP;

  return { limit, skip };
}

/**
 * Normalizes a sort field against an allow-list to prevent SQL-identifier
 * injection via a client-controlled `ORDER BY` column, and normalizes
 * direction to a safe 'ASC'/'DESC' token.
 *
 * @param {Record<string, unknown>} query
 * @param {string[]} allowedFields - allow-listed column names for this resource
 * @param {string} defaultField
 * @param {'asc'|'desc'} [defaultOrder]
 * @returns {{ sortBy: string, order: 'ASC'|'DESC' }}
 */
export function parseSort(query = {}, allowedFields, defaultField, defaultOrder = 'desc') {
  const requestedField = typeof query.sortBy === 'string' ? query.sortBy : defaultField;
  const sortBy = allowedFields.includes(requestedField) ? requestedField : defaultField;

  const requestedOrder = typeof query.order === 'string' ? query.order.toLowerCase() : defaultOrder;
  const order = SORT_ORDERS.includes(requestedOrder) ? requestedOrder.toUpperCase() : defaultOrder.toUpperCase();

  return { sortBy, order };
}

/**
 * Builds the standard pagination envelope attached to list responses.
 * @param {number} total
 * @param {number} limit
 * @param {number} skip
 */
export function buildPageMeta(total, limit, skip) {
  return {
    total,
    limit,
    skip,
    hasMore: skip + limit < total
  };
}
