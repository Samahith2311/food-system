// Run:  npm run init-admins -w apps/server [-- admins.csv]
// Reads admins.csv (header: email,password) from the repo root and creates or resets those admin accounts.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { openDb } from './base';
import { ROOT_DIR, loadConfig } from './config';
import { initAdminAccounts, upsertAdmin } from './adminAccounts';

const arg = process.argv[2] ?? 'admins.csv';
const candidates = isAbsolute(arg) ? [arg] : [resolve(process.env.INIT_CWD ?? process.cwd(), arg), resolve(ROOT_DIR, arg)];
const path = candidates.find((p) => existsSync(p));
if (!path) {
  console.error(`Cannot find ${arg}. Create it in the repo root with the header: email,password`);
  process.exit(1);
}
const db = openDb(loadConfig().dbPath);
initAdminAccounts(db);
let n = 0;
for (const line of readFileSync(path, 'utf8').replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
  const [email = '', ...rest] = line.split(',');
  const password = rest.join(',').trim();
  if (!email.trim() || !password) continue;
  upsertAdmin(db, email, password);
  n++;
}
console.log(`Admin accounts created or updated: ${n}`);
