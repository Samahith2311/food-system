import 'dotenv/config';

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
    dbPath: env.DB_PATH || 'data/event.db',
    publicUrl: (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, ''),
    adminToken: env.ADMIN_TOKEN || '',
    lunchSecret: env.LUNCH_SECRET || '',
    lunchScannerToken: env.LUNCH_SCANNER_TOKEN || '',
    lunchPortions: intEnv(env.LUNCH_PORTIONS, 4) || 4,
  };
}
