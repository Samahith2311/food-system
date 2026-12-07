// Live Pass lunch coupons. Everything lunch related lives in lunch*.ts files so a lunch
// problem can never touch the game rooms: every route catches and logs its own errors.
import { randomBytes } from 'node:crypto';
import type { Express, NextFunction, Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import type { Db } from './base';
import { adminGuard, route, safeEqual, type Sessions } from './http';
import type { Config } from './config';
import { lunchConfigProblem } from './config';
import { getTeamById, getTeamByKey, listTeams } from './teams';
import {
  WINDOW_MS,
  mintCode,
  shortCode,
  verifyCode,
  verifyShortCode,
  windowEndMs,
  windowOf,
} from './lunchCode';

export type LunchCtx = {
  db: Db;
  cfg: Config;
  sessions: Sessions;
  now: () => number;
};

export function initLunchSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lunch_pass (
      team_id INTEGER PRIMARY KEY,
      link_token TEXT NOT NULL UNIQUE,
      portions INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
  `);
}

export function initLunchScansSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lunch_scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id INTEGER,
      at INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('scan','manual','undo')),
      count INTEGER NOT NULL DEFAULT 0,
      scanner TEXT NOT NULL DEFAULT '',
      ok INTEGER NOT NULL DEFAULT 0,
      reason TEXT,
      undone_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS lunch_scans_team_at ON lunch_scans (team_id, at);
  `);
}

/** Create both lunch tables. Safe to call on every start (same SQLite file, so backups cover them). */
export function initLunch(db: Db): void {
  initLunchSchema(db);
  initLunchScansSchema(db);
}

/** Lazily create a pass row for every team that has none (also teams imported later). One statement. */
export function ensurePasses(db: Db, defaultPortions: number, nowMs: number): void {
  db.prepare(
    `INSERT INTO lunch_pass (team_id, link_token, portions, used, updated_at)
     SELECT id, lower(hex(randomblob(16))), ?, 0, ?
     FROM teams WHERE id NOT IN (SELECT team_id FROM lunch_pass)`,
  ).run(defaultPortions, nowMs);
}

export type PassRow = {
  team_id: number;
  link_token: string;
  portions: number;
  used: number;
  updated_at: number;
  team_name: string;
};

export function getPassByToken(db: Db, token: string): PassRow | undefined {
  return db
    .prepare(
      `SELECT p.*, t.name AS team_name FROM lunch_pass p JOIN teams t ON t.id = p.team_id WHERE p.link_token = ?`,
    )
    .get(token) as PassRow | undefined;
}

export function getPassByTeam(db: Db, teamId: number): PassRow | undefined {
  return db
    .prepare(`SELECT p.*, t.name AS team_name FROM lunch_pass p JOIN teams t ON t.id = p.team_id WHERE p.team_id = ?`)
    .get(teamId) as PassRow | undefined;
}

export function lastScanAt(db: Db, teamId: number): number | null {
  const row = db
    .prepare(
      `SELECT MAX(at) AS at FROM lunch_scans
       WHERE team_id = ? AND ok = 1 AND kind IN ('scan','manual') AND undone_by IS NULL`,
    )
    .get(teamId) as { at: number | null };
  return row.at ?? null;
}

export type ScanLog = {
  teamId: number | null;
  at: number;
  kind: 'scan' | 'manual' | 'undo';
  count: number;
  scanner: string;
  ok: boolean;
  reason?: string | null;
};

