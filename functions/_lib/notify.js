// Notification rules. Morning recovery fires right after the morning sync (from /api/ingest);
// bedtime, afternoon nudge and the Sunday summary come from the scheduled worker (cron/, every 15 min).
// Each kind is sent at most once per local day (kv "sent:<kind>:<date>").
import { buildSummary, getKV, setKV, localWall, isoDay, pbsBetween } from "./summary.js";
import { DAY, mean, dur } from "./engine-core.js";
import { sendPush } from "./push.js";

export const KINDS = ["morning", "bedtime", "nudge", "weekly"];
export const DEFAULT_PREFS = { morning: true, bedtime: true, nudge: true, weekly: true };

async function subsFor(env, kind) {
  const { results } = await env.DB.prepare("SELECT endpoint, sub, prefs FROM push_subs").all();
  return results.map(r => { try { return { endpoint: r.endpoint, sub: JSON.parse(r.sub), prefs: { ...DEFAULT_PREFS, ...JSON.parse(r.prefs || "{}") } }; } catch { return null; } }).filter(x => x && (!kind || x.prefs[kind]));
}
export async function sendAll(env, kind, msg) {
  const subs = await subsFor(env, kind); let sent = 0;
  for (const s of subs) {
    try {
      const r = await sendPush(env, s.sub, msg);
      if (r.ok) { sent++; await env.DB.prepare("UPDATE push_subs SET last_ok = ?, fails = 0 WHERE endpoint = ?").bind(Date.now(), s.endpoint).run(); }
      else if (r.gone) await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(s.endpoint).run();
      else await env.DB.prepare("UPDATE push_subs SET fails = fails + 1 WHERE endpoint = ?").bind(s.endpoint).run();
    } catch { await env.DB.prepare("UPDATE push_subs SET fails = fails + 1 WHERE endpoint = ?").bind(s.endpoint).run(); }
  }
  return sent;
}
async function once(env, kind, date, fn) {
  const k = `sent:${kind}:${date}`; if (await getKV(env, k)) return { skipped: "already sent" };
  const msg = await fn(); if (!msg) return { skipped: "nothing to say" };
  const sent = await sendAll(env, kind, msg);
  if (sent) await setKV(env, k, { at: Date.now() });
  return { sent };
}

