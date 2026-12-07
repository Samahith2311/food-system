import { openDb } from './base';
import { loadConfig } from './config';
import { createApp, mountClient, mountErrorHandler } from './app';

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
if (cfg.publicUrl.includes('example')) {
  console.warn('[server] PUBLIC_URL in .env is still the example value, so links.csv would have wrong links. Set it to your https link.');
}
const app = createApp({ db, cfg });
mountClient(app);
mountErrorHandler(app);
app.listen(cfg.port, () => console.log(`[server] listening on ${cfg.port}`));
