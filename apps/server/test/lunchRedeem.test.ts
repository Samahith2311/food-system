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
