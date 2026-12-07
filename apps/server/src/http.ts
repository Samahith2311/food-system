import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import type { Db } from './base';
import { getTeamByName } from './teams';

export type Method = 'get' | 'post' | 'put' | 'delete';

/** Constant-time string compare that does not leak the length of the expected value. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  const len = Math.max(ab.length, bb.length, 1);
  const pa = Buffer.alloc(len);
  const pb = Buffer.alloc(len);
  ab.copy(pa);
  bb.copy(pb);
  return timingSafeEqual(pa, pb) && ab.length === bb.length;
}

/** One handler shape for guards and routes, so arrow functions get typed req and res. */
export type Handler = (req: Request, res: Response, next: NextFunction) => unknown;

/** Route helper: registers a handler, sends its return value as JSON and turns throws into a 500. */
export function route(router: Router, method: Method, path: string, ...handlers: Handler[]): void {
  const last = handlers[handlers.length - 1];
  const guards = handlers.slice(0, -1) as unknown as RequestHandler[];
  router[method](path, ...guards, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await last(req, res, next);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (err) {
      console.error(`[http] ${method.toUpperCase()} ${path} failed`, err);
      if (!res.headersSent) res.status(500).json({ error: 'server_error' });
    }
  });
}

/** Session tokens handed out by the personal admin login (memory only, gone after a restart). */
const adminSessions = new Set<string>();

export function addAdminSession(): string {
  const token = randomBytes(24).toString('base64url');
  adminSessions.add(token);
  return token;
}

export function adminGuard(adminToken: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.header('authorization') || '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : req.header('x-admin-token') || '';
    const okToken = !!adminToken && safeEqual(given, adminToken);
    if (!okToken && !adminSessions.has(given)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}

export type Sessions = {
  create(teamId: number): string;
  teamIdOf(req: Request): number | null;
};

export function createSessions(): Sessions {
  const map = new Map<string, number>();
  return {
    create(teamId) {
      const token = randomBytes(24).toString('base64url');
      map.set(token, teamId);
      return token;
    },
    teamIdOf(req) {
      const header = req.header('authorization') || '';
      if (!header.startsWith('Bearer ')) return null;
      return map.get(header.slice(7)) ?? null;
    },
  };
}

/** Game login (stand-in for the real one): POST /api/login { teamName, password }. */
export function mountLogin(router: Router, db: Db, sessions: Sessions): void {
  route(router, 'post', '/api/login', (req, res) => {
    const teamName = String(req.body?.teamName ?? '');
    const password = String(req.body?.password ?? '');
    const team = getTeamByName(db, teamName);
    if (!team || !team.password || !safeEqual(password, team.password)) {
      res.status(401).json({ error: 'bad_login' });
      return;
    }
    return { token: sessions.create(team.id), teamName: team.name };
  });
}
