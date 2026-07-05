import { createHash } from 'node:crypto';
import { pool } from '../config/database.js';

// Durable audit trail for security-sensitive actions (login, logout, signup,
// expense/goal/recurring-rule deletion, data export). This is deliberately
// separate from `securityLogger` in src/middleware/security.js, which logs
// generic per-request telemetry (method/url/status/duration) to stdout only —
// that telemetry is lost on every redeploy on an ephemeral host (e.g. Render's
// free tier) and was never designed to answer "did user X delete expense Y."
//
// Scope decision: this table logs *outcomes* of sensitive actions, not every
// HTTP request. Logging every request here would duplicate securityLogger's
// job and bloat the table without adding forensic value. See
// docs/ARCHITECTURE.md ("Tradeoffs") for the fuller reasoning and what is
// still deliberately left out of scope (shipping a copy to an external,
// independently-controlled store/SIEM, and retention policies) — those
// remain Staff-level future work. Tamper-evidence via hash-chaining
// (below) is implemented, closing that specific previously-disclosed gap.
//
// HASH CHAIN DESIGN: every row's `hash` covers its own content plus the
// previous row's `hash` (the same structural idea as a git commit chain or a
// minimal blockchain) via computeEntryHash() below. If a row is edited or
// deleted out of band by someone with direct DB access, every hash from that
// point forward fails to recompute — verifyChainIntegrity() detects exactly
// where. This protects against *silent, undetected* tampering; it does not
// prevent tampering outright (an attacker with DB write access could always
// recompute a consistent-looking chain from the point they compromise
// forward — no purely append-only DB-internal mechanism can fully prevent
// that). Real protection against a full DB compromise requires shipping the
// hash chain (or the whole log) somewhere the attacker doesn't also control,
// which is exactly the "external SIEM" future-work item referenced above.
//
// Concurrency note: `record()` uses `SELECT ... FOR UPDATE` on the
// most-recent row to serialize concurrent writers onto a single, consistent
// chain. This correctly serializes once at least one row exists; the
// narrow edge case of the very first two concurrent writes ever made
// against an empty table is not fully race-proof (there is no row yet to
// lock). This is an accepted limitation for a single-writer-in-practice
// portfolio project, not a production-scale distributed-audit-log design.

/** Actions this system considers security-sensitive enough to audit. */
export const AUDIT_ACTIONS = Object.freeze({
  SIGNUP: 'user.signup',
  LOGIN_SUCCESS: 'user.login_success',
  LOGIN_FAILURE: 'user.login_failure',
  LOGOUT: 'user.logout',
  TOKEN_REFRESH: 'user.token_refresh',
  EXPENSE_DELETE: 'expense.delete',
  BUDGET_DELETE: 'budget.delete',
  GOAL_DELETE: 'goal.delete',
  RECURRING_DELETE: 'recurring.delete',
  CHAT_SESSION_DELETE: 'chat_session.delete',
  DATA_EXPORT: 'user.data_export'
});

