# Watch Coach: UX and Visual Design Audit

Scope: `web/index.html` (single file, vanilla JS, inline SVG). Mode: Operate (a daily-use dashboard). Reviewed by reading the full source and rendering at 375x812 with real history loaded.

Observations from the render (375px wide): the whole page is about 3200px tall; the day-nav arrow buttons are about 31x36px; the "First, about you" setup card sits above the score card and pushes it below the fold on a fresh device; the Sync button wraps under the title and competes with it; the toast overlaps stat cards; the date label follows the system locale, so the format is inconsistent with the English UI copy.

---

## 1. Prioritized issues

### P0 (broken or blocks the stated goals)

| # | Area | Problem | Fix |
|---|------|---------|-----|
| P0-1 | Whole page / charts | Double-tap zooms the page when inspecting the heart-rate chart or switching days. The viewport meta allows zoom and no `touch-action` is set on buttons, the chart SVGs only have `pan-y`, and `pointermove`/`pointerdown` tooltips fire on a surface the browser may treat as a double-tap target. | Add `touch-action: manipulation` to `html, body, button, a, input, select, .chart, .daystrip, .seg`. Charts use `touch-action: pan-y pinch-zoom` only if pinch is wanted; for scrub charts use `touch-action: none` on the plot area while a scrub is active (see 3.1). Add `user-select:none; -webkit-tap-highlight-color:transparent` on interactive chart and nav elements. Optionally also add `maximum-scale=1` in the viewport meta (iOS ignores it for pinch in Safari, but standalone web apps honour it); keep pinch-zoom available only on charts if you want accessibility zoom. A `dblclick` `preventDefault` is not reliable on iOS, so rely on `touch-action`. |
| P0-2 | Date navigation | Only prev/next arrows; `prev`/`next` also skip to the adjacent day that has data (`C.days`), so gaps are silent and you cannot jump to Oct 19. No way to snap back to Today. | Replace with the date strip plus calendar sheet in sections 2.2 and 3.3. Always provide a "Today" pill that appears whenever `sel !== today`. |
| P0-3 | Header / sync | Manual "Sync" button reading the clipboard; syncing is about to become automatic. The button also wraps to a second line on 375px. | Replace with a status line "Synced 12 min ago" (section 2.1) with states: fresh, stale, syncing, failed, never. Keep a small tap-to-retry on the status line only when stale or failed. Store `lastSyncAt` in `store.log[0].at` (already exists). |
| P0-4 | Coach tips | Emojis as icons (🟢 🟡 🔴 ❤️ 😴 🌊 💭 ⏰ 📉 🥩 🛏️ 🧠 🚶 ⚙️ 🧪 ⌚). They render differently per platform, clash with the dark data-viz palette, and the traffic-light emojis duplicate the ring color. | Replace the `ic` field with a semantic `kind` (`status|vitals|sleep|load|fuel|setup`) and render a 2px left accent bar plus a small mono-weight SVG glyph (set in 2.4). Text only for the lead sentence; no emoji anywhere in the UI. |

### P1 (significant UX weakness)

