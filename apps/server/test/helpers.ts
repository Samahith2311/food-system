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
