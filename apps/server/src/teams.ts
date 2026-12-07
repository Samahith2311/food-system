import type { Db } from './base';

export type Team = {
  id: number;
  key: string;
  name: string;
  leader_email: string;
  password: string;
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'team';
}

export function listTeams(db: Db): Team[] {
  return db.prepare('SELECT * FROM teams ORDER BY name COLLATE NOCASE').all() as Team[];
}

export function getTeamById(db: Db, id: number): Team | undefined {
  return db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as Team | undefined;
}

export function getTeamByKey(db: Db, key: string): Team | undefined {
  return db.prepare('SELECT * FROM teams WHERE key = ?').get(key) as Team | undefined;
}

export function getTeamByName(db: Db, name: string): Team | undefined {
  return db.prepare('SELECT * FROM teams WHERE name = ? COLLATE NOCASE').get(name) as Team | undefined;
}

export type TeamInput = { name: string; leaderEmail?: string; password?: string };

/** Insert teams, skipping names that already exist. Returns how many were added. */
export function importTeams(db: Db, rows: TeamInput[]): number {
  const insert = db.prepare('INSERT OR IGNORE INTO teams (key, name, leader_email, password) VALUES (?, ?, ?, ?)');
  let added = 0;
  const run = db.transaction(() => {
    for (const r of rows) {
      const name = r.name.trim();
      if (!name) continue;
      let key = slugify(name);
      if (getTeamByKey(db, key) && !getTeamByName(db, name)) key = `${key}-${Math.random().toString(36).slice(2, 6)}`;
      added += insert.run(key, name, (r.leaderEmail ?? '').trim(), r.password ?? '').changes;
    }
  });
  run();
  return added;
}
