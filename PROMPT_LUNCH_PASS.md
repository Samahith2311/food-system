# Task: "Live Pass" lunch coupons (one day build)

Context: the event has about 50 teams. Lunch coupons must be digital, on the team leader's PHONE (this feature is the one place phones are used; the game itself stays laptop-only). A volunteer scans the leader's phone at the counter; the team is marked as eaten. Reuse the existing server (Express + SQLite) and client (Vite, path routing in apps/client/src/main.ts). Read first: apps/server/src/http.ts (route helper, auth, admin guard), base.ts (schema), teams.ts, config.ts, apps/client/src/main.ts, admin/admin.ts, ui/dom.ts, docs/OPERATIONS.md.

## Rules
- Work on main. Commit after EVERY small change: each new function, table, route, CSS block, test and doc edit is its own commit with a plain one-line message. Never batch.
- NEVER add Co-Authored-By, Claude-Session, "Generated with" or any other AI attribution to commits.
- NEVER run git push. Ram pushes himself.
- Do not run the test suite or the dev server; Ram verifies in Antigravity. Typecheck only before the last commit, and keep each commit typechecking on its own.
- Isolation: all lunch code in its own files (apps/server/src/lunch.ts, lunchCode.ts, apps/client/src/lunch/*). A lunch error must never affect game rooms: catch and log inside the lunch routes, no changes to room/manager logic. Lunch tables live in the same SQLite file so the existing backups cover them.
- New dependencies allowed, only these two, pinned and bundled by Vite (no CDN): `qrcode-generator` (draw the QR in the browser) and `jsqr` (camera fallback). Use the native BarcodeDetector when it exists, jsqr otherwise.

## The idea: a pass that cannot be forwarded
The pass page shows a QR that changes every 20 seconds. Each QR holds a signed, short-lived code, so a screenshot or a forwarded link is useless a minute later. The page looks like a MOTHER ration card in the game palette (bg #0a1020, text #f4faff, accent #4fc3ff, amber #ffb347, pixel font), with the team name, portion pips (for example 4 pips, filled as portions are used), a countdown ring for the current code, and a slow scanline sweep so a still screenshot looks dead.

## Server
1. Schema (CREATE TABLE IF NOT EXISTS): `lunch_pass(team_id PK, link_token UNIQUE, portions INTEGER, used INTEGER DEFAULT 0, updated_at)` and `lunch_scans(id, team_id, at, kind 'scan'|'manual'|'undo', count, scanner, ok INTEGER, reason, undone_by)`. Default portions from a LUNCH_PORTIONS setting (default 4), overridable per team by admin. Create rows lazily for every team (also teams imported later).
2. Secret: LUNCH_SECRET in .env (refuse to start lunch routes if missing or an example value, same style as ADMIN_TOKEN; add to .env.example and init-event). Volunteer PIN: LUNCH_SCANNER_TOKEN in .env, same checks.
3. lunchCode.ts (pure, no I/O): `mintCode(secret, teamId, nowMs)` and `verifyCode(secret, code, nowMs)`. Window = floor(nowMs / 20000). MAC = HMAC-SHA256(secret, `v1.${teamId}.${window}`) truncated to 10 bytes, base32. Code string = `v1.<teamId>.<window>.<mac>`. Accept the current and the previous window only (max about 40 s). Constant-time compare. Also `shortCode(secret, teamId, window)`: 6 characters (no 0/O/1/I) shown under the QR for typing.
4. GET /api/lunch/pass/:linkToken: returns `{teamName, portions, used, code, shortCode, serverNow, validUntil}`. Also GET /api/lunch/me with the normal game login (existing auth) returning the same for the caller's team, so a leader can reach the pass by logging in. no-store headers. Rate limit per link token (max 6 per minute).
5. POST /api/lunch/redeem (scanner PIN header): body `{code, count?, scanner}`. Verify the code, then ONE atomic statement: `UPDATE lunch_pass SET used = used + ?, updated_at = ? WHERE team_id = ? AND used + ? <= portions`; success only when changes = 1. Never read-then-write. Reply `{ok, teamName, portions, used, left}` or `{ok:false, reason:'expired'|'bad_code'|'no_portions_left', lastScanAt}`. Log every attempt in lunch_scans. Default count 1; the scanner UI offers a stepper 1..left for a group at the counter.
6. POST /api/lunch/redeem-manual (scanner PIN): body `{shortCode | teamQuery, count, scanner}`. Short code is verified like a QR (current or previous window). `teamQuery` (search by team name) is allowed too but logged as kind 'manual' and highlighted in the admin list.
7. POST /api/lunch/undo (scanner PIN): body `{scanId}`; reverses one successful scan once, atomically, logs an 'undo' row.
8. Admin (ADMIN_TOKEN, existing guard): GET /api/admin/lunch (all teams: used/portions, last scan, scans count), PUT /api/admin/lunch/:teamKey (set portions), POST /api/admin/lunch/:teamKey/relink (new link token), GET /api/admin/lunch/links.csv (team_name, leader_email, link URL built from PUBLIC_URL + `/lunch/<linkToken>`, ready for a mail merge or WhatsApp paste), GET /api/admin/lunch/scans.csv.

## Client
- main.ts routes: `/lunch/scan` (scanner), `/lunch/<linkToken>` (pass), `/lunch` (login with the existing /api/login then the pass). Lazy-import like /screen and /admin.
- Pass page (phones): fetch the pass, draw the QR with qrcode-generator, refetch every 15 s (do not trust the phone clock; use `serverNow` and `validUntil` from the server), show countdown ring and pips, request a screen wake lock (navigator.wakeLock, ignore if unsupported), show a clear "offline, reconnecting" state when a fetch fails and never show a stale QR as live after validUntil. Big text, no scrolling, works from 360 px wide.
- Scanner page (volunteer phones): PIN entry (kept in memory only) and a scanner name; camera preview with BarcodeDetector or jsqr; on scan call redeem. Full-screen result for 1.5 s: big green with team name and "N left", or big red with the reason (expired, used up with time of the last scan, bad code). Count stepper, UNDO button for the last scan, a type-the-code box and a team search box for the manual path. Ignore repeated reads of the same QR within 3 s. Camera needs HTTPS (the Funnel link is HTTPS); show a clear message when the camera is blocked.
- Admin page: a small Lunch section: totals eaten, team list with used/portions and last scan, a portions editor, buttons for links.csv and scans.csv.

## Tests (write, do not run)
- lunchCode: valid in the current window, valid in the previous, rejected after two windows, tampered MAC, wrong team id, malformed strings, short code round trip.
- redeem: portions never exceed the total under two concurrent redeems for the last portion; count > left is refused; undo restores exactly once; expired code refused; bad scanner PIN refused; manual path logged as 'manual'.
- Rate limit on the pass endpoint.

## Docs
docs/LUNCH.md: how it works, .env keys, how to hand out links (links.csv), the counter runbook (2 or 3 scanner phones, manual fallback, undo), and a printed backup list of team names.

## Suggested commit order (split further where you can)
tables, settings and env keys, lunchCode mint, verify, short code, its tests, pass route, me route, rate limit, redeem (atomic), redeem tests, manual route, undo, admin routes, csv exports, client routing, QR drawing, pass page layout, countdown ring, pips and scanline, wake lock, offline state, scanner shell, camera reading, result screen, stepper, undo button, manual boxes, admin section, docs.
