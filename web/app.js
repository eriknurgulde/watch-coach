"use strict";
/* Watch Coach UI. Depends on engine.js (storage, parsing, scoring). */

// ───────────────────────── small helpers
const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }, del(k) { try { localStorage.removeItem(k); } catch (e) { } } };
const getKey = () => (LS.get("watchcoach.key") || "").trim();
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const today = () => Math.floor(nowWall() / DAY);
const ico = (n, c = "") => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const dayOfUTC = (y, m, d) => Math.floor(Date.UTC(y, m, d) / 86400000);
const monOf = d => d - ((dayDate(d).getUTCDay() + 6) % 7);
store.reports = store.reports || {};
store.sync = store.sync || {};
let ui = {}; try { ui = JSON.parse(LS.get("watchcoach.ui") || "{}") || {}; } catch (e) { }
const saveUI = () => LS.set("watchcoach.ui", JSON.stringify(ui));
const fx = (v, n = 0) => ok(v) ? Number(v).toFixed(n) : "—";
const deepStrip = t => String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^[\s\S]*<\/think>/, "").trim();

// ───────────────────────── optional modules (journal.js, workouts.js, program.js); app works without them
const J = () => (typeof Journal !== "undefined" ? Journal : null);
const WK = () => (typeof Workouts !== "undefined" ? Workouts : null);
const safe = (f, fb = "") => { try { const v = f(); return v == null ? fb : v; } catch (e) { console.error(e); return fb; } };
function renderWorkouts() { const el = $("#v-workouts"); if (WK()) { safe(() => Workouts.render(el)); enterTab("workouts", el); } else el.innerHTML = `<div class="card empty">${ico("dumbbell")}<h3>Workouts</h3><p>Loading…</p></div>`; }
// extra lines for AI prompts: check-ins + training in [a, b]
function extraContext(a, b) {
  const L = [];
  if (J()) { const x = safe(() => Journal.promptLines(a, b)); if (x) L.push(x); }
  if (WK()) { const x = safe(() => Workouts.promptLines(a, b)); if (x) L.push(x); }
  return L.join("\n");
}

// ───────────────────────── state
let C = null, sel = today(), tab = ["today", "trends", "workouts", "reports", "coach"].includes(ui.tab) ? ui.tab : "today";
let range = [7, 30, 90, 365].includes(ui.range) ? ui.range : 30, metric = ui.metric || "recovery";
let repKind = ["week", "month", "year"].includes(ui.repKind) ? ui.repKind : "week", repAnchor = today();
let showAllTips = false;

// ───────────────────────── coach insights (rule-based, always available offline). Same rules as before; icon = semantic kind.
function tipsFor(D, C) {
  const t = [];
  const add = (kind, icon, text) => t.push({ kind, icon, text });
  if (!D) return t;
  if (D.recovery != null) {
    const [a, b] = strainTarget(D.recovery); const z = zone(D.recovery);
    add("status", "battery-charging",
      z === "green" ? `Recovery ${Math.round(D.recovery)}%: you're ready to push. A strain of ${a}–${b} today is a good day.`
        : z === "yellow" ? `Recovery ${Math.round(D.recovery)}%: a normal day. Aim for a strain of ${a}–${b}: train, but don't go all out.`
          : `Recovery ${Math.round(D.recovery)}%: your body is asking for an easy day. Keep strain around ${a}–${b} (walks, mobility) and sleep early.`);
  }
  if (ok(D.rhr) && D.rhrBase.n >= 3) {
    const dl = D.rhr - D.rhrBase.mean;
    if (dl >= 5) add("vitals", "heart-pulse", `Resting heart rate is ${Math.round(D.rhr)}, about ${Math.round(dl)} above your normal (${Math.round(D.rhrBase.mean)}). Usual causes: short sleep, alcohol, a late heavy meal, stress, or a cold coming on.`);
    else if (dl <= -3) add("vitals", "heart-pulse", `Resting heart rate ${Math.round(D.rhr)} is below your normal (${Math.round(D.rhrBase.mean)}). That's a good sign of recovery.`);
  }
  if (D.sleep) {
    const s = D.sleep, short = D.need * 60 - s.asleep;
    if (short > 45) add("sleep", "moon", `You slept ${dur(s.asleep)} but needed about ${dur(D.need * 60)}. A 20-minute nap before 15:00 or an earlier night will help.`);
    else add("sleep", "moon", `You slept ${dur(s.asleep)}, close to what you needed (${dur(D.need * 60)}). Nice.`);
    if (s.hasStages && s.asleep > 0) {
      const deepPct = s.stages.deep / s.asleep * 100, remPct = s.stages.rem / s.asleep * 100;
      if (deepPct < 10) add("sleep", "moon", `Deep sleep was only ${Math.round(deepPct)}% (usually 13–23%). Late caffeine, alcohol and a warm room cut deep sleep.`);
      if (remPct < 15) add("sleep", "moon", `REM sleep was ${Math.round(remPct)}% (usually 20–25%). It mostly comes late in the night, so sleeping in a regular, longer window helps.`);
    }
    if (D.cons != null && D.cons < 0.7) add("sleep", "clock", `Your sleep times have been irregular. Going to bed and waking up within the same 30 minutes each day improves recovery a lot.`);
  } else if (D.d === Math.floor(nowWall() / DAY)) {
    add("setup", "info", "No sleep recorded for last night. Wear the watch to bed, then open Huawei Health in the morning so it syncs.");
  }
  const week = C.days.filter(x => x.d <= D.d && x.d > D.d - 7 && x.sleep);
  if (week.length >= 3) {
    const debt = week.reduce((s, x) => s + Math.max(0, C.goal * 60 - x.sleep.asleep), 0);
    if (debt > 180) add("sleep", "trending-down", `Sleep debt this week: about ${dur(debt)} below your goal. Pay it back with earlier nights rather than long lie-ins.`);
  }
  const W = store.settings.weight;
  if (W) {
    const hard = D.strain != null && D.strain >= 10;
    const pT = Math.round(W * 2.0), wT = W * 0.035 + (hard ? 0.5 : 0), got = J() ? safe(() => Journal.intake(iso(D.d)), null) : null;
    const logged = got && (got.protein_g || got.water_ml) ? ` Logged so far: ${Math.round(got.protein_g || 0)} g protein, ${((got.water_ml || 0) / 1000).toFixed(1)} L water.` : " Log what you eat and drink in the check-in below.";
    add("fuel", "droplet", `Fuel target: ${pT} g protein (2 g per kg for muscle gain) and ${wT.toFixed(1)} L of water.${logged}`);
  }
  const bt = bedtimeFor(C, D.d, D.need);
  if (bt != null) add("sleep", "bed", `To wake up recovered, aim to be in bed by ${hm(bt)}.`);
  if (D.stress && D.stress.highMin >= 60) add("vitals", "wind", `About ${dur(D.stress.highMin)} of high stress today (heart rate well above resting while not exercising). Try a short walk or a few minutes of slow breathing.`);
  if (D.steps != null) {
    const prev = C.days.filter(x => x.d < D.d && x.d >= D.d - 7 && x.steps != null).map(x => x.steps);
    if (prev.length >= 3 && D.d < Math.floor(nowWall() / DAY)) { const avg = mean(prev); if (D.steps < avg * 0.6) add("load", "footprints", `${fmtN(D.steps)} steps, well below your recent average (${fmtN(avg)}).`); }
  }
  if (D.hrN > 0 && D.worn > 2 && D.hrN / D.worn < 4) add("setup", "info", `The watch sent a heart rate reading only about every ${Math.round(60 / (D.hrN / D.worn))} min, so strain is approximate. In Huawei Health set heart rate monitoring to "Continuous".`);
  if (D.calibrating) add("setup", "info", `Still learning your normal: ${D.rhrNights}/7 nights with resting heart rate. Scores get more personal after a week of wearing the watch at night.`);
  return t;
}
const KIND_COLOR = (k, D) => ({ status: zoneFill(D && D.recovery), vitals: "var(--rhr)", sleep: "var(--sleep)", load: "var(--strain)", fuel: "var(--text-secondary)", setup: "var(--text-muted)" }[k] || "var(--text-muted)");
function splitTip(text) {
  let i = text.indexOf(": "); if (i > 0 && i < 64) return [text.slice(0, i), text.slice(i + 2, i + 3).toUpperCase() + text.slice(i + 3)];
  i = text.indexOf(". "); if (i > 0 && i < text.length - 2) return [text.slice(0, i), text.slice(i + 2)];
  return [text, ""];
}

// ───────────────────────── sync
const sync = { state: "idle", err: "", errKind: "", status: null, lastPull: 0, last: 0 };
const toMs = v => { if (v == null) return 0; if (typeof v === "number") return v < 1e12 ? v * 1000 : v; const n = Date.parse(v); return isNaN(n) ? 0 : n; };
function syncInfo() {
  const key = getKey(); let cls = "never", t = "Not synced yet";
  if (sync.state === "syncing") return { cls: "syncing", t: "Syncing…" };
  if (sync.state === "failed") return { cls: "failed", t: (sync.err || "Sync failed") + (sync.errKind === "key" ? ". Check Settings" : ". Tap to retry") };
  const at = key ? (toMs(sync.status && sync.status.lastIngestAt) || sync.lastPull) : (store.log[0] && store.log[0].at) || 0;
  if (!at) return { cls, t };
  const age = Date.now() - at, min = Math.floor(age / 60000);
  const d = new Date(at), same = d.toDateString() === new Date().toDateString(), yest = d.toDateString() === new Date(Date.now() - 864e5).toDateString();
  const clock = d.toLocaleTimeString(LOC, { hour: "2-digit", minute: "2-digit" });
  if (min < 30) { cls = "fresh"; t = min < 1 ? "Synced just now" : `Synced ${min} min ago`; }
  else if (min < 360) { cls = "aging"; t = `Synced ${Math.floor(min / 60) || 0} h ago`; if (min < 60) t = `Synced ${min} min ago`; }
  else { cls = "stale"; t = `Last synced ${same ? "today" : yest ? "yesterday" : d.toLocaleDateString(LOC, { day: "numeric", month: "short" })} ${clock}`; }
  if (key && sync.status) { const n = sync.status.lastUpserted ?? sync.status.lastLines; if (ok(n)) t += ` · ${fmtN(n)} readings`; }
  return { cls, t };
}
let lastSyncCls = "";
function paintSync() {
  const { cls, t } = syncInfo(), row = $("#syncRow");
  row.className = "sync " + cls; $("#syncTxt").textContent = t;
  if ($("#setSync")) $("#setSync").textContent = t;
}
async function syncNow(manual, healed) {
  const key = getKey();
  if (!key) return clipboardSync(manual);
  if (sync.state === "syncing") return;
  sync.state = "syncing"; paintSync();
  try {
    const since = store.sync.cursor || 0; let after = "", maxCur = since, total = 0, pages = 0;
    for (; ;) {
      const r = await fetch(`/api/data?since=${since}${after ? "&after=" + encodeURIComponent(after) : ""}`, { headers: { Authorization: "Bearer " + key }, cache: "no-store" });
      if (r.status === 401) { const e = new Error("Sync key rejected"); e.kind = "key"; throw e; }
      if (!r.ok) throw new Error(r.status === 404 ? "Sync isn't available on this server" : `Sync failed (${r.status})`);
      const text = await r.text();
      if (/^\s*</.test(text)) throw new Error("Sync isn't available on this server");
      if (text.trim()) total += ingest(text, "sync").newTotal;
      const c = +r.headers.get("X-Cursor"); if (c > maxCur) maxCur = c;
      if (r.headers.get("X-More") === "1" && r.headers.get("X-After") && ++pages < 400) { after = r.headers.get("X-After"); continue; }
      break;
    }
    store.sync.cursor = Math.max(since, maxCur - 60000); save();
    try { const r = await fetch("/api/status", { headers: { Authorization: "Bearer " + key }, cache: "no-store" }); if (r.ok) sync.status = await r.json(); } catch (e) { }
    // Self-heal: this device's copy must match the cloud exactly. If the counts differ (stale or extra local rows), re-download everything once.
    if (!healed && sync.status && +sync.status.total > 0) {
      const have = Object.values(store.samples).reduce((a, o) => a + Object.keys(o).length, 0);
      if (have !== +sync.status.total) { store.samples = fresh().samples; store.sync.cursor = 0; save(); sync.state = ""; return syncNow(manual, true); }
    }
    try { await Cloud.sync(); } catch (e) { }
    sync.state = "ok"; sync.lastPull = Date.now(); sync.last = Date.now();
    if (total > 0 && WK()) safe(() => Workouts.onNewData());
    if (total > 0 || !C || !C.days.length) { render(); if (manual && total) toast(`Synced: ${fmtN(total)} new readings`); }
    else if (manual) toast("Already up to date");
  } catch (e) { sync.state = "failed"; sync.err = e.kind === "key" ? e.message : (e instanceof TypeError ? "Offline" : e.message); sync.errKind = e.kind || ""; }
  paintSync();
  if (tab === "today") renderToday();
}
async function clipboardSync(manual) {
  let text = "";
  try { text = await navigator.clipboard.readText(); } catch (e) { return toast("Couldn't read the clipboard. Tap again and choose Paste."); }
  if (!text || !looksLikeData(text)) return toast("Nothing to sync. Run Sync Watch (or open and close Huawei Health) first. If iPhone said 'not allowed', see the setup guide.");
  const r = ingest(text, "clipboard");
  try { await navigator.clipboard.writeText(""); } catch (e) { }
  sel = today(); render(); paintSync();
  toast(`Synced: ${fmtN(r.newTotal)} new readings`);
}
const looksLikeData = t => t.split(/\r?\n/).slice(0, 20).some(l => { const p = l.split("|"); return p.length >= 4 && typeCode(p[0]) && parseT(p[1]) != null; });
function maybeAutoSync() { if (getKey() && Date.now() - sync.last > 20000) syncNow(false); }

// data from the iPhone Shortcut:  page.html#d=<url-encoded lines>
function receiveHash() {
  const h = location.hash; if (!h.startsWith("#d=")) return false;
  let text = h.slice(3);
  try { text = decodeURIComponent(text.replace(/\+/g, "%20")); } catch (e) { try { text = decodeURIComponent(text); } catch (e2) { } }
  history.replaceState(null, "", location.pathname + location.search);
  const r = ingest(text, "iPhone shortcut"); sel = today();
  toast(r.lines ? `Synced: ${fmtN(r.newTotal)} new readings` : "The shortcut sent no data. Check its steps.");
  return true;
}

