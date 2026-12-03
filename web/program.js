"use strict";
/* Watch Coach training program: templates, planning, progression, volume, watch matching, AI plan prompt.
   Pure logic, no DOM. Uses engine.js globals (store, strainOf, nowWall) only lazily inside functions. */
const Program = (() => {
  const PD = 1440; // minutes per day (local copy; engine's DAY is only used lazily)
  const r1 = v => Math.round(v * 10) / 10;
  const isoDay = s => Math.round(Date.parse(s + "T00:00:00Z") / 86400000);         // "YYYY-MM-DD" -> day number
  const isoOf = d => new Date(d * 86400000).toISOString().slice(0, 10);
  const dowOf = d => (((d + 3) % 7) + 7) % 7;                                       // 0=Mon..6=Sun (day 0 = Thu 1970-01-01)
  const weekStart = d => d - dowOf(d);                                              // Monday day number
  const rng = (lo, hi) => lo === hi ? String(lo) : lo + "–" + hi;
  const kgTxt = w => (+(+w).toFixed(2)) + " kg";

  // ───────────────────────── exercises: muscles = {group: credit per hard set}
  const GROUPS = ["chest", "back", "side_delts", "front_delts", "rear_delts", "biceps", "triceps", "forearms", "quads", "hamstrings", "glutes", "core", "calves"];
  const E = (name, kind, inc, muscles, cue) => ({ name, kind, inc, muscles, cue });
  const EXERCISES = {
    bench_press: E("Barbell bench press", "barbell", 2.5, { chest: 1, triceps: .5, front_delts: .5 }, "Shoulder blades pinched, feet planted, touch low chest, press up and slightly back."),
    incline_db_press: E("Incline dumbbell press", "dumbbell", 2, { chest: 1, front_delts: .5, triceps: .5 }, "30° bench, elbows ~45° from torso, full stretch at the bottom."),
    overhead_press: E("Overhead press", "barbell", 2.5, { front_delts: 1, side_delts: .4, triceps: .5 }, "Glutes tight, ribs down, head through at the top."),
    chest_row: E("Chest-supported row", "machine", 2.5, { back: 1, rear_delts: .5, biceps: .4 }, "Chest on pad, pull elbows to hips, squeeze 1 s."),
    pullup: E("Pull-up", "bodyweight", 2.5, { back: 1, biceps: .4, forearms: .3, rear_delts: .2 }, "Full hang, chest to bar, lead with the elbows."),
    weighted_pullup: E("Weighted pull-up", "bodyweight", 2.5, { back: 1, biceps: .4, forearms: .3, rear_delts: .2 }, "Added load on a belt or between the feet; strict full range."),
    chinup: E("Chin-up", "bodyweight", 2.5, { biceps: .7, back: 1, forearms: .3 }, "Palms in, full hang, chin over bar, 2 s lowering."),
    lateral_raise: E("Dumbbell lateral raise", "dumbbell", 1, { side_delts: 1 }, "Lead with elbows to shoulder height, slight forward lean, no swinging."),
    cable_lateral_raise: E("Cable lateral raise", "cable", 1.25, { side_delts: 1 }, "Cable behind the body, constant tension, stop at shoulder height."),
    face_pull: E("Face pull", "cable", 2.5, { rear_delts: 1, back: .3, side_delts: .2 }, "Rope to forehead, elbows high, rotate thumbs back."),
    incline_db_curl: E("Incline dumbbell curl", "dumbbell", 1, { biceps: 1, forearms: .2 }, "Arms hang behind the torso for a deep stretch, no swing."),
    hammer_curl: E("Hammer curl", "dumbbell", 1, { biceps: .7, forearms: .6 }, "Neutral grip, elbows pinned, control the lowering."),
    cable_pushdown: E("Triceps pushdown", "cable", 2.5, { triceps: 1 }, "Elbows pinned to ribs, full lockout, slow return."),
    overhead_tri_ext: E("Overhead triceps extension", "cable", 2.5, { triceps: 1 }, "Elbows by the ears, deep stretch behind the head."),
    // from the user's own gym log (Push / Pull split)
    cable_row: E("Seated cable row", "cable", 2.5, { back: 1, rear_delts: .3, biceps: .4 }, "Chest up, pull the handle to your belly, squeeze the shoulder blades, slow return."),
    lat_pulldown: E("Lat pulldown", "cable", 2.5, { back: 1, biceps: .4, rear_delts: .2 }, "Wide grip, pull the bar to the top of your chest, elbows down and back."),
    close_grip_pulldown: E("Close-grip pulldown", "cable", 2.5, { back: 1, biceps: .5 }, "Neutral V-handle, pull to the upper chest, elbows tight to your sides."),
    neutral_pullup: E("Neutral-grip pull-up", "bodyweight", 2.5, { back: 1, biceps: .5, forearms: .3 }, "Palms facing each other, full hang, chest to the handles."),
    pec_deck: E("Pec deck (butterfly)", "machine", 2.5, { chest: 1, front_delts: .2 }, "Slight bend in the elbows, hug the pads together, slow stretch back."),
    seated_french_press: E("Seated French press", "dumbbell", 2.5, { triceps: 1 }, "One dumbbell in both hands behind the head, elbows pointing up, extend fully."),
    squat: E("Back squat", "barbell", 2.5, { quads: 1, glutes: .7, hamstrings: .2, core: .3 }, "Brace, knees track toes, hit parallel or below, drive up."),
    leg_press: E("Leg press", "machine", 5, { quads: 1, glutes: .6, hamstrings: .2 }, "Feet shoulder-width, deep range without the hips curling off the pad."),
    rdl: E("Romanian deadlift", "barbell", 2.5, { hamstrings: 1, glutes: .7, back: .3, forearms: .2 }, "Soft knees, hips back, bar slides down the thighs, flat back."),
    calf_raise: E("Standing calf raise", "machine", 5, { calves: 1 }, "Full stretch at the bottom, pause 1 s at the top."),
    // home: dip bars, pull-up bar, one fixed 20 kg barbell, bodyweight
    bar_curl: E("20 kg barbell curl", "fixedbar", 0, { biceps: 1, forearms: .3 }, "Elbows fixed, squeeze at the top, 3 s lowering; add pauses when reps get easy."),
    dips: E("Parallel bar dips", "bodyweight", 2.5, { triceps: .8, chest: .6, front_delts: .4 }, "Slight forward lean, shoulders down, go to ~90° elbows."),
    closegrip_pushup: E("Close-grip push-up", "bodyweight", 0, { triceps: .8, chest: .5, front_delts: .3 }, "Hands under shoulders, elbows brushing ribs, body in one line."),
    pike_pushup: E("Pike push-up", "bodyweight", 0, { front_delts: .8, side_delts: .4, triceps: .5 }, "Hips high, head travels between the hands; feet on a chair for harder."),
    bar_row: E("20 kg barbell row", "fixedbar", 0, { back: 1, rear_delts: .5, biceps: .4 }, "Hinge to ~45°, pull to the belly button, pause at the top."),
    bar_press: E("20 kg overhead press", "fixedbar", 0, { front_delts: 1, side_delts: .4, triceps: .5 }, "Light and strict: ribs down, glutes tight, slow lowering."),
    bar_rollout: E("Barbell rollout", "fixedbar", 0, { core: 1, front_delts: .2 }, "Kneel, roll out with a hollow back, only as far as the back stays flat."),
    hanging_knee_raise: E("Hanging knee raise", "bodyweight", 0, { core: 1, forearms: .2 }, "No swing, curl the pelvis up, control the way down."),
    // mobility (reps = seconds per side/hold, no volume credit)
    dead_hang: E("Dead hang", "bodyweight", 0, {}, "Relaxed shoulders, breathe slowly; reps = seconds."),
    thoracic_ext: E("Thoracic extension (bar/roller)", "bodyweight", 0, {}, "Over a rolled towel or the bar; reps = slow breaths."),
    shoulder_cars: E("Shoulder circles (CARs)", "bodyweight", 0, {}, "Slow, full-range circles; reps per direction."),
    hip_flexor_stretch: E("Half-kneeling hip stretch", "bodyweight", 0, {}, "Tuck the pelvis, lean forward; reps = seconds per side."),
  };
  // item helper: [exId, sets, repLo, repHi, restSec]
  const I = (exId, sets, repLo, repHi, restSec) => ({ exId, sets, repLo, repHi, restSec });
  const TEMPLATES = {
    gymA: { title: "Gym A · Push + shoulders", where: "gym", minutes: 95, items: [
      I("dips", 3, 8, 15, 120), I("bench_press", 3, 8, 12, 150), I("incline_db_press", 3, 10, 15, 90), I("pec_deck", 3, 12, 15, 75),
      I("cable_pushdown", 3, 10, 15, 60), I("seated_french_press", 2, 10, 15, 60), I("cable_lateral_raise", 4, 10, 15, 60), I("close_grip_pulldown", 2, 8, 12, 90)] },
    homeArms: { title: "Home arms", where: "home", minutes: 30, items: [
      I("chinup", 4, 6, 10, 90), I("bar_curl", 3, 8, 12, 60), I("dips", 3, 8, 12, 75), I("closegrip_pushup", 3, 10, 20, 60)] },
    homeLight: { title: "Home light shoulders/back + core", where: "home", minutes: 22, items: [
      I("pike_pushup", 3, 8, 12, 60), I("bar_row", 3, 10, 15, 60), I("bar_press", 2, 12, 15, 45), I("bar_rollout", 2, 8, 12, 45), I("hanging_knee_raise", 2, 10, 15, 45)] },
    gymB: { title: "Gym B · Pull + arms", where: "gym", minutes: 85, items: [
      I("pullup", 3, 6, 10, 150), I("cable_row", 3, 10, 15, 90), I("lat_pulldown", 3, 8, 12, 90),
      I("incline_db_curl", 3, 10, 15, 60), I("hammer_curl", 3, 10, 15, 60), I("cable_lateral_raise", 4, 10, 15, 60)] },
    mobility: { title: "Mobility / recovery", where: "rest", minutes: 15, items: [
      I("dead_hang", 2, 20, 40, 30), I("thoracic_ext", 2, 8, 10, 20), I("shoulder_cars", 2, 5, 8, 20), I("hip_flexor_stretch", 2, 30, 45, 20)] },
    badminton: { title: "Badminton", where: "court", minutes: 90, items: [] },
  };
  const WEEK = ["gymA", "homeArms", "homeLight", "gymB", "mobility", "badminton", "badminton"]; // Mon..Sun

  // weekly hard-set targets [lo, hi] for the goal (arms, side delts, upper back, wider frame)
  const volumeTargets = { chest: [8, 16], back: [10, 18], side_delts: [10, 20], front_delts: [4, 16], rear_delts: [6, 14], biceps: [10, 20], triceps: [10, 20],
    forearms: [0, 10], quads: [4, 14], hamstrings: [4, 12], glutes: [4, 12], core: [4, 12], calves: [2, 10] };

  // ───────────────────────── settings
  function settings() {
    const d = { examStart: "2026-12-14", examEnd: "2026-12-27", bodyweight: (typeof store !== "undefined" && +store.settings.weight) || 82, barKg: 20, examSetFactor: 0.6, redSetFactor: 0.5, deloadWeeks: 6 };
    let o = null; try { o = typeof store !== "undefined" && store && store.gymSettings; } catch (e) { }
    if (o && typeof o === "object") for (const k of Object.keys(d)) if (o[k] != null && o[k] !== "" && typeof o[k] === typeof d[k]) d[k] = o[k];
    return d;
  }
  function isExamWeek(day) { // Mon-Sun week containing `day` overlaps the exam block
    const s = settings(), a = isoDay(s.examStart), b = isoDay(s.examEnd), ws = weekStart(day);
    return ws <= b && ws + 6 >= a;
  }

  // ───────────────────────── history helpers (sessions per contract)
  const doneSets = ex => ((ex && ex.sets) || []).filter(s => s && s.done !== false && s.reps > 0);
  const sessDay = s => s.day ? isoDay(s.day) : Math.floor((s.startWall || 0) / PD);
  const sessKey = s => (s.startWall != null ? s.startWall : sessDay(s) * PD);
  const sorted = h => (h || []).filter(Boolean).sort((a, b) => sessKey(a) - sessKey(b));
  // sessions containing exId with done sets, newest first
  function exHist(exId, history) {
    const out = [];
    for (const s of sorted(history).reverse()) for (const ex of s.exercises || []) if (ex.exId === exId) { const sets = doneSets(ex); if (sets.length) out.push({ s, sets, day: sessDay(s) }); }
    return out;
  }
  // summary at the top working weight of a session
  function topOf(sets) {
    const w = Math.max(...sets.map(x => +x.w || 0)); const at = sets.filter(x => (+x.w || 0) === w);
    const reps = at.map(x => x.reps); const rp = at.map(x => x.rpe).filter(ok2);
    return { w, at, reps, n: at.length, rpeMax: rp.length ? Math.max(...rp) : null, mean: reps.reduce((a, b) => a + b, 0) / reps.length, min: Math.min(...reps) };
  }
  const ok2 = v => v != null && isFinite(v);
  const roundStep = inc => inc ? inc / 2 : .5;
  const snap = (x, step, dir) => (dir < 0 ? Math.ceil(x / step - 1e-9) : Math.round(x / step)) * step;

  // ───────────────────────── e1RM, best set
  function e1rm(w, reps) { w = +w; reps = +reps; if (!(w > 0) || !(reps >= 1 && reps <= 12)) return null; return reps === 1 ? w : w * (1 + reps / 30); }
  function bestSet(sets) { // highest estimated 1RM; bodyweight (no load) sets fall back to most reps
    let best = null, bv = -1;
    for (const s of sets || []) {
      if (!(s && s.reps > 0)) continue; const e = e1rm(s.w, s.reps); const v = e != null ? e : s.reps * 0.001;
      if (v > bv) { bv = v; best = { w: s.w == null ? null : +s.w, reps: s.reps, e1rm: e != null ? r1(e) : null }; }
    }
    return best;
  }

  // ───────────────────────── double progression
  /* target: {sets, repLo, repHi, restSec, hold:bool (no increases: red / exam / deload), noLoad:bool (home: no weights to add)} */
  function suggest(exId, history, target) {
    const ex = EXERCISES[exId]; if (!ex) return { weight: null, repGoal: null, text: "" };
    const t = target || {}; let lo = t.repLo, hi = t.repHi, ns = t.sets;
    if (!lo) for (const T of Object.values(TEMPLATES)) { const it = T.items.find(i => i.exId === exId); if (it) { lo = it.repLo; hi = it.repHi; ns = ns || it.sets; break; } }
    lo = lo || 8; hi = hi || lo + 4; ns = ns || 3;
    const res = (weight, repGoal, text, kind) => ({ weight, repGoal, repText: rng(lo, hi), text, kind });
    const fixed = ex.kind === "fixedbar", bw = ex.kind === "bodyweight", hasLoad = !fixed && !(bw && !ex.inc);
    const bar = settings().barKg;
    const noLoad = !!t.noLoad && bw; // at home there is nothing to add: use only unloaded history, never suggest kg
    const h = exHist(exId, history).filter(x => !noLoad || x.sets.every(z => !(+z.w > 0))).slice(0, 3);
    const wTxt = w => fixed ? "" : (w > 0 ? " @ " + kgTxt(w) : bw ? " @ bodyweight" : "");
    const wOut = w => fixed ? bar : (bw && (noLoad || !(w > 0))) ? null : w;
    if (!h.length) {
      const txt = fixed ? `${bar} kg bar: ${rng(lo, hi)} reps, leave 2 in reserve (RPE 8).` : bw ? `Bodyweight ${rng(lo, hi)} reps, leave 2 in reserve (RPE 8).`
        : `No history yet: pick a weight you can lift for ${rng(lo, hi)} reps with 2–3 in reserve (RPE 7–8).`;
      return res(wOut(0), lo, txt, "new");
    }
    const T = h.map(x => topOf(x.sets)), t0 = T[0], w0 = t0.w;
    const repsStr = t0.reps.length > 1 && t0.reps.every(r => r === t0.reps[0]) ? `${t0.n}×${t0.reps[0]}` : t0.reps.join("/");
    const last = `Last: ${repsStr}${wTxt(w0)}${t0.rpeMax != null ? ", RPE " + t0.rpeMax : ""}.`;
    const same = (a, b) => Math.abs(a.w - b.w) < 1e-6;
    const hitAll = t0.reps.every(r => r >= hi) && t0.n >= Math.max(1, ns - 1);
    const easy = t0.rpeMax == null || t0.rpeMax <= 9;
    const step = roundStep(ex.inc);
    // two sessions in a row with fewer reps at the same weight -> back off 5–10%
    const sliding = T.length >= 3 && same(T[0], T[1]) && same(T[1], T[2]) && T[0].mean < T[1].mean && T[1].mean < T[2].mean;
    const grind = t0.rpeMax != null && t0.rpeMax >= 10 && !hitAll;
    if ((sliding || (grind && t0.mean < lo)) && hasLoad && w0 > 0) {
      const w = Math.max(0, snap(w0 * (sliding ? 0.9 : 0.95), step, -1));
      return res(w, lo, `${last} ${sliding ? "Reps dropped two sessions in a row" : "That was an all-out effort"}: back off to ${kgTxt(w)} × ${rng(lo, hi)} and stop 1–2 reps short.`, "down");
    }
    if (sliding || grind) return res(wOut(w0), Math.max(lo, Math.floor(t0.mean)), `${last} ${sliding ? "Reps are slipping" : "That was an all-out effort"}: keep it the same, rest 2–3 min between sets and stop 1–2 reps short.`, "hold");
    if (hitAll && easy) {
      if (t.hold) return res(wOut(w0), hi, `${last} Top of the range, but hold the load this time: ${fixed ? "" : (w0 > 0 ? kgTxt(w0) + " × " : "")}${rng(lo, hi)} at RPE ≤ 8.`, "hold");
      if (noLoad) return res(null, hi, `${last} Top of the range on every set. No weights at home, so make each rep harder: 3 s lowering and a 1 s pause at the hardest point, same reps.`, "tempo");
      if (ex.inc > 0 && !fixed) { // add load (barbell / dumbbell / cable / machine / backpack)
        const w = bw ? (w0 > 0 ? w0 + ex.inc : 5) : snap(w0 + ex.inc, step, 1);
        const txt = bw ? `${last} Top of the range on every set: wear a backpack with ~${kgTxt(w)} and aim for ${rng(lo, hi)}.` : `${last} Try ${kgTxt(w)} × ${rng(lo, hi)}.`;
        return res(w, lo, txt, "up");
      }
      return res(wOut(w0), Math.max(lo, hi - 2), `${last} Top of the range on every set: keep the load but slow it down, 3 s lowering and a 1 s pause at the bottom, same reps.`, "tempo");
    }
    const goal = Math.min(hi, t0.min + 1);
    return res(wOut(w0), goal, `${last} Same ${fixed ? "bar" : "weight"}: aim for ${goal}+ reps on every set (top of the range is ${hi}).`, "reps");
  }

  // ───────────────────────── series & volume
  function exerciseSeries(exId, history) {
    return exHist(exId, history).map(x => {
      const b = bestSet(x.sets); const vol = x.sets.reduce((a, s) => a + (+s.w > 0 ? +s.w : 1) * s.reps, 0);
      return { day: x.s.day || isoOf(x.day), d: x.day, e1rm: b && b.e1rm, best: b && { w: b.w, reps: b.reps }, volume: Math.round(vol) };
    }).reverse().sort((a, b) => a.d - b.d);
  }
  const isHard = s => s && s.done !== false && s.reps > 0 && !(s.rpe != null && s.rpe < 5);
  function volByWeek(history) { // Map weekStartDay -> {group: hardSets}
    const m = new Map();
    for (const s of history || []) {
      if (!s) continue; const ws = weekStart(sessDay(s)); const g = m.get(ws) || {}; m.set(ws, g);
      for (const ex of s.exercises || []) { const def = EXERCISES[ex.exId]; if (!def) continue; const n = ((ex.sets) || []).filter(isHard).length;
        for (const [k, c] of Object.entries(def.muscles)) g[k] = (g[k] || 0) + n * c; }
    }
    return m;
  }
  function weeklyVolume(history, weeks) {
    weeks = weeks || 8; const m = volByWeek(history);
    let last = 0; for (const s of history || []) if (s) last = Math.max(last, sessDay(s));
    let nowD = 0; try { nowD = Math.floor(nowWall() / PD); } catch (e) { }
    const end = weekStart(Math.max(last, nowD)); const out = [];
    for (let i = weeks - 1; i >= 0; i--) {
      const ws = end - 7 * i, g = m.get(ws) || {}, groups = {};
      for (const k of GROUPS) if (g[k]) groups[k] = r1(g[k]);
      out.push({ weekStart: isoOf(ws), groups });
    }
    return out;
  }

  // ───────────────────────── deload
  function deloadCheck(history, recoveryDays) {
    const cfg = settings(); const wk = new Map();
    for (const s of history || []) { if (!s || !(s.exercises || []).some(e => doneSets(e).length)) continue; const ws = weekStart(sessDay(s));
      const w = wk.get(ws) || { sets: 0, exam: true, n: 0 }; wk.set(ws, w); w.n++;
      w.sets += (s.exercises || []).reduce((a, e) => a + doneSets(e).length, 0); if (s.mode !== "exam") w.exam = false; }
    if (wk.size) {
      const keys = [...wk.keys()].sort((a, b) => a - b), latest = keys[keys.length - 1];
      const recent = keys.filter(k => k > latest - 56).map(k => wk.get(k).sets), mx = Math.max(...recent);
      let n = 0; // consecutive hard weeks ending at the latest; a week with <2 sessions, no sessions, an exam week or <65% of peak volume is a lighter week
      for (let k = latest; wk.has(k); k -= 7) { const w = wk.get(k); if (w.exam || w.n < 2 || w.sets < 0.65 * mx) break; n++; }
      if (n >= cfg.deloadWeeks) return { due: true, reason: `${n} training weeks in a row without a lighter week. Take a deload week: about 60% of the sets, same weights, stay 3+ reps from failure.` };
    }
    // performance falling on 2+ main lifts while recovery trends down
    const MAIN = ["bench_press", "overhead_press", "incline_db_press", "squat", "rdl", "chest_row", "pullup", "weighted_pullup"];
    const falling = MAIN.filter(id => { const s = exerciseSeries(id, history).filter(p => p.e1rm != null).slice(-3); return s.length === 3 && s[1].e1rm < s[0].e1rm && s[2].e1rm < s[1].e1rm; });
    const rd = (recoveryDays || []).filter(r => r && r.recovery != null).map(r => ({ d: typeof r.d === "string" ? isoDay(r.d) : r.d, v: r.recovery })).sort((a, b) => a.d - b.d);
    if (falling.length >= 2 && rd.length >= 6) {
      const end = rd[rd.length - 1].d, avg = a => a.reduce((x, y) => x + y.v, 0) / (a.length || 1);
      const a = rd.filter(r => r.d > end - 7), b = rd.filter(r => r.d <= end - 7 && r.d > end - 14);
      if (a.length >= 3 && b.length >= 3 && avg(a) < avg(b) - 5) return { due: true, reason: `Estimated 1RM fell over the last 2 sessions on ${falling.map(i => EXERCISES[i].name).join(", ")} and recovery is trending down (${Math.round(avg(b))}% to ${Math.round(avg(a))}%). A lighter week should help.` };
    }
    return null;
  }

  // ───────────────────────── plan for a day
  const num = v => v != null && v !== "" && isFinite(+v) ? +v : null;
  function planFor(day, o) {
    o = o || {}; const S = settings(), dow = dowOf(day), rec = num(o.recovery);
    let tid = WEEK[dow], tpl = TEMPLATES[tid];
    const exam = isExamWeek(day), red = rec != null && rec < 34;
    const mode = exam ? "exam" : rec == null ? "yellow" : rec >= 67 ? "green" : red ? "red" : "yellow";
    const notes = [];
    if (tpl.where === "home" && red) { tid = "mobility"; tpl = TEMPLATES[tid]; notes.push(`Recovery is ${Math.round(rec)}% (red): the home session is swapped for 15 min of mobility. Rest and sleep are the training today.`); }
    const dl = tpl.items.length && tpl.where !== "rest" ? deloadCheck(o.history, o.recoveryDays) : null;
    const deload = dl || null, deloading = !!(dl && dl.due && !exam);
    let factor = 1, hold = false;
    if (tpl.where !== "rest" || tid === "mobility") {
      if (mode === "green") notes.push("Green: full session. Chase the top of the rep range and add weight where the plan says so.");
      else if (mode === "yellow" && !exam) notes.push(rec == null ? "No recovery score yet: treat it as a normal day, stop sets at RPE 8–9." : "Yellow: normal session, stop most sets 1–2 reps short of failure.");
      if (red && tid !== "mobility") { factor = Math.min(factor, S.redSetFactor); hold = true; notes.push(`Red (${Math.round(rec)}%): about half the sets, same weights, no new records, RPE cap 7.`); }
      if (exam) { factor = Math.min(factor, S.examSetFactor); hold = true; notes.push("Exam week: maintenance volume (~60% of sets), same weights, RPE cap 8, prioritise sleep." + (tpl.where === "home" ? " Home sessions are optional." : "")); }
      if (deloading) { factor = Math.min(factor, 0.6); hold = true; notes.push("Deload: " + dl.reason); }
    } else if (tpl.where === "court") notes.push(exam ? "Exam week: badminton is optional, protect your sleep." : "Badminton day: the watch logs it as strain. Keep shoulders loose, no extra lifting.");
    else notes.push("Rest or light mobility. Keep the shoulders fresh for the weekend.");
    const ov = (o.planDoc && o.planDoc.overrides) || {};
    const items = tpl.items.map(it => {
      const x = ov[it.exId] || {}, def = EXERCISES[it.exId];
      let sets = num(x.sets) != null ? Math.round(x.sets) : it.sets;
      let repLo = num(x.repLo) != null ? Math.round(x.repLo) : it.repLo, repHi = num(x.repHi) != null ? Math.round(x.repHi) : it.repHi;
      if (repHi < repLo) repHi = repLo;
      if (factor < 1) sets = Math.max(1, Math.round(sets * factor));
      const sg = suggest(it.exId, o.history, { sets, repLo, repHi, restSec: it.restSec, hold, noLoad: tpl.where === "home" });
      let weight = sg.weight, suggestion = sg.text;
      if (num(x.weight) != null) { weight = +x.weight; suggestion = `Plan: ${kgTxt(weight)} × ${rng(repLo, repHi)}.` + (sg.kind === "new" ? "" : " " + sg.text.split(".")[0] + "."); }
      if (x.note) suggestion += " " + String(x.note);
      return { exId: it.exId, name: def.name, sets, repLo, repHi, restSec: it.restSec, weight, suggestion, cue: def.cue };
    });
    return { day, templateId: tid, title: tpl.title, where: tpl.where, minutes: tpl.minutes, mode, modeNote: notes.join(" "), items, deload };
  }

  // ───────────────────────── watch workouts
  const STRENGTH = /strength|weight|traditional|functional|hiit|cross|gym|core|train|силов/i;
  function matchWatch(session, watchWorkouts) {
    if (!session || !watchWorkouts) return null;
    const s = session.startWall, e = session.endWall != null ? session.endWall : s + 90; if (s == null) return null;
    const gym = /^(gym|home)/.test(session.templateId || "gymA"); let best = null, bs = 0;
    for (const w of watchWorkouts) { const ov = Math.min(e, w[1]) - Math.max(s, w[0]); if (ov > 0) { const sc = ov + (gym && STRENGTH.test(w[2] || "") ? 15 : 0); if (sc > bs) { bs = sc; best = w; } } }
    if (best) return best; let bd = 46;
    for (const w of watchWorkouts) { const d = Math.abs(w[0] - s) - (gym && STRENGTH.test(w[2] || "") ? 10 : 0); if (Math.abs(w[0] - s) <= 45 && d < bd) { bd = d; best = w; } }
    return best;
  }
  function reviewOf(win, hrPoints, ctx) {
    ctx = ctx || {}; const { s, e } = win, pts = (hrPoints || []).filter(p => p[0] >= s && p[0] <= e);
    const minutes = Math.max(0, Math.round(e - s));
    let st = { strain: null, zones: null };
    try { st = strainOf(pts, ctx.rest || 60, ctx.maxHR || 190, ctx.male !== false, ctx.weight || null, ctx.age || 25); } catch (er) { }
    const bpm = pts.map(p => p[1]);
    // 1-min heart-rate recovery: HR at the end (max of last 2 min) minus HR 1 min later
    const endPts = (hrPoints || []).filter(p => p[0] >= e - 2 && p[0] <= e), aftPts = (hrPoints || []).filter(p => p[0] >= e + 1 && p[0] <= e + 2);
    let hrDrop1 = null, hrDropNote;
    if (endPts.length && aftPts.length) {
      hrDrop1 = Math.round(Math.max(...endPts.map(p => p[1])) - aftPts.sort((a, b) => a[0] - b[0])[0][1]);
      hrDropNote = hrDrop1 >= 20 ? `HR fell ${hrDrop1} bpm in the first minute after: strong recovery.` : hrDrop1 >= 12 ? `HR fell ${hrDrop1} bpm in the first minute after: normal.` : `HR fell only ${hrDrop1} bpm in the first minute after: tired or still warm, watch your recovery score.`;
    } else hrDropNote = "Not enough heart-rate readings right after the session to measure heart-rate recovery (the watch records only every ~10 min outside workouts).";
    return { strain: st.strain, avgHR: bpm.length ? Math.round(bpm.reduce((a, b) => a + b, 0) / bpm.length) : null, maxHR: bpm.length ? Math.max(...bpm) : null,
      zonesMin: st.zones ? st.zones.map(z => Math.round(z * 10) / 10) : [0, 0, 0, 0, 0, 0], minutes, hrDrop1, hrDropNote, readings: pts.length };
  }
  function watchHistory(C, sessions) {
    const used = new Set(); for (const s of sessions || []) if (s && s.watch) used.add(s.watch.s + "|" + (s.watch.src || ""));
    const out = []; if (!C || !C.days) return out;
    let wt = null; try { wt = store.settings.weight; } catch (e) { }
    for (const D of C.days) for (const w of (D.raw && D.raw.workouts) || []) {
      if (used.has(w[0] + "|" + (w[3] || ""))) continue; if (used.has(w[0] + "|")) continue;
      const day = Math.floor(w[0] / PD), Dd = C.byDay.get(day) || D;
      const hr = []; for (const d of [day - 1, day, day + 1]) { const x = C.byDay.get(d); if (x) hr.push(...x.raw.hr); }
      hr.sort((a, b) => a[0] - b[0]);
      out.push({ s: w[0], e: w[1], type: w[2], src: w[3], day, review: reviewOf({ s: w[0], e: w[1] }, hr, { rest: Dd.restUsed, maxHR: C.maxHR, male: C.male, weight: wt, age: C.age }) });
    }
    return out.sort((a, b) => b.s - a.s);
  }

  // ───────────────────────── text for the AI coach
  const SHORT = { bench_press: "Bench", overhead_press: "OHP", incline_db_press: "IncDB", chest_row: "Row", pullup: "Pull-up", weighted_pullup: "W.pull-up", chinup: "Chin-up", lateral_raise: "Lat raise", cable_lateral_raise: "C.lat raise", face_pull: "Face pull", incline_db_curl: "Inc curl", hammer_curl: "Hammer", cable_pushdown: "Pushdown", overhead_tri_ext: "OH ext", squat: "Squat", leg_press: "Leg press", rdl: "RDL", calf_raise: "Calf", bar_curl: "Bar curl", dips: "Dips", closegrip_pushup: "CG push-up", pike_pushup: "Pike PU", bar_row: "Bar row", bar_press: "Bar OHP", bar_rollout: "Rollout", hanging_knee_raise: "Knee raise", cable_row: "Cable row", lat_pulldown: "Pulldown", close_grip_pulldown: "CG pulldown", neutral_pullup: "N.pull-up", pec_deck: "Pec deck", seated_french_press: "French press" };
  function sessionLine(s, maxEx) {
    const exs = (s.exercises || []).map(ex => { const sets = doneSets(ex); if (!sets.length) return null; const b = bestSet(sets);
      return `${SHORT[ex.exId] || ex.exId} ${sets.length}x ${b && b.w ? b.w + "x" : ""}${b ? b.reps : ""}`; }).filter(Boolean);
    const tot = (s.exercises || []).reduce((a, ex) => a + doneSets(ex).length, 0);
    let strain = s.strain != null ? s.strain : null;
    if (strain == null && s.watch) { try { const D = C.byDay.get(Math.floor(s.watch.s / PD)); const rv = reviewOf({ s: s.watch.s, e: s.watch.e }, D.raw.hr, { rest: D.restUsed, maxHR: C.maxHR, male: C.male, weight: store.settings.weight, age: C.age }); strain = rv.strain; } catch (e) { } }
    return `${(s.day || "").slice(5)} ${(TEMPLATES[s.templateId] || {}).title ? TEMPLATES[s.templateId].title.split(" ·")[0] : s.templateId} ${tot}sets` + (s.sessionRpe ? ` sRPE${s.sessionRpe}` : "") + (strain != null ? ` strain${strain.toFixed(1)}` : "") + (s.mode ? ` [${s.mode}]` : "") + ": " + exs.slice(0, maxEx).join(", ");
  }
  function promptLines(aDay, bDay, sessions) {
    const inR = (sessions || []).filter(s => s && s.status !== "active" && sessDay(s) >= aDay && sessDay(s) <= bDay).sort((a, b) => sessKey(a) - sessKey(b));
    const m = volByWeek(sessions), w1 = weekStart(bDay), w0 = w1 - 7, parts = [];
    for (const k of GROUPS) { const a = (m.get(w1) || {})[k] || 0, b = (m.get(w0) || {})[k] || 0, t = volumeTargets[k]; if (a || b || t[0] > 3) parts.push(`${k.replace("_delts", "Δ")} ${r1(b)}/${r1(a)} (${t[0]}-${t[1]})`); }
    const build = mx => { const L = [`Training ${isoOf(aDay)}..${isoOf(bDay)} (${inR.length} sessions; best set = weight x reps, sRPE = session RPE):`]; for (const s of inR) L.push(sessionLine(s, mx));
      L.push(`Hard sets/week, prev/this wk (target): ${parts.join(", ")}`); return L.join("\n"); };
    let t = build(9); if (t.length > 1500) t = build(5); if (t.length > 1500) t = build(3);
    return t.slice(0, 1500);
  }
  function aiPlanPrompt(nextWeekStart, sessions, recoveryDays, journalLines) {
    const ws = typeof nextWeekStart === "number" ? nextWeekStart : isoDay(String(nextWeekStart).slice(0, 10)), S = settings();
    const exam = isExamWeek(ws), ex = Object.entries(EXERCISES).filter(([id, d]) => Object.keys(d.muscles).length).map(([id, d]) => {
      let it = null; for (const T of Object.values(TEMPLATES)) { it = T.items.find(i => i.exId === id) || it; } return `${id} (${d.name}${d.kind === "fixedbar" ? ", fixed 20 kg bar" : ""}${it ? `, default ${it.sets}x${it.repLo}-${it.repHi}` : ""})`; });
    const rd = (recoveryDays || []).filter(r => r && r.recovery != null).slice(-14).map(r => Math.round(r.recovery)).join(",");
    const sys = "You are a hypertrophy coach planning next week's training for a 19-year-old male (" + Math.round((typeof store !== "undefined" && +store.settings.weight) || 82) + " kg, 183 cm) whose goal is bigger arms, shoulders and a wider upper body. " +
      "Schedule: Mon gym A (upper heavy), Tue home arms, Wed home light shoulders/back + core, Thu gym B (full body), Fri rest, Sat/Sun badminton. Home equipment: pull-up bar, dip bars, one fixed 20 kg barbell. " +
      "Use progressive overload (double progression), 10-20 hard sets/week for arms, side delts and upper back, and cut volume when recovery is low or exams are near. " +
      'Reply with ONLY one JSON object, no prose, no code fences: {"summary": string (max 40 words), "overrides": {"<exId>": {"sets"?: 1-8, "repLo"?: number, "repHi"?: number, "weight"?: kg number, "note"?: short string}}}. ' +
      "Use only these exIds: " + ex.join("; ") + ". Only include exercises you want to change from the default; an empty overrides object is fine.";
    const usr = [`Plan the week starting ${isoOf(ws)} (Monday).` + (exam ? ` EXAM WEEK (exams ${S.examStart} to ${S.examEnd}): maintenance volume (about 60% of sets), same weights, RPE cap 8, home sessions optional, protect sleep.` : ""),
      promptLines(ws - 14, ws - 1, sessions || []), rd ? `Daily recovery % (last 14 days, oldest first): ${rd}` : "No recovery data.",
      journalLines && journalLines.length ? "Journal highlights:\n" + (Array.isArray(journalLines) ? journalLines.join("\n") : journalLines) : "No journal notes.", "Return the JSON now."].join("\n\n");
    return [{ role: "system", content: sys }, { role: "user", content: usr }];
  }
  function parseAiPlan(text) {
    if (typeof text !== "string") return null;
    let t = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>[\s\S]*$/i, "").replace(/```(?:json)?/gi, "");
    const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) return null; t = t.slice(a, b + 1);
    let j; for (const c of [t, t.replace(/,\s*([}\]])/g, "$1").replace(/[“”]/g, '"')]) { try { j = JSON.parse(c); break; } catch (e) { } }
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    let ov = j.overrides || {}; if (Array.isArray(ov)) { const m = {}; for (const x of ov) if (x && x.exId) m[x.exId] = x; ov = m; }
    const out = {}, n = (v, lo, hi, int) => { v = num(v); if (v == null || v < lo || v > hi) return null; return int ? Math.round(v) : Math.round(v * 100) / 100; };
    if (typeof ov === "object") for (const [id, x] of Object.entries(ov)) {
      if (!EXERCISES[id] || !x || typeof x !== "object") continue; const o = {};
      const sets = n(x.sets, 1, 8, true), lo = n(x.repLo, 1, 30, true), hi = n(x.repHi, 1, 40, true), w = n(x.weight, 0, 300, false);
      if (sets != null) o.sets = sets; if (lo != null) o.repLo = lo; if (hi != null && (lo == null || hi >= lo)) o.repHi = hi; if (w != null && EXERCISES[id].kind !== "fixedbar") o.weight = w;
      if (typeof x.note === "string" && x.note.trim()) o.note = x.note.trim().slice(0, 140);
      if (Object.keys(o).length) out[id] = o;
    }
    const summary = typeof j.summary === "string" ? j.summary.trim().slice(0, 400) : "";
    if (!summary && !Object.keys(out).length) return null;
    return { summary, overrides: out };
  }

  return { GROUPS, EXERCISES, TEMPLATES, WEEK, volumeTargets, settings, isExamWeek, planFor, suggest, deloadCheck, e1rm, bestSet, exerciseSeries, weeklyVolume,
    matchWatch, reviewOf, watchHistory, promptLines, aiPlanPrompt, parseAiPlan, dayNum: isoDay, dayIso: isoOf, dow: dowOf, weekStart };
})();
