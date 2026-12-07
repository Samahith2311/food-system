import { openDb } from './base';
import { loadConfig } from './config';
import { createApp, mountClient, mountErrorHandler } from './app';

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
const app = createApp({ db, cfg });
mountClient(app);
mountErrorHandler(app);
app.listen(cfg.port, () => console.log(`[server] listening on ${cfg.port}`));
