import { openDb } from './base';
import { loadConfig } from './config';
import { createApp, mountClient, mountErrorHandler } from './app';
import { startBackups } from './backup';

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
if (cfg.publicUrl.includes('example')) {
  console.warn('[server] PUBLIC_URL in .env is still the example value, so links.csv would have wrong links. Set it to your https link.');
}
const app = createApp({ db, cfg });
mountClient(app);
mountErrorHandler(app);

const server = app.listen(cfg.port, () => console.log(`[server] listening on ${cfg.port}`));
// Proxies (Funnel, tunnels) reuse connections for about 60 s; Node's default of 5 s would drop them mid-request.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 20_000;

const stopBackups = startBackups(db, cfg.dbPath, Number(process.env.BACKUP_MINUTES ?? 5));

let closing = false;
function shutdown(signal: string): void {
  if (closing) return;
  closing = true;
  console.log(`[server] ${signal}, shutting down`);
  stopBackups();
  const force = setTimeout(() => process.exit(1), 5000);
  force.unref();
  server.close(() => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
    } catch (err) {
      console.error('[server] close failed', err);
    }
    process.exit(0);
  });
  server.closeIdleConnections();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => console.error('[server] unhandled rejection', err));
// Unknown state after this: exit and let `npm run serve` start a clean process.
process.on('uncaughtException', (err) => {
  console.error('[server] uncaught exception, exiting', err);
  process.exit(1);
});