// ───────────────────────── AI backends
let pendingAsk = null; // iOS Shortcut round-trip: {t, onText, onReady}
async function askAI(messages, kind = "ask") {
  const key = getKey(), maxTok = kind === "report" ? 1200 : 700; let lastErr = null;
  if (key) {
    try {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 150000);
      const r = await fetch("/api/ai", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ messages, kind, max_tokens: maxTok }), signal: ctl.signal });
      clearTimeout(to);
      if (r.ok) { const j = await r.json(); const text = deepStrip(j && j.text); if (!text) throw Object.assign(new Error("The AI sent an empty answer."), { fatal: true, retry: true }); return { text, model: j.model || "cloud" }; }
      if (r.status === 401) throw Object.assign(new Error("Sync key rejected. Check it in Settings."), { fatal: true });
      if (r.status === 404 || r.status === 405) lastErr = new Error("AI endpoint not found on this server");
      else throw Object.assign(new Error(r.status === 502 || r.status === 503 || r.status === 504 ? "The AI service is busy right now." : `AI service error (${r.status}).`), { fatal: true, retry: true });
    } catch (e) { if (e.fatal) throw e; lastErr = e.name === "AbortError" ? Object.assign(new Error("The AI took too long."), { retry: true }) : e; }
  }
  if (isLocal) {
    const model = store.settings.model || "qwen3.5:4b";
    const body = think => JSON.stringify({ model, stream: false, ...(think === false ? { think: false } : {}), ...(kind === "report" ? { format: "json" } : {}), options: { num_predict: maxTok + 400 }, messages });
    try {
      let r = await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", body: body(false) });
      if (!r.ok) r = await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", body: body(null) });
      const j = await r.json(); if (j.error) throw new Error(j.error);
      return { text: deepStrip(j.message && j.message.content) || "(empty answer)", model };
    } catch (e) { throw Object.assign(new Error("Couldn't reach Ollama on this laptop. Is it running? (" + e.message + ")"), { retry: true }); }
  }
  if (isIOS) {
    const prompt = messages.filter(m => m.role !== "assistant").map(m => m.content).join("\n\n");
    pendingAsk = { t: Date.now() };
    location.href = "shortcuts://run-shortcut?name=" + encodeURIComponent("Ask Coach") + "&input=text&text=" + encodeURIComponent(prompt);
    return { pending: true, pa: pendingAsk };
  }
  throw Object.assign(lastErr || new Error("No AI is available here. Add a sync key in Settings, or use Copy my data."), { retry: !!lastErr });
}
async function readShortcutAnswer(pa) {
  let t = ""; try { t = await navigator.clipboard.readText(); } catch (e) { return toast("Couldn't read the answer. Tap Show answer again and choose Paste."); }
  if (!t.trim() || looksLikeData(t)) return toast("No answer found yet. Wait for the shortcut to finish, then try again.");
  if (pendingAsk === pa) pendingAsk = null; try { await navigator.clipboard.writeText(""); } catch (e) { }
  pa.onText && pa.onText(t);
}
addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (pendingAsk && Date.now() - pendingAsk.t < 15 * 60000 && pendingAsk.onReady) pendingAsk.onReady();
  maybeAutoSync(); paintSync();
});

// light markdown for AI answers
function md(t) {
  const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (let line of deepStrip(t).split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inl(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inl(m[1])}</li>`); }
    else if (!line.trim()) close();
    else if ((m = line.match(/^#+\s*(.*)$/))) { close(); out.push(`<p><strong>${inl(m[1])}</strong></p>`); }
    else { close(); out.push(`<p>${inl(line)}</p>`); }
  }
  close(); return out.join("");
}

// ───────────────────────── tooltips (desktop hover only)
const tipEl = $("#tip");
function showTip(e, html) { tipEl.innerHTML = html; tipEl.style.display = "block"; const r = tipEl.getBoundingClientRect(); let x = e.clientX + 12, y = e.clientY - r.height - 10; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 12; if (y < 8) y = e.clientY + 16; tipEl.style.left = x + "px"; tipEl.style.top = y + "px"; }
const hideTip = () => { tipEl.style.display = "none"; };

// ───────────────────────── chart primitives
function barPath(x, y, w, h, r) { r = Math.min(r, w / 2, h); if (h <= 0) return ""; return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; }
const svgEl = (w, h, label) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label || "chart")}">`;
function axisY(W, P, y, ticks, fmt) { return ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${P.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--text-muted)">${fmt ? fmt(v) : v}</text>`).join(""); }
const mdot = (c) => `<i style="background:${c}"></i>`;

// Trend metrics
const METRICS = {
  recovery: { label: "Recovery", get: D => D.recovery, fmt: v => Math.round(v) + "%", max: 100, ticks: [0, 50, 100], good: 1, color: "zone", dot: "var(--good)" },
  strain: { label: "Strain", get: D => D.strain, fmt: v => v.toFixed(1), max: 21, ticks: [0, 10, 21], good: 0, color: "var(--strain)", dot: "var(--strain)" },
  sleep: { label: "Sleep", get: D => D.sleep ? D.sleep.asleep / 60 : null, fmt: v => dur(v * 60), tickFmt: v => v + "h", ref: D => D.need, good: 1, color: "var(--sleep)", dot: "var(--sleep)" },
  rhr: { label: "Resting HR", get: D => D.rhr, fmt: v => Math.round(v) + " bpm", line: true, good: -1, color: "var(--rhr)", dot: "var(--rhr)" },
  steps: { label: "Steps", get: D => D.steps, fmt: v => fmtN(v), tickFmt: v => v >= 1000 ? (v / 1000) + "k" : v, good: 1, color: "var(--steps)", dot: "var(--steps)" }
};
function bucketsFor(rng, end) {
  const out = [];
  if (rng <= 30) for (let d = end - rng + 1; d <= end; d++) out.push({ a: d, b: d, label: rng <= 7 ? dayDate(d).toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short" }) : fmtShort(d), full: fmtDay(d) });
  else if (rng === 90) for (let i = 12; i >= 0; i--) { const b = end - i * 7, a = b - 6; out.push({ a, b, label: fmtShort(a), full: `${fmtShort(a)} – ${fmtShort(b)}`, wk: true }); }
  else {
    const e = dayDate(end); let y = e.getUTCFullYear(), m = e.getUTCMonth();
    for (let i = 11; i >= 0; i--) { let mm = m - i, yy = y; while (mm < 0) { mm += 12; yy--; } const a = dayOfUTC(yy, mm, 1), b = Math.min(dayOfUTC(yy, mm + 1, 1) - 1, end); out.push({ a, b, label: dayDate(a).toLocaleDateString(LOC, { timeZone: "UTC", month: "short" }), full: dayDate(a).toLocaleDateString(LOC, { timeZone: "UTC", month: "long", year: "numeric" }), mo: true }); }
  }
  return out;
}
function fillBucket(bk, M) {
  const ds = []; for (let d = bk.a; d <= bk.b; d++) { const D = C.byDay.get(d); if (D) ds.push(D); }
  const v = ds.map(M.get).filter(ok); bk.n = v.length; bk.val = v.length ? mean(v) : null;
  bk.ref = M.ref ? mean(ds.map(M.ref).filter(ok)) : null;
  bk.band = (M.line && bk.a === bk.b && ds[0] && ds[0].rhrBase.n ? [ds[0].rhrBase.mean - ds[0].rhrBase.sd, ds[0].rhrBase.mean + ds[0].rhrBase.sd] : null);
  bk.dayD = ds[0]; bk.hasAny = ds.length > 0;
  let od = bk.b; for (let d = bk.b; d >= bk.a; d--) { const D = C.byDay.get(d); if (D && ok(M.get(D))) { od = d; break; } } bk.open = od;
  return bk;
}
function drawTrend(el, bks, M, o = {}) {
  const W = Math.max(280, el.clientWidth || 320), H = o.h || 190, P = { l: 40, r: 6, t: 10, b: 24 };
  const vals = bks.map(b => b.val), n = bks.length;
  const all = [...vals, ...bks.map(b => b.ref)].filter(ok);
  let yMin = 0, yMax = M.max;
  if (M.line) { yMin = all.length ? Math.floor(Math.min(...all, ...bks.flatMap(b => b.band || [])) - 2) : 40; yMax = all.length ? Math.ceil(Math.max(...all, ...bks.flatMap(b => b.band || [])) + 2) : 80; }
  else if (!M.max) { const mx = all.length ? Math.max(...all) : 10; const step = M === METRICS.steps ? 2000 : 2; yMax = Math.max(step * 2, Math.ceil((mx + 0.01) / step) * step); if (M === METRICS.sleep) yMax = Math.max(10, yMax); }
  const ticks = M.ticks || (M === METRICS.sleep ? [0, 4, 8] : [yMin, Math.round((yMin + yMax) / 2), yMax]);
  if (M === METRICS.steps) { ticks.length = 0; ticks.push(0, yMax / 2, yMax); }
  const slot = (W - P.l - P.r) / n, x = i => P.l + i * slot, y = v => P.t + (H - P.t - P.b) * (1 - (v - yMin) / (yMax - yMin || 1));
  const tf = M.tickFmt || (v => Math.round(v));
  let s = svgEl(W, H, `${M.label} trend chart`) + axisY(W, P, y, ticks, tf);
  const selI = bks.findIndex(b => sel >= b.a && sel <= b.b);
  if (M === METRICS.recovery) [[67, 100, "var(--ring-good)"], [34, 67, "var(--ring-warn)"], [0, 34, "var(--ring-bad)"]].forEach(([lo, hi, c]) => { s += `<rect x="${P.l}" y="${y(hi)}" width="${W - P.l - P.r}" height="${y(lo) - y(hi)}" fill="${c}" opacity=".06"/>`; });
  if (o.avg != null && ok(o.avg) && !M.ref) s += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(o.avg)}" y2="${y(o.avg)}" stroke="var(--text-muted)" stroke-dasharray="4 4" stroke-width="1"/>`;
  if (M.line) {
    if (bks.every(b => b.band)) { let g = `M${bks.map((b, i) => (x(i) + slot / 2) + "," + y(b.band[1])).join("L")}L${bks.map((b, i) => [x(i) + slot / 2, y(b.band[0])]).reverse().map(p => p.join(",")).join("L")}Z`; s += `<path d="${g}" fill="var(--surface-3)" opacity=".55"/>`; }
    let d = "", pen = false; vals.forEach((v, i) => { if (!ok(v)) { pen = false; return; } d += (pen ? "L" : "M") + (x(i) + slot / 2).toFixed(1) + "," + y(v).toFixed(1); pen = true; });
    s += `<path d="${d}" fill="none" stroke="${M.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    vals.forEach((v, i) => { if (ok(v) && (n <= 30 || (!ok(vals[i - 1]) && !ok(vals[i + 1])))) s += `<circle cx="${x(i) + slot / 2}" cy="${y(v)}" r="${n <= 14 ? 4 : 3}" fill="${M.color}" stroke="var(--surface-1)" stroke-width="2"/>`; });
  } else {
    const bw = clamp(slot * (n > 40 ? .7 : .62), 3, 34);
    vals.forEach((v, i) => { if (!ok(v)) return; const top = y(Math.max(v, yMin)); const col = M.color === "zone" ? zoneFill(v) : M.color; s += `<path d="${barPath(x(i) + (slot - bw) / 2, top, bw, y(yMin) - top, Math.min(4, bw / 2))}" fill="${col}" ${selI >= 0 && i !== selI && o.dim ? 'opacity=".62"' : ""}/>`; });
    if (M.ref) { let d = ""; bks.forEach((b, i) => { if (!ok(b.ref)) return; d += (d && ok(bks[i - 1] && bks[i - 1].ref) ? "L" : "M") + (x(i) + slot / 2) + "," + y(b.ref); }); s += `<path d="${d}" fill="none" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="4 4"/>`; }
  }
  if (selI >= 0 && o.marker !== false) s += `<rect x="${x(selI) + slot / 2 - Math.min(10, slot / 2)}" y="${H - P.b + 3}" width="${Math.min(20, slot)}" height="2.5" rx="1.2" fill="var(--accent)"/>`;
  const every = n <= 8 ? 1 : n === 30 ? 5 : n === 13 ? 3 : n === 12 ? 2 : Math.ceil(n / 6);
  bks.forEach((b, i) => { if ((n - 1 - i) % every === 0 || n <= 8) s += `<text x="${x(i) + slot / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${b.label}</text>`; });
  s += `<line class="xh" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-muted)" visibility="hidden"/><rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg>`;
  el.innerHTML = s;
  const svg = el.querySelector("svg"), xh = svg.querySelector(".xh"), rd = o.readout;
  const defRead = () => { if (rd) rd.innerHTML = o.def || ""; };
  defRead();
  const word = v => M === METRICS.recovery ? ` · ${zone(v) === "green" ? "High" : zone(v) === "yellow" ? "Moderate" : "Low"}` : "";
  const at = e => { const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width; return clamp(Math.floor((px - P.l) / slot), 0, n - 1); };
  const show = (e, i) => {
    const b = bks[i]; xh.setAttribute("x1", x(i) + slot / 2); xh.setAttribute("x2", x(i) + slot / 2); xh.setAttribute("visibility", "visible");
    const txt = ok(b.val) ? M.fmt(b.val) : "No data";
    if (rd) rd.innerHTML = `<span class="rv">${txt}</span><span>${b.full}${ok(b.val) ? word(b.val) : ""}</span>${b.n > 1 ? `<span class="muted">${b.n} days</span>` : ""}<span class="hint">${e.pointerType === "mouse" ? "Click" : "Release"} to open</span>`;
  };
  let down = null;
  svg.addEventListener("pointerdown", e => { down = { x: e.clientX, y: e.clientY, moved: false }; show(e, at(e)); });
  svg.addEventListener("pointermove", e => { if (down) { if (Math.abs(e.clientX - down.x) > 8 || Math.abs(e.clientY - down.y) > 8) down.moved = true; show(e, at(e)); } else if (e.pointerType === "mouse") show(e, at(e)); });
  svg.addEventListener("pointerup", e => { const d = down; down = null; if (d && !d.moved) { const i = at(e); if (o.onOpen) o.onOpen(bks[i]); } });
  svg.addEventListener("pointercancel", () => { down = null; });
  svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { xh.setAttribute("visibility", "hidden"); defRead(); } });
}

// ───────────────────────── date strip
let stripBuilt = "";
function firstDay() { return C && C.days.length ? C.days[0].d : today() - 27; }
function zcls(D) { const z = D && D.recovery != null ? zone(D.recovery) : null; return z ? "z-" + z : ""; }
function buildStrip() {
  const t = today(), f = firstDay(), sig = f + ":" + t + ":" + (C ? C.days.length : 0) + ":" + (C && C.days.length ? Math.round(C.days.reduce((s, x) => s + (x.recovery || 0), 0)) : 0);
  const strip = $("#strip");
  if (sig !== stripBuilt) {
    stripBuilt = sig; let h = "";
    for (let w = monOf(f); w <= monOf(t); w += 7) {
      h += `<div class="week" data-w="${w}">`;
      for (let i = 0; i < 7; i++) {
        const d = w + i, D = C && C.byDay.get(d), dis = d > t || d < f;
        h += `<button class="dchip ${zcls(D)} ${D ? "" : "nodata"} ${d === t ? "istoday" : ""}" data-d="${d}" ${dis ? "disabled" : ""} aria-label="${fmtLong(d)}${D && D.recovery != null ? ", recovery " + Math.round(D.recovery) + " percent" : ", no score"}"><span class="w">${dayDate(d).toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short" }).slice(0, 3)}</span><span class="n">${dayDate(d).getUTCDate()}</span><span class="z"></span></button>`;
      }
      h += "</div>";
    }
    strip.innerHTML = h;
  }
  markStrip(true);
}
function markStrip(snap) {
  const strip = $("#strip"); strip.querySelectorAll(".dchip.on").forEach(b => b.classList.remove("on"));
  const b = strip.querySelector(`.dchip[data-d="${sel}"]`); if (b) { b.classList.add("on"); b.setAttribute("aria-current", "date"); }
  const w = monOf(sel), wk = strip.querySelector(`.week[data-w="${w}"]`);
  if (wk && strip.offsetParent) { const left = wk.offsetLeft - strip.offsetLeft; if (Math.abs(strip.scrollLeft - left) > 4) strip.scrollTo({ left, behavior: snap || reduceMotion() || Math.abs(strip.scrollLeft - left) > strip.clientWidth * 1.6 ? "instant" : "smooth" }); }
  stripLabel();
  $("#todayPill").hidden = sel === today();
}
function stripLabel() {
  const strip = $("#strip"); if (!strip.clientWidth) return;
  const wks = strip.querySelectorAll(".week"); const idx = clamp(Math.round(strip.scrollLeft / strip.clientWidth), 0, Math.max(0, wks.length - 1));
  const wk = wks[idx]; if (!wk) return; const a = +wk.dataset.w, b = a + 6;
  const ya = dayDate(a).getUTCFullYear(), yb = dayDate(b).getUTCFullYear();
  $("#stripLbl").textContent = `${dayDate(a).toLocaleDateString(LOC, { timeZone: "UTC", day: "numeric", month: "short" })} – ${dayDate(b).toLocaleDateString(LOC, { timeZone: "UTC", day: "numeric", month: "short" })} ${yb}`.replace(ya !== yb ? "" : "\u0000", "");
}
$("#strip").addEventListener("scroll", () => { cancelAnimationFrame(stripLabel.r); stripLabel.r = requestAnimationFrame(stripLabel); }, { passive: true });
$("#strip").addEventListener("click", e => { const b = e.target.closest(".dchip"); if (b && !b.disabled) selectDay(+b.dataset.d); });
$("#todayPill").onclick = () => selectDay(today());

function dayTitle(d) { const t = today(); return d === t ? "Today" : d === t - 1 ? "Yesterday" : dayDate(d).getUTCFullYear() === dayDate(t).getUTCFullYear() ? fmtDay(d) : fmtDay(d) + " " + dayDate(d).getUTCFullYear(); }
function selectDay(d, o = {}) {
  sel = clamp(d, firstDay(), today());
  if (tab !== "today") switchTab("today", true); else { renderToday(); }
  paintHeader(); markStrip(o.snap);
  if (o.top !== false) scrollTo({ top: 0, behavior: "instant" });
}
function paintHeader() {
  paintZone();
  const isT = tab === "today";
  $("#titleBtn").hidden = !isT; $("#calBtn").hidden = !isT; $("#strip-wrap").hidden = !isT; $("#todayPill").hidden = !isT || sel === today();
  const st = $("#titleStatic"); st.hidden = isT; st.textContent = { trends: "Trends", workouts: "Workouts", reports: "Reports", coach: "Coach" }[tab] || "";
  $("#titleTxt").textContent = dayTitle(sel);
  document.documentElement.style.setProperty("--hdr-real", $("#hdr").offsetHeight + "px");
  document.title = isT ? "Watch Coach" : "Watch Coach · " + st.textContent;
}

// ───────────────────────── tabs
function switchTab(t, keepSel) {
  if (t === "coach" && tab !== "coach") coachJump = true;
  tab = t; ui.tab = t; saveUI();
  document.querySelectorAll("#tabbar button").forEach(b => { const on = b.dataset.tab === t; b.classList.toggle("on", on); on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); });
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + t));
  if (location.hash !== "#" + t && !location.hash.startsWith("#d=")) history.replaceState(null, "", "#" + t);
  paintHeader(); renderTab(); if (t === "today") markStrip(true);
  scrollTo({ top: 0, behavior: "instant" });
}
function renderTab() { if (!C) return; ({ today: renderToday, trends: renderTrends, workouts: renderWorkouts, reports: renderReports, coach: renderCoach })[tab](); }
document.querySelectorAll("#tabbar button").forEach(b => b.onclick = () => { if (b.dataset.tab === tab) scrollTo({ top: 0, behavior: reduceMotion() ? "instant" : "smooth" }); else switchTab(b.dataset.tab); });

