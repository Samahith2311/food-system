# food-system

Live Pass lunch coupons for the event: a QR pass on the team leader's phone that changes every 20 seconds, and a volunteer scanner page for the counter.

- `apps/server`: Express and SQLite. The lunch feature is in `src/lunch.ts` and `src/lunchCode.ts`. `config.ts`, `http.ts`, `base.ts`, `teams.ts` and `app.ts` are small stand-ins for the game server's route helper, login, admin guard and teams table.
- `apps/client`: Vite and TypeScript. Path routing in `src/main.ts`: `/lunch/<token>` (pass), `/lunch` (login then pass), `/lunch/scan` (volunteer scanner), `/admin` (admin with the Lunch section). The lunch pages are in `src/lunch/*`.
- `docs/LUNCH.md`: how it works, `.env` keys, handing out links, the counter runbook. `docs/OPERATIONS.md`: start, HTTPS, backups.
- `PROMPT_LUNCH_PASS.md`: the task description this was built from.

Quick start: see `docs/OPERATIONS.md` (copy `teams.example.csv` to `teams.csv`, then `npm install` and `npm run init-event -w apps/server -- teams.csv`).
