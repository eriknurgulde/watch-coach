"use strict";
/* Watch Coach scoring engine + storage. Everything from "storage" down to summaryText is the
   original engine, copied unchanged so scores stay numerically identical. UI lives in app.js. */
// ───────────────────────── helpers
const $ = s => document.querySelector(s);
const DAY = 1440;
const LOC = "en-GB"; // force English dates/numbers whatever the browser locale is
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ok = v => v != null && isFinite(v);
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const wall = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) / 60000;
const nowWall = () => { const d = new Date(); return wall(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()); };
const dayDate = d => new Date(d * 86400000);
const fmtF = (o) => d => dayDate(d).toLocaleDateString(LOC, { timeZone: "UTC", ...o });
const fmtDay = fmtF({ weekday: "short", day: "numeric", month: "short" });
const fmtShort = fmtF({ day: "numeric", month: "short" });
const fmtLong = fmtF({ weekday: "long", day: "numeric", month: "long" });
const fmtFull = fmtF({ day: "numeric", month: "short", year: "numeric" });
const fmtMonth = fmtF({ month: "long", year: "numeric" });
const iso = d => dayDate(d).toISOString().slice(0, 10);
const hm = m => { m = ((Math.round(m) % DAY) + DAY) % DAY; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
const dur = min => { min = Math.round(min); return Math.floor(min / 60) + "h " + String(min % 60).padStart(2, "0") + "m"; };
const fmtN = n => Math.round(n).toLocaleString(LOC);
let toastT;
function toast(msg, ms = 4000) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), ms); }

// ───────────────────────── storage (this device only)
const KEY = "watchcoach.v1";
const fresh = () => ({ samples: { H: {}, R: {}, V: {}, B: {}, O: {}, S: {}, P: {}, W: {} }, settings: { age: null, sex: "m", weight: null, height: null, sleepGoal: 7.75, maxHR: null, model: "qwen3.5:4b" }, log: [] });
let store = fresh();
try {
  const o = JSON.parse(localStorage.getItem(KEY) || "null");
  if (o) { const f = fresh(); store = { ...f, ...o, samples: { ...f.samples, ...(o.samples || {}) }, settings: { ...f.settings, ...(o.settings || {}) } }; }
} catch (e) { }
function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); return true; } catch (e) { toast("Couldn't save on this device (storage blocked or full)."); return false; } }
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }

