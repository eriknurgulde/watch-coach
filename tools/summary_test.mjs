// Checks that the server summary (35-day window, sleep-only old heart rate) gives the SAME scores as the app
// computing over all data. Uses the live data read-only. Run: node tools/summary_test.mjs
import { readFileSync } from "node:fs";
import { normalizeLine } from "../functions/_lib/watch.js";
import { computeFrom, DAY } from "../functions/_lib/engine-core.js";
import { loadSamples, buildSummary, publicSummary, localWall } from "../functions/_lib/summary.js";

const key = readFileSync(new URL("../data/sync-key.txt", import.meta.url), "utf8").trim();
const BASE = "https://YOUR-PROJECT.pages.dev";
let after = "", rows = [];
for (let i = 0; i < 40; i++) {
  const r = await fetch(`${BASE}/api/data?since=0${after ? "&after=" + after : ""}`, { headers: { Authorization: "Bearer " + key, "User-Agent": "wc-test" } });
  const t = await r.text(); for (const l of t.split("\n")) { if (!l || l.startsWith("#")) continue; const x = normalizeLine(l); if (x) rows.push(x); }
  if (!r.headers.get("x-more")) break; after = r.headers.get("x-after");
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const settings = { age: 24, sex: "m", weight: 72, height: 180, sleepGoal: 7.75, maxHR: null, tz };
// fake D1: rows are already in (updated_at, rowid) order, as the API returns them
const q = (sql, a = []) => ({ all: async () => ({ results: /FROM samples/.test(sql) ? rows.filter(r => r.s >= a[0]) : [] }), first: async () => null });
const env = { DB: { prepare(sql) { return { ...q(sql), bind: (...a) => q(sql, a) }; } } };
// full compute (what the app does)
const full = { H: {}, R: {}, V: {}, B: {}, O: {}, S: {}, P: {}, W: {} };
for (const r of rows) { if (r.code === "H") full.H[String(r.s)] = +r.v; else if (r.code === "S") full.S[`${r.s}|${r.e}|${r.v}|${r.src}`] = [r.s, r.e, r.v, r.src]; else if (r.code === "W") full.W[`${r.s}|${r.src}`] = [r.s, r.e, r.v, r.src]; else full[r.code][`${r.s}|${r.e}|${r.src}`] = [r.s, r.e, +r.v, r.src]; }
const A = computeFrom(full, settings);
const today = Math.floor(localWall(tz) / DAY);
const B = computeFrom(await loadSamples(env, today), settings);
let fails = 0;
for (const d of [today, today - 1]) {
  const x = A.byDay.get(d), y = B.byDay.get(d); if (!x) { console.log("no data for", d); continue; }
  for (const k of ["recovery", "strain", "sleepPerf", "need", "rhr", "steps"]) {
    const same = (x[k] == null && y[k] == null) || Math.abs((x[k] ?? NaN) - (y[k] ?? NaN)) < 1e-9;
    console.log(`${same ? "ok  " : "DIFF"} ${new Date(d * 864e5).toISOString().slice(0, 10)} ${k}: app ${x[k] != null ? (+x[k]).toFixed(3) : x[k]} · server ${y[k] != null ? (+y[k]).toFixed(3) : y[k]}`);
    if (!same) fails++;
  }
}
const S = publicSummary(await buildSummary(env, settings));
console.log("\nsummary:", JSON.stringify({ date: S.date, recovery: S.recovery, call: S.call, strain: S.strain, target: S.target, sleep: S.sleep, bedtime: S.bedtime, steps: S.steps, todos: S.todos.map(t => t.h + (t.done ? " ✓" : "")) }, null, 1));
console.log(fails ? `\n${fails} differences` : "\nserver matches the app"); process.exit(fails ? 1 : 0);
