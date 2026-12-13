/**
 * Creates (or resets) the first Super Administrator from environment variables:
 *   ADMIN_NAME, ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD
 * The account must change its password at first sign-in.
 * Usage: npm run db:seed
 */
import "./env";
import bcrypt from "bcryptjs";
import postgres from "postgres";

async function main() {
  const { ADMIN_NAME = "Super Admin", ADMIN_EMAIL, ADMIN_USERNAME = "admin", ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (see .env.example).");
  if (ADMIN_PASSWORD.length < 8) throw new Error("ADMIN_PASSWORD must be at least 8 characters.");
  const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });
  try {
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    const [role] = await sql`select id from roles where slug = 'super_admin'`;
    const [existing] = await sql`select id from users where lower(username) = lower(${ADMIN_USERNAME}) and deleted_at is null`;
    let id: number;
    if (existing) {
      await sql`update users set password_hash = ${hash}, must_change_password = true, status = 'active', failed_attempts = 0, locked_until = null, role_id = ${role.id} where id = ${existing.id}`;
      id = existing.id;
      console.log(`✓ Reset password for existing user "${ADMIN_USERNAME}".`);
    } else {
      const [u] = await sql`insert into users (name, email, username, password_hash, role_id, must_change_password)
        values (${ADMIN_NAME}, ${ADMIN_EMAIL.toLowerCase()}, ${ADMIN_USERNAME}, ${hash}, ${role.id}, true) returning id`;
      id = u.id;
      console.log(`✓ Created Super Administrator "${ADMIN_USERNAME}".`);
    }
    await sql`insert into user_branches (user_id, branch_id) select ${id}, id from branches where deleted_at is null on conflict do nothing`;
    await sql`insert into audit_logs (action, entity, entity_id, after) values ('system.admin_seeded', 'user', ${String(id)}, ${sql.json({ username: ADMIN_USERNAME })})`;
    console.log("  Sign in and you will be asked to choose a new password.");
  } finally {
    await sql.end();
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
