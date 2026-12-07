import { config as loadDotenv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repo root (apps/server/src is three levels below it). .env and data/ live here, wherever npm was started. */
export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
loadDotenv({ path: resolve(ROOT_DIR, '.env') });

/** Every team gets exactly this many lunch portions. Fixed on purpose: no env setting, no admin editor. */
export const PORTIONS_PER_TEAM = 4;

export type Config = {
  port: number;
  dbPath: string;
  publicUrl: string;
  adminToken: string;
  lunchSecret: string;
  lunchScannerToken: string;
  lunchPortions: number;
};

function intEnv(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: intEnv(env.PORT, 3000),
    dbPath: env.DB_PATH === ':memory:' ? ':memory:' : resolve(ROOT_DIR, env.DB_PATH || 'data/event.db'),
    publicUrl: (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    adminToken: env.ADMIN_TOKEN || '',
    lunchSecret: env.LUNCH_SECRET || '',
    lunchScannerToken: env.LUNCH_SCANNER_TOKEN || '',
    lunchPortions: PORTIONS_PER_TEAM,
  };
}

const EXAMPLE_VALUES = ['change-me', 'changeme', 'change_me', 'example', 'your-secret', 'replace-me', 'secret', 'password'];

/** Same style of check as ADMIN_TOKEN: missing, too short or an example value. */
export function secretProblem(name: string, value: string, minLength = 16): string | null {
  if (!value) return `${name} is missing`;
  const v = value.trim().toLowerCase();
  if (v.length < minLength) return `${name} is too short (use at least ${minLength} characters)`;
  if (EXAMPLE_VALUES.some((e) => v.includes(e))) return `${name} is still an example value`;
  return null;
}

/** Returns a human readable reason when lunch routes must not start, else null. */
export function lunchConfigProblem(cfg: Config): string | null {
  return (
    secretProblem('LUNCH_SECRET', cfg.lunchSecret) ||
    secretProblem('LUNCH_SCANNER_TOKEN', cfg.lunchScannerToken, 8) ||
    (cfg.lunchSecret === cfg.lunchScannerToken ? 'LUNCH_SECRET and LUNCH_SCANNER_TOKEN must differ' : null)
  );
}
