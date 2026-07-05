// Adds a `role` column to `users`, the minimum real schema change needed to
// support a second permission tier (see docs/ARCHITECTURE.md Tradeoff #7 /
// Future Improvements, and SECURITY.md's prior "no RBAC" disclosure).
//
// Design notes:
// - Two roles only ('user' | 'admin') — this is deliberately not a
//   general-purpose permissions system (no per-resource scopes, no
//   role hierarchy beyond a flat admin/non-admin split). YAGNI: nothing in
//   this codebase yet needs finer granularity than "can read cross-user
//   audit data or not," and a real multi-tenant permission model can be
//   layered on top of this column later without a breaking migration.
// - Defaults to 'user' and is NOT NULL — every existing row (and every new
//   signup) is unambiguously non-privileged unless explicitly promoted.
//   There is intentionally no API path that lets a user set their own role;
//   promotion is an operator action (see scripts/promoteToAdmin.js), never
//   client-controlled input — the same "never trust client input for
//   authorization" principle already applied to ownership checks elsewhere.

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function up({ pool }) {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`
  );
  if (columns.length === 0) {
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN role ENUM('user', 'admin') NOT NULL DEFAULT 'user' AFTER level
    `);
  }
}

/** @param {{ pool: import('mysql2/promise').Pool }} context */
export async function down({ pool }) {
  await pool.query('ALTER TABLE users DROP COLUMN role');
}
