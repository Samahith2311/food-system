// Run once before the event:  npm run init-event -w apps/server [-- teams.csv]
// Creates .env with random secrets if it is missing, and imports teams from a CSV
// (header: name,leader_email,password).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { openDb } from './base';
import { ROOT_DIR, loadConfig } from './config';
import { importTeams, type TeamInput } from './teams';

function randomSecret(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

/** Short and easy to type on a phone: 8 characters without look-alikes. */
function randomPin(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => alphabet[b & 31]).join('');
}

function writeEnvIfMissing(path: string): void {
  if (existsSync(path)) {
    console.log(`${path} already exists, keeping it. Make sure it has ADMIN_TOKEN, LUNCH_SECRET and LUNCH_SCANNER_TOKEN.`);
    return;
  }
  const lines = [
    'PORT=3000',
    'DB_PATH=data/event.db',
    'PUBLIC_URL=https://example.ts.net',
    `ADMIN_TOKEN=${randomSecret(24)}`,
    `LUNCH_SECRET=${randomSecret(32)}`,
    `LUNCH_SCANNER_TOKEN=${randomPin()}`,
    'LUNCH_PORTIONS=4',
    '',
  ];
  writeFileSync(path, lines.join('\n'), { mode: 0o600 });
  console.log(`Created ${path}. Open it and set PUBLIC_URL to your https link.`);
}

function parseTeamsCsv(text: string): TeamInput[] {
  const rows: TeamInput[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  for (const line of lines.slice(1)) {
    const [name = '', leaderEmail = '', password = ''] = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (name) rows.push({ name, leaderEmail, password });
  }
  return rows;
}

function main(): void {
  writeEnvIfMissing(resolve(ROOT_DIR, '.env'));
  const csvPath = process.argv[2];
  if (!csvPath) return;
  const cfg = loadConfig();
  const db = openDb(cfg.dbPath);
  const added = importTeams(db, parseTeamsCsv(readFileSync(csvPath, 'utf8')));
  console.log(`Imported ${added} teams from ${csvPath}`);
}

main();