// ───────────────────────── TODAY
let ringAnimated = "", countRaf = 0;
function ringSVG(rec, strain, animate) {
  const mk = (R, w, cls, p) => {
    const c = 2 * Math.PI * R, f = (c * clamp(p ?? 0, 0, 1)).toFixed(1), full = c.toFixed(1);
    return `<circle class="track" cx="116" cy="116" r="${R}" fill="none" stroke-width="${w}"/>` + (p ? `<circle class="arc ${cls}" cx="116" cy="116" r="${R}" fill="none" stroke-width="${w}" stroke-linecap="round" data-f="${f} ${full}" stroke-dasharray="${animate ? 0 : f} ${full}"/>` : "");
  };
  return `<svg viewBox="0 0 232 232" aria-hidden="true">${mk(101, 14, "a1", rec)}${mk(82, 4, "a2", strain)}</svg>`;
}
function countUp(el) {
  cancelAnimationFrame(countRaf);
  const to = +el.dataset.v, t0 = performance.now(), dur = 900;
  const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4); el.textContent = Math.round(to * e); if (k < 1) countRaf = requestAnimationFrame(step); };
  el.textContent = "0"; countRaf = requestAnimationFrame(step);
}
// recovery zone of the selected day tints the whole app (ambient wash + ring)
function paintZone() {
  const D = C && C.byDay.get(sel), z = D && D.recovery != null ? zone(D.recovery) : null;
  const col = { green: "var(--ring-good)", yellow: "var(--ring-warn)", red: "var(--ring-bad)" }[z] || "var(--text-muted)";
  const k = { green: 15, yellow: 13, red: 13 }[z] || 7, r = document.documentElement.style;
  r.setProperty("--zone", col); r.setProperty("--zone-glow", `color-mix(in srgb, ${col} ${k}%, transparent)`);
}
// first render of each tab: cards rise in with a short stagger (never on re-renders)
const entered = {};
function enterTab(t, el) {
  if (entered[t]) return; entered[t] = 1;
  if (reduceMotion()) return;
  [...el.querySelectorAll(":scope > *, :scope > .stack > *")].forEach((c, i) => c.style.setProperty("--i", Math.min(i, 9)));
  el.classList.add("enter"); setTimeout(() => el.classList.remove("enter"), 950);
}
function rankTip(x) {
  const t = x.text;
  if (x.kind === "setup" && /No sleep recorded/.test(t)) return 0;
  if (x.kind === "vitals" && /above your normal/.test(t)) return 1;
  if (x.kind === "sleep" && /needed about/.test(t)) return 1.5;
  if (/Sleep debt/.test(t)) return 2;
  if (x.kind === "vitals") return 2.5;
  if (x.kind === "sleep") return 3;
  if (x.kind === "load") return 3.5;
  if (x.kind === "status") return 5;
  return 4;
}
function sleepDebt(D) {
  const week = C.days.filter(x => x.d <= D.d && x.d > D.d - 7 && x.sleep);
  return week.length >= 3 ? week.reduce((s, x) => s + Math.max(0, C.goal * 60 - x.sleep.asleep), 0) : null;
}
const zoneWord = z => z === "green" ? "High" : z === "yellow" ? "Moderate" : z === "red" ? "Low" : "";
const zoneText = r => ({ green: "var(--ring-good)", yellow: "var(--ring-warn)", red: "var(--ring-bad)" }[zone(r)] || "var(--text-muted)");
const zoneFill = r => ({ green: "var(--ring-good)", yellow: "var(--ring-warn)", red: "var(--ring-bad)" }[zone(r)] || "var(--text-muted)");
function prevWithData(d) { for (let x = d - 1; x >= firstDay(); x--) { const D = C.byDay.get(x); if (D && (D.recovery != null || D.sleep || D.strain != null)) return x; } return null; }
function renderToday() {
  const el = $("#v-today"), t = today(), D = C.byDay.get(sel);
  let h = "";
  if (!store.settings.age) h += `<div class="banner" style="margin-bottom:12px"><span>Add your age for accurate strain.</span><button class="btn sm primary" id="addAge">Add</button></div>`;
  if (!C.days.length) {
    el.innerHTML = h + `<div class="card empty">${ico("activity")}<h3>No data yet</h3><p>Your watch data appears after the first sync. Add your sync key in Settings, or import a history file.</p><div class="row"><button class="btn primary" id="emptySet">Open settings</button></div></div>`;
    wireToday(); return;
  }
  h += `<div id="dayview" class="stack">`;
  const long = fmtLong(sel) + (dayDate(sel).getUTCFullYear() !== dayDate(t).getUTCFullYear() ? " " + dayDate(sel).getUTCFullYear() : "");
  if (!D) {
    const pv = prevWithData(sel);
    h += `<section class="card empty">${ico("calendar-x")}<h3>No data for ${esc(sel === t ? "today yet" : fmtDay(sel))}</h3><p>${sel === t ? "Nothing has synced for today yet. Pull down to refresh, or check back after the watch syncs." : "The watch has nothing recorded for this day. It may not have been worn or synced."}</p><div class="row">${pv != null ? `<button class="btn" data-open="${pv}">Previous day with data</button>` : ""}${sel !== t ? `<button class="btn primary" data-open="${t}">Today</button>` : ""}</div></section></div>`;
    el.innerHTML = h; wireToday(); return;
  }
  const rec = D.recovery, z = zone(rec), tgt = strainTarget(rec), sl = D.sleep;
  const partial = sel === t, now = sel === t;
  const key = sel + ":" + (rec != null ? Math.round(rec) : "-") + ":" + (D.strain != null ? D.strain.toFixed(1) : "-");
  const animate = !reduceMotion() && key !== ringAnimated; ringAnimated = key;
  const call = z === "green" ? ["Good to push", "trending-up"] : z === "yellow" ? ["A steady day", "minus"] : z === "red" ? ["Go easy", "trending-down"] : null;
  const debt = sleepDebt(D);
  h += `<section class="card hero" aria-label="Scores">
    <div class="hero-date"><span>${esc(long)}</span>${partial ? `<span class="chip">Day in progress</span>` : ""}</div>
    <div class="ringbox tap" data-detail="recovery" role="img" aria-label="Recovery ${rec != null ? Math.round(rec) + " percent, " + zoneWord(z).toLowerCase() : "not available"}. Strain ${D.strain != null ? D.strain.toFixed(1) + " of 21" : "not available"}.">${ringSVG(rec != null ? rec / 100 : null, D.strain != null ? D.strain / 21 : null, animate)}
      <div class="ringc"><div class="big ${rec == null ? "nil" : ""}">${rec != null ? `<span class="num" data-v="${Math.round(rec)}">${Math.round(rec)}</span><small>%</small>` : "–"}</div><div class="word">${rec != null ? zoneWord(z) : "Recovery"}</div></div></div>
    <p class="hero-note">${rec != null ? `Based on ${D.recInputs.join(" + ")}.${D.confidence === "low" ? " Low confidence." : ""}` : "Not enough data for a recovery score yet."}</p>
    ${D.calibrating ? `<div class="calib"><span class="segs">${Array.from({ length: 7 }, (_, i) => `<i class="${i < Math.min(7, (ok(D.hrv) ? D.hrvNights : D.rhrNights)) ? "f" : ""}"></i>`).join("")}</span><span>Still learning your baseline</span></div>` : ""}
  </section>
  <section class="card call tint tap" data-detail="recovery" aria-label="${now ? "Today's call" : "Recommended effort"}"><span class="g">${ico(call ? call[1] : "info", "lg")}</span><p>${call ? `<b>${call[0]}</b> · ${now ? "aim for" : "target"} strain ${tgt[0]}–${tgt[1]}` : `<b>No call yet</b> · a strain of ${tgt[0]}–${tgt[1]} suits a normal day`}</p></section>
  <div class="tiles">
    <button class="tile st tap" data-detail="strain"><div class="k">${ico("activity")}Strain${ico("chevron-right", "sm ch")}</div><div class="v">${D.strain != null ? D.strain.toFixed(1) : "–"}<small>/ 21</small></div><div class="bar"><i style="width:${D.strain != null ? D.strain / 21 * 100 : 0}%;background:var(--strain)"></i></div><div class="c">${D.strain != null ? `Target ${tgt[0]}–${tgt[1]}` : "Watch not worn"}</div></button>
    <button class="tile sl tap" data-detail="sleep"><div class="k">${ico("moon")}Sleep${ico("chevron-right", "sm ch")}</div><div class="v">${ok(D.sleepPerf) ? Math.round(D.sleepPerf) + "<small>%</small>" : "–"}</div><div class="bar"><i style="width:${ok(D.sleepPerf) ? D.sleepPerf : 0}%;background:var(--sleep)"></i></div><div class="c">${sl ? `${dur(sl.asleep)} of ${dur(D.need * 60)}` : (partial ? "Waiting for last night's sleep" : "No sleep recorded")}</div>${debt != null ? `<div class="c">${debt > 20 ? `Debt ${dur(debt)} this week` : "No sleep debt this week"}</div>` : ""}</button>
  </div>`;
  h += sel === t ? safe(() => todoCard(D)) : safe(() => dayReview(D));
  if (WK()) h += safe(() => Workouts.todayCard(D, sel));
  // coach insights: one highlight, the rest behind "N more"
  const tips = tipsFor(D, C).map((x, i) => ({ ...x, i })).sort((p, q) => rankTip(p) - rankTip(q) || p.i - q.i);
  const top = tips[0], rest = tips.slice(1);
  h += `<section class="card tint" aria-label="Coach insights" style="--c:${top ? KIND_COLOR(top.kind, D) : "var(--accent)"}">`;
  if (top) {
    const [hd, bd] = splitTip(top.text);
    h += `<div class="hl"><span class="g">${ico(top.icon)}</span><div class="t"><div class="h">${esc(hd)}</div>${bd ? `<div class="b">${esc(bd)}</div>` : ""}</div></div>`;
  } else h += `<p class="muted" style="margin:0">Nothing to flag for this day. Keep your routine.</p>`;
  h += `<div class="hl-foot">${rest.length ? `<button class="more" id="moreTips" aria-expanded="${showAllTips}">${showAllTips ? "Show fewer" : `${rest.length} more`}${ico("chevron-down", "sm")}</button>` : "<span></span>"}<button class="btn sm ghost" id="askCoach">${ico("sparkles", "sm")}Ask coach</button></div>`;
  if (showAllTips && rest.length) h += `<ul class="ins">${rest.map(x => { const [hd, bd] = splitTip(x.text); return `<li style="--c:${KIND_COLOR(x.kind, D)}"><span class="g">${ico(x.icon)}</span><span class="t"><div class="h">${esc(hd)}</div>${bd ? `<div class="b">${esc(bd)}</div>` : ""}</span></li>`; }).join("")}</ul>`;
  h += `</section>`;
  if (J()) h += safe(() => Journal.todayCard(sel));
  // heart rate
  const pts = D.raw.hr; const hv = pts.map(p => p[1]);
  h += `<section class="card" aria-label="Heart rate"><div class="card-h"><h2>Heart rate</h2><span class="aside">${ok(D.restUsed) ? "Resting " + Math.round(D.restUsed) : ""}</span></div>`;
  if (pts.length) h += `<div class="readout" id="hrRead" aria-live="polite"></div><div class="chart" id="c-hr"></div><div class="legend" id="l-hr"></div><div class="micro muted" id="hrnote" style="margin-top:8px"></div>`;
  else h += `<div class="ph">No heart rate recorded for this day.</div>`;
  h += `</section>`;
  // sleep
  h += `<section class="card" aria-label="Sleep"><div class="card-h"><h2>Sleep</h2><span class="aside">${sl ? hm(sl.spanStart) + " – " + hm(sl.spanEnd) : ""}</span></div>`;
  if (sl) {
    const names = { deep: "Deep", core: "Light", rem: "REM", awake: "Awake" }, cols = { deep: "var(--deep)", core: "var(--core)", rem: "var(--rem)", awake: "var(--awake)" };
    h += `<div class="bignum"><b>${dur(sl.asleep)}</b><span>of ${dur(D.need * 60)} needed</span></div>`;
    const tl = sleepTimeline(D);
    if (sl.hasStages) {
      const tot = tl.b - tl.a || 1, parts = ["deep", "core", "rem", "awake"].map(k => [k, tl.tot[k]]);
      h += `<div class="stagebar" role="img" aria-label="Sleep stages">${parts.map(([k, v]) => `<i style="flex:${Math.max(v, 0.5)};background:${cols[k]}"></i>`).join("")}</div><div class="stagelist">${parts.map(([k, v]) => `<div><span class="dot" style="background:${cols[k]}"></span>${names[k]}<b>${dur(v)}</b><span>${Math.round(v / (k === "awake" ? tot : tl.asleep || 1) * 100)}%</span></div>`).join("")}</div>`;
    } else h += `<p class="small muted" style="margin:8px 0 0">Your watch sent total sleep only (no stages) for this night.</p>`;
    h += `<div class="readout" id="slRead" style="margin-top:8px" aria-live="polite"></div><div class="chart" id="c-sleep"></div><button class="btn sm seeall" data-detail="sleep">${ico("sparkles", "sm")}Full sleep analysis and tips${ico("chevron-right", "sm")}</button>`;
  } else h += `<div class="ph">No sleep recorded for the night before this day.</div>`;
  h += `</section>`;
  // vitals
  const stat = (k, v, u, n, dk) => `<${dk ? `button data-detail="${dk}"` : "div"} class="stat${dk ? " tap" : ""}"><div class="k">${k}${dk ? ico("chevron-right", "sm ch") : ""}</div><div class="v">${v}${u && v !== "—" ? `<small>${u}</small>` : ""}</div><div class="n">${n || ""}</div></${dk ? "button" : "div"}>`;
  const body = [stat("Resting HR", ok(D.rhr) ? Math.round(D.rhr) : "—", "bpm", ok(D.rhr) ? `normal ${Math.round(D.rhrBase.mean)}${D.rhrEst ? " · estimated" : ""}` : "", "rhr")];
  if (ok(D.hrv)) body.push(stat("HRV", Math.round(D.hrv), "ms", `normal ${Math.round(Math.exp(D.hrvBase.mean))}`));
  if (ok(D.spo2)) body.push(stat("Blood oxygen", Math.round(D.spo2), "%", ""));
  if (ok(D.resp)) body.push(stat("Breathing", D.resp.toFixed(1), "/min", `normal ${D.respBase.mean.toFixed(1)}`));
  body.push(stat("Sleep efficiency", D.eff != null ? Math.round(D.eff * 100) : "—", "%", "", D.sleep ? "sleep" : null));
  if (D.cons != null) body.push(stat("Consistency", Math.round(D.cons * 100), "%", "vs last nights", "sleep"));
  const act = [stat("Steps", D.steps != null ? fmtN(D.steps) : "—", "", D.steps != null ? `target ${fmtN(stepsTarget(D))}` : "", "steps")];
  if (ok(D.kcal)) act.push(stat("Exercise", Math.round(D.kcal), "kcal", "from heart rate", "strain"));
  if (D.zones) { const zm = D.zones.slice(2, 4).reduce((a, b) => a + b, 0); act.push(stat("Cardio", Math.round(zm + D.zones[4] + D.zones[5]), "min", `zone 2–3: ${Math.round(zm)} min`, "strain")); }
  act.push(stat("Stress", D.stress && D.stress.avg != null ? D.stress.avg.toFixed(1) : "—", "/ 3", D.stress && D.stress.avg != null ? (D.stress.avg < 1 ? "low" : D.stress.avg < 2 ? "medium" : "high") : "", D.stress ? "stress" : null));
  h += `<section class="card" aria-label="Vitals"><div class="sect-sub">Body</div><div class="grid2">${body.join("")}</div><div class="sect-sub" style="margin-top:16px">Activity</div><div class="grid2">${act.join("")}</div></section>`;
  h += `</div>`;
  el.innerHTML = h;
  if (animate) {
    requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll(".arc").forEach(a => a.setAttribute("stroke-dasharray", a.dataset.f))));
    const nm = el.querySelector(".ringc .num"); if (nm) countUp(nm);
  }
  wireToday(); enterTab("today", el);
  if (WK()) safe(() => Workouts.wireToday(el));
  if (J()) safe(() => Journal.wireToday(el, sel));
  if (pts.length) hrChart($("#c-hr"), D);
  if (sl) sleepChart($("#c-sleep"), D);
}
function wireToday() {
  const el = $("#v-today");
  const a = $("#addAge"); if (a) a.onclick = () => openSettings();
  const b = $("#emptySet"); if (b) b.onclick = () => openSettings();
  const m = $("#moreTips"); if (m) m.onclick = () => { showAllTips = !showAllTips; renderToday(); };
  const q = $("#askCoach"); if (q) q.onclick = () => { switchTab("coach"); if (chat.length && !coachBusy) newChat(); setTimeout(() => $("#q") && $("#q").focus(), 50); };
  el.querySelectorAll("[data-open]").forEach(x => x.onclick = () => selectDay(+x.dataset.open));
  const D = C && C.byDay.get(sel); if (D) wireTodos(el, D);
  if (!el._dt) { el._dt = 1; el.addEventListener("click", e => {
    const d = e.target.closest("[data-detail]"); if (d) { openDetail(d.dataset.detail); return; }
    const w = e.target.closest(".wk-today"); if (w && !e.target.closest("button,a,input,textarea,select")) switchTab("workouts");
  }); }
}

