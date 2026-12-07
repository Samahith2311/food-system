import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Db } from './base';

/** Copy the live database to backups/ every few minutes and keep the newest ones. Safe while the server runs. */
export function startBackups(db: Db, dbPath: string, everyMinutes: number, keep = 24): () => void {
  if (dbPath === ':memory:' || everyMinutes <= 0) return () => {};
  const dir = join(dirname(dbPath), 'backups');
  mkdirSync(dir, { recursive: true });
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
      await db.backup(join(dir, `event-${stamp}.db`));
      const old = readdirSync(dir).filter((f) => /^event-.*\.db$/.test(f)).sort().slice(0, -keep);
      for (const f of old) unlinkSync(join(dir, f));
    } catch (err) {
      console.error('[backup] failed', err);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(run, everyMinutes * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
