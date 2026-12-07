import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './base';
import type { Config } from './config';
import { createSessions, mountLogin, route, adminGuard } from './http';
import { mountAdminLogin } from './adminAccounts';
import { mountLunch } from './lunch';
import { importTeams } from './teams';

export type AppDeps = { db: Db; cfg: Config; now?: () => number };

export function createApp({ db, cfg, now = Date.now }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback'); // Funnel or a tunnel connects from this machine, so req.ip is the real phone
  app.use(express.json({ limit: '100kb' }));
  const sessions = createSessions();
  const router = express.Router();

  route(router, 'get', '/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    db.prepare('SELECT 1').get(); // throws (-> 500) if the database is not usable
    return { ok: true, uptimeSec: Math.round(process.uptime()) };
  });
  mountLogin(router, db, sessions);
  mountAdminLogin(router, db, now);

  // Stand-in for the game's team import: POST /api/admin/teams { teams: [{ name, leaderEmail, password }] }
  route(router, 'post', '/api/admin/teams', adminGuard(cfg.adminToken), (req) => {
    const rows = Array.isArray(req.body?.teams) ? req.body.teams : [];
    return { ok: true, added: importTeams(db, rows) };
  });
  app.use(router);

  mountLunch(app, { db, cfg, sessions, now });
  return app;
}

/** Serve the built client and fall back to index.html so path routes like /lunch/scan work. */
export function mountClient(app: Express): void {
  const dist = join(dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (!existsSync(dist)) return;
  // Hashed build files never change, so phones keep them; index.html is always re-checked.
  app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }));
  app.use(express.static(dist, { maxAge: 0 }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

export function mountErrorHandler(app: Express): void {
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status: number }).status) : 500;
    if (status >= 500) console.error('[http] unhandled', err);
    if (!res.headersSent) res.status(status >= 400 && status < 600 ? status : 500).json({ error: status === 400 ? 'bad_request' : 'server_error' });
  });
}
