# Operations

## Start

Run every command from the repo root (the folder with `package.json`).

```
npm install
copy teams.example.csv teams.csv
npm run init-event -w apps/server -- teams.csv
npm run build -w apps/client
npm run start -w apps/server
```

1. `npm install` may print `install-scripts` warnings about `better-sqlite3` and `esbuild`. They are harmless: both ship ready-made binaries, so do not run `npm install-scripts approve`.
2. Edit `teams.csv` first (header `name,leader_email,password`, one team per line; `teams.csv` is git-ignored because it holds passwords). On macOS or Linux use `cp` instead of `copy`.
3. `init-event` creates `.env` in the repo root with random secrets (only if there is none) and imports the teams into `data/event.db`. Open `.env` and set `PUBLIC_URL` to your https link.
4. After `start`, open `http://localhost:3000/admin` and paste `ADMIN_TOKEN` from `.env`.

On event day start the server with `npm run serve -w apps/server` instead of `start`. It is the same server, but if it ever crashes it is started again within seconds (the pass pages and scanners reconnect by themselves). Stop it with Ctrl+C.

For development run `npm run dev:server` and `npm run dev:client` in two terminals. The client dev server proxies `/api` to port 3000.

`.env` and `data/` always live in the repo root, even though npm runs the server scripts from `apps/server`.

## Settings

All settings are in `.env` (see `.env.example`). `ADMIN_TOKEN` guards `/api/admin/*`. The lunch keys are described in `docs/LUNCH.md`.

## HTTPS

Phones need HTTPS for the camera. Put the server behind the Funnel link and set `PUBLIC_URL` to it, so `links.csv` contains working links.

## Capacity (about 150 teams)

Measured with `npm run loadtest -w apps/server -- teams=150 seconds=65 scanRate=20`: 150 leader phones all refreshing in the same instant, 20 scans a second and an admin dashboard. Result: no errors, scan requests answered in about 2 ms, event loop never blocked more than 30 ms. 600 teams at 100 scans a second also ran without errors. Real life is far lighter: 150 teams eating over 15 minutes is about 0.2 scans a second.

One server process on one machine is enough, and it is the safer choice. A load balancer or several copies would add things that can fail and would need a different database. What matters is that this one process stays up: `npm run serve` restarts it after a crash, keep-alive timeouts are set for Funnel, and the machine must not sleep (Windows: Settings, System, Power, set sleep to Never, and plug it in).

Check it any time with `http://localhost:3000/api/health`: it answers `{"ok":true}` only if the database works.

## Backups

While the server runs it copies the database into `data/backups/` every 5 minutes and keeps the newest 24 (set `BACKUP_MINUTES` in `.env` to change it, 0 turns it off). Each file is a full, ready-to-use database: to restore, stop the server and copy one over `data/event.db` (delete the `.db-wal` and `.db-shm` files next to it).

Everything, including the lunch tables, is in one SQLite file (`DB_PATH`, default `data/event.db`). The database runs in WAL mode, so copy the `.db`, `.db-wal` and `.db-shm` files together, or use `sqlite3 data/event.db ".backup backup.db"`. Back up before the event and again after lunch.

## Lunch

See `docs/LUNCH.md` for how the pass works, how to hand out links and the counter runbook.

## Tests

`npm test -w apps/server` runs the server tests (vitest). `npm run typecheck` checks server and client.

## Install as an app (PWA)

Every page can be installed on a phone's home screen and then opens full screen like an app (more room for the camera, no address bar).

- Android (Chrome, Edge, Samsung Internet): tap **Install app** under the login form, or the browser menu, Install app.
- iPhone and iPad: Safari, Share button, **Add to Home Screen** (the Install app button shows this hint).
- Long-press the installed icon for shortcuts to the scanner and the lunch desk.

Installing needs the HTTPS link (Funnel), not `localhost` on another device. The installed app opens at `/lunch`; a leader who opened their personal pass link once sees **Open my saved pass** there. If the desk makes a new link, the saved one is forgotten automatically.

The service worker (`sw.js`, built from `apps/client/sw.template.js`) saves the app's own files so pages open fast and still open with no network. It never caches `/api`: the QR, portions and scans always come live from the server, and with no network the pass shows Offline and hides its QR. After each `npm run build` the next visit picks up the new version by itself.