// ───────────────────────── parsing the data the Shortcut / laptop sends
// One reading per line:  Type|start|end|value|source   (dates as yyMMddHHmm local time, or ISO 8601)
function parseT(str) {
  if (!str) return null; const t = str.trim(); let m;
  if ((m = t.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/))) return wall(2000 + +m[1], +m[2], +m[3], +m[4], +m[5]);
  if ((m = t.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/))) return wall(+m[1], +m[2], +m[3], +m[4], +m[5]);
  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/))) return wall(+m[1], +m[2], +m[3], +m[4], +m[5]);
  const ms = Date.parse(t.replace(" at ", " "));
  if (!isNaN(ms)) { const d = new Date(ms); return wall(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()); }
  return null;
}
function typeCode(name) {
  const t = (name || "").trim(); if (/^[HRVBOSPW]$/.test(t)) return t;
  const l = t.toLowerCase();
  if (/variab|hrv|вариаб/.test(l)) return "V";
  if (/resting|в покое/.test(l)) return "R";
  if (/respir|дыхан/.test(l)) return "B";
  if (/oxygen|spo2|кислород/.test(l)) return "O";
  if (/sleep|сон|сна/.test(l)) return "S";
  if (/step|шаг/.test(l)) return "P";
  if (/workout|трениров/.test(l)) return "W";
  if (/heart|пульс|сердц/.test(l)) return "H";
  return null;
}
const SLEEP_ENUM = ["inbed", "asleep", "awake", "core", "deep", "rem"];
function sleepKind(v) {
  const l = (v || "").trim().toLowerCase();
  if (/^\d$/.test(l)) return SLEEP_ENUM[+l] || "asleep";
  if (/in ?bed|в постели/.test(l)) return "inbed";
  if (/awake|бодр/.test(l)) return "awake";
  if (/rem|быстр/.test(l)) return "rem";
  if (/deep|глуб/.test(l)) return "deep";
  if (/core|light|основ|лёгк|легк/.test(l)) return "core";
  return "asleep";
}
function num(raw, code) {
  let s = String(raw).replace(/[\s  ]/g, "").replace(/[^\d.,\-]/g, "");
  if (code === "P" && /^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ""); else s = s.replace(",", ".");
  return parseFloat(s);
}
function ingest(text, label) {
  const added = { H: 0, R: 0, V: 0, B: 0, O: 0, S: 0, P: 0, W: 0 }; let lines = 0, bad = 0; const badLines = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue; lines++;
    const p = line.split("|"); const code = typeCode(p[0]); const s = parseT(p[1]);
    if (!code || s == null) { bad++; if (badLines.length < 5) badLines.push(line.slice(0, 120)); continue; }
    const e = parseT(p[2]) ?? s; const raw = (p[3] || "").trim(); const src = (p[4] || "").trim();
    const S = store.samples[code]; let key, val;
    if (code === "H") { const v = num(raw); if (!(v > 25 && v < 250)) { bad++; continue; } key = String(s); val = Math.round(v); }
    else if (code === "S") { const k = sleepKind(raw); key = `${s}|${e}|${k}|${src}`; val = [s, e, k, src]; }
    else if (code === "W") { key = `${s}|${src}`; val = [s, e, raw, src]; }
    else { let v = num(raw, code); if (!isFinite(v)) { bad++; continue; } if (code === "O" && v <= 1) v *= 100; key = `${s}|${e}|${src}`; val = [s, e, v, src]; }
    if (!(key in S)) added[code]++; S[key] = val;
  }
  store.log.unshift({ at: Date.now(), label, lines, bad, added, badLines });
  store.log = store.log.slice(0, 20);
  save();
  return { lines, bad, added, newTotal: Object.values(added).reduce((a, b) => a + b, 0) };
}

