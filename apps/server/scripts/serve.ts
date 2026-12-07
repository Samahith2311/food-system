// Event-day launcher:  npm run serve -w apps/server
// Runs the server and starts it again if it ever crashes. Ctrl+C stops everything.
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

const cwd = resolve(import.meta.dirname, '..');
let child: ChildProcess | null = null;
let stopping = false;
let delay = 1000;

function start(): void {
  const startedAt = Date.now();
  child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (stopping) process.exit(0);
    delay = Date.now() - startedAt > 60_000 ? 1000 : Math.min(delay * 2, 10_000);
    console.error(`[serve] server stopped (${signal ?? code}), restarting in ${delay / 1000}s`);
    setTimeout(start, delay);
  });
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    stopping = true;
    child?.kill(sig);
    setTimeout(() => process.exit(0), 6000).unref();
  });
}
start();
