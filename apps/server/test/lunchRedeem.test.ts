import { afterEach, expect, test } from 'vitest';
import { ensurePasses } from '../src/lunch';
import { mintCode } from '../src/lunchCode';
import { PIN, SECRET, passRow, post, startTestServer, teamId, type TestServer } from './helpers';

let s: TestServer | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function setup(): Promise<TestServer> {
  s = await startTestServer();
  ensurePasses(s.db, 4, s.clock.now);
  return s;
}

function codeFor(server: TestServer, name: string): string {
  return mintCode(SECRET, teamId(server.db, name), server.clock.now);
}

test('redeem takes one portion and reports what is left', async () => {
  const srv = await setup();
  const r = await post(srv, '/api/lunch/redeem', { code: codeFor(srv, 'Alpha'), scanner: 'Asha' });
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ ok: true, teamName: 'Alpha', portions: 4, used: 1, left: 3 });
  expect(passRow(srv.db, teamId(srv.db, 'Alpha')).used).toBe(1);
});

test('two concurrent redeems for the last portion never exceed the total', async () => {
  const srv = await setup();
  const id = teamId(srv.db, 'Bravo');
  srv.db.prepare('UPDATE lunch_pass SET used = 3 WHERE team_id = ?').run(id);
  const code = codeFor(srv, 'Bravo');
  const results = await Promise.all([
    post(srv, '/api/lunch/redeem', { code, scanner: 'phone1' }),
    post(srv, '/api/lunch/redeem', { code, scanner: 'phone2' }),
  ]);
  const oks = results.filter((r) => r.body.ok === true);
  const fails = results.filter((r) => r.body.ok === false);
  expect(oks).toHaveLength(1);
  expect(fails).toHaveLength(1);
  expect(fails[0].body.reason).toBe('no_portions_left');
  expect(passRow(srv.db, id).used).toBe(4);
});

test('count larger than what is left is refused and changes nothing', async () => {
  const srv = await setup();
  const id = teamId(srv.db, 'Alpha');
  srv.db.prepare('UPDATE lunch_pass SET used = 2 WHERE team_id = ?').run(id);
  const r = await post(srv, '/api/lunch/redeem', { code: codeFor(srv, 'Alpha'), count: 3, scanner: 'Asha' });
  expect(r.body).toMatchObject({ ok: false, reason: 'no_portions_left', left: 2 });
  expect(passRow(srv.db, id).used).toBe(2);
  const ok = await post(srv, '/api/lunch/redeem', { code: codeFor(srv, 'Alpha'), count: 2, scanner: 'Asha' });
  expect(ok.body).toMatchObject({ ok: true, used: 4, left: 0 });
});

test('undo restores the portions exactly once', async () => {
  const srv = await setup();
  const id = teamId(srv.db, 'Alpha');
  const first = await post(srv, '/api/lunch/redeem', { code: codeFor(srv, 'Alpha'), count: 2, scanner: 'Asha' });
  expect(passRow(srv.db, id).used).toBe(2);
  const undo = await post(srv, '/api/lunch/undo', { scanId: first.body.scanId, scanner: 'Asha' });
  expect(undo.body).toMatchObject({ ok: true, used: 0, left: 4 });
  const again = await post(srv, '/api/lunch/undo', { scanId: first.body.scanId, scanner: 'Asha' });
  expect(again.body).toMatchObject({ ok: false, reason: 'already_undone' });
  expect(passRow(srv.db, id).used).toBe(0);
  const undoRows = srv.db.prepare("SELECT COUNT(*) AS n FROM lunch_scans WHERE kind = 'undo'").get() as { n: number };
  expect(undoRows.n).toBe(1);
});

test('an expired code is refused with the expired reason', async () => {
  const srv = await setup();
  const code = codeFor(srv, 'Alpha');
  srv.clock.now += 41_000;
  const r = await post(srv, '/api/lunch/redeem', { code, scanner: 'Asha' });
  expect(r.body).toMatchObject({ ok: false, reason: 'expired' });
  expect(passRow(srv.db, teamId(srv.db, 'Alpha')).used).toBe(0);
});

test('a wrong or missing scanner PIN is refused', async () => {
  const srv = await setup();
  const code = codeFor(srv, 'Alpha');
  const wrong = await post(srv, '/api/lunch/redeem', { code, scanner: 'x' }, 'WRONGPIN');
  const none = await post(srv, '/api/lunch/redeem', { code, scanner: 'x' }, null);
  expect(wrong.status).toBe(401);
  expect(none.status).toBe(401);
  expect(passRow(srv.db, teamId(srv.db, 'Alpha')).used).toBe(0);
});

test('team search is logged as manual, a short code is verified like a QR', async () => {
  const srv = await setup();
  const viaName = await post(srv, '/api/lunch/redeem-manual', { teamQuery: 'Charlie', count: 1, scanner: 'Ravi' });
  expect(viaName.body).toMatchObject({ ok: true, teamName: 'Charlie', used: 1 });
  const row = srv.db.prepare("SELECT kind, scanner FROM lunch_scans WHERE id = ?").get(viaName.body.scanId) as { kind: string; scanner: string };
  expect(row).toEqual({ kind: 'manual', scanner: 'Ravi' });

  const { shortCode, windowOf } = await import('../src/lunchCode');
  const typed = shortCode(SECRET, teamId(srv.db, 'Alpha'), windowOf(srv.clock.now));
  const viaCode = await post(srv, '/api/lunch/redeem-manual', { shortCode: typed, count: 1, scanner: 'Ravi' });
  expect(viaCode.body).toMatchObject({ ok: true, teamName: 'Alpha' });
  const wrong = await post(srv, '/api/lunch/redeem-manual', { shortCode: 'ZZZZZZ', count: 1, scanner: 'Ravi' });
  expect(wrong.body).toMatchObject({ ok: false, reason: 'bad_code' });
  expect(PIN).toBeTruthy();
});

test('every attempt is logged, including failures', async () => {
  const srv = await setup();
  await post(srv, '/api/lunch/redeem', { code: 'garbage', scanner: 'Asha' });
  await post(srv, '/api/lunch/redeem', { code: codeFor(srv, 'Alpha'), scanner: 'Asha' });
  const rows = srv.db.prepare('SELECT ok, reason FROM lunch_scans ORDER BY id').all();
  expect(rows).toEqual([
    { ok: 0, reason: 'bad_code' },
    { ok: 1, reason: null },
  ]);
});
