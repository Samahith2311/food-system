# Operations

## Start

```
npm install
npm run init-event -w apps/server -- teams.csv   # creates .env with random secrets, imports teams
npm run build -w apps/client                     # the server then serves the built client
npm run start -w apps/server
```

For development run `npm run dev:server` and `npm run dev:client` in two terminals. The client dev server proxies `/api` to port 3000.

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
