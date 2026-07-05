import { describe, it, expect } from 'vitest';
import { parsePagination, parseSort, buildPageMeta } from '../../src/shared/pagination.js';

describe('parsePagination', () => {
  it('applies defaults when no query params are given', () => {
    expect(parsePagination({})).toEqual({ limit: 50, skip: 0 });
  });

  it('respects valid limit and skip values', () => {
    expect(parsePagination({ limit: '10', skip: '20' })).toEqual({ limit: 10, skip: 20 });
  });

  it('clamps limit to the maximum allowed page size', () => {
    // Guards against a client requesting an unbounded result set, e.g.
    // ?limit=999999999, which would otherwise force the whole table into memory.
    expect(parsePagination({ limit: '999999' }).limit).toBe(100);
  });

  it('falls back to defaults for invalid or negative values', () => {
    expect(parsePagination({ limit: '-5', skip: '-1' })).toEqual({ limit: 50, skip: 0 });
    expect(parsePagination({ limit: 'abc', skip: 'xyz' })).toEqual({ limit: 50, skip: 0 });
  });
});

describe('parseSort', () => {
  const allowed = ['date', 'amount', 'category'];

  it('accepts an allow-listed sort field and order', () => {
    expect(parseSort({ sortBy: 'amount', order: 'asc' }, allowed, 'date')).toEqual({
      sortBy: 'amount',
      order: 'ASC'
    });
  });

  it('falls back to the default field when the requested field is not allow-listed', () => {
    // This is the actual security property under test: a client-supplied
    // sortBy must never reach a SQL ORDER BY clause unless it is a known,
    // safe column name.
    const result = parseSort({ sortBy: 'password_hash; DROP TABLE users;' }, allowed, 'date');
    expect(result.sortBy).toBe('date');
  });

  it('falls back to the default order when order is not asc/desc', () => {
    const result = parseSort({ order: 'sideways' }, allowed, 'date', 'desc');
    expect(result.order).toBe('DESC');
  });

  it('uses the provided default order when nothing is specified', () => {
    expect(parseSort({}, allowed, 'category', 'asc').order).toBe('ASC');
  });
});

describe('buildPageMeta', () => {
  it('reports hasMore=true when more results exist beyond this page', () => {
    expect(buildPageMeta(100, 10, 0)).toEqual({ total: 100, limit: 10, skip: 0, hasMore: true });
  });

  it('reports hasMore=false on the last page', () => {
    expect(buildPageMeta(25, 10, 20).hasMore).toBe(false);
  });

  it('reports hasMore=false when the page exactly reaches the total', () => {
    expect(buildPageMeta(30, 10, 20).hasMore).toBe(false);
  });
});
