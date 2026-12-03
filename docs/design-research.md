# Watch Coach - Design Research

Scope: dark, mobile-first iPhone Home Screen web app, single HTML file, vanilla JS + inline SVG.
Evidence note: sourced facts are marked (S#) and map to section 7. Items marked (obs.) are
well-known product behaviors from general familiarity, not re-verified in this pass (WHOOP/Oura
help pages did not expose date-picker details). Treat (obs.) as inspiration; verify visually
in App Store screenshots before copying details.

---------------------------------------------------------------------
## 1) Top 10 patterns to adopt

### 1. Three dials on one Home overview (Recovery / Strain / Sleep)
- What: WHOOP Home leads with three dials, each tappable into a deep-dive page (S1).
- Why: whole day readable at a glance; detail is opt-in, so Home stays calm.
- How: top of Today: 3 rings (Sleep violet, Recovery zone color, Strain blue), big tabular number
  inside, 12px label below. Tap ring -> detail sheet (contributors, 7d sparkline).

### 2. One hero, many small: Recovery is the hero
- What: Oura/WHOOP/Athlytic make one score dominant, the rest secondary cards (obs.).
- Why: the daily question is "how ready am I?"; everything else answers "why".
- How: hero card = large Recovery ring (160px) + one-line verdict + coach headline. Below: 2-col
  grid of stat cards (RHR, HRV, steps, kcal, stress).

### 3. Week strip + month sheet + Today pill for dates (see section 3)
- What: horizontal 7-day strip with score-colored dots, swipe by week, month calendar sheet for
  far jumps, "Today" pill to snap back (obs., Apple Fitness, Oura).
- Why: prev/next arrows cost N taps for N days; strip = 1 tap in-week, sheet = 2-3 taps anywhere.
- How: sticky header under status bar. Full spec in section 3.

### 4. Zone-colored score plus a word label
- What: Oura bands scores 85-100 Optimal, 70-84 Good, 60-69 Fair, 0-59 Pay attention (S2);
  WHOOP colors Recovery green/yellow/red (obs.).
- Why: color is instant; a label makes it accessible to colorblind users.
- How: ring stroke = zone color; label under number. Recovery >=67 green, 34-66 yellow, <=33 red
  (WHOOP convention, obs.). Reuse the same thresholds for calendar dots.

### 5. Report as card stack: headline, 3 bullets, delta chips
- What: Oura weekly/monthly/quarterly/yearly reports show average scores plus trend charts for
  contributors like RHR, HRV, total sleep (S2). WHOOP offers weekly/monthly views (S3).
- Why: people read for 10 seconds; bullets carry the verdict, charts prove it.
- How: section 4. Always compare to the previous period with a delta chip.

### 6. Trend ranges as a segmented control, bars tap-to-open-day
- What: WHOOP lets you see progress across week/month/6 months in one tap (S3).
- Why: matches our 7/30/90/365; makes charts a navigation device.
- How: segmented control 7D 30D 90D 1Y. Tap a bar -> setDate(d), switch to Today, show "Today" pill.

### 7. Freshness status line ("Synced 3 min ago")
- What: health apps show last-sync time near the title (obs.).
- Why: trust; explains stale numbers; cues pull-to-refresh.
- How: under the date, 12px muted text + refresh-cw icon; amber after 6h; tap = refresh.

### 8. Real empty and loading states
- What: skeleton blocks matching final layout; empty days say why (obs.).
- Why: jumping to Oct 19 may have no data; blank looks broken.
- How: skeleton = rounded rects in --surface-2 with 1.4s opacity pulse (respect reduced-motion).
  Empty card = muted icon + one sentence ("No sleep recorded - watch not worn?").

### 9. One consistent stroke icon set, zero emojis
- What: single 24px outline set, currentColor (section 5).
- Why: emojis render inconsistently, cannot be tinted, look sloppy on dark UI.
- How: inline SVG <symbol> sprite at top of file, referenced via <use href="#i-moon">.

### 10. iOS-native feel: safe areas, no zoom, 44px targets, tab bar
- What: env(safe-area-inset-*) returns 0 in Safari until viewport-fit=cover is set (S4);
  touch-action: manipulation disables double-tap zoom while keeping pan and pinch, and removes the
  tap delay (S5).
- Why: directly fixes "double-tap zooms the page" and Home Screen notch/home-bar overlap.
- How: snippet in 6.4. Bottom tab bar (4 tabs), min 44x44px hit areas.

---------------------------------------------------------------------
## 2) Information architecture proposal

Bottom tab bar, 4 tabs (single HTML, each tab a <section>, routed via hash: #today #trends
#reports #coach). Settings = gear icon in Today header opening a full-screen sheet, not a tab.

### Tab 1: Today (default; also shows any selected date)
1. Header: date title ("Today" / "Sun, Oct 19") with chevron-down -> calendar sheet; right side:
   refresh. Sync status line under it.
2. Week strip (section 3).
3. Hero: Recovery ring large, Strain and Sleep rings flanking.
4. Coach card: one-line headline + 2-3 rule-based tips, "Ask coach" -> Coach tab.
5. Sleep card: duration, performance %, hypnogram; tap -> sleep detail sheet.
6. Strain card: strain 0-21, exercise kcal, steps, intraday heart-rate chart (scrubbable).
7. Vitals grid (2 cols): resting HR, HRV, stress, steps, kcal; each with delta vs 30d baseline.
8. Footer: data source + last sync.

### Tab 2: Trends
Segmented control 7D/30D/90D/1Y. Metric chips (Recovery, Strain, Sleep, RHR, Steps). One chart at
a time with baseline band. Summary row: average, best, worst, vs previous period. Tap point ->
opens that day on Today.

### Tab 3: Reports
Segmented Weekly / Monthly / Yearly. Newest-first list of cards ("Week of Oct 13", "October",
"2026"). Tap -> report detail (section 4). "Generate" if missing. Status chip: Ready /
Generating / Not enough data.

### Tab 4: Coach
Chat-style Q&A with suggested prompt chips ("Why was my recovery low?", "Plan tomorrow").
Answers cite the date range used. Rule-based tips archive below.

### Global
- Settings sheet: units, data source, API key/endpoint, export, about.
- "Today" pill whenever selected date != today (Today + Trends).
- localStorage (wrapped in try/catch): last tab, trend range, metric chip. Selected date is not
  persisted across launches; app always opens on today.

---------------------------------------------------------------------
## 3) Date navigation spec

Components: A title row (tap opens B), B month sheet, C week strip, D Today pill, E optional
swipe on the hero area for prev/next day.

### C. Week strip
- 7 columns, each >=44x56px: weekday initial (12px muted), day number (16px), score dot below.
- Dot = Recovery zone color; hollow muted ring if no data; none for future days.
- Selected: filled --surface-3 pill, number in --text-1. Today: thin accent underline.
- Swipe horizontal = previous/next week (scroll-snap-type: x mandatory; render prev/current/next
  pages, re-center after settle). Future days disabled (opacity .35).
- Tap day -> load data in place, no scroll jump, 80ms scale feedback.

### B. Month sheet
- Opens from title tap; ~70vh bottom sheet; drag handle; backdrop tap or swipe-down closes.
- Header "October 2026" with prev/next month chevrons (44px). Tap header -> 12-month grid + year
  steppers, so "jump to Oct 19" from December is: open, tap Oct, tap 19.
- 7-col grid, cells 44x44px: day number + zone-colored dot (or ring filled by score).
- Legend: green / yellow / red / no data.
- Tap day: sheet closes (140ms), date set, strip scrolls to that week.
- Footer: "Today" (primary button) and a native <input type="date"> labelled "Pick by date"
  (min = first data day, max = today). Native picker is a good iOS and a11y fallback.

### D. Today pill
- Visible only when selected != today. Placed in title row (right) and floating above the tab bar
  on scroll. Visual 36px tall, 44px hit area: [rotate-ccw icon  Today].
- Tap: selected = today, strip animates to current week, pill fades out 160ms.

### Rules
- Selected date in URL hash (#today?d=2026-10-19) so reload and back button work.
- Title: today -> "Today"; yesterday -> "Yesterday"; same year -> "Sun, Oct 19"; else with year.
- Past-day banner: thin accent-tinted bar "Viewing Oct 19 - Back to today".
- Prefetch +/-3 days; load month dots with ONE range query per visible month.
- Missing data: dials show "--" in muted ring; cards show the empty state.
- Trend taps and report highlight/lowlight rows deep-link through the same setDate(d).
- Keep small prev/next-day chevrons flanking the title for one-day steps.

---------------------------------------------------------------------
## 4) Report presentation spec (AI weekly / monthly / yearly)

### List card
Left: period label. Right: delta chip ("Recovery +6%"). Below: one-line AI headline. Chevron.

### Detail (full-screen sheet, top to bottom)
1. Header: period, generated time, "AI summary" badge (sparkles icon).
2. Headline (22-24px, max 2 lines): the verdict, e.g. "Strong week: recovery up, sleep a bit short."
3. Score row: 3 mini-rings with period averages (Recovery, Strain, Sleep) and delta vs previous
   period beneath ("+4 vs last week"). Color deltas by good/bad, not up/down (lower RHR = good).
4. Key takeaways: exactly 3 bullets, <=18 words, each starting with a bold noun phrase.
5. Highlights and Lowlights: 1-2 rows each; row = date + one line, tap opens that day.
   e.g. "Best recovery: Sat Oct 18, 91%".
6. Chart: daily bars/line for the period with previous-period ghost line; tap a bar = open day.
7. Patterns: 1-3 correlations ("Recovery averaged 12 points higher after 7h+ sleep"), confidence
   chip (low/med/high) and sample size ("n=11 days").
8. Next focus: 1-3 actionable goals ("In bed by 23:00 four nights"); optional "Add to Coach".
9. Footer: coverage ("6 of 7 days with data"), generation date, regenerate button, one-line
   "not medical advice" disclaimer.

### Rules
- Compare to previous period AND personal baseline; show both only if the story differs.
- Use "may" language; no diagnoses.
- Weekly = day-level. Monthly = week-over-week bars + best/worst week. Yearly = 12-cell monthly
  heat strip colored by average recovery, top 3 improvements, seasonal pattern.
- Data gates: weekly >=4 days, monthly >=15; else "Not enough data" (Oura also gates reports on
  wear history, S2).
- States: queued (skeleton + "Writing your report..."), ready, failed (retry).
- JSON contract for the LLM keeps UI deterministic:
  { headline, takeaways:[3], highlights:[{date,text}], lowlights:[{date,text}],
    patterns:[{text,confidence,n}], focus:[...], deltas:{recovery,strain,sleep,rhr} }

---------------------------------------------------------------------
## 5) Icon set + mapping

Recommendation: Lucide (permissive open-source license, ~1500 icons, 24x24 viewBox, plain SVG).
No build step: copy the needed icons' SVG inner markup into one hidden <svg> sprite of
<symbol id="i-..."> and use <use href="#i-...">. Tabler (MIT, 5000+ icons) is the fallback if a
name is missing. Search confirmed moon, bed, flame, droplet, footprints, heart-pulse, sparkles
exist in Lucide (S6). Inline only ~25 icons (~6 KB), never the whole library.

Style: stroke-width 1.75, round caps/joins, fill none, stroke currentColor; 20px in cards,
24px in tab bar. Verify each name on lucide.dev before copying (some, e.g. battery-charging,
audio-waveform, moon-star, beef, were not individually checked here).

| Need            | Lucide name         | Alt                            |
|-----------------|---------------------|--------------------------------|
| Recovery        | battery-charging    | heart-pulse                    |
| Strain          | activity            | zap                            |
| Sleep score     | moon-star           | moon                           |
| Moon            | moon                |                                |
| Bed             | bed                 | bed-double (time in bed)       |
| Heart / RHR     | heart-pulse         |                                |
| HRV             | audio-waveform      | tabler: wave-sine              |
| Steps           | footprints          |                                |
| Stress          | brain               | wind (calm)                    |
| Calories        | flame               |                                |
| Coach / AI      | sparkles            |                                |
| Sync / refresh  | refresh-cw          | cloud-check for "synced"       |
| Calendar        | calendar-days       | calendar-check                 |
| Settings        | settings            |                                |
| Water           | droplet             | droplets                       |
| Protein         | beef                | drumstick, egg                 |
| Tab: Today      | house               | layout-dashboard               |
| Tab: Trends     | trending-up         | chart-line                     |
| Tab: Reports    | file-text           | newspaper                      |
| Tab: Coach      | message-circle      |                                |
| Back to today   | rotate-ccw          | chevron-left                   |
| Highlight/low   | trending-up / trending-down |                        |
| Warning (stale) | triangle-alert      |                                |
| Close           | x                   |                                |

Rule: remove every emoji from UI strings, tips and coach templates; tips carry a category field
that maps to an icon.

---------------------------------------------------------------------
## 6) Typography, color, spacing tokens

### 6.1 Typography
- Primary: Inter (free, Google Fonts, variable). Tabular figures with
  font-variant-numeric: tabular-nums. Load weights 400/500/600/700 with display=swap + preconnect.
- Stack: Inter, -apple-system, "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif
  (system fallback is fine for offline Home Screen use).
- Optional athletic accent for dial numbers only: Barlow Condensed or Space Grotesk 600.
- Scale (px / weight / line-height):
  display 56/700/1.0 (dial value, letter-spacing -0.02em); title-1 28/700/1.15 (report headline 22-24);
  title-2 20/600/1.25 (card title); body 16/400/1.45; body-sm 14/400/1.4;
  caption 12/500/1.3 (uppercase labels, tracking .06em); stat 24/600/1 (vitals), unit 12 muted.
- Inputs and textareas must be >=16px or iOS zooms on focus.

### 6.2 Color tokens (dark)
    :root{
      --bg:#0b0d10; --surface-1:#14171c; --surface-2:#1b1f26; --surface-3:#242a33;
      --line:#2a303a;
      --text-1:#f2f4f7; --text-2:#a3abb8; --text-3:#6f7885; /* text-3 only >=14px */
      --rec-green:#0ca30c; --rec-yellow:#fab219; --rec-red:#d03b3b;
      --strain:#3987e5; --sleep:#9085e9;
      --hr:#e5586b; --focus:#6aa8ff;
    }
- Dial track rgba(255,255,255,.08); ring stroke 10px, round caps, animate dashoffset 600ms ease-out.
- Hypnogram: awake #c9707a, REM #9085e9, light #5f58b8, deep #3b3680; legend with labels.
- Zone-colored TEXT on dark uses lightened variants (green #35c435, yellow #fab219, red #ef6b6b)
  for >=4.5:1; fills and strokes use the exact brand zone colors.
- Hero card may carry an 8% zone-color tint background; other cards stay neutral.
- Do not use pure #000; near-black reduces OLED smear and halation.

### 6.3 Spacing, shape, motion
- 4px grid (4, 8, 12, 16, 20, 24, 32). Gutter 16, card padding 16, gap 12.
- Radii: card 20, button 14, chip 999, sheet top 24. 1px --line borders instead of shadows.
- Tap targets >=44x44px with >=8px between.
- Motion 160-240ms, cubic-bezier(.2,.8,.2,1); disable under prefers-reduced-motion.
- Tab bar: 56px + safe-area-bottom, backdrop-filter blur(20px) over --bg at 85%.

### 6.4 iOS web-app polish snippet
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#0b0d10">
    html{touch-action:manipulation;-webkit-text-size-adjust:100%;color-scheme:dark}
    body{background:var(--bg);padding:env(safe-area-inset-top) env(safe-area-inset-right) 0
         env(safe-area-inset-left);overscroll-behavior-y:contain}
    .tabbar{padding-bottom:env(safe-area-inset-bottom)}
    button,a,[role=button]{touch-action:manipulation;-webkit-tap-highlight-color:transparent;
         min-height:44px;min-width:44px}
- Avoid user-scalable=no (accessibility; ignored by iOS). touch-action: manipulation keeps pinch
  but removes double-tap zoom (S5). Set it on html, body and chart containers. If double-tap zoom
  persists on some element, add a JS fallback: track touchend times and preventDefault() when two
  occur within 300ms (listener {passive:false}).
- Pull-to-refresh: Home Screen web apps have no native PTR. Custom: when scrollTop==0 and the user
  drags down, translate a refresh-cw spinner up to 64px; release past 64px triggers sync; keep
  overscroll-behavior-y:contain.
- Sync status: store lastSync; render relative time, re-evaluate every 30s.
- Offline: cache last payload in localStorage (try/catch); show "Offline - showing data from 14:02".

---------------------------------------------------------------------
## 7) Sources

- S1 WHOOP, all new home screen (dials with deep-dive pages): https://www.whoop.com/us/en/thelocker/the-all-new-whoop-home-screen/
- S3 WHOOP, everything launched in 2025: https://www.whoop.com/us/en/thelocker/everything-whoop-launched-in-2025/
  and 2026 what's new: https://www.whoop.com/es/es/thelocker/2026-whats-new/
- WHOOP key metrics in one place: https://www.whoop.com/thelocker/your-key-whoop-metrics-all-in-one-place
- WHOOP navigation bar update: https://www.whoop.com/thelocker/app-update-navigation-bar
- WHOOP home critique: https://the5krunner.com/2023/03/28/new-whoop-home-screen-looks-pretty-but-is-it-as-intuitive/
- S2 Oura readiness and reports: https://ouraring.com/blog/how-readiness-scores-change-throughout-the-week/
  and https://support.ouraring.com/hc/lv/articles/360046061373
- S5 MDN touch-action: https://developer.mozilla.org/Web/CSS/touch-action
- WebKit, More Responsive Tapping on iOS: https://webkit.org/blog/5610/more-responsive-tapping-on-iOS/
- Can I use touch-action: https://caniuse.com/css-touch-action
- S4 MDN env(): https://developer.mozilla.org/en-US/docs/Web/CSS/env
- Polypane, safe area insets: https://polypane.app/blog/using-safe-area-inset-to-build-mobile-safe-layouts/
- S6 Lucide: https://lucide.dev/icons/moon and https://unpkg.com/lucide-static@0.539.0/font/symbol.html
- Inter: https://fonts.google.com/specimen/Inter
- Not researched in depth (patterns marked obs.): Athlytic, Bevel, Gentler Streak, Apple
  Fitness/Health, Garmin Morning Report, Ultrahuman.
