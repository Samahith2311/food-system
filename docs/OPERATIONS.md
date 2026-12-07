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

For development run `npm run dev:server` and `npm run dev:client` in two terminals. The client dev server proxies `/api` to port 3000.

`.env` and `data/` always live in the repo root, even though npm runs the server scripts from `apps/server`.

## Settings

All settings are in `.env` (see `.env.example`). `ADMIN_TOKEN` guards `/api/admin/*`. The lunch keys are described in `docs/LUNCH.md`.

## HTTPS

Phones need HTTPS for the camera. Put the server behind the Funnel link and set `PUBLIC_URL` to it, so `links.csv` contains working links.

## Backups

Everything, including the lunch tables, is in one SQLite file (`DB_PATH`, default `data/event.db`). The database runs in WAL mode, so copy the `.db`, `.db-wal` and `.db-shm` files together, or use `sqlite3 data/event.db ".backup backup.db"`. Back up before the event and again after lunch.

## Lunch

See `docs/LUNCH.md` for how the pass works, how to hand out links and the counter runbook.

## Tests

`npm test -w apps/server` runs the server tests (vitest). `npm run typecheck` checks server and client.
