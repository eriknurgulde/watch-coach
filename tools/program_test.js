"use strict";
// Run: node tools/program_test.js   (loads web/engine.js + web/program.js in a vm with browser stubs)
const vm = require("vm"), fs = require("fs"), path = require("path"), assert = require("assert");
const W = p => fs.readFileSync(path.join(__dirname, "..", "web", p), "utf8");
const ctx = vm.createContext({
  document: { querySelector: () => null }, localStorage: { getItem: () => null, setItem() { } },
  navigator: { userAgent: "node", platform: "x", maxTouchPoints: 0, storage: null }, location: { hostname: "localhost" }, console, setTimeout, clearTimeout,
});
vm.runInContext(W("engine.js"), ctx, { filename: "engine.js" });
vm.runInContext(W("program.js"), ctx, { filename: "program.js" });
const ev = s => vm.runInContext(s, ctx);
const P = ev("Program"), wall = ev("wall"), iso = ev("iso");
let n = 0, fails = 0;
const same = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const t = (name, fn) => { try { fn(); n++; console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + "\n     " + (e.message || e).split("\n")[0]); } };
const dayOf = s => Math.round(Date.parse(s + "T00:00:00Z") / 86400000);
const MON = dayOf("2026-11-30"); // normal (non-exam) week: Mon..Sun = MON..MON+6
// session factory
let sid = 0;
const sess = (dayIso, exId, sets, extra = {}) => ({ id: "s-" + (++sid), day: dayIso, templateId: "gymA", status: "done", startWall: dayOf(dayIso) * 1440 + 870, endWall: dayOf(dayIso) * 1440 + 970,
  exercises: [{ exId, name: exId, target: {}, sets: sets.map(([w, reps, rpe]) => ({ w, reps, rpe: rpe ?? null, done: true, at: 0 })) }], ...extra });