function hrChart(el, D) {
  const W = Math.max(280, el.clientWidth || 320), H = 180, P = { l: 36, r: 6, t: 8, b: 24 };
  const pts = D.raw.hr, d0 = D.d * DAY, vals = pts.map(p => p[1]);
  const yMin = Math.max(30, Math.floor((Math.min(...vals) - 5) / 10) * 10), yMax = Math.min(220, Math.ceil((Math.max(...vals) + 5) / 10) * 10);
  const x = m => P.l + (W - P.l - P.r) * (m - d0) / DAY, y = v => P.t + (H - P.t - P.b) * (1 - (v - yMin) / (yMax - yMin));
  let s = svgEl(W, H, `Heart rate across the day, ${Math.min(...vals)} to ${Math.max(...vals)} beats per minute`) + axisY(W, P, y, [yMin, Math.round((yMin + yMax) / 2), yMax]);
  if (D.sleep) { const a = Math.max(D.sleep.start, d0), b = Math.min(D.sleep.end, d0 + DAY); if (b > a) s += `<rect x="${x(a)}" y="${P.t}" width="${x(b) - x(a)}" height="${H - P.t - P.b}" fill="var(--sleep)" opacity=".13"/>`; }
  for (const w of D.raw.workouts) s += `<rect x="${x(w[0])}" y="${P.t}" width="${Math.max(2, x(w[1]) - x(w[0]))}" height="${H - P.t - P.b}" fill="var(--strain)" opacity=".16"/>`;
  if (ok(D.restUsed)) s += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(D.restUsed)}" y2="${y(D.restUsed)}" stroke="var(--text-secondary)" stroke-dasharray="4 4"/>`;
  let d = "", prev = null;
  for (const [m, v] of pts) { d += (prev != null && m - prev <= MAX_GAP ? "L" : "M") + x(m).toFixed(1) + "," + y(v).toFixed(1); prev = m; }
  s += `<path d="${d}" fill="none" stroke="var(--rhr)" stroke-width="2" stroke-linejoin="round"/>`;
  for (const h of [0, 6, 12, 18, 24]) s += `<text x="${x(d0 + h * 60)}" y="${H - 6}" text-anchor="${h === 0 ? "start" : h === 24 ? "end" : "middle"}" font-size="12" fill="var(--text-muted)">${String(h).padStart(2, "0")}:00</text>`;
  s += `<line class="xh" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-muted)" visibility="hidden"/><circle class="halo" r="9" fill="var(--rhr)" opacity=".25" visibility="hidden"/><circle class="dt" r="4.5" fill="var(--rhr)" stroke="var(--surface-1)" stroke-width="2" visibility="hidden"/>`;
  s += `<rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg>`;
  el.innerHTML = s;
  const svg = el.querySelector("svg"), xh = svg.querySelector(".xh"), dt = svg.querySelector(".dt"), halo = svg.querySelector(".halo"), rd = $("#hrRead");
  const mn = Math.min(...vals), mx = Math.max(...vals), av = mean(vals);
  const def = () => { rd.innerHTML = `<span>Min <b>${mn}</b></span><span>Avg <b>${Math.round(av)}</b></span><span>Max <b>${mx}</b></span><span class="hint">Drag to inspect</span>`; xh.setAttribute("visibility", "hidden"); dt.setAttribute("visibility", "hidden"); halo.setAttribute("visibility", "hidden"); };
  def();
  const move = e => {
    const r = svg.getBoundingClientRect(), m = d0 + ((e.clientX - r.left) * W / r.width - P.l) / (W - P.l - P.r) * DAY;
    let lo = 0, hi = pts.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] < m) lo = mid; else hi = mid; }
    const best = Math.abs(pts[lo][0] - m) <= Math.abs(pts[hi][0] - m) ? pts[lo] : pts[hi];
    for (const [n, a] of [[xh, "x1"], [xh, "x2"]]) n.setAttribute(a, x(best[0]));
    xh.setAttribute("visibility", "visible"); for (const c of [dt, halo]) { c.setAttribute("cx", x(best[0])); c.setAttribute("cy", y(best[1])); c.setAttribute("visibility", "visible"); }
    rd.innerHTML = `<span class="rv">${best[1]} bpm</span><span>${hm(best[0])}</span>`;
  };
  svg.addEventListener("pointerdown", move); svg.addEventListener("pointermove", e => { if (e.buttons || e.pointerType === "mouse" || e.pointerType === "touch") move(e); });
  svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") def(); });
  const out = e => { if (!el.contains(e.target)) { def(); document.removeEventListener("pointerdown", out); } };
  svg.addEventListener("pointerdown", () => { document.removeEventListener("pointerdown", out); setTimeout(() => document.addEventListener("pointerdown", out), 0); });
  const per = D.worn > 0 ? Math.round(60 / (D.hrN / D.worn)) : null;
  $("#hrnote").textContent = `${D.hrN} readings${per ? ` · about every ${per} min` : ""}`;
  $("#l-hr").innerHTML = `<span>${mdot("var(--rhr)")}Heart rate</span><span><i class="dash"></i>Resting ${Math.round(D.restUsed)}</span>${D.sleep ? `<span>${mdot("rgba(144,133,233,.4)")}Asleep</span>` : ""}`;
}

