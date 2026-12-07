import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = Database.Database;

export function initBaseSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      leader_email TEXT NOT NULL DEFAULT '',
      password TEXT NOT NULL DEFAULT ''
    );
  `);
}

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL'); // safe with WAL, much fewer disk syncs per write
  db.pragma('busy_timeout = 5000');
  db.pragma('cache_size = -20000');
  db.pragma('temp_store = MEMORY');
  db.pragma('foreign_keys = ON');
  initBaseSchema(db);
  return db;
}
