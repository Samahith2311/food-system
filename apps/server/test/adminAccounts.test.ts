import { afterEach, expect, test } from 'vitest';
import { upsertAdmin } from '../src/adminAccounts';
import { startTestServer, type TestServer } from './helpers';

let s: TestServer | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

async function login(srv: TestServer, email: string, password: string) {
  const res = await fetch(`${srv.base}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

test('personal admin login gives a token that opens /api/admin/lunch', async () => {
  s = await startTestServer();
  upsertAdmin(s.db, 'Boss@Example.org', 'correct-horse-9');
  const ok = await login(s, 'boss@example.org', 'correct-horse-9');
  expect(ok.status).toBe(200);
  const res = await fetch(`${s.base}/api/admin/lunch`, { headers: { authorization: `Bearer ${ok.body.token}` } });
  expect(res.status).toBe(200);
});

test('wrong password, unknown email and a made-up token are refused', async () => {
  s = await startTestServer();
  upsertAdmin(s.db, 'boss@example.org', 'correct-horse-9');
  expect((await login(s, 'boss@example.org', 'nope')).status).toBe(401);
  expect((await login(s, 'who@example.org', 'correct-horse-9')).status).toBe(401);
  const res = await fetch(`${s.base}/api/admin/lunch`, { headers: { authorization: 'Bearer made-up' } });
  expect(res.status).toBe(401);
});