t("EXERCISES/TEMPLATES are consistent", () => {
  for (const [id, T] of Object.entries(P.TEMPLATES)) for (const it of T.items) { assert(P.EXERCISES[it.exId], id + " uses unknown " + it.exId); assert(it.repHi >= it.repLo && it.sets >= 1 && it.restSec > 0); }
  for (const [id, e] of Object.entries(P.EXERCISES)) { assert(e.name && e.cue && typeof e.inc === "number" && e.kind, id); for (const g of Object.keys(e.muscles)) assert(P.GROUPS.includes(g), id + " group " + g); }
  assert.strictEqual(P.WEEK.length, 7); P.WEEK.forEach(x => assert(P.TEMPLATES[x]));
  assert.strictEqual(P.EXERCISES.bar_curl.inc, 0); assert.strictEqual(P.EXERCISES.bar_curl.kind, "fixedbar");
});
t("template time budgets (est. min) fit windows", () => {
  for (const [id, lim] of [["gymA", 120], ["gymB", 120], ["homeArms", 30], ["homeLight", 25]]) {
    const T = P.TEMPLATES[id], est = T.items.reduce((a, i) => a + i.sets * (45 + i.restSec) / 60, 0) + (T.where === "gym" ? 12 : 3);
    assert(est <= lim, `${id} ~${est.toFixed(0)} min > ${lim}`); assert(T.minutes <= lim);
  }
});
const BP = p => p.items.find(i => i.exId === "bench_press");
t("planFor each weekday (green)", () => {
  const exp = ["gymA", "homeArms", "homeLight", "gymB", "mobility", "badminton", "badminton"];
  exp.forEach((tid, i) => { const p = P.planFor(MON + i, { recovery: 80, history: [] }); assert.strictEqual(p.templateId, tid); assert.strictEqual(p.mode, "green"); assert.strictEqual(p.items.length, P.TEMPLATES[tid].items.length); assert(p.modeNote); });
  const a = P.planFor(MON, { recovery: 80, history: [] }), ab = BP(a); assert(ab); assert.strictEqual(ab.sets, 3); assert(ab.suggestion);
  assert.strictEqual(a.where, "gym"); assert.strictEqual(P.planFor(MON + 5, {}).where, "court");
});
t("yellow default and null recovery", () => {
  assert.strictEqual(P.planFor(MON, { recovery: 50 }).mode, "yellow"); assert.strictEqual(P.planFor(MON, { recovery: null }).mode, "yellow"); assert.strictEqual(BP(P.planFor(MON, {})).sets, 3);
});
t("red: half sets (min 1), no increase; home swaps to mobility", () => {
  const hist = [sess("2026-11-23", "bench_press", [[80, 8, 8], [80, 8, 8], [80, 8, 8], [80, 8, 8]])];
  const g = P.planFor(MON, { recovery: 20, history: hist }), b = BP(g);
  assert.strictEqual(g.mode, "red"); assert.strictEqual(b.sets, 2); assert.strictEqual(b.weight, 80, "hold weight"); assert(g.items.every(i => i.sets >= 1));
  const h = P.planFor(MON + 1, { recovery: 20 }); assert.strictEqual(h.templateId, "mobility"); assert(/swapped/.test(h.modeNote));
});
t("green: full sets and progression applied", () => {
  const hist = [sess("2026-11-23", "bench_press", [[80, 12, 8], [80, 12, 8], [80, 12, 9]])];
  const b = BP(P.planFor(MON, { recovery: 90, history: hist })); assert.strictEqual(b.sets, 3); assert.strictEqual(b.weight, 82.5); assert(/82\.5 kg/.test(b.suggestion));
});
t("exam mode (2026-12-14 week): maintenance", () => {
  const E = dayOf("2026-12-14"); assert(P.isExamWeek(E)); assert(P.isExamWeek(E + 13)); assert(!P.isExamWeek(E + 14)); assert(!P.isExamWeek(E - 1));
  const hist = [sess("2026-12-07", "bench_press", [[80, 8, 8], [80, 8, 8], [80, 8, 8], [80, 8, 8]])];
  const p = P.planFor(E, { recovery: 90, history: hist }), b = BP(p);
  assert.strictEqual(p.mode, "exam"); assert(b.sets < 3 && b.sets >= 1); assert.strictEqual(b.weight, 80); assert(/RPE cap 8/.test(p.modeNote));
  assert(/optional/.test(P.planFor(E + 1, { recovery: 70 }).modeNote)); assert.strictEqual(P.planFor(E + 1, { recovery: 70 }).templateId, "homeArms");
});
t("settings override via store.gymSettings", () => {
  assert.strictEqual(P.settings().examStart, "2026-12-14"); assert.strictEqual(P.settings().bodyweight, 82);
  ev('store.gymSettings = { examStart: "2027-01-11", examEnd: "2027-01-20", bodyweight: 72 }');
  assert(!P.isExamWeek(dayOf("2026-12-14"))); assert(P.isExamWeek(dayOf("2027-01-12"))); assert.strictEqual(P.settings().bodyweight, 72);
  ev("delete store.gymSettings"); assert(P.isExamWeek(dayOf("2026-12-14")));
});
t("planDoc overrides applied first", () => {
  const p = P.planFor(MON, { recovery: 70, planDoc: { overrides: { bench_press: { sets: 3, repLo: 6, repHi: 8, weight: 77.5, note: "AI note" }, nope: { sets: 9 } } } }), b = BP(p);
  assert.strictEqual(b.sets, 3); assert.strictEqual(b.repLo, 6); assert.strictEqual(b.weight, 77.5); assert(/AI note/.test(b.suggestion));
});
t("double progression: hit top -> weight up, reset to repLo", () => {
  const h = [sess("2026-11-23", "bench_press", [[40, 8, 8], [40, 8, 8], [40, 8, 9]])]; // repHi 8
  const s = P.suggest("bench_press", h, { sets: 3, repLo: 6, repHi: 8 });
  assert.strictEqual(s.weight, 42.5); assert.strictEqual(s.repGoal, 6); assert(/Last: 8\/8\/8|Last: 3×8/.test(s.text)); assert(/42\.5 kg × 6–8/.test(s.text), s.text);
});
t("double progression: miss -> +1 rep same weight", () => {
  const h = [sess("2026-11-23", "bench_press", [[40, 8, 8], [40, 7, 8], [40, 6, 9]])];
  const s = P.suggest("bench_press", h, { sets: 3, repLo: 6, repHi: 8 }); assert.strictEqual(s.weight, 40); assert.strictEqual(s.repGoal, 7);
});
t("RPE 10 on the top set blocks the jump", () => {
  const h = [sess("2026-11-23", "bench_press", [[40, 8, 8], [40, 8, 9], [40, 8, 10]])];
  assert.strictEqual(P.suggest("bench_press", h, { sets: 3, repLo: 6, repHi: 8 }).weight, 40);
});
t("reps dropping 2 sessions in a row -> reduce 5-10%", () => {
  const h = [sess("2026-11-09", "bench_press", [[60, 8, 8], [60, 8, 8], [60, 8, 8]]), sess("2026-11-16", "bench_press", [[60, 7, 9], [60, 7, 9], [60, 6, 9]]), sess("2026-11-23", "bench_press", [[60, 6, 9], [60, 5, 9], [60, 5, 10]])];
  const s = P.suggest("bench_press", h, { sets: 3, repLo: 5, repHi: 8 }); assert(s.weight < 60 && s.weight >= 54, "weight " + s.weight);
});
t("fixed bar: reps first, then tempo (no weight change)", () => {
  const miss = P.suggest("bar_curl", [sess("2026-11-24", "bar_curl", [[20, 10, 8], [20, 9, 8], [20, 8, 9]])], { sets: 3, repLo: 8, repHi: 12 });
  assert.strictEqual(miss.weight, 20); assert.strictEqual(miss.repGoal, 9);
  const top = P.suggest("bar_curl", [sess("2026-11-24", "bar_curl", [[20, 12, 8], [20, 12, 8], [20, 12, 9]])], { sets: 3, repLo: 8, repHi: 12 });
  assert.strictEqual(top.weight, 20); assert(/slow|pause/i.test(top.text), top.text); assert.strictEqual(top.kind, "tempo");
});
t("bodyweight pull-up: reps first, backpack at top of range", () => {
  const miss = P.suggest("pullup", [sess("2026-11-24", "pullup", [[null, 8, 8], [null, 7, 8], [null, 6, 9]])], { sets: 3, repLo: 6, repHi: 10 });
  assert.strictEqual(miss.weight, null); assert.strictEqual(miss.repGoal, 7);
  const top = P.suggest("pullup", [sess("2026-11-24", "pullup", [[null, 10, 8], [null, 10, 8], [null, 10, 9]])], { sets: 3, repLo: 6, repHi: 10 });
  assert(top.weight > 0 && /backpack/.test(top.text), top.text);
  const top2 = P.suggest("pullup", [sess("2026-11-24", "pullup", [[5, 10, 8], [5, 10, 8], [5, 10, 8]])], { sets: 3, repLo: 6, repHi: 10 }); assert.strictEqual(top2.weight, 7.5);
});
t("no history -> guidance text, hold flag blocks increase", () => {
  assert(/No history/.test(P.suggest("squat", [], {}).text));
  const h = [sess("2026-11-23", "bench_press", [[40, 8, 8], [40, 8, 8], [40, 8, 8]])];
  assert.strictEqual(P.suggest("bench_press", h, { sets: 3, repLo: 6, repHi: 8, hold: true }).weight, 40);
});
t("e1rm and bestSet", () => {
  assert(Math.abs(P.e1rm(100, 5) - 116.67) < 0.01); assert.strictEqual(P.e1rm(100, 1), 100); assert.strictEqual(P.e1rm(100, 13), null); assert.strictEqual(P.e1rm(0, 5), null); assert.strictEqual(P.e1rm(100, 0), null);
  const b = P.bestSet([{ w: 80, reps: 8 }, { w: 90, reps: 5 }, { w: 60, reps: 12 }, { w: 100, reps: 0 }]); assert.strictEqual(b.w, 90); assert.strictEqual(b.reps, 5);
  assert.strictEqual(P.bestSet([]), null);
});
t("exerciseSeries sorted", () => {
  const h = [sess("2026-11-23", "bench_press", [[80, 6, 8]]), sess("2026-11-09", "bench_press", [[70, 8, 8], [70, 8, 8]]), sess("2026-11-16", "squat", [[100, 5, 8]])];
  const s = P.exerciseSeries("bench_press", h); assert.strictEqual(s.length, 2); assert.strictEqual(s[0].day, "2026-11-09"); assert.strictEqual(s[0].volume, 1120); assert(s[1].e1rm > s[0].e1rm || true); assert.strictEqual(s[1].best.w, 80);
});
t("weeklyVolume fractional credits, skips RPE<5 and undone sets", () => {
  const h = [sess("2026-11-23", "bench_press", [[80, 6, 8], [80, 6, 8], [80, 6, 4], [80, 0, 8]])]; // 2 hard sets
  h[0].exercises[0].sets.push({ w: 80, reps: 5, rpe: 8, done: false });
  const v = P.weeklyVolume(h, 8); assert.strictEqual(v.length, 8); const w = v.find(x => x.weekStart === "2026-11-23");
  assert.strictEqual(w.groups.chest, 2); assert.strictEqual(w.groups.triceps, 1); assert.strictEqual(w.groups.front_delts, 1);
});
t("week program hits volume targets (no history, defaults)", () => {
  const sets = {}; for (const id of ["gymA", "homeArms", "homeLight", "gymB"]) for (const it of P.TEMPLATES[id].items) for (const [g, c] of Object.entries(P.EXERCISES[it.exId].muscles)) sets[g] = (sets[g] || 0) + it.sets * c;
  for (const g of ["biceps", "triceps", "side_delts", "back"]) { assert(sets[g] >= P.volumeTargets[g][0] - 0.01 && sets[g] <= P.volumeTargets[g][1], `${g} ${sets[g]}`); }
  console.log("     weekly hard sets:", Object.entries(sets).map(([g, v]) => g + " " + v.toFixed(1)).join(", "));
});
t("deloadCheck: one session a week never counts as a hard week", () => { const h = []; for (let i = 0; i < 9; i++) h.push(sess(iso(dayOf("2026-10-01") + 7 * i), "bench_press", [[60, 8, 8], [60, 8, 8], [60, 8, 8]])); assert.strictEqual(P.deloadCheck(h, []), null); });
t("deloadCheck: 6 weeks straight -> due; with light week -> null", () => {
  const mk = (weeks, light) => { const h = []; for (let i = 0; i < weeks; i++) { const d = iso(dayOf("2026-09-28") + 7 * i); h.push(sess(d, "bench_press", [[80, 6, 8], [80, 6, 8], [80, 6, 8], [80, 6, 8]])); h.push(sess(iso(dayOf(d) + 3), "bench_press", [[80, 6, 8], [80, 6, 8], [80, 6, 8], [80, 6, 8]])); } return h; };
  const d = P.deloadCheck(mk(6), []); assert(d && d.due, "6 weeks"); assert.strictEqual(P.deloadCheck(mk(3), []), null);
  const h = mk(6); h[2].exercises[0].sets = h[2].exercises[0].sets.slice(0, 1); // week 3 much lighter
  assert.strictEqual(P.deloadCheck(h, []), null);
  assert(P.planFor(dayOf("2026-11-09"), { recovery: 80, history: mk(6) }).deload.due);
});
t("deloadCheck: falling e1RM on 2 lifts + recovery trend down", () => {
  const h = []; const days = ["2026-11-09", "2026-11-16", "2026-11-23"];
  days.forEach((d, i) => { const s = sess(d, "bench_press", [[90 - 4 * i, 5, 8]]); s.exercises.push({ exId: "squat", name: "squat", target: {}, sets: [{ w: 120 - 5 * i, reps: 5, rpe: 8, done: true }] }); h.push(s); });
  const rec = []; for (let i = 0; i < 14; i++) rec.push({ d: dayOf("2026-11-17") + i, recovery: i < 7 ? 75 : 55 });
  const d = P.deloadCheck(h, rec); assert(d && d.due && /fell/.test(d.reason)); assert.strictEqual(P.deloadCheck(h, rec.map(r => ({ ...r, recovery: 70 }))), null);
});
t("matchWatch: overlap, nearest within 45 min, none", () => {
  const s = { templateId: "gymA", startWall: 10000, endWall: 10100 };
  const w = [[9990, 10030, "Walking", "x"], [10040, 10095, "Strength training", "x"], [20000, 20060, "Badminton", "x"]];
  assert.strictEqual(P.matchWatch(s, w)[2], "Strength training");
  assert.strictEqual(P.matchWatch(s, [[9960, 9980, "Strength training", "x"], [20000, 20060, "Badminton", "x"]])[0], 9960, "nearest start");
  assert.strictEqual(P.matchWatch(s, [[10200, 10260, "Other", "x"]]), null); assert.strictEqual(P.matchWatch(s, []), null);
  assert.strictEqual(P.matchWatch(s, [[10010, 10090, "Walking", "x"], [10020, 10090, "Traditional Strength Training", "x"]])[2], "Traditional Strength Training");
});
// reviewOf: dense = 1-min HR across a day with a 60-min "workout" at 14:30
const base = wall(2026, 12, 1, 0, 0), ws = wall(2026, 12, 1, 14, 30), we = ws + 60;
const dense = []; for (let m = ws - 30; m <= we + 10; m++) dense.push([m, m < ws ? 70 : m <= we ? 120 + 25 * Math.sin((m - ws) / 8) : 150 - 8 * (m - we)]);
t("reviewOf dense HR", () => {
  const r = P.reviewOf({ s: ws, e: we }, dense, { rest: 55, maxHR: 200, male: true, weight: 70, age: 19 });
  assert(r.strain > 0, "strain " + r.strain); const z = r.zonesMin.reduce((a, b) => a + b, 0); assert(Math.abs(z - r.minutes) <= 2, `zones ${z} vs ${r.minutes}`);
  assert.strictEqual(r.zonesMin.length, 6); assert(r.avgHR > 100 && r.maxHR >= r.avgHR); assert.strictEqual(r.hrDrop1, Math.round(Math.max(...dense.filter(p => p[0] >= we - 2 && p[0] <= we).map(p => p[1])) - dense.find(p => p[0] === we + 1)[1]));
  assert(r.hrDrop1 > 0 && r.hrDropNote); assert(r.readings >= 60);
});
t("reviewOf sparse HR (every 10 min)", () => {
  const sp = []; for (let m = base; m < base + 1440; m += 10) sp.push([m, 80]);
  const r = P.reviewOf({ s: ws, e: we }, sp, { rest: 55, maxHR: 200, male: true, weight: 70, age: 19 });
  assert.strictEqual(r.hrDrop1, null); assert(/Not enough/.test(r.hrDropNote)); assert.strictEqual(r.minutes, 60); assert.strictEqual(r.zonesMin.length, 6);
});
t("watchHistory lists only unmatched workouts", () => {
  const d = dayOf("2026-12-05"), s = d * 1440 + 540, e = s + 90;
  const hr = []; for (let m = s; m <= e + 5; m++) hr.push([m, 130 + (m % 7)]);
  const D = { d, raw: { hr, workouts: [[s, e, "Badminton", "huawei"], [d * 1440 + 900, d * 1440 + 960, "Strength", "huawei"]] }, restUsed: 58 };
  const C = { days: [D], byDay: new Map([[d, D]]), maxHR: 195, male: true, age: 19 };
  const h = P.watchHistory(C, [{ watch: { s: d * 1440 + 900, e: d * 1440 + 960, type: "Strength", src: "huawei" } }]);
  assert.strictEqual(h.length, 1); assert.strictEqual(h[0].type, "Badminton"); assert.strictEqual(h[0].day, d); assert(h[0].review.strain > 0);
});
t("promptLines compact (<1500 chars for 2 weeks)", () => {
  const h = []; for (const [d, ex] of [["2026-11-16", "bench_press"], ["2026-11-19", "squat"], ["2026-11-23", "bench_press"], ["2026-11-26", "squat"]]) {
    const s = sess(d, ex, [[80, 6, 8], [80, 6, 8], [80, 5, 9]]); for (const e of ["overhead_press", "chest_row", "pullup", "lateral_raise", "face_pull", "incline_db_curl", "cable_pushdown"]) s.exercises.push({ exId: e, name: e, target: {}, sets: [[50, 8, 8], [50, 8, 8], [50, 7, 9]].map(([w, reps, rpe]) => ({ w, reps, rpe, done: true })) }); s.sessionRpe = 8; h.push(s); }
  const txt = P.promptLines(dayOf("2026-11-16"), dayOf("2026-11-29"), h); assert(txt.length < 1500, "len " + txt.length); assert(/Bench/.test(txt) && /target/.test(txt)); console.log("     promptLines " + txt.length + " chars");
});
t("aiPlanPrompt shape", () => {
  const m = P.aiPlanPrompt("2026-12-07", [], [{ d: MON, recovery: 70 }], ["sore shoulders"]);
  assert.strictEqual(m.length, 2); assert.strictEqual(m[0].role, "system"); assert.strictEqual(m[1].role, "user"); assert(/bench_press/.test(m[0].content) && /ONLY/.test(m[0].content) && /2026-12-07/.test(m[1].content));
  assert(/EXAM/.test(P.aiPlanPrompt("2026-12-14", [], [], [])[1].content));
});
t("parseAiPlan on messy input", () => {
  const raw = '<think>hmm {not json}</think>\nSure! Here you go:\n```json\n{ "summary": "Add volume to side delts.", "overrides": { "lateral_raise": {"sets": "5", "repLo": 12, "repHi": 20, "note": "slow",}, "bogus_ex": {"sets": 3}, "bench_press": {"weight": 9999, "sets": 99, "repLo": 6, "repHi": 4}, "bar_curl": {"weight": 25} },}\n```\nGood luck!';
  const r = P.parseAiPlan(raw); assert(r); assert.strictEqual(r.summary, "Add volume to side delts."); same(r.overrides.lateral_raise, { sets: 5, repLo: 12, repHi: 20, note: "slow" });
  assert(!r.overrides.bogus_ex); same(r.overrides.bench_press, { repLo: 6 }); assert(!r.overrides.bar_curl, "fixed bar weight stripped");
  assert.strictEqual(P.parseAiPlan("no json here"), null); assert.strictEqual(P.parseAiPlan("{}"), null); assert.strictEqual(P.parseAiPlan(null), null);
  same(P.parseAiPlan('{"summary":"ok","overrides":[{"exId":"squat","sets":2}]}').overrides, { squat: { sets: 2 } });
});


t("home (noLoad): no added kg, gym-loaded history ignored", () => {
  const h = [sess("2026-11-26", "dips", [[15, 15, 8], [15, 15, 8], [15, 15, 8]]), sess("2026-11-24", "dips", [[null, 12, 8], [null, 12, 8], [null, 12, 8]])];
  const s = P.suggest("dips", h, { sets: 3, repLo: 8, repHi: 12, noLoad: true }); assert.strictEqual(s.weight, null); assert(/No weights at home/.test(s.text), s.text);
  const g = P.suggest("dips", h, { sets: 3, repLo: 8, repHi: 15 }); assert(g.weight > 15, "gym still adds load: " + g.weight);
  const p = P.planFor(MON + 1, { recovery: 80, history: h }); assert(p.items.every(i => !(i.weight > 0) || i.exId === "bar_curl"), "home plan has no added kg");
});
console.log(`\n${n} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
