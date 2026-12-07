import { afterEach, expect, test } from 'vitest';
import { PASS_RATE_MAX, ensurePasses } from '../src/lunch';
import { passRow, startTestServer, teamId, type TestServer } from './helpers';

let s: TestServer | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

test('the pass endpoint allows PASS_RATE_MAX requests a minute per link token, then answers 429', async () => {
  s = await startTestServer();
  ensurePasses(s.db, 4, s.clock.now);
  const token = passRow(s.db, teamId(s.db, 'Alpha')).link_token;
  const other = passRow(s.db, teamId(s.db, 'Bravo')).link_token;
  const get = (t: string) => fetch(`${s!.base}/api/lunch/pass/${t}`);

  for (let i = 0; i < PASS_RATE_MAX; i++) expect((await get(token)).status).toBe(200);
  const blocked = await get(token);
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await get(other)).status).toBe(200);

  s.clock.now += 61_000;
  expect((await get(token)).status).toBe(200);
});