// ───────────────────────── scoring (Pulsr ScoreEngine, adapted)
function baseline(vals, prior) {
  const n = vals.length, k = 4, sm = n ? mean(vals) : 0;
  const sv = n > 1 ? vals.reduce((s, v) => s + (v - sm) ** 2, 0) / (n - 1) : 0;
  const m = (n * sm + k * prior.mean) / (n + k);
  const variance = (Math.max(n - 1, 0) * sv + k * prior.sd ** 2) / (Math.max(n - 1, 0) + k);
  return { mean: m, sd: Math.max(Math.sqrt(variance), prior.sd * 0.35), n };
}
const zOf = (b, v) => (v - b.mean) / b.sd;
function mergedLen(iv) {
  iv = iv.slice().sort((a, b) => a[0] - b[0]); let tot = 0, cs = null, ce = null;
  for (const [s, e] of iv) { if (cs == null || s > ce) { if (cs != null) tot += ce - cs; cs = s; ce = e; } else ce = Math.max(ce, e); }
  if (cs != null) tot += ce - cs; return tot;
}
const ASLEEP = new Set(["asleep", "core", "deep", "rem"]);
function night(rows) {
  if (!rows.length) return null;
  const bySrc = {}; for (const r of rows) (bySrc[r[3]] ??= []).push(r);
  let best = null;
  for (const [src, all] of Object.entries(bySrc)) {
    // split into blocks separated by > 90 min; the block with most sleep is "the night", others are naps
    const sorted = all.slice().sort((a, b) => a[0] - b[0]); const blocks = []; let cur = null, curEnd = -Infinity;
    for (const r of sorted) { if (!cur || r[0] - curEnd > 90) { cur = []; blocks.push(cur); curEnd = r[1]; } cur.push(r); curEnd = Math.max(curEnd, r[1]); }
    for (const rs of blocks) {
      const asleep = mergedLen(rs.filter(r => ASLEEP.has(r[2])).map(r => [r[0], r[1]]));
      const st = { deep: 0, core: 0, rem: 0, awake: 0, asleep: 0 }; for (const r of rs) if (r[2] in st) st[r[2]] += r[1] - r[0];
      const staged = st.deep + st.core + st.rem;
      const c = { src, rows: rs, asleep, staged, stages: st };
      if (!best || c.staged > best.staged || (c.staged === best.staged && c.asleep > best.asleep)) best = c;
    }
  }
  if (!best || best.asleep < 120) return null;
  const sl = best.rows.filter(r => ASLEEP.has(r[2]));
  best.start = Math.min(...sl.map(r => r[0])); best.end = Math.max(...sl.map(r => r[1]));
  best.spanStart = Math.min(...best.rows.map(r => r[0])); best.spanEnd = Math.max(...best.rows.map(r => r[1]));
  best.span = best.spanEnd - best.spanStart;
  best.awakeInBed = Math.max(0, best.span - best.asleep);
  best.hasStages = best.staged > 0;
  best.segments = best.rows.filter(r => r[2] !== "inbed").sort((a, b) => a[0] - b[0]);
  return best;
}
// Steps (fixed 2026-12-02). Two things inflated the count:
//  1. Each sync sends a running total for the day so far (00:03→08:03, 00:03→09:28, ...). Those rows overlap,
//     so summing them counted the morning many times. Overlapping rows: the newest one (stored last) wins.
//  2. The Shortcut's "Group by Day" adds the iPhone's own steps to the watch's. When a source named
//     Huawei exists for the day, use only that, so the count matches the watch.
function stepsOf(rows) {
  if (!rows.length) return null; const bySrc = {};
  for (const r of rows) (bySrc[r[3]] ??= []).push(r);
  const total = rs => {
    // whole-day totals (an export may be from early in the day, so it can be stale) vs individual samples
    const daily = rs.filter(r => r[1] - r[0] >= 1200), parts = rs.filter(r => r[1] - r[0] < 1200);
    const kept = []; for (let i = parts.length - 1; i >= 0; i--) { const r = parts[i]; if (!kept.some(k => r[0] < k[1] && k[0] < r[1])) kept.push(r); }
    return Math.max(daily.length ? Math.max(...daily.map(r => r[2])) : 0, kept.reduce((s, r) => s + r[2], 0));
  };
  const hw = Object.keys(bySrc).find(s => /huawei/i.test(s));
  if (hw) return Math.round(total(bySrc[hw]));
  let best = 0; for (const rs of Object.values(bySrc)) best = Math.max(best, total(rs));
  return Math.round(best);
}
// Huawei re-sends values it updates during the day (resting heart rate) with the same start and a later end.
// Keep only the newest one per start and source instead of averaging old and new.
function latestPerStart(rows) { const m = new Map(); for (const r of rows) { const k = r[0] + "|" + r[3], o = m.get(k); if (!o || r[1] >= o[1]) m.set(k, r); } return [...m.values()]; }
// Huawei writes a heart-rate reading roughly every 10 min, so gaps up to 15 min are filled (Pulsr: 10).
const MAX_GAP = 15;
function fillGaps(pts) {
  if (pts.length < 2) return pts.slice(); const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [m, b] = pts[i], [m2, b2] = pts[i + 1]; out.push(pts[i]); const gap = m2 - m;
    if (gap > 1 && gap <= MAX_GAP) for (let k = 1; k < gap; k++) out.push([m + k, b + (b2 - b) * k / gap]);
  }
  out.push(pts[pts.length - 1]); return out;
}
const zoneIdx = (bpm, max) => { const p = bpm / max; return p < .5 ? 0 : p < .6 ? 1 : p < .7 ? 2 : p < .8 ? 3 : p < .9 ? 4 : 5; };
function strainOf(hr, rest, maxHR, male, weight, age) {
  if (hr.length < 6) return { strain: null, hrN: hr.length, worn: 0, zones: null };
  const mins = fillGaps(hr); const [a, b] = male ? [0.64, 1.92] : [0.86, 1.67];
  let trimp = 0, kcal = 0; const zones = [0, 0, 0, 0, 0, 0];
  for (const [, bpm] of mins) {
    zones[zoneIdx(bpm, maxHR)]++;
    const hrr = clamp((bpm - rest) / (maxHR - rest), 0, 1); if (hrr < 0.25) continue;
    trimp += hrr * a * Math.exp(b * hrr);
    if (weight) kcal += Math.max(0, male ? (-55.0969 + 0.6309 * bpm + 0.1988 * weight + 0.2017 * age) / 4.184 : (-20.4022 + 0.4472 * bpm - 0.1263 * weight + 0.074 * age) / 4.184);
  }
  return { strain: 21 * (1 - Math.exp(-trimp / 125)), trimp, zones, hrN: hr.length, worn: mins.length / 60, kcal: weight ? kcal : null };
}
function stressOf(hr, rest, maxHR, sleep, workouts) {
  if (!hr.length) return null; const span = 0.35 * (maxHR - rest); const buckets = new Map();
  const inSleep = m => sleep && m >= sleep.start && m <= sleep.end;
  for (const [m, bpm] of hr) {
    let lvl;
    if (inSleep(m)) lvl = clamp(0.6 * (bpm - rest) / span, 0, 1);
    else if (workouts.some(w => m >= w[0] && m <= w[1])) continue;
    else if (bpm >= rest + 0.5 * (maxHR - rest)) continue; // that hard = exercise (workouts aren't synced), which is strain, not stress
    else lvl = 3 * clamp((bpm - rest - 5) / span, 0, 1);
    const k = Math.floor(m / 15) * 15; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(lvl);
  }
  const pts = [...buckets].map(([k, v]) => [k, mean(v)]).sort((a, b) => a[0] - b[0]);
  const awake = pts.filter(([k]) => !inSleep(k));
  return { pts, avg: awake.length ? mean(awake.map(p => p[1])) : null, highMin: awake.filter(p => p[1] >= 2).length * 15 };
}
function consistency(s, prior) {
  if (!prior.length) return null;
  const bed = m => { let x = ((m % DAY) + DAY) % DAY; if (x < 720) x += DAY; return x; };
  const wake = m => ((m % DAY) + DAY) % DAY;
  const bd = mean(prior.map(p => Math.abs(bed(p.start) - bed(s.start))));
  const wd = mean(prior.map(p => Math.abs(wake(p.end) - wake(s.end))));
  return clamp(1 - (bd + wd) / 2 / 120, 0, 1);
}
const zone = r => r == null ? null : r >= 67 ? "green" : r >= 34 ? "yellow" : "red";
const zoneColor = r => ({ green: "var(--good)", yellow: "var(--warning)", red: "var(--critical)" }[zone(r)] || "var(--text-muted)");
const strainTarget = r => r == null ? [10, 14] : r >= 67 ? [14, 18] : r >= 34 ? [10, 14] : [4, 10];

