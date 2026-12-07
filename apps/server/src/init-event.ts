// Run once before the event:  npm run init-event -w apps/server [-- teams.csv]
// Creates .env with random secrets if it is missing, and imports teams from a CSV
// (header: name,leader_email,password).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openDb } from './base';
import { loadConfig } from './config';
import { importTeams, type TeamInput } from './teams';

function randomSecret(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

/** Short and easy to type on a phone: 8 characters without look-alikes. */
function randomPin(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => alphabet[b & 31]).join('');
}
