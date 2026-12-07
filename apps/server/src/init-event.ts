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

/** One CSV line to cells. Handles "quoted, cells" and "" inside quotes. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

function parseTeamsCsv(text: string): TeamInput[] {
  const rows: TeamInput[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  for (const line of lines.slice(1)) {
    const [name = '', leaderEmail = '', password = ''] = splitCsvLine(line);
    if (name) rows.push({ name, leaderEmail, password });
  }
  return rows;
}

/** npm runs workspace scripts inside apps/server, so look where the command was typed (INIT_CWD) first. */
function resolveCsvPath(arg: string): string {
  if (isAbsolute(arg)) return arg;
  const candidates = [resolve(process.env.INIT_CWD ?? process.cwd(), arg), resolve(ROOT_DIR, arg), resolve(process.cwd(), arg)];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

function main(): void {
  writeEnvIfMissing(resolve(ROOT_DIR, '.env'));
  const arg = process.argv[2];
  if (!arg) return;
  const csvPath = resolveCsvPath(arg);
  if (!existsSync(csvPath)) {
    console.error(`Cannot find ${csvPath}`);
    console.error('Copy teams.example.csv to teams.csv, put your teams in it (header: name,leader_email,password) and run this again.');
    process.exit(1);
  }
  const rows = parseTeamsCsv(readFileSync(csvPath, 'utf8'));
  const db = openDb(loadConfig().dbPath);
  const added = importTeams(db, rows);
  console.log(`Imported ${added} of ${rows.length} teams from ${csvPath} into ${loadConfig().dbPath}`);
}

main();