| # | Area | Problem | Fix |
|---|------|---------|-----|
| P1-1 | Page structure | One undifferentiated stack of 8 equal cards (about 3200px). Equal weight means nothing is primary. The Ask box sits above the charts, before the user has seen any detail. | Tab-free single scroll but with clear tiers: hero (score), coach (max 3 visible), details, trends, reports. Move "Ask the coach" into the Coach card as a collapsed "Ask a question" row, and move data and settings into a sheet opened from a header icon (section 2.8). |
| P1-2 | First run | The setup form renders first, above the hero, even when history is already loaded (as on the laptop). | Show setup only when `!store.settings.age`, as a dismissible banner row below the hero skeleton, not a full card before it. If data exists, use defaults (age 25) and prompt gently. |
| P1-3 | Score hero | Three equal rings of different meaning; recovery is the primary signal but is the same size as strain and sleep. The sublabel "Yellow · learning" is jargon. Rings use `font-size` attributes under 12px for "recovery"/"of 21". | Recovery becomes the large hero (about 168px ring); strain and sleep become two compact secondary tiles. Sublabels in plain words ("Moderate", "Still learning your baseline"). |
| P1-4 | Stat grid | Eight to ten stats in `auto-fit` 130px tiles that jump between 2 and 3 columns and leave orphan tiles (e.g. a lone "Cardio minutes"). Values carry units inline, so numerals are not aligned. | Fixed 2-column grid on mobile, 4 on tablet and up; stable ordering; unit as a smaller suffix span; group into "Body" and "Activity". |
| P1-5 | Charts: touch | Tooltips follow the pointer and sit at the finger position (hidden under the finger), `showTip` uses `clientX/Y` and flips unpredictably; no persistent selection; the crosshair vanishes on `pointerleave` which fires immediately on touch lift. | Use a pinned readout row above the chart (not a floating tooltip) on touch, plus the crosshair that persists after lift until the next tap outside. Spec in 3.1. |
| P1-6 | Trend charts | Bars cannot be tapped to open that day. Four stacked charts each with their own legend; the sleep and recovery charts share no x alignment cue. | Tap or click a bar to select that day and scroll the page to the top hero (spec 3.4); highlight the selected day in every trend. Use one shared range control and one shared selected-day marker. |
| P1-7 | Touch targets | Nav arrows about 31x36; segmented range buttons about 4px vertical padding (about 28px tall); summary toggles are text only; stat tiles and chips not interactive. All under the 44x44 iOS minimum. | Minimum 44px hit area for every control (spec in section 4). |
| P1-8 | Color/contrast | `--text-muted:#8f8e86` on `--surface-2:#242422` is about 4.7:1 (borderline for 11-12px text); chart axis labels use 11px muted text; `.chip.warn` text on dark brown; SVG sleep stage "Light" teal and "Deep" blue are close under deuteranopia; recovery uses red/yellow/green only. | Raise muted to `#9d9c93` (about 6:1); set a 12px minimum for any text; add a non-color cue to recovery (shape or label: "Low/Moderate/High") and to sleep stages (row position already encodes it, keep labels). |
| P1-9 | Reports (new) | No place for AI weekly, monthly, yearly reports. | Reports section and report reader sheet (2.7). |
| P1-10 | Toast | Fixed bottom toast overlaps content, never dismissible, no `aria-live`. | Move to top below the status bar, add `role="status"`, 4s auto-dismiss, tap to dismiss. |

### P2 (polish)

