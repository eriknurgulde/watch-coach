# Deploying the Watch Coach backend

Run everything from `C:\Users\Asus\Documents\Recov-Coach\watch-coach`. Nothing here has been run yet:
no database exists, no secret is set, nothing is deployed. Health data only leaves this PC when you run step 6.

## 1. Create the D1 database
```
npx wrangler@4 d1 create watchcoach
```
Copy the printed `database_id` into `wrangler.toml` (replace `REPLACE_AFTER_CREATE`).

## 2. Apply the schema (remote)
```
npx wrangler@4 d1 execute watchcoach --remote --file schema.sql
```

## 3. Generate the sync key and keep it somewhere safe
```
python -c "import secrets; print(secrets.token_urlsafe(32))"
```
Save it in your password manager. You will paste it into the iPhone Shortcut, the web app, and `WATCHCOACH_KEY`.

## 4. Set it as a Pages secret
```
npx wrangler@4 pages secret put SYNC_KEY --project-name YOUR-PROJECT
```
(paste the key when prompted; it is not echoed or stored in the repo)

## 5. Deploy (from this folder, so `functions/` is bundled with `web/`)
```
npx wrangler@4 pages deploy --project-name YOUR-PROJECT
```
`wrangler.toml` points at `./web` and carries the `DB` (D1) and `AI` (Workers AI) bindings. Check:
```
curl -i https://YOUR-PROJECT.pages.dev/api/status                                  # 401
curl -H "Authorization: Bearer <KEY>" https://YOUR-PROJECT.pages.dev/api/status    # JSON
```
Note: bindings in `wrangler.toml` take effect on deploy. If the dashboard shows a binding missing, check
Pages project > Settings > Bindings.

## 6. Upload your history from the laptop
```
set WATCHCOACH_KEY=<KEY>            (PowerShell: $env:WATCHCOACH_KEY="<KEY>")
python coach.py --upload
```
Reads `data/history.txt` (built from the newest `export*.zip` in Downloads if missing), sends 3000 lines per
request, prints progress. Re-running is safe (unchanged rows are ignored). Options: `--key`, `--base URL`.

## 7. iPhone Shortcut
"Get Contents of URL": `POST https://YOUR-PROJECT.pages.dev/api/ingest?format=text`, header
`Authorization: Bearer <KEY>`, request body = File (or Text) containing the lines. The text response
("Synced N new readings") can go straight into a notification.

## Rotating the key
1. Generate a new key (step 3).
2. `npx wrangler@4 pages secret put SYNC_KEY --project-name YOUR-PROJECT` with the new value.
   (Pages secrets apply to the next deployment: run step 5 again, or retry the latest deployment from the dashboard.)
3. Update the iPhone Shortcut, the web app's saved key, and `WATCHCOACH_KEY`.
The old key stops working as soon as the new deployment is live.

## Local testing (no cloud)
Create `.dev.vars` containing `SYNC_KEY=anything` (gitignored), then
`npx wrangler@4 d1 execute watchcoach --local --file schema.sql` and `npx wrangler@4 pages dev`.
With `[ai]` in `wrangler.toml`, `pages dev` tries a remote AI proxy and needs a workers.dev subdomain;
to test only the data routes, temporarily remove the `[ai]` block.

## Notifications and widget (added 2026-12-02)
Pieces: `functions/_lib/summary.js` (server-side scores, `/api/summary`), `functions/_lib/push.js` (web push),
`functions/_lib/notify.js` (rules), `cron/` (scheduled worker, every 15 min), `web/sw.js` + `web/notif.js` (app side),
`widget/WatchCoach.js` (Scriptable widget, setup in `widget/README.md`).

1. After ANY change to `web/engine.js`, regenerate the server copy: `node tools/build_engine.mjs`
2. Tests: `node tools/push_test.mjs` (push crypto, incl. the RFC 8291 test vector) and `node tools/summary_test.mjs` (server scores == app scores on the live data, read-only).
3. One-time setup (already done if notifications work):
   - D1 tables: `npx --yes wrangler@4 d1 execute watchcoach --remote --file migrations/0003_push.sql`
   - One VAPID key on BOTH the Pages project and the cron worker (never print it):
     `K=$(node tools/vapid_keys.mjs); printf %s "$K" | npx --yes wrangler@4 pages secret put VAPID_PRIVATE_JWK --project-name YOUR-PROJECT; (cd cron && printf %s "$K" | npx --yes wrangler@4 secret put VAPID_PRIVATE_JWK)`
4. Deploy the cron worker: `cd cron && npx --yes wrangler@4 deploy`
