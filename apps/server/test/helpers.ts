import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app';
import { openDb, type Db } from '../src/base';
import type { Config } from '../src/config';
import { importTeams } from '../src/teams';

export const SECRET = 'test-secret-0123456789abcdef-xyz';
export const PIN = 'PINTEST8';
export const ADMIN = 'admin-token-0123456789abcdef';

export type TestServer = {
  base: string;
  db: Db;
  cfg: Config;
  clock: { now: number };
  close: () => Promise<void>;
};

export async function startTestServer(over: Partial<Config> = {}, teams = ['Alpha', 'Bravo', 'Charlie']): Promise<TestServer> {
  const db = openDb(':memory:');
  importTeams(db, teams.map((name) => ({ name, leaderEmail: `${name.toLowerCase()}@example.org`, password: `pw-${name}` })));
  const cfg: Config = {
    port: 0,
    dbPath: ':memory:',
    publicUrl: 'https://event.example.net',
    adminToken: ADMIN,
    lunchSecret: SECRET,
    lunchScannerToken: PIN,
    lunchPortions: 4,
    ...over,
  };
  const clock = { now: 1_700_000_000_000 };
  const app = createApp({ db, cfg, now: () => clock.now });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, db, cfg, clock, close: () => new Promise((r) => server.close(() => r())) };
}
