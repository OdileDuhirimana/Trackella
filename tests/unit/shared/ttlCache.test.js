import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTtlCache } from '../../../src/shared/ttlCache.js';

describe('createTtlCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns undefined for a key that was never set', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    expect(cache.get('missing')).toBeUndefined();
  });

  it('returns a set value before it expires', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    cache.set('key', { value: 42 });
    expect(cache.get('key')).toEqual({ value: 42 });
  });

  it('expires a value after its TTL elapses', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    cache.set('key', 'value');
    vi.advanceTimersByTime(1001);
    expect(cache.get('key')).toBeUndefined();
  });

  it('does not expire a value read just before its TTL elapses', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    cache.set('key', 'value');
    vi.advanceTimersByTime(999);
    expect(cache.get('key')).toBe('value');
  });

  describe('getOrCompute', () => {
    it('calls compute() on a cache miss and caches the result', async () => {
      const cache = createTtlCache({ ttlMs: 1000 });
      const compute = vi.fn().mockResolvedValue('computed');

      const result = await cache.getOrCompute('key', compute);
      expect(result).toBe('computed');
      expect(compute).toHaveBeenCalledTimes(1);
    });

    it('does not call compute() again on a cache hit', async () => {
      const cache = createTtlCache({ ttlMs: 1000 });
      const compute = vi.fn().mockResolvedValue('computed');

      await cache.getOrCompute('key', compute);
      await cache.getOrCompute('key', compute);
      expect(compute).toHaveBeenCalledTimes(1);
    });

    it('recomputes after the entry expires', async () => {
      const cache = createTtlCache({ ttlMs: 1000 });
      const compute = vi.fn().mockResolvedValueOnce('first').mockResolvedValueOnce('second');

      const first = await cache.getOrCompute('key', compute);
      vi.advanceTimersByTime(1001);
      const second = await cache.getOrCompute('key', compute);

      expect(first).toBe('first');
      expect(second).toBe('second');
      expect(compute).toHaveBeenCalledTimes(2);
    });
  });

  describe('invalidateUser', () => {
    it('removes only keys namespaced to the given user, leaving other users\' entries intact', () => {
      const cache = createTtlCache({ ttlMs: 1000 });
      cache.set('user-1:summary:monthly', 'a');
      cache.set('user-1:pie:monthly', 'b');
      cache.set('user-2:summary:monthly', 'c');

      cache.invalidateUser('user-1');

      expect(cache.get('user-1:summary:monthly')).toBeUndefined();
      expect(cache.get('user-1:pie:monthly')).toBeUndefined();
      expect(cache.get('user-2:summary:monthly')).toBe('c');
    });
  });

  it('invalidate() removes a single key', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.invalidate('a');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
  });

  it('clear() empties the whole cache', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.size()).toBe(0);
  });

  it('size() reflects the current number of entries', () => {
    const cache = createTtlCache({ ttlMs: 1000 });
    expect(cache.size()).toBe(0);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.size()).toBe(2);
  });
});