| # | Area | Problem | Fix |
|---|------|---------|-----|
| P2-1 | Typography | Everything is the system font at 12/13/15/20 only; the scores (the product) are 24px inside a small SVG. No numeric hierarchy. | Add a type scale (section 2.0) and `font-variant-numeric: tabular-nums` globally on numbers. |
| P2-2 | Dates | `toLocaleDateString(undefined, ...)` makes the label Russian ("сб, 13 июн.") while all copy is English. | Pass an explicit `"en-GB"` (or the user's setting) locale for every date format. |
| P2-3 | Sleep chart | Stage rows are 26px high with 11px labels; stat tiles below duplicate the 3 stage totals as large tiles; hypnogram bars are not keyboard-reachable. | Compress to a stacked proportion bar plus hypnogram; make segments focusable (`tabindex=0`) with the same readout row. |
| P2-4 | Empty states | "No data yet" instructions reference a Shortcut that will be obsolete once sync is automatic; empty chart states are single grey lines. | Per-section empty states (2.9). |
| P2-5 | Copy | "Pulsr" attribution footer, "Laptop AI model (Ollama)", "Last sync details (for troubleshooting)" are developer-facing in the main flow. | Move to Settings > Advanced. |
| P2-6 | Motion | `button:active{transform:scale(.98)}` only; no reduced-motion handling; no transitions on score change. | Add 150ms ring/number transitions inside `@media (prefers-reduced-motion: no-preference)`. |
| P2-7 | Layout | `main{max-width:980px}` but cards inside are stretched edge to edge on tablet; `.grid2` only at 760px. | Keep one column to 640px, two columns above; hero spans both. |
| P2-8 | Safe areas | Bottom padding handles the inset; no sticky header, so day navigation scrolls away and users must scroll to the top to change day. | Sticky compact header with the date strip (2.1, 2.2). |

---

## 2. Redesign spec (mobile, top to bottom)

Design direction: quiet, precise, instrument-panel. Data is the decoration. One accent per meaning (recovery zone color, strain blue, sleep violet). Fewer boxes, more whitespace and hairlines. Width target 375px, gutter 16px, content width 343px.

### 2.0 Tokens

```css
:root{
  /* surfaces */
  --bg:#0e0e0d;
  --surface-1:#171716;
  --surface-2:#20201e;
  --surface-3:#2a2a27;
  --line:#2f2f2b;
  --grid:#242421;

  /* text (contrast on --bg / --surface-1) */
  --text-primary:#f2f1ed;     /* 16:1 */
  --text-secondary:#cfcec4;   /* 12:1 */
  --text-muted:#9d9c93;       /* 6.3:1 on bg, 5.7:1 on surface-2 */

  /* meaning */
  --good:#2fbf6b;  --good-bg:#12301f;
  --warning:#f5b21f; --warning-bg:#33270a;
  --critical:#ef5a5a; --critical-bg:#361414;
  --strain:#4a93ee;
  --sleep:#9f95ee;
  --rhr:#e8683a;
  --deep:#4a93ee; --core:#2bb08a; --rem:#9f95ee; --awake:#e8683a;

  /* interactive */
  --accent:#4a93ee;
  --accent-bg:#142a47;
  --focus:#8fc0ff;

  /* spacing (4px base) */
  --s1:4px; --s2:8px; --s3:12px; --s4:16px; --s5:24px; --s6:32px; --s7:48px;

  /* radius */
  --r-sm:8px; --r-md:12px; --r-lg:20px; --r-pill:999px;

  /* type scale */
  --t-display:56px/1 ;  /* hero score */
  --t-h1:22px; --t-h2:13px; --t-body:15px; --t-small:13px; --t-micro:12px;

  --hit:44px;           /* minimum tap target */
  --header-h:56px;
  --strip-h:72px;
  --ease:cubic-bezier(.2,.8,.2,1);
}
html{touch-action:manipulation}
body{font:15px/1.5 -apple-system,"SF Pro Text",Inter,Roboto,sans-serif;font-variant-numeric:tabular-nums;
  background:var(--bg);color:var(--text-primary)}
h2{font-size:var(--t-h2);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted);margin:0}
button,[role=button],a,.chart,.daystrip,.seg{touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
:focus-visible{outline:2px solid var(--focus);outline-offset:2px;border-radius:var(--r-sm)}
```

Type scale used: score hero 56/700; section numbers 28/650; stat values 22/650; titles 15/600; body 15/400; labels 13/500; micro 12/500 (never below 12).

Cards: replace `.card` boxed look with `background:var(--surface-1); border-radius:20px; padding:16px; border:0` and 12px vertical gap. Hairline `1px solid var(--line)` only for list rows inside a card.

### 2.1 Header and sync status (sticky)

Height 56px plus safe-area top inset. Sticky, `background: color-mix(in srgb, var(--bg) 88%, transparent)`, `backdrop-filter: blur(12px)`, bottom hairline that fades in once scrolled.

```
[ Watch Coach ]                       [calendar icon btn 44x44] [gear btn 44x44]
Synced 12 min ago  ●
```

- Row 1: title 17/650 at left. Right: calendar button (opens sheet, 3.3) and settings button (opens settings sheet). Both 44x44 with 24px SVG icons (stroke 1.75, `currentColor`).
- Row 2: sync status, 13px, muted, with a 8px dot.

Status states (derive from `store.log[0].at`; `now - at`):

| State | Condition | Dot | Text |
|---|---|---|---|
| Fresh | under 30 min | `--good` | "Synced 12 min ago" |
| Aging | 30 min to 6 h | `--text-muted` | "Synced 2 h ago" |
| Stale | over 6 h | `--warning` | "Last synced yesterday 21:40" plus link "Check" |
| Syncing | in progress | pulsing `--accent` (static under reduced motion) | "Syncing…" |
| Failed | last attempt errored | `--critical` | "Sync failed. Tap to retry" (whole row is a 44px button) |
| Never | no log | `--text-muted` outline dot | "Not synced yet" |

Re-evaluate text every 30 s via `setInterval` and on `visibilitychange`. Use `aria-live="polite"` on state changes only (not on every minute tick: update text with `aria-live="off"` and flip to polite only on state transitions). Remove the `#sync` button and the clipboard flow once automatic sync ships; until then keep a "Sync now" action inside the settings sheet.

### 2.2 Date strip (sticky under header)

Height 72px. A horizontally scrolling strip of day chips, snap-aligned, ending on today, with the selected day centered.

- Chip: 44px wide x 60px tall, radius 12px, gap 6px. Top: weekday 12px muted (`Mon`); middle: day number 17/650; bottom: 6px recovery-zone dot (color by zone; hollow if no data).
- Selected: `background:var(--surface-3)`, 1.5px `--accent` ring, text primary. Today (when not selected): small underline tick under the number.
- Days with no data: number muted, no dot, still selectable (shows the empty state for that day).
- Future days: not rendered.
- Month change: a month label chip ("Oct") inserted before the first day of each month, 12px, muted, non-interactive.
- Range: render the last 60 days; scrolling to the left edge loads 60 more (cheap, it is just DOM). Older dates are reached through the calendar sheet.
- Scroll: `overflow-x:auto; scroll-snap-type:x proximity; scrollbar-width:none; overscroll-behavior-x:contain`. Chips `scroll-snap-align:center`.
- Right edge: a "Today" pill (36px high, min 44px hit area using padding) fixed over the strip when `sel !== today`; tapping scrolls the strip to today and selects it. When the user is on today the pill is hidden (`hidden`, not just visually).
- The selected day's full label appears in the hero (2.3): "Saturday, 13 June".

Component states: default, pressed (`background:var(--surface-2)`), selected, no-data, focus-visible. Chips are `role="tab"` inside `role="tablist" aria-label="Day"`, `aria-selected`, arrow keys move selection.

### 2.3 Score hero

Card, 16px padding, no inner border. Vertical stack.

1. Date line: 13px muted: "Saturday, 13 June" and, if viewing a past day, a chip "Past day" is not needed because the strip shows it. If the data for this day is partial, show a `chip.warn` "Partial day" (replaces "Latest data: ...").
2. Recovery ring: 168px, stroke 12px, `stroke-linecap:round`, track `var(--surface-3)`. Center: number 56/700 with a "%" at 24/600, below it the word label 15/600 in zone color ("Moderate"). Beneath the ring: a one-line plain sentence, 15px secondary: "Based on resting heart rate and sleep." with an info button (44px) that opens a popover listing inputs and confidence.
3. Two compact tiles in a row (gap 12px), each 50% width, `background:var(--surface-2)`, radius 16, padding 12px, 72px tall:
   - Strain: label "Strain" 12px muted; value "0.2" 28/650 plus "/ 21" 13px muted; a 4px progress bar in `--strain`; caption "Target 10-14" 12px.
   - Sleep: label "Sleep"; value "86%" 28/650; progress bar in `--sleep`; caption "6h 41m of 7h 45m".
4. Zone label color rules: green `--good`, yellow `--warning`, red `--critical`; always accompany by the word (High / Moderate / Low) so color is not the only cue.

States: loading skeleton (ring track only, shimmering text bars; no shimmer under reduced motion); no data for day (2.9); calibrating (caption "Still learning your baseline: 3 of 7 nights" with a 7-segment mini progress, replaces the unexplained "learning").

### 2.4 Coach insights card

Replaces "Coach" and "Ask the coach".

- Header row: "COACH" label (h2 style) at left; right: "Ask" text button (44px tall) that expands the ask field inline.
- Show the top 3 insights, ranked by priority (status, then anomalies, then sleep, then fuel); "Show N more" row (44px) expands the rest with a 200ms height transition (instant under reduced motion).
- Insight row (padding 12px 0, hairline between): a 2px vertical accent bar (full row height, radius 1) in the semantic color; then text. First line 15/600 headline (short, written from the existing tip text, for example "Moderate recovery: aim for strain 10-14"), second line 14px secondary body. No emoji, no glyph needed; optional 16px SVG glyph left of the headline using stroke icons: `heart-pulse`, `moon`, `battery`, `clock`, `droplet`, `info`. If glyphs are cut for time, the accent bar alone is acceptable.
- Semantic colors: status = zone color; vitals = `--rhr`; sleep = `--sleep`; load = `--strain`; fuel and setup = `--text-muted`.
- Data change in `tipsFor`: replace `add(ic, text)` with `add(kind, headline, body)` and drop the emoji strings. Headline/body split: split at the first ": " or ". " (a quick mechanical pass), then refine copy.
- Ask field (collapsed by default): textarea 3 rows, 44px "Ask" primary button, secondary "Copy my data". Answer renders in a `surface-2` block with `mdLite`. State: idle, thinking (text "Thinking…" with a 3-dot pulse), answered, error (inline critical text with Retry).
- Empty (no insights): "Nothing to flag today. Keep your routine." muted.

### 2.5 Detail sections

Order: Heart rate, Sleep, Body stats, Activity stats. Each is a card with header row (h2 label at left, readout at right).

Heart rate card:
- Header: "HEART RATE" and right-aligned micro text "Resting 62" (no reading counts here; move "N readings, about every X min" to the chart footer in muted 12px).
- Readout row above the plot (reserved height 40px so layout does not jump): default shows day range "Min 48 / Avg 71 / Max 132" (computed, 13px); while scrubbing shows "14:20 · 88 bpm" 22/650.
- Plot: height 180px, left axis 3 ticks, x labels at 00 06 12 18 24 (12px). Sleep window shaded with `--sleep` at 12 percent, workouts shaded `--strain`.
- Legend one line: resting line dashed, asleep swatch.

Sleep card:
- Header: "SLEEP" and right "23:40 - 07:25".
- Top: total asleep 28/650 ("7h 05m") and "of 7h 45m needed" 13px muted.
- Stacked proportion bar (12px high, radius 6) for Deep / Light / REM / Awake with the stage labels and percentages below as a 4-column row (each 44px min hit, tapping a stage highlights its segments in the hypnogram).
- Hypnogram: 4 rows x 28px, stage labels 12px, segments radius 3, focusable.
- Remove the three big stat tiles (duplicated by the proportion row).

Body stats (2-column grid, gap 8px): Resting HR, HRV (only if present), Blood oxygen (only if present), Respiration if present, Sleep efficiency, Consistency. Tile: `surface-1` row style, not nested cards: label 12px muted, value 22/650 with unit span 13px muted, note 12px secondary. Whole tile is a button that opens the trend for that metric (scroll to Trends and select the matching tab); optional in v1.

Activity stats: Steps, Exercise calories, Cardio minutes, Stress (value / 3 plus word). Stress word from existing thresholds.

All numbers use `tabular-nums`; locale `toLocaleString("en-GB")`.

### 2.6 Trends

Single "Trends" card with one shared control row and a metric switcher instead of four stacked charts on mobile.

- Segmented control: 7D | 30D | 90D | 1Y, each segment 44px tall, equal width, radius 12px outer, sliding thumb 200ms (instant under reduced motion).
- Metric tabs (horizontal chips, 44px high, `role="tablist"`): Recovery, Strain, Sleep, Resting HR. Selected chip filled with `--surface-3`. Only one chart rendered at a time on screens under 640px; on 640px and up show a 2x2 grid of all four (current behaviour).
- Chart height 180px. Bar width at 90D and 1Y: aggregate to weekly (90D) or monthly (1Y) averages to avoid 1-2px bars; selected bucket shows its range in the readout.
- Readout row above the chart (same pattern as the HR chart): default "30-day average 61%"; scrub or tap shows "Tue 9 Jun · 74%".
- The selected day (the day shown in the hero) has a 2px `--accent` underline marker and a lighter fill difference (others at 70 percent opacity).
- Legend for recovery zones stays, one line, 12px, with words.
- "Show as table": keep inside a `<details>`, but make `summary` 44px high.

### 2.7 Reports (weekly, monthly, yearly)

Position: after Trends. Section title "REPORTS".

- Three rows (44px+ each, 64px with subtitle), each a button: "This week" (subtitle: "Mon 24 Nov - Sun 30 Nov · ready" or "Generate"), "This month", "This year". Right side: chevron and state badge.
- Report states: not generated (outlined "Generate" button), generating (progress text "Writing your report…" and spinner, cancellable), ready (badge "New" if unread, date generated), stale (data changed since generation: badge "Out of date", button "Regenerate"), error (inline message, Retry).
- Past reports list below: "Earlier" collapsible list of previous weeks and months, most recent first, each row: period, one-line headline.
- Reader sheet (full-height bottom sheet, 3.3 pattern): header with period and close; body structure: headline (22/650), 3 key numbers row (recovery avg, sleep avg, strain avg with delta vs previous period shown as "+4" in good/critical color plus the arrow glyph and sign), "What went well", "Watch out", "Next week focus" lists (max 3 bullets each), a small sparkline per metric, footer "Generated by AI from your data on this device. Not medical advice." with Regenerate and Copy.
- Data contract: store reports in `store.reports[period_key] = {generatedAt, dataSig, model, sections}`; `dataSig` hashes the included days so "Out of date" can be detected.
- Provide the AI summary prompt via the existing `summaryText` extended to N days (7, 30, 365 with weekly aggregation for the year).

### 2.8 Settings and data (sheet)

Move out of the page body into a bottom sheet opened from the gear. Sections inside: Profile (age, sex, weight, height), Sleep (goal, max HR), Sync (status, "Sync now", last sync details), Coach AI (model), Data (Import, Back up, Restore, Erase all with a confirm sheet, destructive button in `--critical`). Inputs 48px high, 16px font (prevents iOS focus zoom: inputs under 16px trigger an auto-zoom on iOS, which is another zoom source; the current inputs inherit 15px, so set 16px). Footer text about privacy and score attribution at the bottom of this sheet, not on the main page.

### 2.9 Empty and edge states

| Surface | State | Copy and treatment |
|---|---|---|
| Whole app | No data ever | Illustration-free card: "No data yet" 17/650, "Your watch data will appear after the first sync." Sync status row shows "Not synced yet". A single secondary button "Import history" opens settings. |
| Hero | Selected day has no data | Ring track at 0, "—" in center, text "No data for Tue 19 Oct". Buttons: "Previous day with data" and "Today". Detail sections collapse to one line each ("No heart rate for this day."). |
| Hero | Day partial (today before sleep) | Chip "Partial day". Sleep tile caption "Waiting for last night's sleep". |
| Coach | No insights | "Nothing to flag today." |
| Charts | No points | Plot-height placeholder (same height to avoid layout jump) with muted centered text and a dashed baseline. |
| Reports | Fewer than 7 days of data | Row disabled with caption "Needs 7 days of data (3 so far)". |
| Setup | Age missing | Inline banner under hero: "Add your age for accurate strain" with an "Add" button opening settings. |
| Error | Storage full / blocked | Persistent banner under header (not a toast) with the message and "Back up" action. |

---

## 3. Interaction spec

### 3.1 Chart readouts without zoom

Principles: one gesture model for all charts; no floating tooltip under the finger on touch; no double-tap handling anywhere.

- CSS: `.chart svg{touch-action:pan-y}` stays so vertical page scroll works, but horizontal movement scrubs. On the HR chart and hypnogram add `user-select:none; -webkit-user-select:none; -webkit-touch-callout:none`.
- Events: use Pointer Events. On `pointerdown` call `svg.setPointerCapture(e.pointerId)`; track `startX/startY`. Decide intent after 8px of movement: if `|dx| > |dy|` it is a scrub (then call `e.preventDefault()` on `pointermove` and set `touch-action:none` via a class on the svg for the rest of the gesture; because `touch-action` is read at gesture start, pre-set `touch-action: pan-y` and rely on `pan-y` letting horizontal moves reach JS: horizontal movement is not consumed by the browser with `pan-y`, so `pointermove` continues to fire). If vertical, release capture and let the page scroll. A tap (movement under 8px, under 300ms) selects the nearest point.
- Readout: write into the reserved readout row (section 2.5), not into `#tip`. Keep `#tip` only for `pointerType === "mouse"` hover on desktop, positioned with `clientX/Y` as now.
- Persistence: on `pointerup` or `pointercancel` keep the crosshair and readout (do not hide on `pointerleave` for touch). Clear on: tap outside the chart (`pointerdown` on `document` where `!svg.contains(target)`), selecting another day, or an explicit "×" in the readout row (44px).
- Nearest point: HR uses the nearest of up to about 300 readings (current linear scan is fine; convert to binary search if the day has more than 2000 points). Add a 10px haptic-free visual nudge: a 6px dot with a 14px translucent halo.
- Keyboard and AT: chart wrapper `tabindex="0" role="application"` with `aria-roledescription="chart"`; Left and Right arrows move the point by one reading (Shift = 6 readings); announce readout via `aria-live="polite"` on the readout row (throttled to 250ms). Provide the data table alternative for trends (exists) and a "Min / Avg / Max" summary line for the HR chart.
- Zoom prevention checklist: `touch-action: manipulation` on `html` (kills double-tap-zoom delay and gesture on all descendants); inputs at 16px font-size; `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1">` (acceptable here because the app has its own zoom-free readouts; if accessibility zoom is a concern, drop `maximum-scale` and rely on `touch-action: manipulation`, which is sufficient for double-tap); no `dblclick` listeners; avoid `user-scalable=no` for accessibility reasons.

### 3.2 Swipe between days

- Surface: the score hero and detail sections container (`#dayview`). Not the trend charts or the date strip (they own horizontal gestures).
- Gesture: horizontal swipe with `dx > 60px` and `|dx| > 1.5 * |dy|` and velocity above 0.3 px/ms triggers: swipe right = previous day (earlier), swipe left = next day (later, ignored on today). Implement with Pointer Events on `#dayview` with `touch-action: pan-y`. Ignore gestures that start on a `.chart` or a scrollable element (`closest('.chart,.tablewrap,.daystrip')`).
- Visual feedback: during drag translate `#dayview` by `dx * 0.35` (rubber band) with opacity down to 0.7; on commit animate 180ms out then new content in from the opposite side (`transform: translateX(±24px) -> 0`, fade). Under reduced motion: swap instantly.
- Edge behavior: at today, left swipe rubber-bands and snaps back. At the oldest data day, right swipe still moves to earlier calendar days (empty state) down to the first stored day minus 0; stop at the first day with data.
- Keep the date strip in sync (`scrollIntoView({inline:'center',behavior})`) and update `sel` through a single `selectDay(d, {source})` function that also updates `history.replaceState` with `#day=YYYY-MM-DD` (do not collide with the `#d=` data hash; use the `?day=` query or `sessionStorage` instead if hash is risky).
- Prev/next arrows no longer exist visually; keep keyboard Left and Right arrows on desktop.

### 3.3 Calendar sheet

- Trigger: calendar icon in header (44x44) or tapping the hero date line.
- Presentation: bottom sheet, `position:fixed; inset:auto 0 0 0; max-height:85dvh; border-radius:20px 20px 0 0; background:var(--surface-1)`; backdrop `rgba(0,0,0,.5)`; drag handle 36x4; focus trap; `role="dialog" aria-modal="true" aria-label="Choose a date"`; close on backdrop tap, Escape, drag down more than 80px, or "Done". Slide 240ms `--ease` (instant under reduced motion). Lock body scroll with `overflow:hidden` on `body` while open.
- Contents: month header with prev/next month buttons (44x44) and a tappable month-year label that opens a month/year picker list (for the Oct 19 jump: choose "Oct" then "19", or scroll). Weekday row (Mon first, 12px). 7-column grid of 44x44 day cells (7 x 44 = 308px fits the 343px content width).
- Day cell: number 15px; below it a 5px dot for recovery zone (data days) or nothing; today ringed in `--accent`; selected filled `--accent-bg` with `--accent` text; days with no data at 45 percent opacity but still selectable; future days `disabled` and `aria-disabled`.
- Footer buttons: "Today" (secondary, 48px) that selects today and closes; "Done". Also a quick jump row of chips: "Yesterday", "7 days ago", "Last Monday", "Start of month".
- Native alternative: provide an optional `<input type="date">` fallback under "Type a date" (16px font) for fast entry; set `min` to the first data day and `max` to today. Use it if the custom grid is deferred (cheapest v1: a button styled as the calendar that triggers `input.showPicker()`), but the custom sheet is the target because it can show data dots.
- Behavior: selecting a day closes the sheet, sets `sel`, scrolls the date strip to it, and scrolls the page to the top of the hero. Dates outside `[firstDay, today]` are disabled. A date with no data goes to the empty state (2.9) rather than snapping to the nearest day (fixes the silent-skip behavior of the old arrows).
- Snap back: header "Today" pill in the date strip (2.2) and the "Today" button in the sheet; both call `selectDay(today)`.

### 3.4 Trend bar to open that day

- Tap or click on a bar (or line point) selects that day: the readout updates immediately (first tap), and a second action "Open day" (a 44px chip in the readout row: "Open Tue 9 Jun") sets `sel` and smooth-scrolls to the hero. A single tap that opens the day immediately is faster but conflicts with scrubbing; so: tap = select and readout; scrubbing = readout only; tap the readout chip = open. On desktop, a plain click opens the day directly (`pointerType === "mouse"`), hover shows the tooltip.
- Hit areas: each bar slot is at least 12px wide for hit testing even if the visible bar is thinner (current slot at 90D, 1Y is under 5px, so aggregate to weeks and months at those ranges, 2.6, and map taps to the nearest bucket; opening a week bucket opens the last day of that bucket).
- The chosen day is outlined in all four trend charts and the strip.

### 3.5 Other interactions

- Pull to refresh: not implemented (automatic sync). The status row handles retry.
- Sheets (settings, calendar, reports): shared `openSheet(id)` and `closeSheet()` helpers, one at a time, focus returned to the trigger on close.
- Haptics: none (web app). Pressed states only.
- Toasts: top, 4s, dismiss on tap, `role="status"`.

---

## 4. Accessibility checks

Contrast (WCAG 2.2 AA; ratios computed against the token values in 2.0):

| Pair | Ratio (approx) | Requirement | Result |
|---|---|---|---|
| text-primary on bg | 16:1 | 4.5 | pass |
| text-secondary on surface-1 | 11:1 | 4.5 | pass |
| text-muted `#9d9c93` on surface-1 `#171716` | 6.0:1 | 4.5 | pass (old `#8f8e86` on `#242422` about 4.7:1, borderline for 11px text) |
| text-muted on surface-2 `#20201e` | 5.6:1 | 4.5 | pass |
| zone colors (good, warning, critical) on surface-1 as text | 6.5 to 9:1 | 4.5 | pass |
| `--accent` ring/outline on surface-1 | 5.8:1 | 3 (non-text) | pass |
| Recovery ring track vs fill | track `#2a2a27`, fill at least 4:1 | 3 | pass |
| Chart gridlines `--grid` | decorative | none | fine; axis labels carry the info |

Verify with a script run in the console (`getComputedStyle` plus a luminance function) after implementing; re-check `.chip.warn` and the toast (white on `#2a5fa8` is about 6.4:1, fine).

Color independence: recovery zone always paired with a word (High/Moderate/Low); trend bars encode zone by color only, so add a pattern or a secondary cue: bars under 34 get a 2px top cap in `--critical` plus the readout word; add `aria-label` text with the zone name to each bar. Sleep stages are distinguished by row position and labels, not color alone. Avoid red/green as the only delta signal in reports; always include a sign and arrow.

Tap targets: every interactive element at least 44x44 CSS px including date chips (44x60), nav icons (44x44), segmented control segments (44 high), `summary` rows (44 high), sheet actions (48 high), calendar cells (44x44), chart readout "Open" chip (44 high via padding). Adjacent targets separated by at least 8px, or the targets themselves are 44px. Audit script: iterate `button,a,[role=button],summary,input,select` and report `getBoundingClientRect()` under 44.

Reduced motion:

```css
@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
}
```
Use `matchMedia('(prefers-reduced-motion: reduce)')` in JS to skip swipe animations, `scrollIntoView` smooth behavior, and ring animations. No auto-playing or looping motion except the sync "syncing" pulse, which becomes static.

Semantics and screen readers:
- Landmarks: `<header>`, `<main>`, sections with `aria-labelledby`. Headings in order (h1 app title, h2 sections).
- Rings: `role="img"` with a full label ("Recovery 52 percent, moderate"). Charts: `role="img"` with a summary `aria-label` (for example "Heart rate across the day, 48 to 132 beats per minute") plus keyboard scrubbing (3.1) and the existing table for trends.
- Date strip: tablist semantics; calendar sheet: dialog with focus trap, `aria-modal`, Escape to close, focus returns to the trigger; selected cell `aria-current="date"` for today and `aria-selected` for the chosen day.
- Live regions: sync status (state changes only), toasts, chart readout row.
- Forms: visible labels already exist; add `autocomplete="off"`, `inputmode`, and 16px size.
- Dynamic Type: use `rem`-based sizes for body text where practical; test at iOS text size Large (layout must not clip the hero tiles; allow tiles to wrap to one column when `font-size` is scaled).
- Focus: visible 2px outline on all interactive elements (keyboard and switch control), no `outline:none`.
- Language: `<html lang="en">`; format dates and numbers with an explicit locale so text and speech match the declared language.

Safe areas and PWA: keep `viewport-fit=cover`; header gets `padding-top: env(safe-area-inset-top)`; sheets get `padding-bottom: env(safe-area-inset-bottom)`; the sticky date strip offset is `top: calc(var(--header-h) + env(safe-area-inset-top))`. Status bar style `black-translucent` means content slides under the status bar, so the sticky header background must be opaque enough.

---

## 5. Suggested implementation order (single file)

1. P0-1: `touch-action: manipulation`, 16px inputs, viewport tweak. Ten minutes; ships the zoom fix alone.
2. Remove emojis (P0-4): `tipsFor` kinds, row component.
3. Header status plus date strip plus "Today" pill (P0-2, P0-3); replace `#prev/#next/#sync`.
4. Calendar sheet and swipe (3.2, 3.3).
5. Chart readout row and pointer model (3.1); trend tap-to-open (3.4); weekly/monthly aggregation for 90D and 1Y.
6. Hero restructure and stat grid; settings sheet extraction.
7. Reports section and reader sheet once the AI endpoint exists.
8. Accessibility pass using the checks in section 4.