/** Every redeem attempt, good or bad, is logged. Returns the new scan id. */
export function logScan(db: Db, s: ScanLog): number {
  const r = db
    .prepare(`INSERT INTO lunch_scans (team_id, at, kind, count, scanner, ok, reason) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(s.teamId, s.at, s.kind, s.count, s.scanner, s.ok ? 1 : 0, s.reason ?? null);
  return Number(r.lastInsertRowid);
}

export type RateLimiter = {
  /** Returns 0 when allowed, else the number of seconds to wait. */
  hit(key: string, nowMs: number): number;
};

/** Sliding window limiter kept in memory (max hits per window per key). */
export function createRateLimiter(max: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    hit(key, nowMs) {
      const recent = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return Math.max(1, Math.ceil((recent[0] + windowMs - nowMs) / 1000));
      }
      recent.push(nowMs);
      hits.set(key, recent);
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => nowMs - t < windowMs)) hits.delete(k);
      return 0;
    },
  };
}

export const PASS_RATE_MAX = 6;
export const PASS_RATE_WINDOW_MS = 60_000;

export type PassPayload = {
  teamName: string;
  portions: number;
  used: number;
  code: string;
  shortCode: string;
  serverNow: number;
  validUntil: number;
};

export function buildPassPayload(cfg: Config, pass: PassRow, nowMs: number): PassPayload {
  return {
    teamName: pass.team_name,
    portions: pass.portions,
    used: pass.used,
    code: mintCode(cfg.lunchSecret, pass.team_id, nowMs),
    shortCode: shortCode(cfg.lunchSecret, pass.team_id, windowOf(nowMs)),
    serverNow: nowMs,
    validUntil: windowEndMs(nowMs),
  };
}

function noStore(res: Response): void {
  res.set('Cache-Control', 'no-store, max-age=0');
  res.set('Pragma', 'no-cache');
}

/** Lunch routes never throw into the app: they log and answer 500 for the lunch request only. */
function lunchRoute(
  router: Router,
  method: 'get' | 'post' | 'put',
  path: string,
  ...handlers: Array<RequestHandler | ((req: Request, res: Response) => unknown)>
): void {
  route(router, method, path, ...handlers);
}

function mountPassRoutes(router: Router, ctx: LunchCtx, limiter: RateLimiter): void {
  lunchRoute(router, 'get', '/api/lunch/pass/:linkToken', (req, res) => {
    noStore(res);
    const token = String(req.params.linkToken || '').slice(0, 80);
    const now = ctx.now();
    const wait = limiter.hit(`pass:${token}`, now);
    if (wait) {
      res.set('Retry-After', String(wait));
      res.status(429).json({ error: 'rate_limited', retryAfter: wait });
      return;
    }
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, now);
    const pass = getPassByToken(ctx.db, token);
    if (!pass) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    return buildPassPayload(ctx.cfg, pass, now);
  });
}

function mountMeRoute(router: Router, ctx: LunchCtx, limiter: RateLimiter): void {
  lunchRoute(router, 'get', '/api/lunch/me', (req, res) => {
    noStore(res);
    const teamId = ctx.sessions.teamIdOf(req);
    if (teamId === null) {
      res.status(401).json({ error: 'not_logged_in' });
      return;
    }
    const now = ctx.now();
    const wait = limiter.hit(`me:${teamId}`, now);
    if (wait) {
      res.set('Retry-After', String(wait));
      res.status(429).json({ error: 'rate_limited', retryAfter: wait });
      return;
    }
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, now);
    const pass = getPassByTeam(ctx.db, teamId);
    if (!pass) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    return buildPassPayload(ctx.cfg, pass, now);
  });
}

/** Volunteer PIN in the x-scanner-token header (LUNCH_SCANNER_TOKEN). */
function scannerGuard(cfg: Config): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const given = req.header('x-scanner-token') || '';
    if (!safeEqual(given, cfg.lunchScannerToken)) {
      console.warn('[lunch] scanner request with a bad PIN');
      res.status(401).json({ ok: false, reason: 'bad_pin' });
      return;
    }
    next();
  };
}

const MAX_COUNT = 50;

/** count defaults to 1; returns null when it is not a whole number from 1 to 50. */
export function parseCount(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return 1;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COUNT ? n : null;
}

export function parseScanner(value: unknown): string {
  return String(value ?? '').trim().slice(0, 40) || 'unnamed';
}

export type RedeemOk = {
  ok: true;
  scanId: number;
  teamName: string;
  portions: number;
  used: number;
  left: number;
};

export type RedeemFail = {
  ok: false;
  reason: 'expired' | 'bad_code' | 'no_portions_left' | 'no_team' | 'ambiguous';
  lastScanAt: number | null;
  teamName?: string;
  left?: number;
  matches?: string[];
};

export type RedeemResult = RedeemOk | RedeemFail;

/**
 * Take `count` portions for a team. The check and the write are ONE statement, so two phones
 * redeeming the last portion at the same time can never push used above portions.
 */
export function takePortions(
  ctx: LunchCtx,
  teamId: number,
  count: number,
  scanner: string,
  kind: 'scan' | 'manual',
  note?: string,
): RedeemResult {
  const now = ctx.now();
  const row = ctx.db
    .prepare(
      `UPDATE lunch_pass SET used = used + ?, updated_at = ?
       WHERE team_id = ? AND used + ? <= portions
       RETURNING used, portions`,
    )
    .get(count, now, teamId, count) as { used: number; portions: number } | undefined;
  const pass = getPassByTeam(ctx.db, teamId);
  const teamName = pass?.team_name ?? '';
  if (row) {
    const scanId = logScan(ctx.db, { teamId, at: now, kind, count, scanner, ok: true, reason: note });
    return { ok: true, scanId, teamName, portions: row.portions, used: row.used, left: row.portions - row.used };
  }
  const last = lastScanAt(ctx.db, teamId);
  logScan(ctx.db, { teamId, at: now, kind, count, scanner, ok: false, reason: 'no_portions_left' });
  const left = pass ? Math.max(0, pass.portions - pass.used) : 0;
  return { ok: false, reason: 'no_portions_left', lastScanAt: last, teamName, left };
}

function failFor(ctx: LunchCtx, reason: 'expired' | 'bad_code', teamId: number | undefined, scanner: string, kind: 'scan' | 'manual', count: number): RedeemFail {
  const now = ctx.now();
  const known = teamId !== undefined && !!getTeamById(ctx.db, teamId);
  logScan(ctx.db, { teamId: known ? teamId! : null, at: now, kind, count, scanner, ok: false, reason });
  return { ok: false, reason, lastScanAt: known ? lastScanAt(ctx.db, teamId!) : null };
}

function mountRedeemRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'post', '/api/lunch/redeem', scannerGuard(ctx.cfg), (req, res) => {
    noStore(res);
    const count = parseCount(req.body?.count);
    if (count === null) {
      res.status(400).json({ ok: false, reason: 'bad_request' });
      return;
    }
    const scanner = parseScanner(req.body?.scanner);
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    const verdict = verifyCode(ctx.cfg.lunchSecret, String(req.body?.code ?? ''), ctx.now());
    if (!verdict.ok) return failFor(ctx, verdict.reason, verdict.teamId, scanner, 'scan', count);
    if (!getTeamById(ctx.db, verdict.teamId)) return failFor(ctx, 'bad_code', undefined, scanner, 'scan', count);
    return takePortions(ctx, verdict.teamId, count, scanner, 'scan');
  });
}

export function findTeamsByQuery(db: Db, query: string): Array<{ id: number; name: string }> {
  const q = query.trim().slice(0, 60);
  if (!q) return [];
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  return db
    .prepare(`SELECT id, name FROM teams WHERE name LIKE ? ESCAPE '\\' ORDER BY name COLLATE NOCASE LIMIT 10`)
    .all(like) as Array<{ id: number; name: string }>;
}

function redeemByTeamQuery(ctx: LunchCtx, query: string, count: number, scanner: string): RedeemResult {
  const matches = findTeamsByQuery(ctx.db, query);
  const exact = matches.filter((m) => m.name.toLowerCase() === query.trim().toLowerCase());
  const pick = exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
  if (!pick) {
    const reason = matches.length === 0 ? 'no_team' : 'ambiguous';
    logScan(ctx.db, { teamId: null, at: ctx.now(), kind: 'manual', count, scanner, ok: false, reason });
    return { ok: false, reason, lastScanAt: null, matches: matches.map((m) => m.name) };
  }
  return takePortions(ctx, pick.id, count, scanner, 'manual', 'team_search');
}

function redeemByShortCode(ctx: LunchCtx, input: string, count: number, scanner: string): RedeemResult {
  const ids = listTeams(ctx.db).map((t) => t.id);
  const verdict = verifyShortCode(ctx.cfg.lunchSecret, input, ctx.now(), ids);
  if (!verdict.ok) return failFor(ctx, verdict.reason, verdict.teamId, scanner, 'scan', count);
  return takePortions(ctx, verdict.teamId, count, scanner, 'scan', 'short_code');
}

function mountManualRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'post', '/api/lunch/redeem-manual', scannerGuard(ctx.cfg), (req, res) => {
    noStore(res);
    const count = parseCount(req.body?.count);
    if (count === null) {
      res.status(400).json({ ok: false, reason: 'bad_request' });
      return;
    }
    const scanner = parseScanner(req.body?.scanner);
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    if (typeof req.body?.shortCode === 'string' && req.body.shortCode.trim()) {
      return redeemByShortCode(ctx, req.body.shortCode, count, scanner);
    }
    if (typeof req.body?.teamQuery === 'string' && req.body.teamQuery.trim()) {
      return redeemByTeamQuery(ctx, req.body.teamQuery, count, scanner);
    }
    res.status(400).json({ ok: false, reason: 'bad_request' });
  });
}

export type UndoResult =
  | { ok: true; teamName: string; portions: number; used: number; left: number }
  | { ok: false; reason: 'not_found' | 'already_undone' | 'not_undoable' };

/**
 * Reverse one successful scan, once. The claim (undone_by IS NULL -> undo id) is a single UPDATE,
 * so two undo taps cannot both succeed; everything runs in one transaction.
 */
export function undoScan(ctx: LunchCtx, scanId: number, scanner: string): UndoResult {
  const now = ctx.now();
  const tx = ctx.db.transaction((): UndoResult => {
    const scan = ctx.db.prepare('SELECT id, team_id, count, kind, ok, undone_by FROM lunch_scans WHERE id = ?').get(scanId) as
      | { id: number; team_id: number | null; count: number; kind: string; ok: number; undone_by: number | null }
      | undefined;
    if (!scan) return { ok: false, reason: 'not_found' };
    if (scan.kind === 'undo' || !scan.ok || scan.team_id === null) return { ok: false, reason: 'not_undoable' };
    const undoId = logScan(ctx.db, { teamId: scan.team_id, at: now, kind: 'undo', count: scan.count, scanner, ok: true, reason: `undo of ${scanId}` });
    const claimed = ctx.db.prepare('UPDATE lunch_scans SET undone_by = ? WHERE id = ? AND undone_by IS NULL').run(undoId, scanId);
    if (claimed.changes !== 1) throw new UndoRollback('already_undone');
    const back = ctx.db
      .prepare('UPDATE lunch_pass SET used = used - ?, updated_at = ? WHERE team_id = ? AND used >= ? RETURNING used, portions')
      .get(scan.count, now, scan.team_id, scan.count) as { used: number; portions: number } | undefined;
    if (!back) throw new UndoRollback('not_undoable');
    const name = getPassByTeam(ctx.db, scan.team_id)?.team_name ?? '';
    return { ok: true, teamName: name, portions: back.portions, used: back.used, left: back.portions - back.used };
  });
  try {
    return tx();
  } catch (err) {
    if (err instanceof UndoRollback) return { ok: false, reason: err.reason };
    throw err;
  }
}

class UndoRollback extends Error {
  constructor(public reason: 'already_undone' | 'not_undoable') {
    super(reason);
  }
}

function mountUndoRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'post', '/api/lunch/undo', scannerGuard(ctx.cfg), (req, res) => {
    noStore(res);
    const scanId = Number(req.body?.scanId);
    if (!Number.isInteger(scanId) || scanId < 1) {
      res.status(400).json({ ok: false, reason: 'bad_request' });
      return;
    }
    return undoScan(ctx, scanId, parseScanner(req.body?.scanner));
  });
}

/** Scanner helper: search team names for the manual path (also used to check the PIN). */
function mountSearchRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'get', '/api/lunch/search', scannerGuard(ctx.cfg), (req, res) => {
    noStore(res);
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    const matches = findTeamsByQuery(ctx.db, String(req.query.q ?? ''));
    return {
      ok: true,
      teams: matches.map((m) => {
        const p = getPassByTeam(ctx.db, m.id);
        return { name: m.name, left: p ? Math.max(0, p.portions - p.used) : 0 };
      }),
    };
  });
}

export type AdminTeamRow = {
  teamKey: string;
  teamName: string;
  leaderEmail: string;
  used: number;
  portions: number;
  lastScanAt: number | null;
  scans: number;
  manualScans: number;
};

export function adminOverview(db: Db): AdminTeamRow[] {
  const rows = db
    .prepare(
      `SELECT t.key AS teamKey, t.name AS teamName, t.leader_email AS leaderEmail, p.used, p.portions,
        (SELECT MAX(at) FROM lunch_scans s WHERE s.team_id = t.id AND s.ok = 1 AND s.kind IN ('scan','manual') AND s.undone_by IS NULL) AS lastScanAt,
        (SELECT COUNT(*) FROM lunch_scans s WHERE s.team_id = t.id AND s.ok = 1 AND s.kind IN ('scan','manual') AND s.undone_by IS NULL) AS scans,
        (SELECT COUNT(*) FROM lunch_scans s WHERE s.team_id = t.id AND s.ok = 1 AND s.kind = 'manual' AND s.undone_by IS NULL) AS manualScans
       FROM teams t JOIN lunch_pass p ON p.team_id = t.id
       ORDER BY t.name COLLATE NOCASE`,
    )
    .all() as AdminTeamRow[];
  return rows;
}

export function recentScans(db: Db, limit = 40) {
  return db
    .prepare(
      `SELECT s.id, s.at, t.name AS teamName, s.kind, s.count, s.scanner, s.ok, s.reason, s.undone_by AS undoneBy
       FROM lunch_scans s LEFT JOIN teams t ON t.id = s.team_id
       ORDER BY s.id DESC LIMIT ?`,
    )
    .all(limit);
}

function mountAdminOverviewRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'get', '/api/admin/lunch', adminGuard(ctx.cfg.adminToken), (_req, res) => {
    noStore(res);
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    const teams = adminOverview(ctx.db);
    return {
      defaultPortions: ctx.cfg.lunchPortions,
      totals: {
        eaten: teams.reduce((n, t) => n + t.used, 0),
        portions: teams.reduce((n, t) => n + t.portions, 0),
        teamsEaten: teams.filter((t) => t.used > 0).length,
        teams: teams.length,
      },
      teams,
      recent: recentScans(ctx.db),
    };
  });
}

function mountAdminPortionsRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'put', '/api/admin/lunch/:teamKey', adminGuard(ctx.cfg.adminToken), (req, res) => {
    const team = getTeamByKey(ctx.db, String(req.params.teamKey));
    const portions = Number(req.body?.portions);
    if (!team) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    if (!Number.isInteger(portions) || portions < 0 || portions > MAX_COUNT) {
      res.status(400).json({ error: 'bad_portions' });
      return;
    }
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    const r = ctx.db
      .prepare('UPDATE lunch_pass SET portions = ?, updated_at = ? WHERE team_id = ? AND used <= ?')
      .run(portions, ctx.now(), team.id, portions);
    if (r.changes !== 1) {
      res.status(409).json({ error: 'below_used' });
      return;
    }
    return { ok: true, teamKey: team.key, portions };
  });
}

function mountAdminRelinkRoute(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'post', '/api/admin/lunch/:teamKey/relink', adminGuard(ctx.cfg.adminToken), (req, res) => {
    const team = getTeamByKey(ctx.db, String(req.params.teamKey));
    if (!team) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    const token = randomBytes(16).toString('hex');
    ctx.db.prepare('UPDATE lunch_pass SET link_token = ?, updated_at = ? WHERE team_id = ?').run(token, ctx.now(), team.id);
    return { ok: true, teamKey: team.key, link: `${ctx.cfg.publicUrl}/lunch/${token}` };
  });
}

/** One CSV cell. A leading = + - @ is neutralised so a team name cannot become a spreadsheet formula. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvRow(cells: unknown[]): string {
  return cells.map(csvCell).join(',');
}

export function linksCsv(db: Db, publicUrl: string): string {
  const rows = db
    .prepare(
      `SELECT t.name, t.leader_email AS email, p.link_token AS token
       FROM teams t JOIN lunch_pass p ON p.team_id = t.id ORDER BY t.name COLLATE NOCASE`,
    )
    .all() as Array<{ name: string; email: string; token: string }>;
  const lines = [csvRow(['team_name', 'leader_email', 'link'])];
  for (const r of rows) lines.push(csvRow([r.name, r.email, `${publicUrl}/lunch/${r.token}`]));
  return lines.join('\n') + '\n';
}

export function scansCsv(db: Db): string {
  const rows = db
    .prepare(
      `SELECT s.id, s.at, t.name AS team, s.kind, s.count, s.scanner, s.ok, s.reason, s.undone_by AS undoneBy
       FROM lunch_scans s LEFT JOIN teams t ON t.id = s.team_id ORDER BY s.id`,
    )
    .all() as Array<Record<string, unknown>>;
  const lines = [csvRow(['id', 'time', 'team_name', 'kind', 'count', 'scanner', 'ok', 'reason', 'undone_by'])];
  for (const r of rows) {
    lines.push(csvRow([r.id, new Date(Number(r.at)).toISOString(), r.team, r.kind, r.count, r.scanner, r.ok, r.reason, r.undoneBy]));
  }
  return lines.join('\n') + '\n';
}

function sendCsv(res: Response, filename: string, body: string): void {
  noStore(res);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
}

function mountAdminCsvRoutes(router: Router, ctx: LunchCtx): void {
  lunchRoute(router, 'get', '/api/admin/lunch/links.csv', adminGuard(ctx.cfg.adminToken), (_req, res) => {
    ensurePasses(ctx.db, ctx.cfg.lunchPortions, ctx.now());
    sendCsv(res, 'links.csv', linksCsv(ctx.db, ctx.cfg.publicUrl));
  });
  lunchRoute(router, 'get', '/api/admin/lunch/scans.csv', adminGuard(ctx.cfg.adminToken), (_req, res) => {
    sendCsv(res, 'scans.csv', scansCsv(ctx.db));
  });
}

/**
 * Entry point for the host app. Lunch is fenced off: any problem here is logged and never
 * reaches the game routes or rooms.
 */
export function mountLunch(app: Express, ctx: LunchCtx): void {
  try {
    initLunch(ctx.db);
    const router = express.Router();
    const problem = lunchConfigProblem(ctx.cfg);
    if (problem) {
      console.error(`[lunch] routes disabled: ${problem}`);
      router.use(['/api/lunch', '/api/admin/lunch'], (_req, res) => {
        res.status(503).json({ error: 'lunch_disabled', problem });
      });
      app.use(router);
      return;
    }
    const passLimiter = createRateLimiter(PASS_RATE_MAX, PASS_RATE_WINDOW_MS);
    mountPassRoutes(router, ctx, passLimiter);
    mountMeRoute(router, ctx, passLimiter);
    mountRedeemRoute(router, ctx);
    mountManualRoute(router, ctx);
    mountUndoRoute(router, ctx);
    mountSearchRoute(router, ctx);
    mountAdminOverviewRoute(router, ctx);
    mountAdminPortionsRoute(router, ctx);
    mountAdminRelinkRoute(router, ctx);
    mountAdminCsvRoutes(router, ctx);
    app.use(router);
    console.log('[lunch] routes mounted');
  } catch (err) {
    console.error('[lunch] failed to mount, lunch is off but the game keeps running', err);
  }
}
