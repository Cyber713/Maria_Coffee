// Creates tables, loads the menu and the admin/staff accounts from env. Re-runnable. Usage: npm run db:setup
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

export async function setup({ quiet = false } = {}) {
  for (const file of ['schema.sql', 'seed.sql']) {
    await pool.query(await readFile(new URL(file, import.meta.url), 'utf8'));
    if (!quiet) console.log(`applied ${file}`);
  }
  for (const [role, name] of [['admin', 'Maria Admin'], ['staff', 'Maria Barista']]) {
    const email = process.env[`${role.toUpperCase()}_EMAIL`];
    const password = process.env[`${role.toUpperCase()}_PASSWORD`];
    if (!email || !password) continue;
    await pool.query(
      `INSERT INTO users (full_name, email, password_hash, role, email_verified_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (email) DO NOTHING`,
      [name, email.toLowerCase(), await bcrypt.hash(password, 12), role],
    );
    if (!quiet) console.log(`${role} account: ${email}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await setup();
  await pool.end();
}