// Canonical, order-stable serialization of the fields that go into a hash.
// Using an explicit field list (rather than JSON.stringify on an
// arbitrarily-ordered object) guarantees the exact same byte sequence is
// hashed at write time and at verification time — JS object key order is
// stable in practice for string keys, but being explicit here removes any
// doubt and documents exactly what the hash actually covers.
// Exported (not just internal) so tests can compute expected hashes using
// the exact production algorithm rather than a hand-duplicated copy that
// could silently drift out of sync with it.
export function computeEntryHash(prevHash, entry) {
  const canonical = JSON.stringify([
    prevHash || null,
    entry.userId || null,
    entry.action,
    entry.targetId || null,
    entry.metadata || null,
    entry.ipAddress || null,
    entry.requestId || null,
    entry.createdAt
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

// created_at is generated here (not left to the DB's CURRENT_TIMESTAMP
// default) and truncated to whole-second precision before both hashing and
// insertion, so the exact value hashed at write time is byte-identical to
// what a later SELECT reads back — the audit_logs.created_at column has no
// fractional-second precision, so a millisecond-precision JS Date would
// silently round-trip differently and make every hash "fail" verification
// even with zero actual tampering.
function truncateToSecond(date) {
  return new Date(Math.floor(date.getTime() / 1000) * 1000);
}

export const AuditLogService = {
  /**
   * Records a security-sensitive action and extends the tamper-evident hash
   * chain. Failures here are logged but never thrown — an audit-log write
   * failure must not break the user-facing request it is auditing (fail
   * open on the audit path, not on the primary action). This mirrors the
   * existing defensive pattern already used by `createNotification` in
   * notificationsController.js.
   *
   * @param {object} entry
   * @param {string|null} entry.userId - null for pre-authentication events (e.g. failed login)
   * @param {string} entry.action - one of AUDIT_ACTIONS
   * @param {string|null} [entry.targetId] - id of the affected resource, if any
   * @param {Record<string, unknown>} [entry.metadata]
   * @param {string|null} [entry.ipAddress]
   * @param {string|null} [entry.requestId]
   */
  async record({ userId = null, action, targetId = null, metadata = null, ipAddress = null, requestId = null }) {
    let connection;
    try {
      const createdAt = truncateToSecond(new Date());
      connection = await pool.getConnection();
      await connection.beginTransaction();

      // Locks the current last row (if any) so a concurrent writer's
      // transaction blocks here until this one commits/rolls back — the
      // serialization point that makes the chain well-ordered under
      // concurrent writes (see module header comment for the one edge case
      // this doesn't cover).
      const [rows] = await connection.query('SELECT hash FROM audit_logs ORDER BY id DESC LIMIT 1 FOR UPDATE');
      const prevHash = rows[0]?.hash || null;
      const hash = computeEntryHash(prevHash, {
        userId, action, targetId, metadata, ipAddress, requestId, createdAt: createdAt.toISOString()
      });

      await connection.execute(
        `INSERT INTO audit_logs (user_id, action, target_id, metadata, ip_address, request_id, created_at, prev_hash, hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, action, targetId, metadata ? JSON.stringify(metadata) : null, ipAddress, requestId, createdAt, prevHash, hash]
      );

      await connection.commit();
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error('Failed to roll back audit log transaction:', rollbackError.message);
        }
      }
      console.error('Failed to write audit log entry:', { action, userId, error: error.message });
    } finally {
      if (connection) connection.release();
    }
  },

  /**
   * Walks the entire audit log in insertion order and recomputes each hash,
   * verifying it matches both the stored `hash` and that `prev_hash` matches
   * the previous chained row's `hash`. Rows written before the hash-chain
   * migration (004_add_audit_log_hash_chain) have `hash IS NULL` and are
   * treated as pre-chain legacy entries — skipped rather than flagged as
   * broken, since they were never part of any chain to begin with.
   *
   * @returns {Promise<{ valid: boolean, brokenAtId: number|null, checked: number }>}
   */
  async verifyChainIntegrity() {
    const [rows] = await pool.query(
      `SELECT id, user_id, action, target_id, metadata, ip_address, request_id, created_at, prev_hash, hash
       FROM audit_logs ORDER BY id ASC`
    );

    let expectedPrevHash = null;
    let checked = 0;

    for (const row of rows) {
      if (row.hash === null) {
        continue; // pre-chain legacy row — not part of the chain
      }
      checked += 1;

      const metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata;
      const recomputed = computeEntryHash(expectedPrevHash, {
        userId: row.user_id,
        action: row.action,
        targetId: row.target_id,
        metadata,
        ipAddress: row.ip_address,
        requestId: row.request_id,
        createdAt: new Date(row.created_at).toISOString()
      });

      if (row.prev_hash !== expectedPrevHash || row.hash !== recomputed) {
        return { valid: false, brokenAtId: row.id, checked };
      }
      expectedPrevHash = row.hash;
    }

    return { valid: true, brokenAtId: null, checked };
  },

  /**
   * Returns recent audit entries for a single user, most recent first. Used
   * by the user themselves (e.g. a future "recent account activity" view) —
   * this is intentionally still scoped to one user; cross-user reads go
   * through findAll() below, which is the endpoint gated by requireRole('admin').
   *
   * @param {string} userId
   * @param {{ limit?: number }} [options]
   */
  async findByUserId(userId, { limit = 50 } = {}) {
    const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 50;
    const [rows] = await pool.query(
      `SELECT id, user_id, action, target_id, metadata, ip_address, request_id, created_at, prev_hash, hash
       FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ${safeLimit}`,
      [userId]
    );
    return rows.map((row) => ({
      ...row,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    }));
  },

  // Builds the shared WHERE clause for findAll/countAll, following the same
  // pattern as ExpenseService._buildFilterClause — one place decides how
  // userId/action filters are applied so the list and count queries cannot
  // silently drift apart.
  _buildAdminFilterClause({ userId, action } = {}) {
    const clauses = [];
    const params = [];
    if (userId) {
      clauses.push('user_id = ?');
      params.push(userId);
    }
    if (action) {
      clauses.push('action = ?');
      params.push(action);
    }
    return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
  },

  /**
   * Cross-user audit log read for the admin-gated audit viewer
   * (GET /api/admin/audit-logs, requireRole('admin')). Unlike findByUserId,
   * this deliberately has no implicit user scoping — the route-level
   * requireRole('admin') check is what makes this safe to expose, not
   * anything in this function. Never call this from a non-admin-gated route.
   *
   * @param {{ limit?: number, skip?: number, userId?: string, action?: string }} [options]
   */
  async findAll({ limit = 50, skip = 0, userId = null, action = null } = {}) {
    const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 50;
    const safeSkip = Number.isInteger(skip) && skip >= 0 ? skip : 0;
    const { clause, params } = this._buildAdminFilterClause({ userId, action });

    const [rows] = await pool.query(
      `SELECT id, user_id, action, target_id, metadata, ip_address, request_id, created_at, prev_hash, hash
       FROM audit_logs ${clause} ORDER BY created_at DESC LIMIT ${safeLimit} OFFSET ${safeSkip}`,
      params
    );
    return rows.map((row) => ({
      ...row,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    }));
  },

  /** Total count matching the same filters as findAll(), for pagination metadata. */
  async countAll({ userId = null, action = null } = {}) {
    const { clause, params } = this._buildAdminFilterClause({ userId, action });
    const [rows] = await pool.query(`SELECT COUNT(*) as count FROM audit_logs ${clause}`, params);
    return Number(rows[0]?.count || 0);
  }
};
