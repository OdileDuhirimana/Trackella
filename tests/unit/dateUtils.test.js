import { describe, it, expect } from 'vitest';
import {
  toValidDate,
  monthKey,
  dayKey,
  currentMonthKey,
  parseMonthParam,
  getMonthBounds,
  filterByDateRange
} from '../../src/shared/dateUtils.js';

describe('toValidDate', () => {
  it('parses a valid ISO date string', () => {
    const date = toValidDate('2024-03-15T10:00:00Z');
    expect(date).toBeInstanceOf(Date);
    expect(date.getUTCFullYear()).toBe(2024);
  });

  it('returns null for an invalid date input', () => {
    expect(toValidDate('not-a-date')).toBeNull();
  });

  it('returns null for undefined input', () => {
    expect(toValidDate(undefined)).toBeNull();
  });

  it('treats null as the epoch, matching native Date(null) semantics', () => {
    // JavaScript's `new Date(null)` coerces null to 0 (the epoch) rather than
    // producing an Invalid Date — this is surprising but standard behavior,
    // and toValidDate() intentionally does not special-case it further.
    expect(toValidDate(null)?.toISOString()).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('monthKey', () => {
  it('formats a date as YYYY-MM in UTC', () => {
    expect(monthKey('2024-01-05T23:00:00Z')).toBe('2024-01');
  });

  it('pads single-digit months with a leading zero', () => {
    expect(monthKey('2024-03-01T00:00:00Z')).toBe('2024-03');
  });

  it('returns null for an invalid date', () => {
    expect(monthKey('garbage')).toBeNull();
  });
});

describe('dayKey', () => {
  it('formats a date as YYYY-MM-DD', () => {
    expect(dayKey('2024-06-07T15:30:00Z')).toBe('2024-06-07');
  });

  it('returns null for an invalid date', () => {
    expect(dayKey('garbage')).toBeNull();
  });
});

describe('currentMonthKey', () => {
  it('matches monthKey() of an injected "now"', () => {
    const now = new Date('2025-11-20T00:00:00Z');
    expect(currentMonthKey(now)).toBe('2025-11');
  });
});

describe('parseMonthParam', () => {
  it('accepts a well-formed YYYY-MM string', () => {
    expect(parseMonthParam('2024-07')).toBe('2024-07');
  });

  it('rejects malformed strings', () => {
    expect(parseMonthParam('2024-7')).toBeNull();
    expect(parseMonthParam('2024/07')).toBeNull();
    expect(parseMonthParam('not-a-month')).toBeNull();
  });

  it('rejects non-string input', () => {
    expect(parseMonthParam(202407)).toBeNull();
    expect(parseMonthParam(null)).toBeNull();
    expect(parseMonthParam(undefined)).toBeNull();
  });
});

describe('getMonthBounds', () => {
  it('computes UTC start/end for an explicit month', () => {
    const { start, end, month } = getMonthBounds('2024-02');
    expect(month).toBe('2024-02');
    expect(start.toISOString()).toBe('2024-02-01T00:00:00.000Z');
    // 2024 is a leap year, so February has 29 days.
    expect(end.toISOString()).toBe('2024-02-29T23:59:59.999Z');
  });

  it('falls back to the injected "now" when month is omitted', () => {
    const now = new Date('2024-05-15T12:00:00Z');
    const { month, start } = getMonthBounds(undefined, now);
    expect(month).toBe('2024-05');
    expect(start.toISOString()).toBe('2024-05-01T00:00:00.000Z');
  });

  it('falls back to the injected "now" when month is malformed', () => {
    const now = new Date('2024-05-15T12:00:00Z');
    const { month } = getMonthBounds('not-a-month', now);
    expect(month).toBe('2024-05');
  });
});

describe('filterByDateRange', () => {
  const records = [
    { id: 1, date: '2024-03-01T00:00:00Z' },
    { id: 2, date: '2024-03-15T00:00:00Z' },
    { id: 3, date: '2024-04-01T00:00:00Z' },
    { id: 4, date: 'invalid-date' }
  ];

  it('includes records within the inclusive range', () => {
    const start = new Date('2024-03-01T00:00:00Z');
    const end = new Date('2024-03-31T23:59:59Z');
    const result = filterByDateRange(records, start, end);
    expect(result.map((r) => r.id)).toEqual([1, 2]);
  });

  it('excludes records with an unparseable date', () => {
    const start = new Date('2024-01-01T00:00:00Z');
    const end = new Date('2024-12-31T23:59:59Z');
    const result = filterByDateRange(records, start, end);
    expect(result.find((r) => r.id === 4)).toBeUndefined();
  });
});