function compute() {
  const st = store.settings; const age = st.age || 25; const male = st.sex !== "f";
  const maxHR = st.maxHR || Math.round(208 - 0.7 * age); const goal = st.sleepGoal || 7.75;
  const raw = new Map();
  const get = d => { if (!raw.has(d)) raw.set(d, { d, hr: [], rhr: [], hrv: [], resp: [], spo2: [], sleep: [], steps: [], workouts: [] }); return raw.get(d); };
  for (const [k, v] of Object.entries(store.samples.H)) { const m = +k; get(Math.floor(m / DAY)).hr.push([m, v]); }
  const put = (code, f) => { for (const r of Object.values(store.samples[code])) get(Math.floor(r[0] / DAY))[f].push(r); };
  put("R", "rhr"); put("V", "hrv"); put("B", "resp"); put("O", "spo2"); put("P", "steps"); put("W", "workouts");
  for (const r of Object.values(store.samples.S)) get(Math.floor((r[0] + 540) / DAY)).sleep.push(r); // night belongs to the wake-up day (15:00→15:00)
  const list = [...raw.values()].sort((a, b) => a.d - b.d);
  const days = [], byDay = new Map();
  for (const r of list) {
    r.hr.sort((a, b) => a[0] - b[0]);
    const D = { d: r.d, raw: r };
    D.sleep = night(r.sleep);
    r.rhr = latestPerStart(r.rhr);
    D.rhr = mean(r.rhr.map(x => x[2])); D.rhrEst = false;
    if (!ok(D.rhr) && D.sleep) { // no resting HR from the watch: estimate it from heart rate during sleep
      const sh = r.hr.filter(([m]) => m >= D.sleep.start && m <= D.sleep.end).map(x => x[1]).sort((a, b) => a - b);
      if (sh.length >= 12) { D.rhr = sh[Math.floor(sh.length * 0.1)]; D.rhrEst = true; }
    }
    D.hrv = mean(r.hrv.map(x => x[2])); D.resp = mean(r.resp.map(x => x[2])); D.spo2 = mean(r.spo2.map(x => x[2]));
    D.steps = stepsOf(r.steps);
    const hist = days.filter(x => x.d >= r.d - 30 && x.d < r.d);
    D.hrvBase = baseline(hist.map(x => x.hrv).filter(ok).map(Math.log), { mean: Math.log(45), sd: 0.30 });
    D.rhrBase = baseline(hist.map(x => x.rhr).filter(ok), { mean: 60, sd: 5 });
    D.respBase = baseline(hist.map(x => x.resp).filter(ok), { mean: 15, sd: 1 });
    D.hrvNights = hist.filter(x => ok(x.hrv)).length; D.rhrNights = hist.filter(x => ok(x.rhr)).length;
    const rest = ok(D.rhr) ? D.rhr : D.rhrBase.mean; D.restUsed = rest;
    Object.assign(D, strainOf(r.hr, rest, maxHR, male, st.weight, age));
    let need = goal; const prev = byDay.get(r.d - 1);
    if (prev && prev.strain > 10) need += (prev.strain - 10) * 0.06;
    let debt = 0; for (let i = 1; i <= 3; i++) { const p = byDay.get(r.d - i); if (p && p.sleep) debt += Math.max(0, goal - p.sleep.asleep / 60); }
    need += Math.min(debt * 0.25, 1.5); D.need = need;
    if (D.sleep) {
      const s = D.sleep; D.hvn = Math.min(1, s.asleep / 60 / need); D.eff = s.span > 0 ? s.asleep / s.span : null;
      D.cons = consistency(s, hist.filter(x => x.sleep).slice(-4).map(x => x.sleep));
      D.sleepPerf = 100 * (0.6 * D.hvn + 0.2 * (D.cons ?? 0.7) + 0.2 * (D.eff ?? 0.85));
    }
    // recovery: Pulsr weights when HRV exists; otherwise resting HR 0.6 + sleep 0.4
    const inputs = []; let comp = 0, w = 0;
    if (ok(D.hrv)) { comp += 0.55 * clamp(zOf(D.hrvBase, Math.log(D.hrv)), -3, 3); w += 0.55; inputs.push("HRV"); }
    const hasHRV = w > 0, wR = hasHRV ? 0.25 : 0.6, wS = hasHRV ? 0.15 : 0.4;
    if (ok(D.rhr)) { comp += wR * -clamp(zOf(D.rhrBase, D.rhr), -3, 3); w += wR; inputs.push(D.rhrEst ? "resting HR (estimated)" : "resting HR"); }
    if (ok(D.resp)) { comp += 0.05 * -clamp(Math.abs(zOf(D.respBase, D.resp)), 0, 3); w += 0.05; inputs.push("breathing rate"); }
    if (ok(D.sleepPerf)) { comp += wS * clamp((D.sleepPerf / 100 - 0.85) / 0.12, -3, 2); w += wS; inputs.push("sleep"); }
    D.recInputs = inputs;
    D.recovery = w ? clamp(100 / (1 + Math.exp(-(1.25 * comp / w + 0.35))), 1, 99) : null;
    D.confidence = hasHRV ? "full" : (ok(D.rhr) && ok(D.sleepPerf)) ? "medium" : "low";
    D.calibrating = (hasHRV ? D.hrvNights : D.rhrNights) < 7;
    D.stress = stressOf(r.hr, rest, maxHR, D.sleep, r.workouts);
    days.push(D); byDay.set(r.d, D);
  }
  return { days, byDay, maxHR, goal, age, male };
}
function bedtimeFor(C, d, need) {
  const wakes = C.days.filter(x => x.d <= d && x.d > d - 7 && x.sleep).map(x => ((x.sleep.end % DAY) + DAY) % DAY);
  if (!wakes.length) return null; return mean(wakes) - need * 60 / 0.92;
}

