import { afterEach, expect, test } from 'vitest';
import { PORTIONS_PER_TEAM, loadConfig } from '../src/config';
import { ensurePasses, lockPortions } from '../src/lunch';
import { ADMIN, passRow, startTestServer, teamId, type TestServer } from './helpers';

let s: TestServer | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

test('every team gets exactly 4 portions, whatever the environment says', () => {
  expect(PORTIONS_PER_TEAM).toBe(4);
  expect(loadConfig({}).lunchPortions).toBe(4);
  expect(loadConfig({ LUNCH_PORTIONS: '9' }).lunchPortions).toBe(4);
  expect(loadConfig({ LUNCH_PORTIONS: '0' }).lunchPortions).toBe(4);
});

test('new passes start with 4 portions', async () => {
  s = await startTestServer();
  ensurePasses(s.db, PORTIONS_PER_TEAM, s.clock.now);
  for (const name of ['Alpha', 'Bravo', 'Charlie']) {
    expect(passRow(s.db, teamId(s.db, name)).portions).toBe(4);
  }
});

test('there is no admin route that changes a team portions any more', async () => {
  s = await startTestServer();
  ensurePasses(s.db, PORTIONS_PER_TEAM, s.clock.now);
  const res = await fetch(`${s.base}/api/admin/lunch/alpha`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: JSON.stringify({ portions: 9 }),
  });
  expect(res.status).toBe(404);
  expect(passRow(s.db, teamId(s.db, 'Alpha')).portions).toBe(4);
});

test('an older edit is put back to 4, but never below what a team already ate', async () => {
  s = await startTestServer();
  ensurePasses(s.db, PORTIONS_PER_TEAM, s.clock.now);
  const alpha = teamId(s.db, 'Alpha');
  const bravo = teamId(s.db, 'Bravo');
  s.db.prepare('UPDATE lunch_pass SET portions = 9 WHERE team_id = ?').run(alpha);
  s.db.prepare('UPDATE lunch_pass SET portions = 9, used = 6 WHERE team_id = ?').run(bravo);
  lockPortions(s.db, PORTIONS_PER_TEAM);
  expect(passRow(s.db, alpha).portions).toBe(4);
  expect(passRow(s.db, bravo)).toMatchObject({ portions: 9, used: 6 });
});