// ───────────────────────── TRENDS
function periodAvg(M, a, b) { const v = []; for (let d = a; d <= b; d++) { const D = C.byDay.get(d); if (D) { const x = M.get(D); if (ok(x)) v.push(x); } } return v.length ? mean(v) : null; }
function deltaHTML(cur, prev, o = {}) {
  if (!ok(cur) || !ok(prev)) return "";
  const dv = cur - prev, dec = o.dec ?? 0, thr = o.thr ?? Math.pow(10, -dec) / 2;
  if (Math.abs(dv) < thr) return `<span class="delta flat">No change</span>`;
  const good = o.good === 0 ? null : (dv > 0) === (o.good !== -1);
  const cls = good == null ? "flat" : good ? "good" : "bad";
  return `<span class="delta ${cls}">${ico(dv > 0 ? "trending-up" : "trending-down")}${dv > 0 ? "+" : "−"}${o.fmt ? o.fmt(Math.abs(dv)) : Math.abs(dv).toFixed(dec)}${o.unit || ""}</span>`;
}
const RL = { 7: "7 days", 30: "30 days", 90: "90 days", 365: "year" };
function renderTrends() {
  const el = $("#v-trends"), end = today(), cs = $("#mchips") ? $("#mchips").scrollLeft : 0;
  const a = end - range + 1, A = aggregate({ kind: "range", a, b: end }), B = aggregate({ kind: "range", a: a - range, b: a - 1 });
  const I = A.n >= 3 ? safe(() => trendInsights(A, B, RL[range]), { good: [], bad: [] }) : { good: [], bad: [] };
  const sc = I.good.length - I.bad.length;
  const verdict = !A.n ? "No data in this period" : A.n < 3 ? "Not enough data yet" : !I.good.length && !I.bad.length ? "Holding steady" : sc >= 2 ? "You're trending the right way" : sc <= -2 ? "A few things are slipping" : "A mixed picture";
  const vcol = A.n < 3 ? "var(--text-muted)" : sc >= 1 ? "var(--ring-good)" : sc <= -1 ? "var(--ring-bad)" : "var(--ring-warn)";
  const item = (x, good) => `<button class="tins" data-m="${x.m}"><span class="g" style="--c:${good ? "var(--ring-good)" : "var(--ring-bad)"}">${ico(good ? "trending-up" : "trending-down")}</span><span class="t"><b>${esc(x.h)}</b><span>${esc(x.b)}</span>${x.todo ? `<span class="do">${esc(x.todo)}</span>` : ""}<span class="see">${x.m === "pbs" ? "See personal bests" : "See chart"}${ico("chevron-right", "sm")}</span></span></button>`;
  const mini = (lbl, cur, prev, f, o) => `<div><div class="k">${lbl}</div><div class="v">${ok(cur) ? f(cur) : "—"}</div>${deltaHTML(cur, prev, o)}</div>`;
  let h = `<div class="seg" id="range" role="group" aria-label="Range">${[[7, "7D"], [30, "30D"], [90, "90D"], [365, "1Y"]].map(([n, l]) => `<button data-n="${n}" class="${n === range ? "on" : ""}" aria-pressed="${n === range}">${l}</button>`).join("")}</div>
  <div class="stack" style="margin-top:12px">
  <section class="card tint" style="--c:${vcol}"><div class="sect-sub">Last ${RL[range]} vs the ${RL[range]} before</div><div class="headline" style="margin:4px 0 10px">${verdict}</div>
    ${A.n >= 3 ? `<div class="row" style="margin-bottom:14px"><span class="chip good">${ico("trending-up")}${I.good.length} going well</span><span class="chip bad">${ico("trending-down")}${I.bad.length} to work on</span></div>` : `<p class="small sec" style="margin:0 0 12px">Trends need at least 3 days with data in this range (${A.n} so far).</p>`}
    <div class="scores">${mini("Recovery", A.rec, B.rec, v => Math.round(v) + "<small>%</small>", { good: 1 })}${mini("Sleep", A.sleepH, B.sleepH, v => dur(v * 60).replace(/ (\d+)m$/, "<small>$1m</small>"), { good: 1, fmt: v => dur(v * 60), thr: .1 })}${mini("Rest HR", A.rhr, B.rhr, v => Math.round(v), { good: -1, dec: 1, thr: .5 })}</div></section>`;
  if (I.good.length) h += `<section class="card"><div class="card-h"><h2>Going well</h2></div>${I.good.map(x => item(x, 1)).join("")}</section>`;
  if (I.bad.length) h += `<section class="card"><div class="card-h"><h2>Needs attention</h2></div>${I.bad.map(x => item(x, 0)).join("")}</section>`;
  const todos = [...new Set(I.bad.map(x => x.todo).filter(Boolean))].slice(0, 4);
  if (A.n >= 3) h += `<section class="card"><div class="card-h"><h2>What to do next</h2></div>${todos.length ? `<ol class="nlist">${todos.map(x => `<li>${esc(x)}</li>`).join("")}</ol>` : `<p class="small sec" style="margin:0">Nothing is slipping. Keep your routine: regular sleep times, training matched to recovery, and daily walks.</p>`}${I.good.length && todos.length ? `<p class="micro muted" style="margin:10px 0 0">Also going well: ${esc(I.good[0].h.charAt(0).toLowerCase() + I.good[0].h.slice(1))}.</p>` : ""}</section>`;
  h += `</div><div class="sect-h" id="statH">Stat by stat</div>
  <div class="chips" id="mchips" role="group" aria-label="Metric" style="margin-top:0">${Object.entries(METRICS).map(([k, m]) => `<button class="mchip ${k === metric ? "on" : ""}" data-m="${k}" aria-pressed="${k === metric}"><span class="dotc" style="background:${m.dot}"></span>${m.label}</button>`).join("")}</div>
  <section class="card" style="margin-top:12px" id="statCard"><div id="trSum"></div><div class="readout" id="trRead" aria-live="polite"></div><div class="chart" id="c-tr"></div><div class="legend" id="trLeg"></div>
  <details><summary>Show as table</summary><div class="tablewrap" id="trTable"></div></details></section>${J() ? `<div style="margin-top:12px">${safe(() => Journal.impactCard())}</div>` : ""}`;
  el.innerHTML = h;
  $("#mchips").scrollLeft = cs;
  if (J()) safe(() => Journal.wireImpact(el));
  $("#range").onclick = e => { const b = e.target.closest("button"); if (!b) return; range = +b.dataset.n; ui.range = range; saveUI(); renderTrends(); };
  $("#mchips").onclick = e => { const b = e.target.closest("button"); if (!b) return; pickMetric(b.dataset.m); };
  el.querySelectorAll(".tins").forEach(b => b.onclick = () => { if (b.dataset.m === "pbs") { if (WK() && Workouts.showView) Workouts.showView("progress"); switchTab("workouts"); return; } pickMetric(b.dataset.m); const y = $("#statH").getBoundingClientRect().top + scrollY - $("#hdr").offsetHeight - 8; scrollTo({ top: y, behavior: reduceMotion() ? "instant" : "smooth" }); });
  enterTab("trends", el);
  paintStat();
}
function pickMetric(m) {
  if (!METRICS[m]) return; metric = m; ui.metric = m; saveUI();
  const row = $("#mchips"); if (!row) return;
  row.querySelectorAll(".mchip").forEach(c => { const on = c.dataset.m === m; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); });
  const c = row.querySelector(`.mchip[data-m="${m}"]`);
  if (c) { const l = c.offsetLeft - row.offsetLeft, r = l + c.offsetWidth; if (l < row.scrollLeft + 16 || r > row.scrollLeft + row.clientWidth - 16) row.scrollTo({ left: Math.max(0, l - 16), behavior: reduceMotion() ? "instant" : "smooth" }); }
  paintStat();
}
// only the chart card repaints when you switch metric, so the chip row and the page never jump
function paintStat() {
  const M = METRICS[metric] || METRICS.recovery, end = today(), rl = RL;
  let bks = bucketsFor(range, end).map(b => fillBucket(b, M)), shifted = null;
  if (!bks.some(b => ok(b.val))) { const lastD = [...C.days].reverse().find(D => ok(M.get(D))); if (lastD) { shifted = lastD.d; bks = bucketsFor(range, lastD.d).map(b => fillBucket(b, M)); } }
  const vals = bks.map(b => b.val).filter(ok);
  const avg = vals.length ? mean(vals) : null;
  const dayRange = [bks[0].a, bks[bks.length - 1].b], span = dayRange[1] - dayRange[0] + 1;
  const prevAvg = periodAvg(M, dayRange[0] - span, dayRange[0] - 1);
  const best = vals.length ? (M.good === -1 ? Math.min(...vals) : Math.max(...vals)) : null, worst = vals.length ? (M.good === -1 ? Math.max(...vals) : Math.min(...vals)) : null;
  const dd = metric === "recovery" ? { unit: "", dec: 0, good: 1 } : metric === "strain" ? { dec: 1, good: 0 } : metric === "sleep" ? { fmt: v => dur(v * 60), thr: 0.1, good: 1 } : metric === "rhr" ? { dec: 1, good: -1, thr: .5, unit: " bpm" } : { fmt: v => fmtN(v), good: 1, thr: 50 };
  $("#trSum").innerHTML = `<div class="sumrow"><div>Average<b>${ok(avg) ? M.fmt(avg) : "—"}</b>${deltaHTML(avg, prevAvg, dd)}</div><div>${M.good === -1 ? "Lowest" : "Best"}<b>${ok(best) ? M.fmt(best) : "—"}</b></div><div>${M.good === -1 ? "Highest" : "Lowest"}<b>${ok(worst) ? M.fmt(worst) : "—"}</b></div></div><p class="micro muted" style="margin:0 0 4px">${shifted ? `<span class="chip warn" style="margin-right:6px">Showing the period ending ${fmtShort(shifted)} (latest data)</span>` : ""}${ok(prevAvg) ? "Change vs the previous " + rl[range] : ""}${range >= 90 ? " · " + (range === 90 ? "weekly" : "monthly") + " averages" : ""}</p>`;
  drawTrend($("#c-tr"), bks, M, { readout: $("#trRead"), def: `<span>${rl[range] === "year" ? "Year" : "Last " + rl[range]} average <b>${ok(avg) ? M.fmt(avg) : "—"}</b></span><span class="hint">Tap a bar to open that day</span>`, dim: true, avg, onOpen: b => selectDay(Math.min(b.open, today())) });
  $("#trLeg").innerHTML = metric === "recovery" ? `<span>${mdot("var(--ring-good)")}High 67+</span><span>${mdot("var(--ring-warn)")}Moderate 34–66</span><span>${mdot("var(--ring-bad)")}Low under 34</span>` : metric === "sleep" ? `<span>${mdot("var(--sleep)")}Slept</span><span><i class="dash"></i>Needed</span>` : metric === "rhr" ? `<span>${mdot("var(--rhr)")}Resting HR</span>${range <= 30 ? `<span>${mdot("var(--surface-3)")}Your normal</span>` : ""}` : "";
  const rows = bks.slice().reverse().map(b => ({ b, v: Object.fromEntries(Object.entries(METRICS).map(([k, m]) => [k, periodAvg(m, b.a, b.b)])) }));
  $("#trTable").innerHTML = `<table><thead><tr><th>${range >= 90 ? "Period" : "Date"}</th><th>Recovery</th><th>Strain</th><th>Slept</th><th>Rest HR</th><th>Steps</th></tr></thead><tbody>${rows.map(({ b, v }) => `<tr><td>${b.label}</td><td>${ok(v.recovery) ? Math.round(v.recovery) + "%" : "—"}</td><td>${ok(v.strain) ? v.strain.toFixed(1) : "—"}</td><td>${ok(v.sleep) ? dur(v.sleep * 60) : "—"}</td><td>${ok(v.rhr) ? Math.round(v.rhr) : "—"}</td><td>${ok(v.steps) ? fmtN(v.steps) : "—"}</td></tr>`).join("")}</tbody></table>`;
}

// ───────────────────────── REPORTS
function periodOf(kind, anchor) {
  const e = dayDate(anchor), y = e.getUTCFullYear(), m = e.getUTCMonth(); let a, b;
  if (kind === "week") { a = monOf(anchor); b = a + 6; }
  else if (kind === "month") { a = dayOfUTC(y, m, 1); b = dayOfUTC(y, m + 1, 1) - 1; }
  else { a = dayOfUTC(y, 0, 1); b = dayOfUTC(y + 1, 0, 1) - 1; }
  return { kind, a, b };
}
const prevPeriod = P => periodOf(P.kind, P.kind === "week" ? P.a - 7 : P.a - 1);
const nextPeriod = P => periodOf(P.kind, P.b + 1);
function periodLabels(P) {
  const t = today(), cur = periodOf(P.kind, t);
  if (P.kind === "week") return { title: P.a === cur.a ? "This week" : P.a === cur.a - 7 ? "Last week" : "Week of " + fmtShort(P.a), sub: `${fmtShort(P.a)} – ${fmtFull(P.b)}` };
  if (P.kind === "month") return { title: dayDate(P.a).toLocaleDateString(LOC, { timeZone: "UTC", month: "long" }) + (P.a === cur.a ? " (so far)" : ""), sub: String(dayDate(P.a).getUTCFullYear()) };
  return { title: String(dayDate(P.a).getUTCFullYear()) + (P.a === cur.a ? " (so far)" : ""), sub: `${fmtShort(P.a)} – ${fmtFull(Math.min(P.b, t))}` };
}
function aggregate(P) {
  const t = today(), b = Math.min(P.b, t), ds = [];
  for (let d = P.a; d <= b; d++) { const D = C.byDay.get(d); if (D) ds.push(D); }
  const avg = f => { const v = ds.map(f).filter(ok); return v.length ? mean(v) : null; };
  const A = { P, ds, total: Math.max(0, b - P.a + 1) };
  A.n = ds.filter(D => D.recovery != null || D.sleep || D.strain != null).length;
  A.rec = avg(D => D.recovery); A.strain = avg(D => D.strain); A.sleepPerf = avg(D => D.sleepPerf);
  A.sleepH = avg(D => D.sleep ? D.sleep.asleep / 60 : null); A.need = avg(D => D.sleep ? D.need : null);
  A.cons = avg(D => D.cons != null ? D.cons * 100 : null); A.rhr = avg(D => D.rhr); A.steps = avg(D => D.steps); A.stress = avg(D => D.stress && D.stress.avg);
  A.met = ds.filter(D => D.sleep && D.sleep.asleep / 60 >= D.need).length; A.nights = ds.filter(D => D.sleep).length;
  const rd = ds.filter(D => D.recovery != null).sort((x, y) => y.recovery - x.recovery);
  A.best = rd[0] || null; A.worst = rd.length > 1 ? rd[rd.length - 1] : null;
  const sd = ds.filter(D => D.strain != null).sort((x, y) => y.strain - x.strain); A.topStrain = sd[0] || null;
  const st = ds.filter(D => D.steps != null).sort((x, y) => y.steps - x.steps); A.topSteps = st[0] || null;
  // resting HR trend: second half vs first half of the days that have it
  const rr = ds.filter(D => ok(D.rhr)); if (rr.length >= 4) { const h = Math.floor(rr.length / 2); A.rhrTrend = mean(rr.slice(h).map(D => D.rhr)) - mean(rr.slice(0, h).map(D => D.rhr)); }
  return A;
}
const GATE = { week: 4, month: 15, year: 60 };
const repKey = P => P.kind + ":" + iso(P.a);
const repState = {}; // key -> {loading, err, retry, pa}
function djb(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h); }

