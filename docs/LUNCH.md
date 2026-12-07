# Live Pass: digital lunch coupons

Lunch coupons live on the team leader's phone. A volunteer scans the leader's phone at the counter and the team is marked as eaten. The game itself stays laptop-only; this is the one place phones are used.

## How it works

- Every team has a private pass link, `PUBLIC_URL/lunch/<token>`. A leader can also log in at `/lunch` with the normal game login.
- The pass page looks like a MOTHER ration card: team name, one pip per portion (filled as portions are used), a QR code, a countdown ring and a slow scanline sweep so a still screenshot looks dead.
- The QR changes every 20 seconds. It holds `v1.<teamId>.<window>.<mac>`, where `window = floor(serverTimeMs / 20000)` and `mac` is HMAC-SHA256 with `LUNCH_SECRET`, cut to 10 bytes and written in base32.
- The server accepts the current and the previous window only (40 seconds at most). A screenshot or a forwarded link is useless a minute later.
- Under the QR there is a 6-character code (no 0, O, 1 or I) the volunteer can type if the camera cannot read the QR.
- The phone clock is never trusted. The page uses `serverNow` and `validUntil` from the server, and hides the QR the moment `validUntil` passes.
- A volunteer opens `/lunch/scan`, enters the PIN and a name, and points the camera at the leader's phone. Green means serve the team, red shows the reason.

## Isolation

- All lunch code is in its own files: `apps/server/src/lunch.ts`, `lunchCode.ts` and `apps/client/src/lunch/*`.
- Every lunch route catches and logs its own errors. Lunch never touches game rooms.
- The tables `lunch_pass` and `lunch_scans` live in the same SQLite file, so the existing backups cover them.
- Pass rows are created lazily for every team, including teams imported later.

## Settings (.env)

| Key | What it is |
| --- | --- |
| `LUNCH_SECRET` | Signs the QR codes. At least 16 characters, never an example value. |
| `LUNCH_SCANNER_TOKEN` | The volunteer PIN, typed on the scanner page. At least 8 characters. |
| `LUNCH_PORTIONS` | Default portions per team (default 4). Admin can change it per team. |
| `PUBLIC_URL` | The HTTPS base URL used to build the links (the Funnel link). |
| `ADMIN_TOKEN` | Existing admin guard. |

If `LUNCH_SECRET` or `LUNCH_SCANNER_TOKEN` is missing, too short or still an example value, the lunch routes refuse to start: they answer 503 `lunch_disabled` and the server log says why. The game is not affected.

`npm run init-event -w apps/server` creates a `.env` with random secrets if there is none. `.env.example` lists every key.
