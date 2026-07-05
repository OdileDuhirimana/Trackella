#!/usr/bin/env node
// Operator-only CLI to grant the 'admin' role to an existing user by email.
//
// WHY this exists as a standalone script rather than an API endpoint:
// promoting a user to admin is exactly the kind of action that must never be
// reachable over HTTP by a client, even an authenticated one — there is no
// "first admin" bootstrap problem to solve via a public endpoint, and no
// existing admin needs to promote others through the API for this project's
// scope. Requiring direct database/deploy access (this script, run against
// the same DB the app uses) to grant admin is a deliberate, minimal-surface
// choice: the only way to create an admin is to already have operator-level
// access to the infrastructure.
//
// Usage: node scripts/promoteToAdmin.js user@example.com

import { pool } from '../src/config/database.js';

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: node scripts/promoteToAdmin.js <email>');
    process.exitCode = 1;
    return;
  }

  try {
    const [result] = await pool.execute(
      "UPDATE users SET role = 'admin' WHERE email = ?",
      [email]
    );

    if (result.affectedRows === 0) {
      console.error(`No user found with email: ${email}`);
      process.exitCode = 1;
      return;
    }

    console.log(`✅ Promoted ${email} to role=admin.`);
  } catch (error) {
    console.error('Failed to promote user:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