function renderReports() {
  const el = $("#v-reports"), P = periodOf(repKind, repAnchor), Pp = prevPeriod(P), lb = periodLabels(P), t = today();
  const A = aggregate(P), B = aggregate(Pp);
  const canNext = nextPeriod(P).a <= t;
  const atMin = P.a <= firstDay();
  let h = `<div class="seg" id="rkind" role="group" aria-label="Report period">${[["week", "Weekly"], ["month", "Monthly"], ["year", "Yearly"]].map(([k, l]) => `<button data-k="${k}" class="${k === repKind ? "on" : ""}" aria-pressed="${k === repKind}">${l}</button>`).join("")}</div>
  <div class="pnav"><button class="ib" id="rprev" aria-label="Previous period" ${atMin ? "disabled style='opacity:.3'" : ""}>${ico("chevron-left", "lg")}</button><div class="ptitle"><b>${lb.title}</b><span>${lb.sub}</span></div><button class="ib" id="rnext" aria-label="Next period" ${canNext ? "" : "disabled style='opacity:.3'"}>${ico("chevron-right", "lg")}</button></div>
  <div class="stack">`;
  const cov = A.total ? `${A.n} of ${A.total} days with data` : "No days yet";
  if (!A.n) { h += `<section class="card empty">${ico("calendar-x")}<h3>No data for this period</h3><p>${cov}. Try another period, or sync your watch.</p></section></div>`; el.innerHTML = h; wireReports(P); return; }
  const dRec = deltaHTML(A.rec, B.rec, { good: 1 }), dSt = deltaHTML(A.strain, B.strain, { good: 0, dec: 1, thr: .05 }), dSl = deltaHTML(A.sleepPerf, B.sleepPerf, { good: 1 });
  const cells = []; for (let d = P.a; d <= P.b; d++) { const Dd = d <= t ? C.byDay.get(d) : null; cells.push(`<i style="background:${Dd && Dd.recovery != null ? zoneFill(Dd.recovery) : "var(--surface-3)"};opacity:${d > t ? .35 : 1}" title="${esc(fmtDay(d))}"></i>`); }
  h += `<section class="card tint" style="--c:${zoneFill(A.rec)}"><div class="card-h"><h2>Averages</h2><span class="chip ${A.n >= GATE[repKind] ? "" : "warn"}">${cov}</span></div>
    <div class="scores"><div><div class="k">Recovery</div><div class="v" style="color:${zoneText(A.rec)}">${ok(A.rec) ? Math.round(A.rec) : "—"}<small>%</small></div>${dRec}</div>
    <div><div class="k">Strain</div><div class="v">${ok(A.strain) ? A.strain.toFixed(1) : "—"}</div>${dSt}</div>
    <div><div class="k">Sleep score</div><div class="v">${ok(A.sleepPerf) ? Math.round(A.sleepPerf) : "—"}<small>%</small></div>${dSl}</div></div>
    <div class="wkbar${cells.length > 60 ? " dense" : cells.length > 10 ? " mid" : ""}" role="img" aria-label="Recovery zone for each day of the period">${cells.join("")}</div><p class="micro muted" style="margin:10px 0 0">Changes compare with ${repKind === "week" ? "the previous week" : repKind === "month" ? "the previous month" : "the previous year"}${B.n ? "" : " (no data then)"}.</p></section>`;
  // recovery chart
  h += `<section class="card"><div class="card-h"><h2>Recovery</h2><span class="aside">${repKind === "year" ? "by month" : "by day"}</span></div>`;
  if (repKind === "year") {
    const ms = Array.from({ length: 12 }, (_, i) => { const a = dayOfUTC(dayDate(P.a).getUTCFullYear(), i, 1), b = Math.min(dayOfUTC(dayDate(P.a).getUTCFullYear(), i + 1, 1) - 1, t); return { a, b, v: a <= t ? periodAvg(METRICS.recovery, a, b) : null, fut: a > t }; });
    h += `<div class="heat">${ms.map((m, i) => `<button ${m.fut ? "disabled" : ""} data-open="${m.b}" aria-label="${dayDate(m.a).toLocaleDateString(LOC, { timeZone: "UTC", month: "long" })}: ${ok(m.v) ? Math.round(m.v) + " percent" : "no data"}" style="background:${ok(m.v) ? zoneFill(m.v) : "var(--surface-2)"};${m.fut ? "opacity:.3" : ""}">${ok(m.v) ? Math.round(m.v) : ""}</button>`).join("")}</div><div class="heatlbl">${ms.map(m => dayDate(m.a).toLocaleDateString(LOC, { timeZone: "UTC", month: "short" }).slice(0, 1)).join("").split("").map(c => `<span>${c}</span>`).join("")}</div>`;
  } else h += `<div class="readout" id="rpRead" aria-live="polite"></div><div class="chart" id="c-rp"></div>`;
  h += `</section>`;
  // sleep & vitals
  const rowKV = (k, v) => `<div>${k}</div><div>${v}</div>`;
  h += `<section class="card"><div class="card-h"><h2>Sleep</h2></div><div class="kv">
    ${rowKV("Average sleep", `${ok(A.sleepH) ? dur(A.sleepH * 60) : "—"} ${deltaHTML(A.sleepH, B.sleepH, { good: 1, fmt: v => dur(v * 60), thr: .1 })}`)}
    ${rowKV("Needed on average", ok(A.need) ? dur(A.need * 60) : "—")}
    ${rowKV("Nights at or above need", A.nights ? `${A.met} of ${A.nights}` : "—")}
    ${rowKV("Sleep consistency", ok(A.cons) ? Math.round(A.cons) + "%" + " " + deltaHTML(A.cons, B.cons, { good: 1, thr: 1 }) : "—")}</div></section>`;
  h += `<section class="card"><div class="card-h"><h2>Heart and activity</h2></div><div class="kv">
    ${rowKV("Resting heart rate", `${ok(A.rhr) ? Math.round(A.rhr) + " bpm" : "—"} ${deltaHTML(A.rhr, B.rhr, { good: -1, dec: 1, thr: .5, unit: " bpm" })}`)}
    ${A.rhrTrend != null ? rowKV("Resting HR trend in period", `${A.rhrTrend > 1 ? "Rising" : A.rhrTrend < -1 ? "Falling" : "Steady"} <span class="muted" style="font-weight:500">${A.rhrTrend > 0 ? "+" : "−"}${Math.abs(A.rhrTrend).toFixed(1)} bpm</span>`) : ""}
    ${rowKV("Steps per day", `${ok(A.steps) ? fmtN(A.steps) : "—"} ${deltaHTML(A.steps, B.steps, { good: 1, fmt: v => fmtN(v), thr: 50 })}`)}
    ${rowKV("Stress (0–3)", `${ok(A.stress) ? A.stress.toFixed(1) : "—"} ${deltaHTML(A.stress, B.stress, { good: -1, dec: 1, thr: .05 })}`)}</div></section>`;
  // best/worst
  const dr = (D, ic, col, ttl, val) => D ? `<button class="dayrow" data-open="${D.d}"><span class="gl" style="background:color-mix(in srgb,${col} 16%,transparent);color:${col}">${ico(ic)}</span><span class="tx"><b>${ttl}</b>${fmtDay(D.d)} · ${val}</span><span class="ch">${ico("chevron-right")}</span></button>` : "";
  const rows = dr(A.best, "trending-up", "var(--good-t)", "Best recovery", Math.round(A.best && A.best.recovery) + "%") + dr(A.worst, "trending-down", "var(--critical-t)", "Lowest recovery", Math.round(A.worst && A.worst.recovery) + "%") + dr(A.topStrain, "activity", "var(--strain)", "Highest strain", A.topStrain && A.topStrain.strain.toFixed(1)) + dr(A.topSteps, "footprints", "var(--steps)", "Most steps", A.topSteps && fmtN(A.topSteps.steps));
  if (rows) h += `<section class="card"><div class="card-h"><h2>Best and worst days</h2></div>${rows}</section>`;
  h += `<section class="card" id="aiCard"></section></div>`;
  el.innerHTML = h; wireReports(P); enterTab("reports", el);
  if (repKind !== "year") {
    const M = METRICS.recovery, bks = []; for (let d = P.a; d <= Math.min(P.b, t); d++) bks.push(fillBucket({ a: d, b: d, label: repKind === "week" ? dayDate(d).toLocaleDateString(LOC, { timeZone: "UTC", weekday: "short" }) : String(dayDate(d).getUTCDate()), full: fmtDay(d) }, M));
    drawTrend($("#c-rp"), bks, M, { h: 150, readout: $("#rpRead"), def: `<span>Average <b>${ok(A.rec) ? Math.round(A.rec) + "%" : "—"}</b></span><span class="hint">Tap a bar to open that day</span>`, marker: false, onOpen: b => selectDay(b.a) });
  }
  renderAI(P, A, B);
}
function wireReports(P) {
  const el = $("#v-reports");
  $("#rkind") && ($("#rkind").onclick = e => { const b = e.target.closest("button"); if (!b) return; repKind = b.dataset.k; ui.repKind = repKind; saveUI(); repAnchor = today(); renderReports(); });
  const pv = $("#rprev"), nx = $("#rnext");
  if (pv) pv.onclick = () => { if (pv.disabled) return; repAnchor = prevPeriod(P).a; renderReports(); };
  if (nx) nx.onclick = () => { if (nx.disabled) return; repAnchor = Math.min(nextPeriod(P).a, today()); renderReports(); };
  el.querySelectorAll("[data-open]").forEach(x => { if (!x.disabled) x.onclick = () => selectDay(Math.min(+x.dataset.open, today())); });
}

// ---- AI analysis for a period
function reportPrompt(P, A, B) {
  const st = store.settings, L = []; const f1 = v => ok(v) ? (+v).toFixed(1) : "-", f0 = v => ok(v) ? Math.round(v) : "-";
  const lb = periodLabels(P);
  L.push(`Period: ${P.kind === "week" ? "week" : P.kind === "month" ? "month" : "year"} ${iso(P.a)} to ${iso(Math.min(P.b, today()))} (${lb.title}). Person: ${st.age || "?"}-year-old ${st.sex === "f" ? "female" : "male"}, Huawei watch (no HRV). Data coverage: ${A.n} of ${A.total} days.`);
  L.push(`Scores: recovery 0-100 (green >=67, yellow 34-66, red <34), strain 0-21, sleep score %, stress 0-3.`);
  L.push(`Period averages (previous period in brackets): recovery ${f0(A.rec)} (${f0(B.rec)}), strain ${f1(A.strain)} (${f1(B.strain)}), sleep score ${f0(A.sleepPerf)} (${f0(B.sleepPerf)}), sleep ${f1(A.sleepH)} h (${f1(B.sleepH)}) vs need ${f1(A.need)} h, nights meeting need ${A.met}/${A.nights}, consistency ${f0(A.cons)}% (${f0(B.cons)}), resting HR ${f1(A.rhr)} (${f1(B.rhr)}), steps/day ${f0(A.steps)} (${f0(B.steps)}), stress ${f1(A.stress)} (${f1(B.stress)}).`);
  if (P.kind === "year") {
    L.push("month | recovery | strain | sleep h | rest HR | steps");
    for (let i = 0; i < 12; i++) { const yy = dayDate(P.a).getUTCFullYear(), a = dayOfUTC(yy, i, 1), b = Math.min(dayOfUTC(yy, i + 1, 1) - 1, today()); if (a > today()) break; const g = k => periodAvg(METRICS[k], a, b); L.push([dayDate(a).toLocaleDateString(LOC, { timeZone: "UTC", month: "short" }), f0(g("recovery")), f1(g("strain")), f1(g("sleep")), f0(g("rhr")), f0(g("steps"))].join(" | ")); }
    const rd = A.ds.filter(D => D.recovery != null).sort((x, y) => y.recovery - x.recovery);
    L.push("Top recovery days: " + rd.slice(0, 4).map(D => `${iso(D.d)} ${f0(D.recovery)}`).join(", ") + ". Lowest: " + rd.slice(-4).map(D => `${iso(D.d)} ${f0(D.recovery)}`).join(", ") + ".");
  } else {
    L.push("date | recovery | strain | sleep h (need) | bed-wake | rest HR | steps | stress");
    for (const D of A.ds) L.push([iso(D.d), f0(D.recovery), f1(D.strain), D.sleep ? `${f1(D.sleep.asleep / 60)} (${f1(D.need)})` : "-", D.sleep ? `${hm(D.sleep.start)}-${hm(D.sleep.end)}` : "-", f0(D.rhr), D.steps ?? "-", D.stress && D.stress.avg != null ? D.stress.avg.toFixed(1) : "-"].join(" | "));
  }
  const xc = extraContext(P.a, Math.min(P.b, today())); if (xc) L.push(xc);
  L.push(`\nWrite the report as ONLY one JSON object, no other text:\n{"headline": string (max 14 words, the verdict), "takeaways": [exactly 3 strings, max 18 words each], "highlights": [{"date":"YYYY-MM-DD","text":string}] (1-2 good days), "lowlights": [{"date":"YYYY-MM-DD","text":string}] (1-2 weak days), "patterns": [{"text":string,"confidence":"low"|"medium"|"high","n":number of days behind it}] (0-3), "focus": [1-3 short actionable goals for the next ${P.kind}]}\nUse only dates and numbers given above. Say "may", never diagnose. Plain English.`);
  return L.join("\n");
}
function parseReport(text) {
  const t = deepStrip(text); const a = t.indexOf("{"), b = t.lastIndexOf("}"); let j = null;
  if (a >= 0 && b > a) { try { j = JSON.parse(t.slice(a, b + 1)); } catch (e) { } }
  if (!j || typeof j !== "object" || !j.headline) return null;
  const arr = x => Array.isArray(x) ? x : [];
  return { headline: String(j.headline), takeaways: arr(j.takeaways).map(String).slice(0, 4), highlights: arr(j.highlights).filter(x => x && x.text).slice(0, 3), lowlights: arr(j.lowlights).filter(x => x && x.text).slice(0, 3), patterns: arr(j.patterns).filter(x => x && x.text).slice(0, 3), focus: arr(j.focus).map(String).slice(0, 3) };
}
function renderAI(P, A, B) {
  const card = $("#aiCard"); if (!card) return;
  const key = repKey(P), rs = repState[key] || {}, saved = store.reports[key], prompt = reportPrompt(P, A, B), sig = djb(prompt.split("\nWrite the report")[0]);
  const head = `<div class="card-h"><div class="ai-h">${ico("sparkles")}<h2>AI analysis</h2></div></div>`;
  if (A.n < GATE[P.kind]) { card.innerHTML = head + `<div class="ph">Not enough data yet. ${P.kind === "week" ? "A weekly" : P.kind === "month" ? "A monthly" : "A yearly"} analysis needs at least ${GATE[P.kind]} days with data (${A.n} so far).</div>`; return; }
  if (rs.loading) {
    card.innerHTML = head + (rs.pa ? `<p class="small sec" style="margin-top:0">Apple Intelligence is writing in the Shortcuts app. When it's done, tap <b>Watch Coach</b> (top-left) to come back.</p>${rs.ready ? `<button class="btn primary" id="aiShow">Show answer</button>` : ""}` : `<div class="skel" style="width:80%"></div><div class="skel"></div><div class="skel" style="width:90%"></div><div class="skel" style="width:60%"></div><p class="micro muted" style="margin:0">Writing your report…</p>`);
    const s = $("#aiShow"); if (s) s.onclick = () => readShortcutAnswer(rs.pa);
    return;
  }
  if (rs.err) { card.innerHTML = head + `<p class="small" style="color:var(--critical-t);margin-top:0">${esc(rs.err)}</p><button class="btn primary" id="aiGo">${ico("refresh-cw")}Try again</button>`; $("#aiGo").onclick = () => runReport(P, A, B); return; }
  if (!saved) { card.innerHTML = head + `<p class="small sec" style="margin-top:0">A short written analysis of this ${P.kind}: what stood out, patterns, and what to focus on next. It uses only the numbers above.</p><button class="btn primary" id="aiGo">${ico("sparkles")}Generate analysis</button>`; $("#aiGo").onclick = () => runReport(P, A, B); return; }
  const R = saved.data, stale = saved.sig !== sig;
  const dayLink = x => { const ok1 = /^\d{4}-\d{2}-\d{2}$/.test(x.date || ""); const d = ok1 ? Math.floor(Date.parse(x.date + "T00:00:00Z") / 86400000) : null; return d != null && d >= P.a && d <= P.b + 1 ? d : null; };
  const dl = (arr, ic, col) => arr.map(x => { const d = dayLink(x); return `<${d != null ? `button data-open="${d}"` : "div"} class="dayrow"><span class="gl" style="background:color-mix(in srgb,${col} 16%,transparent);color:${col}">${ico(ic)}</span><span class="tx"><b>${d != null ? fmtDay(d) : esc(x.date || "")}</b>${esc(x.text)}</span>${d != null ? `<span class="ch">${ico("chevron-right")}</span>` : ""}</${d != null ? "button" : "div"}>`; }).join("");
  let h = head;
  if (!R) h += `<div class="sec" style="font-size:15px">${md(saved.raw || "")}</div>`;
  else {
    h += `<div class="headline">${esc(R.headline)}</div>`;
    if (R.takeaways.length) h += `<ul class="bul">${R.takeaways.map(x => `<li><span>${esc(x)}</span></li>`).join("")}</ul>`;
    if (R.highlights.length) h += `<div class="sect-sub" style="margin-top:14px">Highlights</div>${dl(R.highlights, "trending-up", "var(--good-t)")}`;
    if (R.lowlights.length) h += `<div class="sect-sub" style="margin-top:14px">Lowlights</div>${dl(R.lowlights, "trending-down", "var(--critical-t)")}`;
    if (R.patterns.length) h += `<div class="sect-sub" style="margin-top:14px">Patterns</div>${R.patterns.map(x => `<p style="margin:0 0 8px;font-size:15px">${esc(x.text)} <span class="chip">${esc(x.confidence || "low")}${x.n ? " · n=" + esc(x.n) : ""}</span></p>`).join("")}`;
    if (R.focus.length) h += `<div class="sect-sub" style="margin-top:14px">Next focus</div><ul class="bul">${R.focus.map(x => `<li><span>${esc(x)}</span></li>`).join("")}</ul>`;
  }
  h += `<div class="ai-foot"><span>${stale ? `<span class="chip warn">Data changed since</span> ` : ""}Generated ${new Date(saved.at).toLocaleString(LOC, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${saved.model ? " · " + esc(saved.model) : ""}. Not medical advice.</span><button class="btn sm" id="aiGo">${ico("refresh-cw")}Regenerate</button></div>`;
  card.innerHTML = h; $("#aiGo").onclick = () => runReport(P, A, B);
  card.querySelectorAll("[data-open]").forEach(x => x.onclick = () => selectDay(Math.min(+x.dataset.open, today())));
}
async function runReport(P, A, B) {
  const key = repKey(P), prompt = reportPrompt(P, A, B), sig = djb(prompt.split("\nWrite the report")[0]);
  repState[key] = { loading: true }; if (tab === "reports") renderAI(P, A, B);
  const finish = (text, model) => {
    const R = parseReport(text); store.reports[key] = { at: Date.now(), model, sig, data: R, raw: R ? undefined : deepStrip(text) }; save();
    delete repState[key]; if (tab === "reports" && repKey(periodOf(repKind, repAnchor)) === key) renderAI(P, A, B);
  };
  try {
    const r = await askAI([{ role: "system", content: "You are a careful sleep and fitness analyst writing a short, friendly report from wearable data. You are not a doctor. Reply with JSON only." }, { role: "user", content: prompt }], "report");
    if (r.pending) {
      r.pa.onReady = () => { repState[key] = { loading: true, pa: r.pa, ready: true }; if (tab === "reports") renderAI(P, A, B); };
      r.pa.onText = t => finish(t, "Apple Intelligence"); repState[key] = { loading: true, pa: r.pa }; return;
    }
    finish(r.text, r.model);
  } catch (e) { repState[key] = { err: e.message || "Couldn't write the report." }; if (tab === "reports") renderAI(P, A, B); }
}

