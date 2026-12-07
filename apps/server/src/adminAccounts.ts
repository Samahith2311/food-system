// Personal admin accounts: email + password. A successful login returns a session token
// that /api/admin/* accepts like ADMIN_TOKEN (see adminGuard). Passwords are stored as scrypt hashes.
import { randomBytes, scryptSync } from 'node:crypto';
import type { Router } from 'express';
import type { Db } from './base';
import { addAdminSession, route, safeEqual } from './http';

export function initAdminAccounts(db: Db): void {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_users (
    email TEXT PRIMARY KEY COLLATE NOCASE,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString('hex');
}

/** Create the account, or reset its password if the email already exists. */
export function upsertAdmin(db: Db, email: string, password: string, nowMs = Date.now()): void {
  const salt = randomBytes(16).toString('hex');
  db.prepare(
    `INSERT INTO admin_users (email, salt, hash, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET salt = excluded.salt, hash = excluded.hash`,
  ).run(email.trim().toLowerCase(), salt, hashPassword(password, salt), nowMs);
}

export function verifyAdmin(db: Db, email: string, password: string): boolean {
  const row = db.prepare('SELECT salt, hash FROM admin_users WHERE email = ?').get(email.trim().toLowerCase()) as
    | { salt: string; hash: string }
    | undefined;
  // Hash even when the email is unknown so timing does not reveal which emails exist.
  const salt = row?.salt ?? '00'.repeat(16);
  const given = hashPassword(password, salt);
  return !!row && safeEqual(given, row.hash);
}

/** POST /api/admin/login { email, password } -> { token }. At most 10 tries a minute per address. */
export function mountAdminLogin(router: Router, db: Db, now: () => number): void {
  initAdminAccounts(db);
  const tries = new Map<string, number[]>();
  route(router, 'post', '/api/admin/login', (req, res) => {
    const ip = req.ip ?? 'unknown';
    const t = now();
    const recent = (tries.get(ip) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= 10) {
      res.status(429).json({ error: 'too_many_tries' });
      return;
    }
    recent.push(t);
    tries.set(ip, recent);
    const email = String(req.body?.email ?? '');
    const password = String(req.body?.password ?? '');
    if (!email || !password || !verifyAdmin(db, email, password)) {
      res.status(401).json({ error: 'bad_login' });
      return;
    }
    return { token: addAdminSession(), email: email.trim().toLowerCase() };
  });
}
