import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import type { Db } from './base';
import { getTeamByName } from './teams';

export type Method = 'get' | 'post' | 'put' | 'delete';
