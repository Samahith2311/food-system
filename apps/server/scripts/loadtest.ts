// Load test:  npm run loadtest -w apps/server [-- teams=150 seconds=60 scanRate=20]
// Starts the real app on a temp SQLite file and hits it like the event would:
// every team leader's phone polls its pass every 20 s (all at the same moment, the worst case),
// scanner phones redeem at scanRate per second, an admin dashboard refreshes every 10 s.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app';
import { openDb } from '../src/base';
import type { Config } from '../src/config';
import { mintCode } from '../src/lunchCode';
import { importTeams } from '../src/teams';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')) as [string, string][]);
const TEAMS = Number(args.teams ?? 150);
const SECONDS = Number(args.seconds ?? 60);
const SCAN_RATE = Number(args.scanRate ?? 20);
const SECRET = 'k7Qm2xVd9LpR4tYh8WnB3cZf';
const PIN = 'LOADPIN8';
const ADMIN = 'admin-token-0123456789abcdef';

const dir = mkdtempSync(join(tmpdir(), 'loadtest-'));
const db = openDb(join(dir, 'event.db'));
importTeams(db, Array.from({ length: TEAMS }, (_, i) => ({ name: `Team ${i + 1}`, leaderEmail: '', password: 'pw' })));
const cfg: Config = { port: 0, dbPath: '', publicUrl: 'http://x', adminToken: ADMIN, lunchSecret: SECRET, lunchScannerToken: PIN, lunchPortions: 4 };
const app = createApp({ db, cfg });
const server = await new Promise<import('node:http').Server>((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

type Stat = { ms: number[]; status: Map<number, number>; fails: number };
const stats: Record<string, Stat> = {};
const stat = (n: string): Stat => (stats[n] ??= { ms: [], status: new Map(), fails: 0 });
async function timed(name: string, url: string, init?: RequestInit): Promise<Response | null> {
  const s = stat(name);
  const t0 = performance.now();
  try {
    const res = await fetch(base + url, init);
    await res.arrayBuffer();
    s.ms.push(performance.now() - t0);
    s.status.set(res.status, (s.status.get(res.status) ?? 0) + 1);
    return res;
  } catch {
    s.fails++;
    return null;
  }
}

// teams are created lazily by the first request; fetch tokens once
await timed('warmup', '/api/admin/lunch', { headers: { authorization: `Bearer ${ADMIN}` } });
const rows = db.prepare('SELECT team_id, link_token FROM lunch_pass').all() as { team_id: number; link_token: string }[];
const end = Date.now() + SECONDS * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function leader(row: { link_token: string }) {
  while (Date.now() < end) {
    await timed('pass', `/api/lunch/pass/${row.link_token}`);
    await sleep(20_000 - (Date.now() % 20_000) + 150); // all phones wake at the same instant
  }
}
async function scanners() {
  const gap = 1000 / SCAN_RATE;
  let i = 0;
  while (Date.now() < end) {
    const r = rows[i++ % rows.length];
    const code = mintCode(SECRET, r.team_id, Date.now());
    void timed('redeem', '/api/lunch/redeem', { method: 'POST', headers: { 'content-type': 'application/json', 'x-scanner-token': PIN }, body: JSON.stringify({ code, scanner: 'load' }) });
    await sleep(gap);
  }
}
async function admin() {
  while (Date.now() < end) {
    await timed('admin', '/api/admin/lunch', { headers: { authorization: `Bearer ${ADMIN}` } });
    await sleep(10_000);
  }
}
const lag: number[] = [];
let last = performance.now();
const lagTimer = setInterval(() => { const n = performance.now(); lag.push(n - last - 50); last = n; }, 50);

await Promise.all([...rows.map(leader), scanners(), admin()]);
await sleep(500);
clearInterval(lagTimer);

const pct = (a: number[], p: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((a.length * p) / 100))] : 0);
console.log(`\n${TEAMS} teams, ${SECONDS}s, scan rate ${SCAN_RATE}/s`);
for (const [name, s] of Object.entries(stats)) {
  if (name === 'warmup') continue;
  const codes = [...s.status].map(([k, v]) => `${k}:${v}`).join(' ');
  console.log(`${name.padEnd(7)} n=${String(s.ms.length).padEnd(5)} p50=${pct(s.ms, 50).toFixed(1)}ms p95=${pct(s.ms, 95).toFixed(1)}ms p99=${pct(s.ms, 99).toFixed(1)}ms max=${Math.max(0, ...s.ms).toFixed(1)}ms status[${codes}] networkFails=${s.fails}`);
}
console.log(`event-loop lag p99=${pct(lag, 99).toFixed(1)}ms max=${Math.max(0, ...lag).toFixed(1)}ms  rss=${(process.memoryUsage().rss / 1048576).toFixed(0)}MB`);
server.close();
db.close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
