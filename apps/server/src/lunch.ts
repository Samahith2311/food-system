// Live Pass lunch coupons. Everything lunch related lives in lunch*.ts files so a lunch
// problem can never touch the game rooms: every route catches and logs its own errors.
import { randomBytes } from 'node:crypto';
import type { Express, Request, Response, Router } from 'express';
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
