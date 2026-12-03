// Server-side "today" summary for the widget and notifications. Uses the generated copy of the app's engine,
// so numbers match the app. Loads only what today's scores depend on (to stay inside the Workers CPU limit):
//   - all samples of the last 35 days (baselines use 30 days, sleep need uses 3 nights, consistency 4 nights)
//   - heart rate: all of today and yesterday (strain), older days only inside each night's sleep span
//     (resting HR is estimated from sleeping heart rate when the watch sends none)
import { computeFrom, DAY, mean, ok, clamp, hm, dur, zone, strainTarget, bedtimeFor } from "./engine-core.js";

export const WINDOW_DAYS = 35;

export async function getKV(env, k) { const r = await env.DB.prepare("SELECT v FROM kv WHERE k = ?").bind(k).first(); if (!r) return null; try { return JSON.parse(r.v); } catch { return null; } }
export async function setKV(env, k, v) { await env.DB.prepare("INSERT INTO kv(k,v,updated_at) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, updated_at=excluded.updated_at").bind(k, JSON.stringify(v), Date.now()).run(); }

// the user's local wall clock (minutes since epoch, local time treated as UTC, same scale as the samples)
export function localWall(tz, at = new Date()) {
  let p;
  try { p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map(x => [x.type, x.value])); }
  catch { return Math.floor(at.getTime() / 60000); }
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) / 60000;
}
export const isoDay = d => new Date(d * 86400000).toISOString().slice(0, 10);
const fmtN = n => Math.round(n).toLocaleString("en-GB");

// samples -> the same in-memory shape the app's ingest() builds (newest rows last, so newest wins)
export async function loadSamples(env, today, days = WINDOW_DAYS) {
  const from = (today - days) * DAY, recent = (today - 1) * DAY;
  const { results } = await env.DB.prepare("SELECT code, s, e, v, src FROM samples WHERE s >= ? ORDER BY updated_at, rowid").bind(from).all();
  const S = { H: {}, R: {}, V: {}, B: {}, O: {}, S: {}, P: {}, W: {} };
  const span = new Map(); // wake-day -> [start, end] of that night's sleep rows
  for (const r of results) if (r.code === "S") { const d = Math.floor((r.s + 540) / DAY), x = span.get(d); if (!x) span.set(d, [r.s, r.e]); else { x[0] = Math.min(x[0], r.s); x[1] = Math.max(x[1], r.e); } }
  for (const r of results) {
    const src = r.src || "";
    if (r.code === "H") {
      if (r.s < recent) { const x = span.get(Math.floor((r.s + 540) / DAY)); if (!x || r.s < x[0] || r.s > x[1]) continue; }
      S.H[String(r.s)] = Math.round(+r.v);
    } else if (r.code === "S") S.S[`${r.s}|${r.e}|${r.v}|${src}`] = [r.s, r.e, r.v, src];
    else if (r.code === "W") S.W[`${r.s}|${src}`] = [r.s, r.e, r.v, src];
    else if (S[r.code]) S[r.code][`${r.s}|${r.e}|${src}`] = [r.s, r.e, +r.v, src];
  }
  return S;
}

export const DEFAULT_SETTINGS = { age: null, sex: "m", weight: null, height: null, sleepGoal: 7.75, maxHR: null, tz: "UTC" };

// same rule as the app (web/detail.js stepsTarget)
function stepsTarget(C, D) { const p = C.days.filter(x => x.d < D.d && x.d >= D.d - 14 && x.steps != null).map(x => x.steps); return clamp(Math.round((p.length ? mean(p) * 1.1 : 8000) / 500) * 500, 7000, 12000); }
// minutes at a heart-rate reserve that move strain from cur to tgt (same formula as the engine / app)
function minsToStrain(C, cur, tgt, hrr) { const T = v => -125 * Math.log(1 - Math.min(v, 20.9) / 21), per = hrr * (C.male ? .64 : .86) * Math.exp((C.male ? 1.92 : 1.67) * hrr); return Math.max(0, Math.ceil((T(tgt) - T(cur)) / per / 5) * 5); }
const minsTxt = n => n >= 90 ? dur(n).replace(/ 00m$/, "") : n + " min";

