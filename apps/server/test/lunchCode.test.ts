import { expect, test } from 'vitest';
import { WINDOW_MS, mintCode, shortCode, verifyCode, verifyShortCode, windowOf } from '../src/lunchCode';

const SECRET = 'unit-test-secret-0123456789abcdef';
const T0 = 1_700_000_000_000;

test('code is valid in the window it was minted', () => {
  const code = mintCode(SECRET, 7, T0);
  const r = verifyCode(SECRET, code, T0 + 5_000);
  expect(r).toEqual({ ok: true, teamId: 7, window: windowOf(T0) });
});

test('code is still valid in the next (previous-for-verifier) window', () => {
  const code = mintCode(SECRET, 7, T0);
  const r = verifyCode(SECRET, code, T0 + WINDOW_MS);
  expect(r.ok).toBe(true);
});

test('code is rejected as expired after two windows', () => {
  const code = mintCode(SECRET, 7, T0);
  const r = verifyCode(SECRET, code, T0 + 2 * WINDOW_MS);
  expect(r).toMatchObject({ ok: false, reason: 'expired', teamId: 7 });
});

test('a tampered MAC is a bad code', () => {
  const code = mintCode(SECRET, 7, T0);
  const last = code.slice(-1);
  const tampered = code.slice(0, -1) + (last === 'A' ? 'B' : 'A');
  expect(verifyCode(SECRET, tampered, T0)).toMatchObject({ ok: false, reason: 'bad_code' });
});

test('changing the team id or using another secret fails', () => {
  const code = mintCode(SECRET, 7, T0);
  const parts = code.split('.');
  parts[1] = '8';
  expect(verifyCode(SECRET, parts.join('.'), T0)).toMatchObject({ ok: false, reason: 'bad_code' });
  expect(verifyCode('another-secret-0123456789abcdef', code, T0)).toMatchObject({ ok: false, reason: 'bad_code' });
});

test('malformed strings are bad codes and never throw', () => {
  const bad = ['', 'v1', 'v1.1.2', 'v2.1.2.AAAAAAAAAAAAAAAA', 'v1.x.2.AAAAAAAAAAAAAAAA', 'v1.1.2.short', 'v1.1.2.aaaaaaaaaaaaaaaa', 'a.b.c.d.e', ' '.repeat(100)];
  for (const s of bad) expect(verifyCode(SECRET, s, T0)).toMatchObject({ ok: false, reason: 'bad_code' });
  expect(verifyCode(SECRET, undefined as unknown as string, T0)).toMatchObject({ ok: false });
});

test('a code from the future window is not accepted', () => {
  const code = mintCode(SECRET, 7, T0 + 3 * WINDOW_MS);
  expect(verifyCode(SECRET, code, T0)).toMatchObject({ ok: false, reason: 'bad_code' });
});

test('short code round trip, no look-alike characters', () => {
  const w = windowOf(T0);
  const code = shortCode(SECRET, 12, w);
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  expect(verifyShortCode(SECRET, code, T0, [3, 12, 40])).toEqual({ ok: true, teamId: 12, window: w });
  expect(verifyShortCode(SECRET, code.toLowerCase().split('').join(' '), T0, [3, 12, 40])).toMatchObject({ ok: true, teamId: 12 });
  expect(verifyShortCode(SECRET, code, T0 + WINDOW_MS, [12])).toMatchObject({ ok: true });
  expect(verifyShortCode(SECRET, code, T0 + 5 * WINDOW_MS, [12])).toMatchObject({ ok: false, reason: 'expired' });
  expect(verifyShortCode(SECRET, 'ZZZZZZ', T0, [12])).toMatchObject({ ok: false, reason: 'bad_code' });
});
