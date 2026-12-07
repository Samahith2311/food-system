// Pure helpers for the Live Pass codes. No I/O, no clock: the caller passes nowMs.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const WINDOW_MS = 20_000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// 32 symbols without 0 O 1 I, so a code typed from a screen is hard to misread.
const SHORT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAC_BYTES = 10;

export function windowOf(nowMs: number): number {
  return Math.floor(nowMs / WINDOW_MS);
}

/** End of the window that contains nowMs: when a displayed code should stop being shown. */
export function windowEndMs(nowMs: number): number {
  return (windowOf(nowMs) + 1) * WINDOW_MS;
}

export function base32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function macFor(secret: string, teamId: number, window: number): string {
  const digest = createHmac('sha256', secret).update(`v1.${teamId}.${window}`).digest();
  return base32(digest.subarray(0, MAC_BYTES));
}

export function mintCode(secret: string, teamId: number, nowMs: number): string {
  const window = windowOf(nowMs);
  return `v1.${teamId}.${window}.${macFor(secret, teamId, window)}`;
}

export type VerifyResult =
  | { ok: true; teamId: number; window: number }
  | { ok: false; reason: 'bad_code' | 'expired'; teamId?: number };

function parseCode(code: string): { teamId: number; window: number; mac: string } | null {
  if (typeof code !== 'string' || code.length > 80) return null;
  const parts = code.trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  if (!/^\d{1,9}$/.test(parts[1]) || !/^\d{1,12}$/.test(parts[2])) return null;
  if (!/^[A-Z2-7]{16}$/.test(parts[3])) return null;
  return { teamId: Number(parts[1]), window: Number(parts[2]), mac: parts[3] };
}

function macEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Accepts the current and the previous window only (about 40 s at most). */
export function verifyCode(secret: string, code: string, nowMs: number): VerifyResult {
  const parsed = parseCode(code);
  if (!parsed) return { ok: false, reason: 'bad_code' };
  const expected = macFor(secret, parsed.teamId, parsed.window);
  if (!macEquals(parsed.mac, expected)) return { ok: false, reason: 'bad_code' };
  const current = windowOf(nowMs);
  if (parsed.window > current) return { ok: false, reason: 'bad_code' };
  if (parsed.window < current - 1) return { ok: false, reason: 'expired', teamId: parsed.teamId };
  return { ok: true, teamId: parsed.teamId, window: parsed.window };
}

/** 6 characters shown under the QR so a volunteer can type it. */
export function shortCode(secret: string, teamId: number, window: number): string {
  const digest = createHmac('sha256', secret).update(`s1.${teamId}.${window}`).digest();
  let out = '';
  for (let i = 0; i < 6; i++) out += SHORT_ALPHABET[digest[i] & 31];
  return out;
}

export function normalizeShortCode(input: string): string {
  return String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export type ShortVerifyResult =
  | { ok: true; teamId: number; window: number }
  | { ok: false; reason: 'bad_code' | 'expired'; teamId?: number };

/** Find which team a typed short code belongs to (current or previous window). */
export function verifyShortCode(secret: string, input: string, nowMs: number, teamIds: number[]): ShortVerifyResult {
  const wanted = normalizeShortCode(input);
  if (wanted.length !== 6) return { ok: false, reason: 'bad_code' };
  const current = windowOf(nowMs);
  for (const teamId of teamIds) {
    for (let age = 0; age <= 1; age++) {
      if (macEquals(shortCode(secret, teamId, current - age), wanted)) {
        return { ok: true, teamId, window: current - age };
      }
    }
  }
  // Tell a stale code apart from a made-up one by looking a little further back.
  for (const teamId of teamIds) {
    for (let age = 2; age <= 15; age++) {
      if (macEquals(shortCode(secret, teamId, current - age), wanted)) {
        return { ok: false, reason: 'expired', teamId };
      }
    }
  }
  return { ok: false, reason: 'bad_code' };
}