// ───────────────────────── COACH
// Separate conversations ("chats"). The newest question is pinned to the top of the screen so the
// answer reads downward from its start; nothing scrolls to the bottom.
const CHATS_KEY = "watchcoach.chats";
let chats = { cur: null, list: [] };
try { const o = JSON.parse(LS.get(CHATS_KEY) || "null"); if (o && Array.isArray(o.list)) chats = o; } catch (e) { }
if (!chats.list.length) { try { const old = (JSON.parse(LS.get("watchcoach.chat") || "[]") || []).filter(m => m && m.text); if (old.length) chats.list.push({ id: "c" + Date.now().toString(36), at: Date.now(), msgs: old.slice(-40) }); } catch (e) { } }
let thread = chats.list.find(t => t.id === chats.cur) || null;
let chat = thread ? thread.msgs : [];
let coachBusy = false, coachJump = true; // first time the Coach view paints, jump to the newest question
const chatTitle = t => { const u = t.msgs.find(m => m.role === "user"); return u ? u.text : "New chat"; };
function saveChat() {
  if (thread) chats.cur = thread.id; else chats.cur = null;
  chats.list = chats.list.filter(t => t.msgs.length).slice(0, 40);
  LS.set(CHATS_KEY, JSON.stringify({ cur: chats.cur, list: chats.list.map(t => ({ id: t.id, at: t.at, msgs: t.msgs.filter(m => !m.err && !m.pending && !m.loading && m.text).slice(-40) })).filter(t => t.msgs.length) }));
}
function ensureThread() {
  if (!thread) { thread = { id: "c" + Date.now().toString(36), at: Date.now(), msgs: chat }; chats.list.unshift(thread); }
  else { thread.at = Date.now(); chats.list = [thread, ...chats.list.filter(t => t !== thread)]; }
}
function newChat(focus) { if (coachBusy) return toast("Wait for the answer first"); thread = null; chat = []; saveChat(); paintChat("top"); if (focus && $("#q")) $("#q").focus(); }
function openChat(id) { const t = chats.list.find(x => x.id === id); if (!t) return; thread = t; chat = t.msgs; saveChat(); closeSheet(); paintChat("last"); }
function clearChats() { chats = { cur: null, list: [] }; thread = null; chat = []; saveChat(); }
const SUGGEST = ["Why is my recovery what it is today?", "What should I do today?", "How can I sleep better?", "Plan tomorrow for me", "How was my week?"];
const aiHintText = () => getKey() ? "Answers come from the cloud AI." : isLocal ? `Answers come from ${store.settings.model} via Ollama on this laptop.` : isIOS ? `Answers come from Apple Intelligence through the "Ask Coach" shortcut.` : `No AI here. "Copy data" lets you paste your numbers into Claude.`;
function renderCoach() {
  const el = $("#v-coach");
  if (!$("#q")) {
    el.innerHTML = `<div class="coach-meta"><button class="btn sm ghost" id="chatsBtn" style="margin-left:-8px">${ico("message-circle", "sm")}<span id="chatsN">Chats</span></button><span style="flex:1"></span><button class="btn sm ghost" id="copyData">${ico("copy", "sm")}Copy data</button><button class="btn sm" id="newChat" style="margin-right:-2px">${ico("plus", "sm")}New chat</button></div>
    <div class="chat" id="chat" aria-live="polite"></div>
    <div class="sugg" id="sugg"></div>
    <div class="composer"><textarea id="q" rows="1" placeholder="Ask your coach" aria-label="Question for the coach"></textarea><button class="send" id="send" aria-label="Send">${ico("arrow-up", "lg")}</button></div>`;
    $("#send").onclick = () => sendQ();
    const q = $("#q");
    q.addEventListener("input", () => { q.style.height = "auto"; q.style.height = Math.min(120, q.scrollHeight) + "px"; });
    q.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer:fine)").matches) { e.preventDefault(); sendQ(); } });
    $("#sugg").innerHTML = SUGGEST.map(q => `<button type="button">${esc(q)}</button>`).join("");
    $("#sugg").onclick = e => { const b = e.target.closest("button"); if (b) sendQ(b.textContent); };
    $("#copyData").onclick = copyData;
    $("#newChat").onclick = () => newChat(true);
    $("#chatsBtn").onclick = openChats;
  }
  paintChat(coachJump ? "last" : "none"); coachJump = false; enterTab("coach", el);
}
function msgHTML(m, i) {
  if (m.role === "user") return `<div class="msg me">${esc(m.text)}</div>`;
  return `<div class="msg ai ${m.err ? "err" : ""}">${m.loading ? `<span class="typing"><i></i><i></i><i></i></span>` : m.pending ? `<p>Apple Intelligence is answering in the Shortcuts app. When it's done, tap <strong>Watch Coach</strong> (top-left) to come back.</p>${m.ready ? `<button class="btn sm primary" data-show="${i}">Show answer</button>` : ""}` : m.err ? esc(m.text) + (m.retry ? `<div style="margin-top:8px"><button class="btn sm" data-retry="${i}">${ico("refresh-cw", "sm")}Try again</button></div>` : "") : md(m.text) + (m.model ? `<div class="meta">${esc(m.model)}</div>` : "")}</div>`;
}
// scroll: "last" = put the newest question at the top of the screen, "top" = page top, "none" = stay put
function paintChat(scroll = "none") {
  const c = $("#chat"); if (!c) return;
  let lu = -1; chat.forEach((m, i) => { if (m.role === "user") lu = i; });
  if (!chat.length) c.innerHTML = `<div class="msg ai"><p>Hi. I can read your recovery, sleep and training numbers and answer questions about them. Pick a question or write your own.</p><div class="meta">${esc(aiHintText())}</div></div>`;
  else {
    const earlier = lu > 0 ? chat.slice(0, lu) : [], last = lu >= 0 ? chat.slice(lu) : chat;
    c.innerHTML = (earlier.length ? `<div class="turns-old">${earlier.map((m, i) => msgHTML(m, i)).join("")}</div>` : "") + `<div class="turn last" id="lastTurn">${last.map((m, i) => msgHTML(m, i + (lu > 0 ? lu : 0))).join("")}</div>`;
  }
  $("#sugg").hidden = chat.some(m => m.loading) || chat.length > 0;
  const n = chats.list.filter(t => t.msgs.length).length; $("#chatsN").textContent = n ? `Chats (${n})` : "Chats";
  c.querySelectorAll("[data-retry]").forEach(b => b.onclick = () => { const i = +b.dataset.retry; const q = chat[i - 1] && chat[i - 1].text; chat.splice(i - 1, 2); sendQ(q); });
  c.querySelectorAll("[data-show]").forEach(b => b.onclick = () => { const m = chat[+b.dataset.show]; readShortcutAnswer(m.pa); });
  if (scroll === "top") requestAnimationFrame(() => scrollTo({ top: 0, behavior: "instant" }));
  else if (scroll === "last" && $("#lastTurn")) requestAnimationFrame(() => { const t = $("#lastTurn"); if (!t) return; const y = t.getBoundingClientRect().top + scrollY - $("#hdr").offsetHeight - 10; scrollTo({ top: Math.max(0, y), behavior: reduceMotion() ? "instant" : "smooth" }); });
}
function openChats() {
  const L = chats.list.filter(t => t.msgs.length);
  $("#chatList").innerHTML = L.length ? L.map(t => `<div class="chatrow ${thread === t ? "on" : ""}"><button class="cr-open" data-id="${t.id}"><b>${esc(chatTitle(t))}</b><span>${new Date(t.at).toLocaleString(LOC, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${t.msgs.filter(m => m.role === "user").length} question${t.msgs.filter(m => m.role === "user").length === 1 ? "" : "s"}</span></button><button class="ib" data-del="${t.id}" aria-label="Delete this chat">${ico("trash-2")}</button></div>`).join("") : `<p class="small muted" style="text-align:center;margin:24px 0">No chats yet.</p>`;
  $("#chatList").querySelectorAll("[data-id]").forEach(b => b.onclick = () => openChat(b.dataset.id));
  $("#chatList").querySelectorAll("[data-del]").forEach(b => b.onclick = () => { const t = chats.list.find(x => x.id === b.dataset.del); if (!t) return; if (t === thread && coachBusy) return toast("Wait for the answer first"); chats.list = chats.list.filter(x => x !== t); const wasCur = t === thread; if (wasCur) { thread = null; chat = []; } saveChat(); paintChat(wasCur ? "top" : "none"); openChats(); });
  if (openSh !== "sh-chats") openSheet("sh-chats");
}
$("#chatsNew").onclick = () => { closeSheet(); newChat(true); };
function dayForChat() { let D = C.byDay.get(sel); if (D) return D; for (let d = sel; d >= firstDay(); d--) if (C.byDay.has(d)) return C.byDay.get(d); return C.days[C.days.length - 1]; }
function copyData() {
  if (!C || !C.days.length) return toast("No data yet");
  const text = summaryText(C, dayForChat(), ($("#q") && $("#q").value.trim()) || "How am I doing, and what should I focus on?");
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast("Copied. Paste it into the Claude app."), () => { chat.push({ role: "ai", text }); paintChat("last"); toast("Select and copy the text above"); });
}
// o.fresh: start a new chat (questions asked from other screens get their own conversation)
async function sendQ(q, o = {}) {
  if (coachBusy) return; q = (q || $("#q").value).trim(); if (!q) return;
  if (!C || !C.days.length) return toast("No data yet");
  if (o.fresh && chat.length) { thread = null; chat = []; }
  const D = dayForChat(); $("#q").value = ""; $("#q").style.height = "auto"; $("#q").blur();
  chat.push({ role: "user", text: q }); const m = { role: "ai", loading: true }; chat.push(m); coachBusy = true; ensureThread(); paintChat("last");
  const hist = chat.slice(0, -2).filter(x => !x.err && !x.loading && !x.pending && x.text).slice(-6).map(x => ({ role: x.role === "user" ? "user" : "assistant", content: x.text }));
  const messages = [{ role: "system", content: "You are a friendly, practical sleep and fitness coach. You are not a doctor." }, ...hist, { role: "user", content: summaryText(C, D, q) }];
  try {
    const r = await askAI(messages, "ask");
    if (r.pending) { Object.assign(m, { loading: false, pending: true, pa: r.pa }); r.pa.onReady = () => { m.ready = true; paintChat(); }; r.pa.onText = t => { Object.assign(m, { pending: false, text: t.trim(), model: "Apple Intelligence" }); delete m.pa; coachBusy = false; saveChat(); paintChat(); }; }
    else { Object.assign(m, { loading: false, text: r.text, model: r.model }); saveChat(); }
  } catch (e) { Object.assign(m, { loading: false, err: true, text: e.message || "Couldn't get an answer.", retry: e.retry !== false }); }
  if (!m.pending) coachBusy = false;
  paintChat();
}