// ───────────────────────── summary for AI coach
function summaryText(C, D, question) {
  const st = store.settings;
  const rows = C.days.filter(x => x.d <= D.d && x.d > D.d - 14);
  const L = [];
  const body = st.weight ? ` Weight ${st.weight} kg${st.height ? `, height ${st.height} cm (BMI ${(st.weight / (st.height / 100) ** 2).toFixed(1)})` : ""}.` : "";
  L.push(`Health data from a Huawei Watch Fit 4 for a ${st.age || "?"}-year-old ${st.sex === "f" ? "female" : "male"}.${body} Selected day: ${iso(D.d)}.`);
  L.push(`Scores: Recovery 0-100% (green >=67, yellow 34-66, red <34; computed from resting heart rate vs their 30-day normal plus sleep, because this watch gives no HRV). Strain 0-21 (cardio load from heart rate; 10-14 moderate, 14-18 high). Sleep performance % (hours vs need, consistency, efficiency). Stress 0-3 (heart rate above resting while not exercising).`);
  L.push("date | recovery% | restingHR (normal) | slept / needed | sleep perf% | deep / REM min | bed-wake | strain | exercise kcal | steps | stress avg");
  for (const x of rows) {
    const s = x.sleep;
    L.push([iso(x.d), x.recovery != null ? Math.round(x.recovery) : "-",
      ok(x.rhr) ? `${Math.round(x.rhr)} (${Math.round(x.rhrBase.mean)})` : "-",
      s ? `${dur(s.asleep)} / ${dur(x.need * 60)}` : "-", ok(x.sleepPerf) ? Math.round(x.sleepPerf) : "-",
      s && s.hasStages ? `${Math.round(s.stages.deep)} / ${Math.round(s.stages.rem)}` : "-",
      s ? `${hm(s.start)}-${hm(s.end)}` : "-", x.strain != null ? x.strain.toFixed(1) : "-", ok(x.kcal) ? Math.round(x.kcal) : "-",
      x.steps ?? "-", x.stress && x.stress.avg != null ? x.stress.avg.toFixed(1) : "-"].join(" | "));
  }
  L.push("Coach notes for the selected day: " + tipsFor(D, C).map(t => t.text).join(" "));
  if (typeof extraContext === "function") { const x = extraContext(D.d - 13, D.d); if (x) L.push(x); }
  if (question) L.push(`\nQuestion: ${question}\nAnswer as a friendly, practical coach in plain English, in under 150 words. Use the numbers above. Not medical advice.`);
  return L.join("\n");
}