export async function buildSummary(env, settings) {
  settings = { ...DEFAULT_SETTINGS, ...(settings || await getKV(env, "settings") || {}) };
  const now = localWall(settings.tz), today = Math.floor(now / DAY);
  const samples = await loadSamples(env, today);
  const C = computeFrom(samples, settings);
  let D = C.byDay.get(today), stale = false;
  if (!D) { D = C.days[C.days.length - 1]; stale = true; }
  const last = await env.DB.prepare("SELECT at FROM ingests ORDER BY at DESC LIMIT 1").first();
  if (!D) return { ok: true, empty: true, lastSync: last ? last.at : null };
  const rec = D.recovery, z = zone(rec), [lo, hi] = strainTarget(rec), cur = D.strain || 0;
  const call = z === "green" ? "Good to push" : z === "yellow" ? "A steady day" : z === "red" ? "Go easy" : "No call yet";
  const bt = bedtimeFor(C, D.d, D.need);
  const jr = await env.DB.prepare("SELECT data FROM journal WHERE id = ? AND deleted = 0").bind(isoDay(D.d)).first();
  let intake = null; try { const j = jr ? JSON.parse(jr.data) : null; if (j) intake = { water_ml: +j.water_ml || 0, protein_g: +j.protein_g || 0 }; } catch { }
  const st = stepsTarget(C, D);
  const todos = [];
  todos.push({ id: "strain", h: cur >= lo ? `Strain ${lo}–${hi}` : `Reach strain ${lo}–${hi}`, done: cur >= lo, behind: cur < lo, detail: cur >= lo ? `${cur.toFixed(1)} done` : (z === "red" ? `about ${minsTxt(minsToStrain(C, cur, lo, .4))} of walking` : `${minsTxt(minsToStrain(C, cur, lo, .65))} of cardio or ${minsTxt(minsToStrain(C, cur, lo, .4))} of brisk walking`) });
  const steps = D.steps || 0; todos.push({ id: "steps", h: `Walk ${fmtN(st)} steps`, done: steps >= st, behind: steps < st * .6, detail: `${fmtN(steps)} so far` });
  const minOfDay = ((now % DAY) + DAY) % DAY;
  if (D.sleep && D.need * 60 - D.sleep.asleep > 45 && minOfDay < 15 * 60 && !stale) todos.push({ id: "nap", h: "20-min nap before 15:00", done: false, behind: false, detail: `${dur(D.need * 60 - D.sleep.asleep)} short on sleep` });
  let goals = null;
  if (settings.weight) {
    const wT = settings.weight * 0.035 + (cur >= 10 ? .5 : 0), pT = Math.round(settings.weight * 2), wv = (intake ? intake.water_ml : 0) / 1000, pv = intake ? intake.protein_g : 0;
    todos.push({ id: "water", h: `Drink ${wT.toFixed(1)} L of water`, done: wv >= wT, behind: wv < wT * .5, detail: `${wv.toFixed(1)} L logged` });
    todos.push({ id: "protein", h: `Eat ${pT} g of protein`, done: pv >= pT, behind: pv < pT * .5, detail: `${Math.round(pv)} g logged` });
    goals = { water: [+wv.toFixed(1), +wT.toFixed(1)], protein: [Math.round(pv), pT] };
  }
  if (bt != null) todos.push({ id: "bed", h: `In bed by ${hm(bt)}`, done: false, behind: false, detail: `for about ${dur(D.need * 60)} of sleep` });
  return {
    ok: true, date: isoDay(D.d), stale, now: hm(now), tz: settings.tz, lastSync: last ? last.at : null,
    recovery: rec != null ? Math.round(rec) : null, zone: z, zoneWord: z === "green" ? "High" : z === "yellow" ? "Moderate" : z === "red" ? "Low" : null,
    call, target: [lo, hi], strain: D.strain != null ? +D.strain.toFixed(1) : null,
    sleep: D.sleep ? { asleep: Math.round(D.sleep.asleep), need: Math.round(D.need * 60), perf: ok(D.sleepPerf) ? Math.round(D.sleepPerf) : null, start: hm(D.sleep.start), end: hm(D.sleep.end), text: dur(D.sleep.asleep) } : null,
    rhr: ok(D.rhr) ? Math.round(D.rhr) : null, rhrNormal: Math.round(D.rhrBase.mean), steps: D.steps, stepsTarget: st,
    bedtime: bt != null ? hm(bt) : null, bedtimeMin: bt != null ? ((Math.round(bt) % DAY) + DAY) % DAY : null,
    stress: D.stress && D.stress.avg != null ? +D.stress.avg.toFixed(1) : null, calibrating: !!D.calibrating,
    goals, todos, _C: C, _D: D,
  };
}
// strip internal fields before sending over the network
export const publicSummary = s => { const { _C, _D, ...rest } = s; return rest; };

// ---- personal bests (same e1RM rule as web/program.js: Epley, 1–12 reps, rounded to 0.1 kg)
const r1 = v => Math.round(v * 10) / 10;
const e1rm = (w, reps) => { w = +w; reps = +reps; if (!(w > 0) || !(reps >= 1 && reps <= 12)) return null; return reps === 1 ? w : w * (1 + reps / 30); };
function bestSet(sets) { let best = null, bv = -1; for (const s of sets || []) { if (!(s && s.done !== false && s.reps > 0)) continue; const e = e1rm(s.w, s.reps); const v = e != null ? e : s.reps * 0.001; if (v > bv) { bv = v; best = { w: s.w == null ? null : +s.w, reps: s.reps, e1rm: e != null ? r1(e) : null }; } } return best; }
const dayNum = s => s.day ? Math.floor(Date.parse(s.day + "T00:00:00Z") / 86400000) : Math.floor((s.startWall || 0) / DAY);
export async function pbsBetween(env, a, b) {
  const { results } = await env.DB.prepare("SELECT data FROM sessions WHERE deleted = 0").all();
  const ss = []; for (const r of results) { try { const s = JSON.parse(r.data); if (s && s.status === "done" && s.kind !== "activity" && Array.isArray(s.exercises)) ss.push(s); } catch { } }
  const byEx = new Map();
  for (const s of ss) for (const ex of s.exercises) { const bst = bestSet(ex.sets); if (!bst) continue; if (!byEx.has(ex.exId)) byEx.set(ex.exId, []); byEx.get(ex.exId).push({ d: dayNum(s), name: ex.name, best: bst }); }
  const out = [];
  for (const pts of byEx.values()) {
    pts.sort((p, q) => p.d - q.d); const useE = pts.some(p => p.best.e1rm != null);
    let run = -1; pts.filter(p => useE ? p.best.e1rm != null : true).forEach((p, i) => { const v = useE ? p.best.e1rm : p.best.reps; if (i > 0 && v > run + 0.049 && p.d >= a && p.d <= b) out.push({ name: p.name, d: p.d, set: p.best.w ? `${p.best.w} kg × ${p.best.reps}` : `${p.best.reps} reps` }); run = Math.max(run, v); });
  }
  return { pbs: out, sessions: ss.filter(s => dayNum(s) >= a && dayNum(s) <= b).length };
}