// ───────────────────────── sheets
let openSh = null, shTrigger = null;
function openSheet(id) {
  if (openSh) closeSheet(true); shTrigger = document.activeElement; openSh = id;
  const s = $("#" + id); s.classList.add("on"); $("#backdrop").classList.add("on"); document.body.classList.add("locked");
  setTimeout(() => { const f = s.querySelector("[data-close],input,button"); f && f.focus({ preventScroll: true }); }, 60);
}
function closeSheet(quick) {
  if (!openSh) return; $("#" + openSh).classList.remove("on"); $("#backdrop").classList.remove("on"); document.body.classList.remove("locked");
  openSh = null; try { shTrigger && shTrigger.focus({ preventScroll: true }); } catch (e) { }
}
$("#backdrop").onclick = () => closeSheet();
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => closeSheet());
addEventListener("keydown", e => {
  if (e.key === "Escape" && openSh) return closeSheet();
  if (e.key === "Tab" && openSh) { const f = [...$("#" + openSh).querySelectorAll("button:not([disabled]),input,select,textarea,summary")].filter(x => x.offsetParent); if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
  if (!openSh && tab === "today" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && (e.key === "ArrowLeft" || e.key === "ArrowRight") && C) selectDay(sel + (e.key === "ArrowLeft" ? -1 : 1), { top: false });
});
// drag a sheet down to close
document.querySelectorAll(".sheet").forEach(sh => {
  let st = null; const grip = e => e.target.closest(".grab,.sheet-h") && !e.target.closest("button");
  sh.addEventListener("pointerdown", e => { if (grip(e) && e.pointerType !== "mouse") st = { y: e.clientY, dy: 0 }; });
  sh.addEventListener("pointermove", e => { if (!st) return; st.dy = Math.max(0, e.clientY - st.y); sh.style.transition = "none"; sh.style.transform = `translateY(${st.dy}px)`; });
  const end = () => { if (!st) return; const d = st.dy; st = null; sh.style.transition = ""; sh.style.transform = ""; if (d > 80) closeSheet(); };
  sh.addEventListener("pointerup", end); sh.addEventListener("pointercancel", end);
});

// calendar sheet
let cal = { y: 0, m: 0, mode: "days" };
function openCalendar() { const e = dayDate(sel); cal = { y: e.getUTCFullYear(), m: e.getUTCMonth(), mode: "days" }; paintCal(); openSheet("sh-cal"); }
function paintCal() {
  const b = $("#calBody"), t = today(), f = firstDay(), fy = dayDate(f), ty = dayDate(t);
  const minIdx = fy.getUTCFullYear() * 12 + fy.getUTCMonth(), maxIdx = ty.getUTCFullYear() * 12 + ty.getUTCMonth(), idx = cal.y * 12 + cal.m;
  if (cal.mode === "months") {
    b.innerHTML = `<div class="cal-h"><button class="ib" id="yPrev" aria-label="Previous year" ${cal.y <= fy.getUTCFullYear() ? "disabled style='opacity:.3'" : ""}>${ico("chevron-left", "lg")}</button><button class="mt" id="calMode">${cal.y}</button><button class="ib" id="yNext" aria-label="Next year" ${cal.y >= ty.getUTCFullYear() ? "disabled style='opacity:.3'" : ""}>${ico("chevron-right", "lg")}</button></div>
    <div class="mgrid">${Array.from({ length: 12 }, (_, i) => { const ix = cal.y * 12 + i; return `<button data-mo="${i}" class="${i === cal.m ? "on" : ""}" ${ix < minIdx || ix > maxIdx ? "disabled" : ""}>${dayDate(dayOfUTC(cal.y, i, 1)).toLocaleDateString(LOC, { timeZone: "UTC", month: "short" })}</button>`; }).join("")}</div>`;
    $("#yPrev").onclick = () => { cal.y--; paintCal(); }; $("#yNext").onclick = () => { cal.y++; paintCal(); };
    $("#calMode").onclick = () => { cal.mode = "days"; paintCal(); };
    b.querySelectorAll("[data-mo]").forEach(x => x.onclick = () => { cal.m = +x.dataset.mo; cal.mode = "days"; paintCal(); });
    return;
  }
  const first = dayOfUTC(cal.y, cal.m, 1), dim = dayOfUTC(cal.y, cal.m + 1, 1) - first, lead = (dayDate(first).getUTCDay() + 6) % 7;
  let g = ""; for (let i = 0; i < lead; i++) g += `<span></span>`;
  for (let i = 0; i < dim; i++) {
    const d = first + i, D = C.byDay.get(d), dis = d > t || d < f;
    g += `<button data-d="${d}" class="${zcls(D)} ${D ? "hasdata" : "nodata"} ${d === t ? "istoday" : ""} ${d === sel ? "on" : ""}" ${dis ? "disabled" : ""} ${d === sel ? 'aria-current="date"' : ""} aria-label="${fmtLong(d)}">${i + 1}<span class="z"></span></button>`;
  }
  b.innerHTML = `<div class="cal-h"><button class="ib" id="mPrev" aria-label="Previous month" ${idx <= minIdx ? "disabled style='opacity:.3'" : ""}>${ico("chevron-left", "lg")}</button><button class="mt" id="calMode" aria-label="Choose month and year">${dayDate(first).toLocaleDateString(LOC, { timeZone: "UTC", month: "long", year: "numeric" })}${ico("chevron-down")}</button><button class="ib" id="mNext" aria-label="Next month" ${idx >= maxIdx ? "disabled style='opacity:.3'" : ""}>${ico("chevron-right", "lg")}</button></div>
  <div class="cal-dow">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => `<span>${x}</span>`).join("")}</div><div class="cal-grid">${g}</div>
  <div class="cal-legend"><span><i style="background:var(--ring-good)"></i>High</span><span><i style="background:var(--ring-warn)"></i>Moderate</span><span><i style="background:var(--ring-bad)"></i>Low</span><span><i style="background:var(--text-muted)"></i>Data, no score</span></div>
  <label class="field" style="margin-top:12px"><span>Go to a date</span><input type="date" id="calDate" min="${iso(f)}" max="${iso(t)}" value="${iso(sel)}"></label>`;
  $("#mPrev").onclick = () => { if (idx <= minIdx) return; cal.m--; if (cal.m < 0) { cal.m = 11; cal.y--; } paintCal(); };
  $("#mNext").onclick = () => { if (idx >= maxIdx) return; cal.m++; if (cal.m > 11) { cal.m = 0; cal.y++; } paintCal(); };
  $("#calMode").onclick = () => { cal.mode = "months"; paintCal(); };
  b.querySelectorAll(".cal-grid button").forEach(x => x.onclick = () => { closeSheet(); selectDay(+x.dataset.d); });
  $("#calDate").onchange = e => { const v = e.target.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return; closeSheet(); selectDay(Math.floor(Date.parse(v + "T00:00:00Z") / 86400000)); };
}
$("#calBtn").onclick = openCalendar; $("#titleBtn").onclick = openCalendar;
$("#calToday").onclick = () => { closeSheet(); selectDay(today()); };

// settings sheet
function openSettings() {
  const st = store.settings, c = k => Object.keys(store.samples[k]).length, l = store.log[0];
  $("#st-age").value = st.age ?? ""; $("#st-w").value = st.weight ?? ""; $("#st-h").value = st.height ?? ""; $("#st-sex").value = st.sex; $("#st-goal").value = st.sleepGoal; $("#st-max").value = st.maxHR ?? ""; $("#st-model").value = st.model;
  $("#st-key").value = getKey(); $("#st-key").type = "password"; $("#keyEye").innerHTML = ico("eye");
  $("#datainfo").innerHTML = `On this device: ${fmtN(c("H"))} heart-rate readings, ${fmtN(c("S"))} sleep segments, ${fmtN(c("R"))} resting HR, ${fmtN(c("P"))} step totals${c("V") ? `, ${fmtN(c("V"))} HRV` : ""}.` + (sync.status && sync.status.total ? `<br>On the server: ${fmtN(sync.status.total)} readings${sync.status.firstDay ? `, ${sync.status.firstDay} to ${sync.status.lastDay}` : ""}.` : "");
  $("#lastsync").textContent = l ? JSON.stringify(l, null, 1) : "No syncs yet.";
  paintSync(); wipeReset(); safe(paintNotif); openSheet("sh-set");
}
$("#setBtn").onclick = openSettings;
$("#keyEye").onclick = () => { const i = $("#st-key"), show = i.type === "password"; i.type = show ? "text" : "password"; $("#keyEye").innerHTML = ico(show ? "eye-off" : "eye"); $("#keyEye").setAttribute("aria-label", show ? "Hide sync key" : "Show sync key"); };
$("#st-save").onclick = () => {
  const s = store.settings, a = +$("#st-age").value;
  if ($("#st-age").value && !(a >= 10 && a <= 99)) return toast("Enter an age between 10 and 99");
  s.age = a || s.age; s.sex = $("#st-sex").value; s.weight = +$("#st-w").value || null; s.height = +$("#st-h").value || null; s.sleepGoal = +$("#st-goal").value || 7.75; s.maxHR = +$("#st-max").value || null; s.model = $("#st-model").value.trim() || "qwen3.5:4b";
  const k = $("#st-key").value.trim(), changed = k !== getKey();
  if (k) LS.set("watchcoach.key", k); else LS.del("watchcoach.key");
  if (changed) { store.sync = {}; sync.state = "idle"; sync.status = null; sync.last = 0; }
  save(); closeSheet(); render(); toast("Saved"); if (k && changed) syncNow(true); safe(() => pushSettings(changed));
};
$("#syncNow").onclick = () => { if (!getKey()) return toast("Add a sync key first, or use Paste from clipboard."); const k = $("#st-key").value.trim(); if (k !== getKey()) { LS.set("watchcoach.key", k); store.sync = {}; } syncNow(true); };
$("#clipSync").onclick = () => clipboardSync(true);
$("#syncRow").onclick = () => { if (sync.state === "failed" && sync.errKind === "key") return openSettings(); syncNow(true); };
// delete all cloud data (two-step: button, then type DELETE)
function wipeReset() { $("#wipeBox").hidden = !getKey(); $("#wipeConfirm").hidden = true; $("#wipeDone").hidden = true; $("#wipeBtn").hidden = false; $("#wipeType").value = ""; $("#wipeGo").disabled = true; }
$("#st-key").addEventListener("input", () => { $("#wipeBox").hidden = !($("#st-key").value.trim() && getKey()); });
$("#wipeBtn").onclick = () => { $("#wipeBtn").hidden = true; $("#wipeConfirm").hidden = false; $("#wipeType").focus(); };
$("#wipeCancel").onclick = wipeReset;
$("#wipeType").addEventListener("input", () => { $("#wipeGo").disabled = $("#wipeType").value.trim() !== "DELETE"; });
$("#wipeGo").onclick = async () => {
  const key = getKey(); if (!key || $("#wipeType").value.trim() !== "DELETE") return;
  $("#wipeGo").disabled = true; $("#wipeGo").textContent = "Deleting…";
  try {
    const r = await fetch("/api/wipe", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "DELETE" }) });
    if (r.status === 401) throw new Error("Sync key rejected. Nothing was deleted.");
    if (r.status === 400) throw new Error("The server did not accept the confirmation. Nothing was deleted.");
    if (!r.ok) throw new Error(`The server had a problem (${r.status}). Nothing may have been deleted; try again.`);
    const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error("Unexpected answer from the server. Try again.");
    store.sync = {}; sync.status = null; save();
    $("#wipeConfirm").hidden = true; $("#wipeDone").hidden = false;
    $("#wipeMsg").textContent = `Deleted ${fmtN(j.deleted ?? 0)} readings from the cloud. Sync was reset.`;
    toast(`Deleted ${fmtN(j.deleted ?? 0)} readings from the cloud`); paintSync();
  } catch (e) { toast(e instanceof TypeError ? "Couldn't reach the server. Nothing was deleted." : e.message, 6000); }
  $("#wipeGo").textContent = "Delete cloud data"; $("#wipeGo").disabled = $("#wipeType").value.trim() !== "DELETE";
};
$("#wipeLocal").onclick = () => $("#clear").click();
$("#imp-btn").onclick = () => $("#imp").click();
$("#imp").onchange = async e => { const f = e.target.files[0]; if (!f) return; const r = ingest(await f.text(), "file " + f.name); render(); toast(`Imported ${fmtN(r.newTotal)} new readings`); e.target.value = ""; };
$("#backup").onclick = () => { const b = new Blob([JSON.stringify(store)], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `watch-coach-backup-${iso(today())}.json`; a.click(); };
$("#restore-btn").onclick = () => $("#restore").click();
$("#restore").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const o = JSON.parse(await f.text()); if (!o.samples) throw 0; const fr = fresh(); store = { ...fr, ...o, samples: { ...fr.samples, ...o.samples }, settings: { ...fr.settings, ...o.settings } }; store.reports = store.reports || {}; store.sync = {}; save(); render(); toast("Backup restored"); } catch (x) { toast("That isn't a Watch Coach backup"); } e.target.value = ""; };
$("#clear").onclick = () => { if (confirm("Erase all Watch Coach data on this device? This can't be undone.")) { const s = store.settings; store = fresh(); store.settings = s; store.reports = {}; store.sync = {}; save(); sel = today(); clearChats(); closeSheet(); render(); } };

// ───────────────────────── swipe between days, pull to refresh
(function () {
  const el = $("#v-today"); let st = null;
  el.addEventListener("pointerdown", e => { if (e.pointerType === "mouse" || e.target.closest(".chart,.tablewrap,input,textarea")) { st = null; return; } st = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  el.addEventListener("pointerup", e => { if (!st) return; const dx = e.clientX - st.x, dy = e.clientY - st.y, dt = performance.now() - st.t; st = null; if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy) && Math.abs(dx) / dt > .3) selectDay(sel + (dx > 0 ? -1 : 1), { top: false }); });
  el.addEventListener("pointercancel", () => { st = null; });
  const ptr = $("#ptr"); let p = null;
  addEventListener("touchstart", e => { if (scrollY > 0 || document.body.classList.contains("locked") || e.target.closest("#strip,.chart,.sheet,textarea,input,.chips")) { p = null; return; } p = { y: e.touches[0].clientY, x: e.touches[0].clientX, d: 0 }; }, { passive: true });
  addEventListener("touchmove", e => { if (!p) return; const dy = e.touches[0].clientY - p.y, dx = e.touches[0].clientX - p.x; if (dy > 0 && dy > Math.abs(dx)) { p.d = dy; const k = Math.min(dy / 90, 1); ptr.style.opacity = k; ptr.style.transform = `translateY(${Math.min(dy * .5, 56)}px) rotate(${dy * 3}deg)`; } else if (dy < -10) { p = null; ptr.style.opacity = 0; } }, { passive: true });
  addEventListener("touchend", () => { if (!p) return; const go = p.d > 90; p = null; ptr.style.opacity = 0; ptr.style.transform = ""; if (go) { if (getKey()) syncNow(true); else if (isLocal) loadHistory().then(() => render()); else toast("Add a sync key in Settings for automatic sync, or tap the sync status to paste from the clipboard."); } });
})();

// ───────────────────────── render + boot
function render() {
  C = compute(); cleanStages(C);
  sel = clamp(sel, firstDay(), today());
  buildStrip(); paintHeader(); paintSync(); renderTab();
}
let rT; addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { if (C && tab !== "coach") renderTab(); }, 150); });
addEventListener("scroll", () => { const s = scrollY > 4; $("#hdr").classList.toggle("scrolled", s); $("#strip-wrap").classList.toggle("scrolled", s); }, { passive: true });
function readHash() { const h = location.hash.slice(1); if (["today", "trends", "workouts", "reports", "coach"].includes(h)) tab = h; }
addEventListener("hashchange", () => { if (receiveHash()) return render(); const h = location.hash.slice(1); if (["today", "trends", "workouts", "reports", "coach"].includes(h) && h !== tab) switchTab(h); });
async function loadHistory() {
  try { const r = await fetch("history.txt", { cache: "no-store" }); if (r.ok) { const t = await r.text(); const sig = t.length + ":" + t.slice(-200); if (store.lastHistorySig !== sig) { const x = ingest(t, "laptop export.zip"); store.lastHistorySig = sig; save(); if (x.newTotal) toast(`Loaded ${fmtN(x.newTotal)} readings from your export`); } } } catch (e) { }
}
Cloud.onChange(kinds => { if (!C) return; if (kinds.includes("sessions") && WK()) safe(() => Workouts.onNewData()); if (tab !== "coach" && !document.querySelector(".wk-live")) renderTab(); });
setInterval(() => { paintSync(); if (document.visibilityState === "visible" && getKey() && Date.now() - sync.last > 5 * 60000) maybeAutoSync(); }, 30000);
(async function start() {
  readHash(); receiveHash();
  tab = tab || "today";
  document.querySelectorAll("#tabbar button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  document.querySelectorAll(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + tab));
  if (isLocal) await loadHistory();
  render(); markStrip(true);
  if (getKey()) { syncNow(false); safe(() => pushSettings()); }
})();
