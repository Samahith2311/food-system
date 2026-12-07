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