// ---- messages
const mins = m => { m = Math.round(m); return m < 60 ? `${m} min` : dur(m); };
export function morningMsg(S) {
  if (S.recovery == null || !S.sleep) return null;
  const sl = S.sleep, short = sl.need - sl.asleep;
  const bits = [`${S.call}: aim for strain ${S.target[0]}–${S.target[1]}.`, `Slept ${sl.text}${short > 15 ? ` (${mins(short)} short)` : ""}.`];
  if (S.rhr != null && S.rhr - S.rhrNormal >= 5) bits.push(`Resting HR ${S.rhr}, ${S.rhr - S.rhrNormal} above normal: go easier.`);
  else if (S.bedtime) bits.push(`Bed by ${S.bedtime} tonight.`);
  return { title: `Recovery ${S.recovery}% · ${S.zoneWord}`, body: bits.join(" "), tag: "morning", url: "/#today" };
}
export function bedtimeMsg(S) {
  if (!S.bedtime) return null;
  return { title: `Bedtime in 30 min (${S.bedtime})`, body: `Being in bed by ${S.bedtime} gives you about ${dur(S.sleep ? S.sleep.need : 465)} of sleep before your usual wake-up. Dim the lights and put the phone away.`, tag: "bedtime", url: "/#today" };
}
export function nudgeMsg(S) {
  const behind = S.todos.filter(t => t.behind && !t.done); if (!behind.length) return null;
  const T = Object.fromEntries(S.todos.map(t => [t.id, t])), out = [];
  for (const t of behind) {
    if (t.id === "strain") out.push(`Strain ${S.strain ?? 0} of ${S.target[0]}–${S.target[1]}: ${t.detail.replace(/ of cardio or .*$/, " of cardio would do it")}.`);
    else if (t.id === "steps") out.push(`${(S.steps || 0).toLocaleString("en-GB")} of ${S.stepsTarget.toLocaleString("en-GB")} steps.`);
    else if (t.id === "water" || t.id === "protein") { if (!out.some(x => x.startsWith("Log"))) out.push(`Log your water and protein (${[T.water && T.water.behind ? T.water.detail.replace(" logged", " water") : null, T.protein && T.protein.behind ? T.protein.detail.replace(" logged", " protein") : null].filter(Boolean).join(", ")} so far).`); }
  }
  return { title: "Afternoon check-in", body: out.slice(0, 3).join(" "), tag: "nudge", url: "/#today" };
}
export async function weeklyMsg(env, S) {
  const C = S._C, t = S._D.d, wk = C.days.filter(x => x.d > t - 7 && x.d <= t), pw = C.days.filter(x => x.d > t - 14 && x.d <= t - 7);
  const avg = (a, f) => { const v = a.map(f).filter(x => x != null && isFinite(x)); return v.length ? mean(v) : null; };
  const r = avg(wk, x => x.recovery), rp = avg(pw, x => x.recovery), sl = avg(wk, x => x.sleep ? x.sleep.asleep : null);
  if (r == null && sl == null) return null;
  const { pbs } = await pbsBetween(env, t - 6, t);
  const bits = [];
  if (r != null) bits.push(`Recovery ${Math.round(r)}%${rp != null ? ` (${r - rp >= 0 ? "+" : "−"}${Math.abs(Math.round(r - rp))} vs last week)` : ""}.`);
  if (sl != null) bits.push(`Sleep ${dur(sl)} a night.`);
  if (pbs.length) bits.push(`${pbs.length} new PB${pbs.length > 1 ? "s" : ""}: ${[...new Set(pbs.map(p => p.name))].slice(0, 3).join(", ")}.`);
  return { title: "Your week", body: bits.join(" ") + " Tap for your trends.", tag: "weekly", url: "/#trends" };
}

// called (in the background) after every /api/ingest: send the morning note once last night's sleep is in
export async function afterIngest(env) {
  const settings = await getKV(env, "settings"); if (!settings) return { skipped: "no settings" };
  const now = localWall(settings.tz), mod = ((now % DAY) + DAY) % DAY, date = isoDay(Math.floor(now / DAY));
  if (mod < 4 * 60 || mod > 13 * 60) return { skipped: "not morning" };
  if (!(await subsFor(env, "morning")).length) return { skipped: "no subscribers" };
  return once(env, "morning", date, async () => { const S = await buildSummary(env, settings); return S.stale ? null : morningMsg(S); });
}

// scheduled worker entry (every 15 min)
export async function runScheduled(env) {
  const settings = await getKV(env, "settings"); if (!settings) return { skipped: "no settings" };
  if (!(await subsFor(env)).length) return { skipped: "no subscribers" };
  const now = localWall(settings.tz), mod = ((now % DAY) + DAY) % DAY, date = isoDay(Math.floor(now / DAY)), dow = new Date(now * 60000).getUTCDay();
  const out = {}; let S = null; const sum = async () => S || (S = await buildSummary(env, settings));
  // morning fallback at 09:00–09:30 if the sync-time note didn't go out
  if (mod >= 9 * 60 && mod < 9 * 60 + 30) out.morning = await once(env, "morning", date, async () => { const s = await sum(); return s.stale ? null : morningMsg(s); });
  if (mod >= 16 * 60 && mod < 16 * 60 + 15) out.nudge = await once(env, "nudge", date, async () => nudgeMsg(await sum()));
  if (dow === 0 && mod >= 19 * 60 && mod < 19 * 60 + 15) out.weekly = await once(env, "weekly", date, async () => weeklyMsg(env, await sum()));
  // bedtime: 35 to 10 minutes before the recommended bedtime
  const s0 = await sum();
  if (s0.bedtimeMin != null) { let dlt = s0.bedtimeMin - mod; if (dlt < -720) dlt += DAY; if (dlt <= 35 && dlt > 10) out.bedtime = await once(env, "bedtime", date, async () => bedtimeMsg(s0)); }
  return out;
}
