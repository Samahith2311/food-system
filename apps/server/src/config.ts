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
