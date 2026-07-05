// Minimal in-memory TTL cache for read-heavy, per-user analytics endpoints
// (insightsController.js) that previously recomputed everything from
// scratch — including a full SQL round-trip — on every single request, even
// when called repeatedly within seconds by the same dashboard refreshing
// itself (see docs/ARCHITECTURE.md "Future Improvements": "no caching
// layer").
//
// WHY in-memory rather than Redis: this project intentionally has zero
// external runtime dependencies beyond MySQL (see docs/ARCHITECTURE.md
// Tradeoffs — "raw mysql2 vs ORM" reasoning applies here too: fewer moving
// parts, nothing new to provision/monitor/fail). The explicit, accepted cost
// of that choice: this cache is per-process and does not survive a restart
// or share state across multiple instances behind a load balancer. For a
// single-instance deployment (this project's actual target, per
// docs/ARCHITECTURE.md's scope), that cost is real but small; the moment
// this app runs as more than one instance, this should be swapped for
// Redis — the interface below (get/set/invalidate) is deliberately narrow
// so that swap would only touch this one file, not every call site.
//
// Invalidation strategy: TTL-only (default 30s), not event-based. An
// insights read may be up to `ttlMs` stale after a new expense is recorded.
// This is an accepted tradeoff for analytics endpoints (a dashboard number
// being 30 seconds behind reality is a non-issue for a personal finance
// summary), explicitly NOT applied to anything transactional (expenses,
// budgets, goals themselves are never cached — only derived analytics).

const DEFAULT_TTL_MS = 30_000;

export function createTtlCache({ ttlMs = DEFAULT_TTL_MS } = {}) {
  const store = new Map();

  function get(key) {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  function set(key, value) {
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /**
   * Cache-aside helper: returns the cached value if fresh, otherwise calls
   * `compute()`, caches the result, and returns it.
   * @param {string} key
   * @param {() => Promise<unknown>} compute
   */
  async function getOrCompute(key, compute) {
    const cached = get(key);
    if (cached !== undefined) return cached;
    const value = await compute();
    set(key, value);
    return value;
  }

  function invalidate(key) {
    store.delete(key);
  }

  function invalidateUser(userId) {
    for (const key of store.keys()) {
      if (key.startsWith(`${userId}:`)) {
        store.delete(key);
      }
    }
  }

  function clear() {
    store.clear();
  }

  function size() {
    return store.size;
  }

  return { get, set, getOrCompute, invalidate, invalidateUser, clear, size };
}

// A single shared cache instance for insights endpoints. Keys are namespaced
// `${userId}:${endpoint}:${paramsSignature}` so different users and
// different query parameters (timeframe, month, etc.) never collide.
export const insightsCache = createTtlCache({ ttlMs: 30_000 });
