import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './base';
import type { Config } from './config';
import { createSessions, mountLogin, route, adminGuard } from './http';
import { mountLunch } from './lunch';
import { importTeams } from './teams';

export type AppDeps = { db: Db; cfg: Config; now?: () => number };
