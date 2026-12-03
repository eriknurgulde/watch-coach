# Watch Coach

A free, private, WHOOP-style coach for a **Huawei Watch Fit 4 on an iPhone**: recovery, strain, sleep and stress scores, trends, workout planning and review, and an AI coach you can ask questions. It runs entirely on your own Cloudflare account's free tier. No subscription, no third-party health cloud.

Huawei does not let you export live data to your phone's own apps, so this project bridges the gap with an iOS Shortcut: **Huawei Health → Apple Health → Shortcut → your Cloudflare Worker → a Home Screen web app.**

<p align="center">
  <img src="docs/img/today.png" width="19%" alt="Today: recovery ring, strain and sleep">
  <img src="docs/img/trends.png" width="19%" alt="Trends: 30-day comparison">
  <img src="docs/img/workouts.png" width="19%" alt="Workouts: recovery-adapted plan">
  <img src="docs/img/reports.png" width="19%" alt="Reports: weekly averages">
  <img src="docs/img/coach.png" width="19%" alt="Coach: AI chat">
</p>
<p align="center"><sub>Screenshots use synthetic seed data (<code>tools/seed_local.py</code>), not real health records.</sub></p>

## Features

- **Recovery, strain, sleep and stress scores**, computed in the browser by `web/engine.js`. Formulas follow [Pulsr](https://github.com/0xCodez/pulsr), adapted for a watch that reports no HRV: recovery is 0.6 resting HR + 0.4 sleep when HRV is missing, and the card says which inputs it used.
- **Trends and reports**: 7D / 30D / 90D / 1Y comparisons against the previous period, weekly / monthly / yearly reports, personal bests, plain-language "going well" and "needs attention" cards.
- **Workouts tab**: a plan that adapts to your recovery, a session logger with a rest timer and exercise animations, heart-rate zones and HR-drop review for each session, progress charts, and an AI weekly-plan adjustment.
- **Daily check-in and impact analysis**: log water, protein (or a meal photo), habits, soreness and mood; the app finds which habits move your next-day recovery.
- **AI coach**: ask "Why is my recovery what it is today?" and get answers grounded in your own numbers (Workers AI, no API key needed).
- **Push notifications** (Web Push, scheduled worker every 15 min) and an optional **iOS widget** (Scriptable).
- **Private by design**: a single sync key (`Authorization: Bearer ...`) protects every API route; data lives in *your* D1 database.
- **Installable PWA**: add it to the Home Screen; dark, mobile-first UI with a service worker.

## Architecture

```mermaid
flowchart LR
  W[Huawei Watch Fit 4] --> H[Huawei Health app]
  H --> A[Apple Health]
  A --> S["iOS Shortcut 'Sync Watch'"]
  S -- "GET /api/since<br/>POST /api/ingest" --> P
  subgraph CF [Your Cloudflare account]
    P["Pages Functions<br/>functions/api/[[route]].js"]
    D[("D1 database<br/>samples, journal, docs")]
    AI[Workers AI]
    C["Cron worker<br/>every 15 min"]
    P <--> D
    P --> AI
    C --> D
  end
  P --> U["Home Screen web app<br/>web/ (vanilla JS, SVG charts)"]
  C -- Web Push --> U
```

**How a sync stays fast.** iOS kills background Shortcuts that run too long, so the Shortcut first asks `GET /api/since` for a local timestamp (the older of the newest stored heart-rate and step readings, minus 2 hours, capped at 2 days back) and only sends samples after it. A normal sync is roughly 100 lines instead of ~840 and finishes in seconds. Steps must stay **Group by None**, and filters use *End Date* because Huawei revises samples and keeps the original start time.

## Quick start

You need a free Cloudflare account, Node 18+, and an iPhone with Huawei Health writing to Apple Health.

```bash
git clone https://github.com/eriknurgulde/watch-coach.git
cd watch-coach

# 1. Create the database and apply the schema
npx wrangler@4 d1 create watchcoach          # copy the printed database_id into wrangler.toml and cron/wrangler.toml
npx wrangler@4 d1 execute watchcoach --remote --file schema.sql
for f in migrations/*.sql; do npx wrangler@4 d1 execute watchcoach --remote --file $f; done

# 2. Deploy and set your sync key
npx wrangler@4 pages project create watch-coach --production-branch main
npx wrangler@4 pages secret put SYNC_KEY --project-name watch-coach
npx wrangler@4 pages deploy --project-name watch-coach
```

Then follow **[SETUP-IPHONE.md](SETUP-IPHONE.md)** to build the Shortcut and the Sync On Open / Sync On Close automations, and **[DEPLOY.md](DEPLOY.md)** for the full deploy notes (notifications, cron worker, key rotation).

Replace every `YOUR-PROJECT` and `YOUR-D1-DATABASE-ID` placeholder with your own values.

### Try it locally with fake data

```bash
echo SYNC_KEY=local-test-key > .dev.vars
npx wrangler@4 d1 execute watchcoach --local --file schema.sql
npx wrangler@4 pages dev --port 8788          # in one terminal
python tools/seed_local.py                    # in another: ~35 days of synthetic data
```

Open http://localhost:8788 and enter `local-test-key` as the sync key in Settings.

## Repository layout

| Path | What it is |
|---|---|
| `web/` | The app: `index.html`, `app.js` (UI), `engine.js` (scoring), `workouts.js`, `program.js`, `journal.js`, `cloud.js`, `sw.js`, styles |
| `functions/api/[[route]].js` | All API routes: `ingest`, `since`, `data`, `status`, `summary`, `ai`, `vision`, `docs`, push |
| `functions/_lib/` | Shared server code: parsing, summaries, push, notifications, scoring core (generated from `web/engine.js` by `tools/build_engine.mjs`) |
| `cron/` | Scheduled worker that sends notifications every 15 minutes |
| `schema.sql`, `migrations/` | D1 schema and migrations |
| `tools/` | Seed data, API/engine/push/widget tests, VAPID key generator |
| `widget/` | Optional Scriptable iOS widget |
| `coach.py` | Optional laptop launcher with a local Ollama coach and an Apple Health `export.zip` converter |
| `docs/` | Design research and a UX audit |

## Data format

Samples are plain pipe-separated lines, one per reading: `H|start|end|bpm|source` (heart rate), `S|...` (sleep), `P|...` (steps), `R|...` (resting HR), `W|start|end|type|source` (workouts), and a few more. See `functions/_lib/watch.js` for the parser.

## Privacy and safety

- Every API route requires the sync key. Rotate it any time (see DEPLOY.md).
- Health data stays in your Cloudflare account; only AI prompts go to Workers AI.
- `data/`, `.dev.vars` and `.wrangler/` are git-ignored. Never commit exports or keys.

## Credits

Scoring formulas adapted from [Pulsr](https://github.com/0xCodez/pulsr). This is a personal wellness tool, not a medical device.

## License

[MIT](LICENSE)
