# Live Pass: digital lunch coupons

Lunch coupons live on the team leader's phone. A volunteer scans the leader's phone at the counter and the team is marked as eaten. The game itself stays laptop-only; this is the one place phones are used.

## How it works

- Every team has a private pass link, `PUBLIC_URL/lunch/<token>`. A leader can also log in at `/lunch` with the normal game login.
- The pass page is a white sign plate: a yellow Live strip with a ticking server clock, the team name, a QR code, a countdown bar that drains every 20 seconds, one plate per portion (struck through once used) and the backup code. The clock and the bar keep moving, so a still screenshot looks dead.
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
| `PUBLIC_URL` | The HTTPS base URL used to build the links (the Funnel link). |
| `ADMIN_TOKEN` | Existing admin guard. |

**Portions are not a setting.** Every team gets exactly 4 portions. The number is fixed in the code (`PORTIONS_PER_TEAM` in `apps/server/src/config.ts`), there is no `.env` key for it and no admin editor, and nobody can top a team up. A `LUNCH_PORTIONS` line left in an older `.env` is ignored, and when the server starts it puts any team that an older build had changed back to 4 (never below what that team already ate).

If `LUNCH_SECRET` or `LUNCH_SCANNER_TOKEN` is missing, too short or still an example value, the lunch routes refuse to start: they answer 503 `lunch_disabled` and the server log says why. The game is not affected.

`npm run init-event -w apps/server` creates a `.env` with random secrets if there is none. `.env.example` lists every key.

## Before the event

1. Copy `teams.example.csv` to `teams.csv`, fill in your teams (header `name,leader_email,password`), run `npm run init-event -w apps/server -- teams.csv` from the repo root, and set `PUBLIC_URL` in the new `.env` to your HTTPS link.
2. Start the server and open `/admin`. Paste the admin token and look at the Lunch section. Every team should show `0 / 4`.
3. Press **links.csv** and hand the links out (next section).
4. Test with two phones: open one pass link on phone A, open `/lunch/scan` on phone B, scan, then press Undo.
5. Print the backup list (last section).

## Handing out links (links.csv)

`links.csv` has three columns: `team_name`, `leader_email`, `link`. The link is `PUBLIC_URL/lunch/<token>`. It is ready for a mail merge or for pasting into WhatsApp, one line per team.

- A link is a secret for that team. Send it only to the team leader.
- If a link leaks, press **New link** on that team in the admin page, then download `links.csv` again. The old link stops working at once.
- Leaders who lose the link can log in at `/lunch` with the normal game login.

## Counter runbook

Set up 2 or 3 scanner phones at the counter. Each volunteer opens `/lunch/scan` on the HTTPS link (the camera needs HTTPS), enters the PIN and their own name. The name is stored with every scan.

**Normal flow**

1. The leader opens the pass and holds the phone toward the volunteer. The pass must be live: the yellow strip says Live, the clock ticks and the bar under the QR drains.
2. The volunteer points the camera at the QR. The screen turns green with the team name and how many portions are left, or red with the reason. It stays for 1.5 seconds.
3. For a group at the counter, set the stepper to the number of portions first. If it is more than what is left, the scan is refused and nothing is taken. The stepper goes back to 1 after every good scan.
4. The same QR read again within 3 seconds is ignored, so holding the phone still never double-scans.

**Red screens**

| Screen | Meaning | What to do |
| --- | --- | --- |
| Code expired | A screenshot or an old page | Ask the leader to show the live pass (the ring is moving) |
| Used up | No portions left, with the time of the last scan | Check the time with the leader; use Undo if the last scan was a mistake (see Undo below) |
| Only N left | Count was higher than what is left | Lower the stepper |
| Bad code | Not a pass from this event | Use the manual path |
| Network error | The phone lost the server | Try again; if it stays, use the manual path on another phone |

**Manual fallback**

- *Type the code*: the leader reads the 6 characters under the QR. Type them in the first box and press Go. It is checked exactly like a QR.
- *Search the team*: type part of the team name in the second box and tap the team. This is logged as `manual` and shown in amber in the admin list, so the organisers can check it afterwards.
- If the camera is blocked, the page says so and both manual boxes still work.

**Undo**

- The **Undo** button reverses the last successful scan made on that phone, once. After an undo it stays grey until the next scan.
- Portions are fixed at 4, so a team cannot be topped up. To reverse an older scan, send `POST /api/lunch/undo` with the scan `id` from `scans.csv` (or the recent scans list) as `scanId`, and the PIN in the `x-scanner-token` header. It gives those portions back, once.

## Printed backup list

Print this before the event. If the server or the Wi-Fi goes down, the counter keeps serving from paper.

1. Open `links.csv` in a spreadsheet and keep only the `team_name` column (delete the link column before printing, because links are secrets).
2. Add 4 columns with an empty box in each (one per portion), then print on A4.
3. At the counter, tick a box for every portion served. After the event, enter nothing back; the server list is the record while it is up.

## Admin page

`/admin` has a Lunch section with the totals eaten, one row per team (used / 4 portions, last scan, scan count, manual scans in amber), a **New link** button, and buttons for `links.csv` and `scans.csv`. The page cannot change a team's portions. The list of recent scans marks manual scans in amber and failed attempts in red.

`scans.csv` has every attempt, including failures and undo rows: `id, time, team_name, kind, count, scanner, ok, reason, undone_by`.

## API summary

| Route | Guard | What it does |
| --- | --- | --- |
| `GET /api/lunch/pass/:linkToken` | link token, 30 requests a minute per token | Pass data and the current signed code |
| `GET /api/lunch/me` | game login | Same data for the logged-in team |
| `POST /api/lunch/redeem` | `x-scanner-token` | `{code, count?, scanner}` takes portions with one atomic UPDATE |
| `POST /api/lunch/redeem-manual` | `x-scanner-token` | `{shortCode}` or `{teamQuery}`, plus `count`, `scanner` |
| `POST /api/lunch/undo` | `x-scanner-token` | `{scanId}` reverses one good scan, once |
| `GET /api/lunch/search?q=` | `x-scanner-token` | Team names for the manual box |
| `GET /api/admin/lunch` | admin token | Totals, teams, recent scans |
| `POST /api/admin/lunch/:teamKey/relink` | admin token | New link token |
| `GET /api/admin/lunch/links.csv`, `scans.csv` | admin token | CSV exports |

## Troubleshooting

- **Pass says "Offline, reconnecting"**: the phone has no connection. The QR is hidden as soon as its code runs out, and it comes back when the connection does.
- **"Pass not found"**: the link was replaced. Send the new link, or log in at `/lunch`.
- **Scanner says "Lunch is switched off"**: check `LUNCH_SECRET` and `LUNCH_SCANNER_TOKEN` in `.env`, then restart the server.
- **Camera does not start**: use the HTTPS link, allow the camera for the site, reload. The manual boxes work without a camera.
