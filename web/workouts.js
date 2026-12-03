"use strict";
/* Watch Coach: Workouts tab (plan, live logging, review, history, progress) + Today card.
   Uses Program (pure logic), Cloud (docs: sessions, plans) and app.js globals only inside functions. */
const Workouts = (() => {
  const PR = Program, D1 = 1440;
  const LSG = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const LSS = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { } };
  const r1 = v => Math.round(v * 10) / 10;
  const num = v => { const x = parseFloat(String(v == null ? "" : v).replace(",", ".")); return isFinite(x) ? x : null; };
  const kg = w => (+(+w).toFixed(2)) + " kg";
  const rng = (a, b) => a === b ? String(a) : a + "–" + b;
  const durTxt = m => { m = Math.round(m); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min"; };
  const fmtClock = sec => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };
  const sDay = s => s.day ? PR.dayNum(s.day) : Math.floor((s.startWall || 0) / D1);
  const isDone = s => s && s.done !== false && s.reps > 0;
  const allSessions = () => Cloud.all("sessions").filter(s => s && s.id && Array.isArray(s.exercises));
  const doneList = () => allSessions().filter(s => s.status === "done");
  // A session counts as started once a set is logged; opening the screen alone is a preview. Unstarted ones older than 2 h are dropped.
  const started = s => !!(s && (s.startedAt || (s.exercises || []).some(x => (x.sets || []).some(y => y.done))));
  const activeOne = () => allSessions().filter(s => { if (s.status !== "active") return false; if (!started(s) && Date.now() - (+String(s.id).slice(2) || 0) > 7200000 && (!live || live.id !== s.id)) { Cloud.del("sessions", s.id); return false; } return true; }).sort((a, b) => b.startWall - a.startWall)[0] || null;
  const monIso = d => PR.dayIso(PR.weekStart(d));
  const shortT = { gymA: "Gym A", homeArms: "Arms", homeLight: "Light", gymB: "Gym B", mobility: "Mob.", badminton: "Badm." };
  const MODE = {
    green: { word: "Push day", cls: "good", ic: "arrow-up" },
    yellow: { word: "Normal day", cls: "warn", ic: "minus" },
    red: { word: "Easy day", cls: "bad", ic: "trending-down" },
    exam: { word: "Exam week", cls: "", ic: "clipboard-check" },
  };
  const modeOf = m => MODE[m] || MODE.yellow;
  const ACT = { walk: ["Walk", "person-standing"], run: ["Run", "footprints"], cycle: ["Cycle", "bike"], badminton: ["Badminton", "activity"], other: ["Other", "heart-pulse"] };
  const actIcon = s => (ACT[s.activity] || ACT.other)[1];
  const hasDist = a => a === "walk" || a === "run" || a === "cycle";
  const isAct = s => !!(s && s.kind === "activity");
  const paceTxt = (min, km) => { const t = Math.round(min / km * 60); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
  // home sessions have no weights: bodyweight exercises progress by reps, never added kg
  const noLoadOf = d => !!(d && d.templateId && (PR.TEMPLATES[d.templateId] || {}).where === "home");
  // ExAnim (exercise-anim.js) may be missing or lack an exercise: always fall back gracefully.
  const hasAnim = id => { try { return typeof ExAnim !== "undefined" && !!ExAnim.has(id); } catch (e) { return false; } };
  const thumbHTML = id => { let s = ""; if (hasAnim(id)) { try { s = ExAnim.thumb(id) || ""; } catch (e) { } } return `<span class="wk-th${s ? "" : " none"}" aria-hidden="true">${s || ico("dumbbell")}</span>`; };
  const animBox = (id, cls) => hasAnim(id) ? `<span class="wk-an ${cls}" data-anim="${esc(id)}" aria-hidden="true"></span>` : "";
  const stopAll = bag => { while (bag.length) { try { bag.pop().stop(); } catch (e) { } } };
  function mountIn(scope, bag) { if (!scope || typeof ExAnim === "undefined") return; scope.querySelectorAll("[data-anim]").forEach(el => { if (el.closest("[hidden]")) return; try { const h = ExAnim.mount(el, el.dataset.anim, {}); if (h) bag.push(h); } catch (e) { } }); }
  const TPLS = ["gymA", "gymB", "homeArms", "homeLight", "mobility"];

  let view = LSG("wk.view"); if (!["plan", "history", "progress"].includes(view)) view = "plan";
  let root = null, histN = 20, progEx = null, chg = false, ai = {}, live = null, rev = null, wlCache = null, pOpen = -1, anims = [], entered = {}, hrCtx = null;

  // ───────────────────────── plan
  function planOpts(d) {
    const D = C && C.byDay.get(d);
    return { recovery: D && D.recovery != null ? D.recovery : null, history: doneList(), planDoc: Cloud.get("plans", "week-" + monIso(d)),
      recoveryDays: C ? C.days.slice(-30).map(x => ({ d: x.d, recovery: x.recovery })) : [] };
  }
  function tplOverride(d) { try { const o = JSON.parse(LSG("wk.tpl") || "null"); return o && o.d === d && TPLS.includes(o.t) ? o.t : null; } catch (e) { return null; } }
  function todayPlan() {
    const d = today(), o = planOpts(d), t = tplOverride(d), dflt = PR.WEEK[PR.dow(d)];
    if (t && t !== dflt) { const i = PR.WEEK.indexOf(t); if (i >= 0) { const p = PR.planFor(PR.weekStart(d) + i, o); p.day = d; p.changed = true; return p; } }
    return PR.planFor(d, o);
  }
  const wTxt = it => { const k = PR.EXERCISES[it.exId].kind; return k === "fixedbar" ? PR.settings().barKg + " kg bar" : it.weight > 0 ? kg(it.weight) : k === "bodyweight" ? "bodyweight" : "pick a weight"; };
  const incOf = exId => { const e = PR.EXERCISES[exId]; return e && e.inc > 0 ? e.inc : 2.5; };

  function lastSets(exId, hist) {
    let best = null;
    for (const s of hist) { const ex = s.exercises.find(e => e.exId === exId && (e.sets || []).some(isDone)); if (ex && (!best || s.startWall > best.s.startWall)) best = { s, ex }; }
    return best ? best.ex.sets.filter(isDone) : null;
  }
  function startSession(p) {
    const hist = doneList(), t = nowWall(), D = C && C.byDay.get(today());
    const doc = { id: "s-" + Date.now(), day: iso(Math.floor(t / D1)), templateId: p.templateId, title: p.title, status: "active", startWall: t, endWall: null, startedAt: null,
      recoveryAtStart: D && D.recovery != null ? Math.round(D.recovery) : null, mode: p.mode,
      exercises: p.items.map(it => {
        const prev = lastSets(it.exId, hist), w = it.weight > 0 ? it.weight : null;
        const sets = Array.from({ length: it.sets }, (_, i) => { let reps = it.repLo; if (prev) reps = clamp(prev[Math.min(i, prev.length - 1)].reps, it.repLo, it.repHi); return { w, reps, rpe: null, done: false, at: null }; });
        return { exId: it.exId, name: it.name, hint: it.suggestion, target: { sets: it.sets, repLo: it.repLo, repHi: it.repHi, restSec: it.restSec, weight: w }, sets };
      }), notes: "", sessionRpe: null, watch: null };
    Cloud.put("sessions", doc.id, doc);
    return doc;
  }

  // ───────────────────────── watch matching & review data
  function matchFor(s, W) {
    const used = new Set(); for (const o of allSessions()) if (o.id !== s.id && o.watch) used.add(o.watch.s + "|" + (o.watch.src || ""));
    const m = PR.matchWatch(s, W.filter(w => !used.has(w[0] + "|" + (w[3] || ""))));
    return m ? { s: m[0], e: m[1], type: m[2], src: m[3] } : null;
  }
  function matchOne(s) {
    if (s.imported) return null; if (s.watch) return s.watch; if (s.status !== "done" || s.endWall == null) return null;
    const W = Object.values(store.samples.W || {}); if (!W.length) return null;
    const w = matchFor(s, W); if (w) { s.watch = w; Cloud.put("sessions", s.id, s); }
    return w;
  }
  // No watch workout record (iOS Shortcuts can't read workouts on this phone): use the session's own Start/Finish times.
  function appWin(s) { return s && s.status === "done" && s.endWall != null && s.endWall > s.startWall ? { s: s.startWall, e: s.endWall, type: "Start to Finish in the app", src: "app" } : null; }
  function winFor(s) { return matchOne(s) || appWin(s); }
  function hasHR(w) { try { return reviewFor(w).readings > 0; } catch (e) { return false; } }
  function onNewData() { barSync(); for (const s of doneList()) { try { matchOne(s); } catch (e) { } } if (rev) paintRev(); }
  function hrFor(day) { const pts = []; for (const d of [day - 1, day, day + 1]) { const x = C && C.byDay.get(d); if (x) pts.push(...x.raw.hr); } return pts.sort((a, b) => a[0] - b[0]); }
  function reviewFor(w) {
    const day = Math.floor(w.s / D1), Dd = (C && C.byDay.get(day)) || {};
    return PR.reviewOf({ s: w.s, e: w.e }, hrFor(day), { rest: Dd.restUsed, maxHR: C.maxHR, male: C.male, weight: store.settings.weight, age: C.age });
  }
  const stats = s => { let sets = 0, vol = 0; for (const ex of s.exercises) for (const x of ex.sets || []) if (isDone(x)) { sets++; vol += (+x.w > 0 ? +x.w : 0) * x.reps; } return { sets, vol: Math.round(vol), exs: s.exercises.filter(e => (e.sets || []).some(isDone)).length }; };
  const durMin = s => s.endWall != null ? Math.max(1, Math.round(s.endWall - s.startWall)) : Math.max(0, Math.round(nowWall() - s.startWall));
  function prsOf(s) {
    const prior = doneList().filter(x => x.id !== s.id && x.startWall < s.startWall), out = [];
    for (const ex of s.exercises) {
      const b = PR.bestSet((ex.sets || []).filter(isDone)); if (!b) continue;
      let pe = null, pr = null;
      for (const p of prior) for (const e2 of p.exercises) if (e2.exId === ex.exId) { const pb = PR.bestSet((e2.sets || []).filter(isDone)); if (!pb) continue; if (pb.e1rm != null) pe = Math.max(pe == null ? 0 : pe, pb.e1rm); pr = Math.max(pr == null ? 0 : pr, pb.reps); }
      if (b.e1rm != null && pe != null && b.e1rm > pe + 0.05) out.push({ name: ex.name, text: `${b.w ? kg(b.w) + " × " : ""}${b.reps}`, gain: `+${r1(b.e1rm - pe)} kg est. 1RM` });
      else if (b.e1rm == null && pr != null && b.reps > pr) out.push({ name: ex.name, text: `${b.reps} reps`, gain: `+${b.reps - pr} reps` });
    }
    return out;
  }
  function setsText(ex) {
    const sets = (ex.sets || []).filter(isDone); if (!sets.length) return ex.skipped ? "Skipped" : "No sets logged";
    const g = []; for (const x of sets) { const k = (x.w || 0) + "x" + x.reps; const l = g[g.length - 1]; if (l && l.k === k) l.n++; else g.push({ k, n: 1, w: x.w, reps: x.reps }); }
    return g.map(o => `${o.n > 1 ? o.n + " × " : ""}${o.w > 0 ? kg(o.w) + " × " : ""}${o.reps}${o.w > 0 ? "" : " reps"}`).join(", ");
  }

  // ───────────────────────── Plan view
  function chip(m) { const o = modeOf(m); return `<span class="chip wk-chip ${o.cls}">${ico(o.ic, "sm")}${esc(o.word)}</span>`; }
  function planRow(it, i) {
    const open = i === pOpen;
    return `<div class="wk-pex${open ? " open" : ""}" data-i="${i}"><button class="wk-prow" data-a="plx" data-i="${i}" aria-expanded="${open}">${thumbHTML(it.exId)}<span class="wk-pn"><b>${esc(it.name)}</b><small>${it.sets} × ${rng(it.repLo, it.repHi)} · ${esc(wTxt(it))}</small></span>${ico("chevron-down", "sm")}</button><div class="wk-pb"${open ? "" : " hidden"}>${animBox(it.exId, "big")}<p>${esc(it.suggestion)}</p><p class="muted">${esc(it.cue)}</p></div></div>`;
  }
  function planHTML() {
    const d = today(), p = todayPlan(), act = activeOne(), sessions = allSessions(), totSets = p.items.reduce((a, it) => a + it.sets, 0);
    let h = "";
    if (act) h += `<section class="card wk-resume"><div class="wk-t-title sm">${esc(act.title)}</div><p class="small sec" style="margin:4px 0 0">${isAct(act) ? "Activity in progress · " + durTxt(durMin(act)) : "Session in progress · " + (started(act) ? durTxt(durMin(act)) : "not started") + " · " + stats(act).sets + " sets logged"}</p><button class="btn primary wk-go" data-a="resume" data-id="${esc(act.id)}">${ico("play")}Resume session</button></section>`;
    h += `<section class="card wk-hero" aria-label="Today's plan"><div class="wk-hrow"><div class="row" style="gap:6px">${chip(p.mode)}${p.deload && p.deload.due && p.mode !== "exam" ? `<span class="chip wk-chip warn">${ico("rotate-ccw", "sm")}Deload week</span>` : ""}${p.changed ? `<span class="chip wk-chip">Changed from plan</span>` : ""}</div><button class="btn sm ghost" data-a="change" aria-expanded="${chg}">${ico("pencil", "sm")}Change</button></div>`;
    if (chg) h += `<div class="wk-tpls" role="group" aria-label="Choose a session for today">${TPLS.map(t => `<button class="mchip ${p.templateId === t ? "on" : ""}" data-a="tpl" data-t="${t}">${esc(shortT[t] === "Mob." ? "Mobility" : PR.TEMPLATES[t].title.split(" ·")[0])}</button>`).join("")}</div>`;
    h += `<h2 class="wk-t-title">${esc(p.title)}</h2>`;
    if (p.items.length) h += `<div class="wk-stats"><div><b>${p.minutes}</b><span>min</span></div><div><b>${p.items.length}</b><span>exercises</span></div><div><b>${totSets}</b><span>sets</span></div></div>`;
    h += `<p class="small sec wk-note">${esc(p.modeNote)}</p>`;
    const wp = Cloud.get("plans", "week-" + monIso(d)); if (wp && wp.summary) h += `<p class="small muted wk-note">This week's plan (${wp.source === "ai" ? "AI" : "manual"}): ${esc(wp.summary)}</p>`;
    if (p.items.length) {
      if (act) h += `<p class="small muted" style="margin:14px 0 0">Finish or resume the session in progress first.</p>`;
      else h += `<button class="btn primary wk-go" data-a="start">${ico("play")}Start session</button>`;
      h += `<div class="wk-plist">${p.items.map(planRow).join("")}</div>`;
    } else h += `<p class="small muted" style="margin:10px 0 0">Nothing to lift today. Use Change to train anyway.</p>`;
    h += `</section>`;
    if (!act) h += `<div class="wk-otherrow"><button class="btn wk-ai" data-a="other">${ico("plus")}Start a workout</button><p class="small muted">Another session, an empty workout, or a walk, run or ride.</p></div>`;
    // week strip
    const ws = PR.weekStart(d), doneDays = new Set(sessions.filter(s => s.status === "done").map(sDay));
    h += `<section class="card" aria-label="This week"><div class="card-h"><h2>This week</h2><span class="aside">${esc(fmtShort(ws))} – ${esc(fmtShort(ws + 6))}</span></div><div class="wk-week">`;
    for (let i = 0; i < 7; i++) {
      const day = ws + i, tid = PR.WEEK[i], isD = doneDays.has(day);
      h += `<div class="wk-day ${day === d ? "today" : ""} ${isD ? "done" : ""}"${day === d ? ' aria-current="date"' : ""}><b>${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}</b><span>${shortT[tid]}</span><i class="tk">${isD ? ico("check", "sm") + `<span class="sr">done</span>` : `<span class="sr">not done</span>`}</i></div>`;
    }
    h += `</div></section>`;
    // AI plan
    const nm = PR.weekStart(d) + 7, nmIso = PR.dayIso(nm), np = Cloud.get("plans", "week-" + nmIso);
    h += `<section class="card" aria-label="Next week"><div class="card-h"><h2>Next week</h2><span class="aside">from ${esc(fmtShort(nm))}</span></div>`;
    if (ai.busy) h += `<div class="skel"></div><div class="skel" style="width:70%"></div><p class="small muted" style="margin:6px 0 0">Planning with AI. This takes up to a minute.</p>`;
    else if (ai.res) {
      const ov = Object.entries(ai.res.overrides);
      h += `<p class="small" style="margin:0 0 8px">${esc(ai.res.summary || "No summary.")}</p>`;
      h += ov.length ? `<ul class="wk-ov">${ov.map(([id, o]) => `<li><b>${esc(PR.EXERCISES[id].name)}</b><span>${[o.sets != null ? o.sets + " sets" : "", o.repLo != null || o.repHi != null ? "reps " + (o.repLo != null ? o.repLo : "") + (o.repHi != null ? "–" + o.repHi : "") : "", o.weight != null ? kg(o.weight) : ""].filter(Boolean).join(" · ")}${o.note ? `<em>${esc(o.note)}</em>` : ""}</span></li>`).join("")}</ul>` : `<p class="small muted" style="margin:0 0 8px">No changes to the default week.</p>`;
      h += `<div class="row" style="margin-top:12px"><button class="btn primary" data-a="aiapply">Apply to next week</button><button class="btn" data-a="aino">Discard</button></div>`;
    } else {
      if (np) h += `<p class="small sec" style="margin:0 0 12px">${np.source === "ai" ? "AI plan saved" : "Plan saved"}: ${esc(np.summary || "custom changes")}</p>`;
      else h += `<p class="small muted" style="margin:0 0 12px">The default week is used unless you plan changes. The AI reads your sessions, recovery and check-ins.</p>`;
      if (ai.err) h += `<p class="small" style="margin:0 0 12px;color:var(--critical-t)">${esc(ai.err)}</p>`;
      h += `<button class="btn wk-ai" data-a="ai">${ico("sparkles")}${np ? "Plan again with AI" : "Plan next week with AI"}</button>`;
    }
    h += `</section>`;
    return h;
  }
  async function runAI() {
    const nm = PR.weekStart(today()) + 7, nmIso = PR.dayIso(nm);
    ai = { busy: true }; if (view === "plan") render();
    try {
      const rd = C ? C.days.slice(-14).map(x => ({ d: x.d, recovery: x.recovery })) : [];
      const jl = J() ? safe(() => Journal.promptLines(today() - 13, today()), "") : "";
      const r = await askAI(PR.aiPlanPrompt(nmIso, doneList(), rd, jl), "report");
      if (r.pending) throw new Error("The AI can't run here. Add a sync key in Settings to use cloud AI.");
      const parsed = PR.parseAiPlan(r.text);
      if (!parsed) throw new Error("The AI's answer couldn't be read. Try again.");
      ai = { res: parsed, mon: nmIso };
    } catch (e) { ai = { err: (e && e.message) || "The AI isn't available right now." }; }
    if (view === "plan" && root) render();
  }
  function applyAI() {
    if (!ai.res) return; const id = "week-" + ai.mon;
    Cloud.put("plans", id, { id, weekStart: ai.mon, source: "ai", summary: ai.res.summary, overrides: ai.res.overrides });
    ai = {}; toast("Next week's plan saved"); render();
  }

  // ───────────────────────── History view
  function histHTML() {
    const ss = doneList(), wl = C ? PR.watchHistory(C, allSessions()) : [];
    const items = [...ss.map(s => ({ t: s.startWall, s })), ...wl.map(w => ({ t: w.s, w }))].sort((a, b) => b.t - a.t);
    if (!items.length) return `<section class="card empty">${ico("dumbbell")}<h3>No sessions yet</h3><p>Log a gym or home session in the Plan tab. Watch workouts such as badminton show up here after a sync.</p><button class="btn wk-ai" data-a="past">${ico("plus")}Log a past session</button></section>`;
    let h = `<section class="card"><div class="card-h"><h2>History</h2><span class="aside">${ss.length} logged</span></div><button class="btn wk-ai wk-past-b" data-a="past">${ico("plus")}Log a past session</button>`;
    const sv = v => v != null ? `<span class="wk-sv"><b>${v.toFixed(1)}</b><small>strain</small></span>` : "";
    for (const it of items.slice(0, histN)) {
      if (it.s) {
        const s = it.s, st = stats(s); let v = null; try { const ww = s.watch || appWin(s); if (ww && C) v = reviewFor(ww).strain; } catch (e) { }
        if (isAct(s)) { const km = s.distanceKm > 0 ? s.distanceKm : null; h += `<button class="dayrow" data-a="review" data-id="${esc(s.id)}"><span class="gl wk-gl act">${ico(actIcon(s))}</span><span class="tx"><b>${esc(s.title)}</b>${esc(fmtDay(sDay(s)))} · ${hm(s.startWall)} · ${durTxt(durMin(s))}<br>${km ? r1(km) + " km" + (hasDist(s.activity) ? " · " + paceTxt(durMin(s), km) + " /km" : "") : "Activity"}</span>${sv(v)}<span class="ch">${ico("chevron-right")}</span></button>`; continue; }
        h += `<button class="dayrow" data-a="review" data-id="${esc(s.id)}"><span class="gl wk-gl">${ico("dumbbell")}</span><span class="tx"><b>${esc(s.title)}</b>${s.imported ? esc(fmtDay(sDay(s))) + " · " + (s.backfill ? "Back-filled" : "Imported") : esc(fmtDay(sDay(s))) + " · " + hm(s.startWall) + " · " + durTxt(durMin(s))}<br>${st.sets} sets${st.vol ? " · " + fmtN(st.vol) + " kg" : ""}</span>${sv(v)}<span class="ch">${ico("chevron-right")}</span></button>`;
      } else {
        const w = it.w;
        h += `<button class="dayrow" data-a="wreview" data-k="${esc(w.s + "|" + (w.src || ""))}"><span class="gl wk-gl watch">${ico("activity")}</span><span class="tx"><b>${esc(w.type || "Workout")}</b>${esc(fmtDay(w.day))} · ${hm(w.s)} · ${durTxt(w.e - w.s)}<br>Watch only</span>${sv(w.review.strain)}<span class="ch">${ico("chevron-right")}</span></button>`;
      }
    }
    if (items.length > histN) h += `<button class="more" data-a="more">Show more</button>`;
    return h + `</section>`;
  }

  // ───────────────────────── personal bests (trophies). Same rule as the strength chart: a session whose
  // estimated 1RM (or best reps for bodyweight moves) beats every earlier session of that exercise.
  let pbAll = false;
  function pbData() {
    const hist = doneList(), out = [];
    for (const id of Object.keys(PR.EXERCISES)) {
      const ser = PR.exerciseSeries(id, hist); if (!ser.length) continue;
      const bwk = PR.EXERCISES[id].kind === "bodyweight", useE = bwk ? ser.every(p => p.e1rm != null) : ser.some(p => p.e1rm != null);
      const pts = ser.filter(p => useE ? p.e1rm != null : p.best && p.best.reps).map(p => ({ d: p.d, v: useE ? p.e1rm : p.best.reps, best: p.best }));
      if (!pts.length) continue;
      let run = -1, top = null; const events = [];
      pts.forEach((p, i) => { if (i > 0 && p.v > run + 0.049) events.push({ id, d: p.d, v: p.v, prev: run, best: p.best, useE }); if (p.v > run) { run = p.v; top = p; } });
      out.push({ id, name: PR.EXERCISES[id].name, useE, bwk, top, events, n: pts.length, first: pts[0] });
    }
    return out;
  }
  const pbVal = (x, v) => x.useE ? r1(v) + " kg" : Math.round(v) + " reps";
  const pbSet = (b, bwk) => b ? (b.w ? (bwk ? "+" : "") + kg(b.w) + " × " + b.reps : b.reps + " reps") : "";
  // for the coach / Trends: PBs set between days a and b, and how many lifting sessions there were
  function pbSummary(a, b) {
    const all = pbData(), pbs = [];
    for (const x of all) for (const e of x.events) if (e.d >= a && e.d <= b) pbs.push({ name: x.name, d: e.d, text: `${pbVal(x, e.v)}${x.useE ? " est. 1RM" : ""} (+${x.useE ? r1(e.v - e.prev) + " kg" : Math.round(e.v - e.prev) + " reps"})`, set: pbSet(e.best, x.bwk) });
    const sessions = doneList().filter(s => !isAct(s) && sDay(s) >= a && sDay(s) <= b).length;
    const lastPB = Math.max(-1, ...all.flatMap(x => x.events.map(e => e.d)));
    return { pbs: pbs.sort((p, q) => q.d - p.d), sessions, lastPB: lastPB >= 0 ? lastPB : null };
  }
  function pbHTML() {
    const all = pbData(); if (!all.length) return "";
    const t = today(), evs = all.flatMap(x => x.events), n30 = evs.filter(e => e.d > t - 30).length;
    const list = all.slice().sort((p, q) => (q.events.length ? q.events[q.events.length - 1].d : q.top.d) - (p.events.length ? p.events[p.events.length - 1].d : p.top.d));
    const shown = pbAll ? list : list.slice(0, 6);
    const tile = x => {
      const lastEv = x.events[x.events.length - 1], fresh = lastEv && lastEv.d > t - 14;
      return `<button class="pbt${fresh ? " fresh" : ""}" data-a="pex" data-x="${x.id}" data-scroll="1"><span class="tr">${ico("trophy")}</span><span class="nm">${esc(x.name)}</span><b>${esc(pbSet(x.top.best, x.bwk) || pbVal(x, x.top.v))}</b><span class="mt">${x.useE ? `est. 1RM ${r1(x.top.v)} kg · ` : ""}${esc(fmtShort(x.top.d))}</span>${fresh ? `<span class="chip warn nw">New</span>` : ""}${x.events.length ? `<span class="mt">${x.events.length} PB${x.events.length > 1 ? "s" : ""} · +${x.useE ? r1(x.top.v - x.first.v) + " kg" : Math.round(x.top.v - x.first.v) + " reps"} since ${esc(fmtShort(x.first.d))}</span>` : `<span class="mt">first session logged</span>`}</button>`;
    };
    return `<section class="card wk-pbs" aria-label="Personal bests"><div class="card-h"><h2>Personal bests</h2><span class="aside">${n30} in the last 30 days</span></div>
      <div class="readout" id="pbRead" aria-live="polite"></div><div class="chart" id="pbChart"></div>
      <div class="pbgrid">${shown.map(tile).join("")}</div>${list.length > 6 ? `<button class="more" data-a="pball" style="margin-top:8px">${pbAll ? "Show fewer" : `Show all ${list.length} exercises`}</button>` : ""}
      <p class="micro muted" style="margin:10px 0 0">A PB is a session where your estimated 1-rep max (from weight × reps) beats every earlier session. Steady PBs mean training and recovery are in balance; long stalls while training often mean too little sleep, food or rest.</p></section>`;
  }
  // PBs per week, last 16 weeks, with a scrubber listing that week's PBs
  function wirePB() {
    const el = root && root.querySelector("#pbChart"); if (!el) return;
    const all = pbData(), t = today(), mon = d => d - ((dayDate(d).getUTCDay() + 6) % 7), w0 = mon(t) - 15 * 7;
    const wk = Array.from({ length: 16 }, (_, i) => ({ a: w0 + i * 7, list: [] }));
    for (const x of all) for (const e of x.events) { const i = Math.floor((e.d - w0) / 7); if (i >= 0 && i < 16) wk[i].list.push({ x, e }); }
    const W = Math.max(280, el.clientWidth || 320), H = 120, P = { l: 28, r: 6, t: 8, b: 22 }, mx = Math.max(2, ...wk.map(w => w.list.length));
    const slot = (W - P.l - P.r) / 16, y = v => P.t + (H - P.t - P.b) * (1 - v / mx), bw = Math.min(16, slot * .62);
    let s = svgEl(W, H, "Personal bests per week") + axisY(W, P, y, [0, mx], v => v);
    wk.forEach((w, i) => { const n = w.list.length; if (n) s += `<path d="${barPath(P.l + i * slot + (slot - bw) / 2, y(n), bw, y(0) - y(n), 4)}" fill="var(--warning)"/>`; });
    [0, 5, 10, 15].forEach(i => s += `<text x="${P.l + i * slot + slot / 2}" y="${H - 5}" text-anchor="middle" font-size="11" fill="var(--text-muted)">${esc(fmtShort(wk[i].a))}</text>`);
    s += `<rect class="hl" y="${P.t}" width="${slot}" height="${H - P.t - P.b}" rx="4" fill="var(--text-primary)" opacity=".07" visibility="hidden"/><rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg>`;
    el.innerHTML = s;
    const svg = el.querySelector("svg"), hl = svg.querySelector(".hl"), rd = root.querySelector("#pbRead");
    const tot = wk.reduce((a, w) => a + w.list.length, 0);
    const def = () => { hl.setAttribute("visibility", "hidden"); rd.innerHTML = `<span><b>${tot}</b> PB${tot === 1 ? "" : "s"} in 16 weeks</span><span class="hint">Drag to see each week</span>`; };
    const show = e => { const r = svg.getBoundingClientRect(), i = clamp(Math.floor(((e.clientX - r.left) * W / r.width - P.l) / slot), 0, 15), w = wk[i];
      hl.setAttribute("x", P.l + i * slot); hl.setAttribute("visibility", "visible");
      rd.innerHTML = `<span class="rv">${w.list.length}</span><span>week of <b>${esc(fmtShort(w.a))}</b></span>${w.list.length ? `<span class="muted pbw">${esc(w.list.map(({ x, e }) => `${x.name} ${pbVal(x, e.v)}`).join(" · "))}</span>` : `<span class="muted">no PBs</span>`}`; };
    def();
    svg.addEventListener("pointerdown", show); svg.addEventListener("pointermove", e => { if (e.buttons || e.pointerType === "mouse") show(e); });
    svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") def(); });
  }

  // ───────────────────────── Progress view
  const ORDER = ["biceps", "triceps", "side_delts", "rear_delts", "back", "chest", "front_delts", "forearms", "quads", "hamstrings", "glutes", "core", "calves"];
  const GN = { side_delts: "Side delts", rear_delts: "Rear delts", front_delts: "Front delts" };
  const gName = g => GN[g] || g[0].toUpperCase() + g.slice(1);
  function progData() {
    const hist = doneList(), list = [];
    for (const id of Object.keys(PR.EXERCISES)) { if (!Object.keys(PR.EXERCISES[id].muscles).length) continue; const ser = PR.exerciseSeries(id, hist); if (ser.length) list.push({ id, ser, last: ser[ser.length - 1].d }); }
    return list.sort((a, b) => b.last - a.last);
  }
  function progHTML() {
    const list = progData(), hist = doneList();
    let h = pbHTML() + `<section class="card" id="wkStrength" aria-label="Exercise progress"><div class="card-h"><h2>Strength</h2><span class="aside">estimated 1RM</span></div>`;
    if (!list.length) h += `<div class="ph">Log sessions to see how your lifts progress.</div>`;
    else {
      if (!list.some(x => x.id === progEx)) progEx = list[0].id;
      h += `<div class="chips" role="group" aria-label="Exercise">${list.map(x => `<button class="mchip ${x.id === progEx ? "on" : ""}" data-a="pex" data-x="${x.id}" aria-pressed="${x.id === progEx}">${esc(PR.EXERCISES[x.id].name)}</button>`).join("")}</div>`;
      h += `<div class="readout wk-read" id="wkRead" aria-live="polite"></div><div class="chart" id="wkChart"></div><div class="legend wk-lg"><span><i class="ln"></i>Estimated 1RM</span><span><i class="pr"></i>New best</span></div><div class="sumrow wk-sum" id="wkSum"></div><details class="wk-tab"><summary>Show as table</summary><div class="tablewrap" id="wkTab"></div></details>`;
    }
    h += `</section>`;
    const wv = PR.weeklyVolume(hist, 2), cur = (wv[1] || {}).groups || {}, prev = (wv[0] || {}).groups || {};
    let mx = 20; for (const g of ORDER) mx = Math.max(mx, PR.volumeTargets[g][1], cur[g] || 0, prev[g] || 0); mx = Math.ceil(mx / 5) * 5;
    h += `<section class="card" aria-label="Weekly sets per muscle"><div class="card-h"><h2>Weekly sets</h2><span class="aside">hard sets per muscle</span></div>
      <div class="legend"><span><i style="background:var(--accent)"></i>This week</span><span><i class="tick"></i>Last week</span><span><i class="band"></i>Target range</span></div><div class="wk-vol">`;
    for (const g of ORDER) {
      const t = PR.volumeTargets[g], c = cur[g] || 0, p = prev[g] || 0, st = c < t[0] ? "below" : c > t[1] ? "above" : "in range";
      h += `<div class="vrow"><span class="vl">${gName(g)}<small class="${st === "in range" ? "ok" : ""}">${st === "in range" ? ico("check", "sm") : ""}${st}</small></span><span class="vt" role="img" aria-label="${gName(g)}: ${r1(c)} sets this week, ${r1(p)} last week, target ${t[0]} to ${t[1]}"><i class="band" style="left:${t[0] / mx * 100}%;width:${(t[1] - t[0]) / mx * 100}%"></i><i class="b cur" style="width:${Math.min(100, c / mx * 100)}%"></i>${p > 0 ? `<i class="pv" style="left:${Math.min(99, p / mx * 100)}%"></i>` : ""}</span><span class="vv">${r1(c)}<small>${t[0]}–${t[1]}</small></span></div>`;
    }
    return h + `</div></section>`;
  }
  function wireProgress() {
    const el = root && root.querySelector("#wkChart"); if (!el) return;
    const ser = PR.exerciseSeries(progEx, doneList()); if (!ser.length) return;
    const bwk = (PR.EXERCISES[progEx] || {}).kind === "bodyweight", useE = bwk ? ser.every(p => p.e1rm != null) : ser.some(p => p.e1rm != null), pts = ser.filter(p => useE ? p.e1rm != null : p.best && p.best.reps).map(p => ({ d: p.d, v: useE ? p.e1rm : p.best.reps, best: p.best }));
    if (!pts.length) return;
    const lg = root.querySelector(".wk-lg span"); if (lg && lg.lastChild) lg.lastChild.textContent = useE ? "Estimated 1RM" : "Best reps";
    let run = -1; pts.forEach((p, i) => { p.pr = i > 0 && p.v > run + 0.049; run = Math.max(run, p.v); });
    const fmtV = v => (useE ? r1(v) + " kg" : Math.round(v) + " reps");
    const W = Math.max(280, el.clientWidth || 320), H = 190, P = { l: 40, r: 14, t: 18, b: 26 };
    let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)); const span = Math.max(hi - lo, useE ? 5 : 2);
    const step = span > 40 ? 10 : span > 16 ? 5 : span > 8 ? 2 : 1; lo = Math.max(0, Math.floor((lo - span * .15) / step) * step); hi = Math.ceil((hi + span * .15) / step) * step;
    const d0 = pts[0].d, d1 = pts[pts.length - 1].d, x = d => d1 === d0 ? (P.l + W - P.r) / 2 : P.l + (d - d0) / (d1 - d0) * (W - P.l - P.r), y = v => P.t + (H - P.t - P.b) * (1 - (v - lo) / (hi - lo || 1));
    const ticks = [lo, Math.round((lo + hi) / 2), hi], last = pts[pts.length - 1], base = y(lo);
    let s = svgEl(W, H, `${PR.EXERCISES[progEx].name} ${useE ? "estimated one-rep max" : "best reps"} over time`) + axisY(W, P, y, ticks, v => Math.round(v));
    const line = pts.map((p, i) => (i ? "L" : "M") + x(p.d).toFixed(1) + "," + y(p.v).toFixed(1)).join("");
    if (pts.length > 1) s += `<path d="${line}L${x(d1).toFixed(1)},${base}L${x(d0).toFixed(1)},${base}Z" fill="var(--accent)" opacity=".1"/>`;
    s += `<path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    pts.forEach(p => { if (!p.pr && p !== last) s += `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="3.5" fill="var(--accent)" stroke="var(--surface-1)" stroke-width="2"/>`; });
    pts.forEach(p => { if (p.pr) s += `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="5.5" fill="var(--warning)" stroke="var(--surface-1)" stroke-width="2"/>`; });
    s += `<circle cx="${x(last.d)}" cy="${y(last.v)}" r="${last.pr ? 6.5 : 5.5}" fill="${last.pr ? "var(--warning)" : "var(--accent)"}" stroke="var(--surface-1)" stroke-width="2.5"/>`;
    const ly = y(last.v) - 12 < P.t - 4 ? y(last.v) + 22 : y(last.v) - 12;
    s += `<text x="${Math.min(W - 4, x(last.d) + 4)}" y="${ly}" text-anchor="end" font-size="13" font-weight="650" fill="var(--text-primary)">${fmtV(last.v)}</text>`;
    s += `<text x="${P.l}" y="${H - 6}" font-size="12" fill="var(--text-muted)">${esc(fmtShort(d0))}</text>`;
    if (d1 > d0) s += `<text x="${W - P.r}" y="${H - 6}" text-anchor="end" font-size="12" fill="var(--text-muted)">${esc(fmtShort(d1))}</text>`;
    s += `<line class="xh" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-muted)" stroke-dasharray="3 3" visibility="hidden"/><rect x="${P.l - 10}" y="0" width="${W - P.l - P.r + 20}" height="${H}" fill="transparent"/></svg>`;
    el.innerHTML = s;
    const svg = el.querySelector("svg"), xh = svg.querySelector(".xh"), rd = root.querySelector("#wkRead");
    const show = i => { const p = pts[i]; xh.setAttribute("x1", x(p.d)); xh.setAttribute("x2", x(p.d)); xh.setAttribute("visibility", "visible");
      rd.innerHTML = `<span class="rv">${fmtV(p.v)}</span><span class="rm">${p.pr ? `<em class="wk-prtag">${ico("trophy", "sm")}New best</em>` : ""}<span>${p.best && p.best.w ? "Best set " + (bwk ? "+" : "") + kg(p.best.w) + " × " + p.best.reps : useE ? "Estimated 1RM" : "Best set"}</span><span class="muted">${esc(fmtShort(p.d))}</span></span>`; };
    const at = e => { const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width; let bi = 0, bd = 1e9; pts.forEach((p, i) => { const dd = Math.abs(x(p.d) - px); if (dd < bd) { bd = dd; bi = i; } }); return bi; };
    svg.addEventListener("pointerdown", e => show(at(e))); svg.addEventListener("pointermove", e => { if (e.buttons || e.pointerType === "mouse") show(at(e)); });
    show(pts.length - 1);
    const best = Math.max(...pts.map(p => p.v)), first = pts[0].v, dlt = last.v - first;
    root.querySelector("#wkSum").innerHTML = `<div>Best<b>${fmtV(best)}</b></div><div>Change<b>${pts.length > 1 ? (dlt > 0 ? "+" : dlt < 0 ? "−" : "") + (useE ? r1(Math.abs(dlt)) + " kg" : Math.abs(Math.round(dlt)) + " reps") : "–"}</b></div><div>Sessions<b>${ser.length}</b></div>`;
    root.querySelector("#wkTab").innerHTML = `<table><thead><tr><th>Date</th><th>${useE ? "Est. 1RM" : "Best reps"}</th><th>Best set</th></tr></thead><tbody>${pts.slice().reverse().map(p => `<tr><td>${esc(fmtShort(p.d))}</td><td>${fmtV(p.v)}</td><td>${p.best && p.best.w ? kg(p.best.w) + " × " + p.best.reps : p.best ? p.best.reps + " reps" : "–"}</td></tr>`).join("")}</tbody></table>`;
  }

  // ───────────────────────── watch block (review) shared by sessions and watch-only workouts
  const ZN = ["Under 50%", "50–60%", "60–70%", "70–80%", "80–90%", "Over 90%"];
  function watchHTML(w) {
    let rv; try { rv = reviewFor(w); } catch (e) { return ""; }
    const mx = Math.max(1, ...rv.zonesMin), nv = v => v != null ? v : "–";
    let h = `<section class="card wk-heart" aria-label="Watch data"><div class="card-h"><h2>Heart rate</h2><span class="aside">${esc(w.type || "Workout")} · ${hm(w.s)}–${hm(w.e)}</span></div>
      <div class="wk-hero3"><div><b>${rv.strain != null ? rv.strain.toFixed(1) : "–"}</b><span>Strain of 21</span>${rv.strain != null ? `<i class="sbar"><i style="width:${Math.min(100, rv.strain / 21 * 100)}%"></i></i>` : ""}</div><div><b>${nv(rv.avgHR)}</b><span>Average bpm</span></div><div><b>${nv(rv.maxHR)}</b><span>Peak bpm</span></div></div>`;
    if (rv.strain == null) h += `<p class="small muted" style="margin:12px 0 0">Not enough heart-rate readings in this window for a strain score (${rv.readings}).</p>`;
    h += `<div class="sect-sub wk-zh">Time in zones <span>${rv.minutes} min total</span></div><div class="wk-zones">${rv.zonesMin.map((m, i) => `<div class="wk-zr"><span class="zl">Zone ${i}<small>${ZN[i]}</small></span><span class="zt"><i class="wk-z${i}" style="width:${m / mx * 100}%"></i></span><span class="zv">${Math.round(m)} min</span></div>`).join("")}</div>`;
    h += `<div class="wk-drop"><span>Heart rate down after 1 min</span><b>${nv(rv.hrDrop1)}${rv.hrDrop1 != null ? "<small> bpm</small>" : ""}</b></div><p class="small sec" style="margin:8px 0 0">${esc(rv.hrDropNote)}</p>`;
    hrCtx = null;
    const pts = hrFor(Math.floor(w.s / D1)).filter(p => p[0] >= w.s - 5 && p[0] <= w.e + 5);
    if (pts.length >= 3) {
      const W = 311, H = 150, P = { l: 34, r: 6, t: 14, b: 24 }, a = w.s - 5, b = w.e + 5; let lo = Math.floor(Math.min(...pts.map(p => p[1])) / 10) * 10 - 10, hi = Math.ceil(Math.max(...pts.map(p => p[1])) / 10) * 10 + 5;
      const x = m => P.l + (m - a) / (b - a) * (W - P.l - P.r), y = v => P.t + (H - P.t - P.b) * (1 - (v - lo) / (hi - lo));
      const pk = pts.reduce((m, p) => p[1] > m[1] ? p : m, pts[0]), line = pts.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1)).join("");
      hrCtx = { pts, x, y, W, P, a, b, pk };
      h += `<div class="readout wk-read" id="wkHrRead" aria-live="polite"></div><div class="chart" id="wkHr">${svgEl(W, H, "Heart rate during the workout")}${axisY(W, P, y, [lo, Math.round((lo + hi) / 2), hi])}<rect x="${x(w.s)}" y="${P.t}" width="${x(w.e) - x(w.s)}" height="${H - P.t - P.b}" fill="var(--surface-2)" opacity=".7"/><path d="${line}L${x(pts[pts.length - 1][0]).toFixed(1)},${y(lo)}L${x(pts[0][0]).toFixed(1)},${y(lo)}Z" fill="var(--accent)" opacity=".1"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(pk[0])}" cy="${y(pk[1])}" r="4.5" fill="var(--accent)" stroke="var(--surface-1)" stroke-width="2"/><text x="${Math.min(W - 12, Math.max(P.l + 12, x(pk[0])))}" y="${Math.max(10, y(pk[1]) - 9)}" text-anchor="middle" font-size="12" font-weight="650" fill="var(--text-primary)">${pk[1]}</text><line class="xh" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-muted)" stroke-dasharray="3 3" visibility="hidden"/><circle class="xd" r="4.5" fill="var(--accent)" stroke="var(--surface-1)" stroke-width="2" visibility="hidden"/><text x="${x(w.s)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${hm(w.s)}</text><text x="${x(w.e)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${hm(w.e)}</text><rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg></div>`;
    }
    return h + `</section>`;
  }
  function wireHR() {
    const c = hrCtx; if (!c || !rev) return; const svg = rev.el.querySelector("#wkHr svg"), rd = rev.el.querySelector("#wkHrRead"); if (!svg || !rd) return;
    const xh = svg.querySelector(".xh"), xd = svg.querySelector(".xd"), peak = () => { xh.setAttribute("visibility", "hidden"); xd.setAttribute("visibility", "hidden"); rd.innerHTML = `<span class="rv">${c.pk[1]}<small> bpm</small></span><span>Peak</span><span class="muted rd">${hm(c.pk[0])}</span>`; };
    const show = p => { xh.setAttribute("x1", c.x(p[0])); xh.setAttribute("x2", c.x(p[0])); xh.setAttribute("visibility", "visible"); xd.setAttribute("cx", c.x(p[0])); xd.setAttribute("cy", c.y(p[1])); xd.setAttribute("visibility", "visible"); rd.innerHTML = `<span class="rv">${p[1]}<small> bpm</small></span><span class="muted rd">${hm(p[0])}</span>`; };
    const at = e => { const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * c.W / r.width; let bi = c.pts[0], bd = 1e9; for (const p of c.pts) { const dd = Math.abs(c.x(p[0]) - px); if (dd < bd) { bd = dd; bi = p; } } return bi; };
    svg.addEventListener("pointerdown", e => show(at(e))); svg.addEventListener("pointermove", e => { if (e.buttons || e.pointerType === "mouse") show(at(e)); }); svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") peak(); });
    peak();
  }

  // ───────────────────────── review layer
  function openRev(kind, id) {
    closeRev(true); const el = document.createElement("div"); el.className = "wk-rev"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Session review");
    document.body.appendChild(el); document.body.classList.add("locked"); rev = { el, kind, id, shown: false };
    el.addEventListener("click", revClick);
    el.addEventListener("change", e => { if (e.target.id === "wkRevDist" && rev) { const ss = Cloud.get("sessions", rev.id); if (ss) { const v = num(e.target.value); ss.distanceKm = v > 0 ? v : null; Cloud.put("sessions", ss.id, ss); paintRev(); } } });
    paintRev(); el.scrollTop = 0;
  }
  function closeRev(quiet) { if (!rev) return; rev.el.remove(); rev = null; if (!live) document.body.classList.remove("locked"); if (!quiet) refreshUnder(); }
  function actSum(s, cell) {
    const dm = durMin(s), km = s.distanceKm > 0 ? s.distanceKm : null, dist = hasDist(s.activity);
    return `<section class="card"><div class="wk-sum3">${cell("Duration", durTxt(dm), "")}${cell("Distance", km ? r1(km) : "–", km ? " km" : "")}${cell("Pace", km && dist ? paceTxt(dm, km) : "–", km && dist ? " /km" : "")}</div>${dist ? `<label class="field wk-rdist"><span>Distance (km)</span><input id="wkRevDist" type="text" inputmode="decimal" value="${km || ""}" placeholder="Add distance"></label>` : ""}</section>`;
  }
  function paintRev() {
    if (!rev) return; const keep = rev.el.scrollTop; let h = ""; hrCtx = null;
    const head = (t, sub) => `<header class="wk-lh"><button class="ib" data-a="rclose" aria-label="Close">${ico("x", "lg")}</button><div class="wk-lt"><b>${esc(t)}</b><span>${esc(sub)}</span></div></header>`;
    if (rev.kind === "w") {
      const w = (PR.watchHistory(C, allSessions()).find(x => x.s + "|" + (x.src || "") === rev.id));
      h = w ? head(w.type || "Workout", `${fmtDay(w.day)} · recorded by the watch`) + `<div class="stack">${watchHTML(w)}</div>` : head("Workout", "Not found");
    } else {
      const s = Cloud.get("sessions", rev.id);
      if (!s) h = head("Session", "Not found");
      else {
        const w = winFor(s), st = stats(s), prs = prsOf(s), cell = (k, v, u) => `<div><b>${v}${u ? `<small>${u}</small>` : ""}</b><span>${k}</span></div>`;
        h = head(s.title, s.imported ? `${fmtDay(sDay(s))} · ${s.backfill ? "back-filled" : "imported"}` : `${fmtDay(sDay(s))} · ${hm(s.startWall)}`);
        h += `<div class="stack">`;
        if (prs.length) h += `<section class="wk-prs${rev.shown ? "" : " fresh"}" aria-label="New records">${prs.map(p => `<div class="wk-pr">${ico("trophy")}<div class="pt"><b>${esc(p.name)}</b><span>${esc(p.text)}</span></div><em>${esc(p.gain)}</em></div>`).join("")}</section>`;
        h += isAct(s) ? actSum(s, cell) : `<section class="card"><div class="wk-sum3">${s.imported ? cell("Exercises", st.exs, "") : cell("Duration", durTxt(durMin(s)), "")}${cell("Sets done", st.sets, "")}${cell("Volume", st.vol ? fmtN(st.vol) : "–", st.vol ? " kg" : "")}</div></section>`;
        if (s.imported) h += `<p class="wk-imp">${ico("clipboard-check", "sm")}${s.backfill ? "Logged after the fact. No timer or heart-rate data." : "Imported from your notes. No timer or heart-rate data."}</p>`;
        else if (w && C && hasHR(w)) h += watchHTML(w);
        else h += `<section class="card"><div class="card-h"><h2>Heart rate</h2></div><p class="small sec" style="margin:0 0 12px">${s.status === "done" ? "Waiting for heart rate from your session. Open Huawei Health so the watch syncs, then tap Sync now." : "The heart-rate review appears after you tap Finish and the watch syncs."}</p><button class="btn" data-a="rsync">${ico("refresh-cw")}Sync now</button></section>`;
        if (isAct(s)) { if (s.notes) h += `<section class="card"><div class="card-h"><h2>Notes</h2></div><p class="small sec" style="margin:0">${esc(s.notes)}</p></section>`; } else h += `<section class="card"><div class="card-h"><h2>Exercises</h2></div><ul class="wk-ov">${s.exercises.map(ex => `<li><b>${esc(ex.name)}</b><span>${esc(setsText(ex))}</span></li>`).join("")}</ul>${s.notes ? `<p class="small sec" style="margin:12px 0 0">${esc(s.notes)}</p>` : ""}</section>`;
        h += `<section class="card"><div class="card-h"><h2>How hard was it?</h2><span class="aside">session RPE</span></div><div class="wk-srpe" role="group" aria-label="Session RPE from 1 to 10">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button class="${s.sessionRpe === n ? "on" : s.sessionRpe && n < s.sessionRpe ? "lo" : ""}" data-a="srpe" data-v="${n}" aria-pressed="${s.sessionRpe === n}">${n}</button>`).join("")}</div><div class="wk-sends"><span>1 · Very easy</span><span>10 · All out</span></div></section>`;
        h += rev.del ? `<section class="card"><p class="small" style="margin:0 0 12px">Delete this session? It is removed from your history and cannot be restored.</p><div class="row"><button class="btn" data-a="rdelno">Keep it</button><button class="btn danger" data-a="rdelgo">Delete</button></div></section>` : `<button class="btn ghost" data-a="rdel" style="width:100%">${ico("trash-2")}Delete session</button>`;
        h += `</div>`;
      }
    }
    rev.el.innerHTML = `<div class="wk-wrap">${h}</div>`; rev.el.scrollTop = keep; rev.shown = true;
    if (rev.kind === "w" || hrCtx) wireHR();
  }
  function revClick(e) {
    const b = e.target.closest("[data-a]"); if (!b || !rev) return; const a = b.dataset.a, s = rev.kind === "s" ? Cloud.get("sessions", rev.id) : null;
    if (a === "rclose") closeRev();
    else if (a === "rsync") { b.disabled = true; Promise.resolve(syncNow(true)).catch(() => { }).then(() => { try { onNewData(); } catch (x) { } paintRev(); }); }
    else if (a === "srpe" && s) { const v = +b.dataset.v; s.sessionRpe = s.sessionRpe === v ? null : v; Cloud.put("sessions", s.id, s); paintRev(); }
    else if (a === "rdel") { rev.del = true; paintRev(); }
    else if (a === "rdelno") { rev.del = false; paintRev(); }
    else if (a === "rdelgo" && s) { Cloud.del("sessions", s.id); closeRev(); toast("Session deleted"); }
  }

  // ───────────────────────── live session
  // One exercise open at a time; inside it only the current set is editable. Done sets collapse to one line (tap to edit).
  const cur = () => live && Cloud.get("sessions", live.id);
  const incStep = (ex) => incOf(ex.exId);
  const RIR = [[6, "4+"], [7, "3"], [8, "2"], [9, "1"], [10, "0"]]; // stored as RPE = 10 - reps left
  const nextIdx = ex => (ex.sets || []).findIndex(s => !s.done);
  const exDone = ex => !!ex.skipped || nextIdx(ex) < 0;
  const kindOf = ex => (PR.EXERCISES[ex.exId] || {}).kind;
  const wLabel = ex => kindOf(ex) === "bodyweight" ? ["Added weight", "kg on top of you"] : kindOf(ex) === "fixedbar" ? ["Bar", "kg"] : ["Weight", "kg"];
  const setSum = (ex, s) => `${+s.w > 0 ? kg(s.w) : kindOf(ex) === "bodyweight" ? "Bodyweight" : "0 kg"} × ${s.reps || 0}`;
  const rirTxt = v => { const x = RIR.find(p => p[0] === v); return x ? `${x[1]} left` : ""; };
  const plainHint = t => String(t || "").replace(/\s*\(RPE[^)]*\)/g, "").replace(/RPE\s*(\d+(?:\.\d)?)/g, (m, n) => `${Math.max(0, Math.round(10 - n))} reps left`);
  function focusIdx(d) {
    if (live.ei != null && d.exercises[live.ei]) return live.ei;
    const i = d.exercises.findIndex(x => !exDone(x)); return i < 0 ? Math.max(0, d.exercises.length - 1) : i;
  }
  const MUSCLE = { chest: "Chest", back: "Back", side_delts: "Side shoulders", front_delts: "Front shoulders", rear_delts: "Rear shoulders", biceps: "Biceps", triceps: "Triceps", forearms: "Forearms", quads: "Quads", hamstrings: "Hamstrings", glutes: "Glutes", core: "Core", calves: "Calves" };
  // How to do each exercise: 3 steps + the most common mistake.
  const HOWTO = {
    bench_press: [["Lie with eyes under the bar, feet flat, shoulder blades squeezed together and down.", "Lower the bar slowly to your lower chest, elbows about 45° from your body.", "Press up and slightly back towards your face until your arms are straight."], "Bouncing the bar off your chest or lifting your hips."],
    incline_db_press: [["Set the bench to about 30°. Sit back with a dumbbell on each knee and kick them up.", "Lower the dumbbells beside your upper chest until you feel a stretch.", "Press up until your arms are straight, dumbbells close but not clanking."], "A bench set too steep, which turns it into a shoulder press."],
    overhead_press: [["Bar on your upper chest, hands just outside shoulders, squeeze glutes, ribs down.", "Press straight up, moving your head back so the bar passes your face.", "At the top, push your head through so the bar is over your mid-foot."], "Leaning far back and turning it into a standing incline press."],
    chest_row: [["Chest against the pad, arms long, holding the handles.", "Pull your elbows back towards your hips and squeeze your shoulder blades for 1 second.", "Let the weight go forward slowly until your arms are fully straight."], "Lifting your chest off the pad to swing the weight."],
    pullup: [["Hang with straight arms, hands a bit wider than shoulders, palms facing away.", "Pull your elbows down to your sides until your chin is over the bar.", "Lower all the way to straight arms, under control."], "Half reps: stopping before your arms are straight."],
    weighted_pullup: [["Add weight with a belt, a backpack, or a dumbbell between your feet.", "From a straight-arm hang, pull until your chin clears the bar.", "Lower to a full hang every rep."], "Kicking your legs to get the last reps."],
    chinup: [["Hang with straight arms, palms facing you, hands shoulder-width.", "Pull until your chin is over the bar, elbows driving down to your ribs.", "Lower slowly for about 2 seconds to straight arms."], "Not going all the way down, which cuts the biceps work."],
    lateral_raise: [["Stand tall, dumbbells at your sides, lean forward slightly.", "Raise your arms out to the side, leading with the elbows, up to shoulder height.", "Lower slowly. Light weight, no swinging."], "Using momentum, or shrugging the weight up with your neck."],
    cable_lateral_raise: [["Stand side-on to a low cable, handle in the far hand, cable behind you.", "Raise your arm out to the side up to shoulder height.", "Lower slowly, keeping tension on the cable the whole way."], "Raising above shoulder height and letting the traps take over."],
    face_pull: [["Rope at head height, grab it with thumbs pointing back, step back.", "Pull the rope to your forehead, elbows high and wide.", "Rotate your hands back at the end, then return slowly."], "Pulling to your chest with low elbows (that's a row)."],
    incline_db_curl: [["Lie back on a bench at about 45°, arms hanging straight down behind you.", "Curl the dumbbells up without moving your elbows forward.", "Lower all the way until your arms are straight again."], "Swinging your shoulders forward to lift the weight."],
    hammer_curl: [["Stand with dumbbells at your sides, palms facing each other.", "Curl up, keeping your elbows pinned to your sides.", "Lower slowly to straight arms."], "Swinging the body to lift a weight that's too heavy."],
    cable_pushdown: [["Face the cable, elbows tucked against your ribs.", "Push the bar or rope down until your arms are fully straight.", "Let it come up slowly, elbows staying in place."], "Elbows drifting forward so the shoulders do the work."],
    overhead_tri_ext: [["Face away from the cable with the rope behind your head, elbows by your ears.", "Straighten your arms forward and up.", "Bend back slowly for a deep stretch behind your head."], "Elbows flaring wide apart."],
    squat: [["Bar on your upper back, feet shoulder-width, take a big breath and brace.", "Sit down between your heels, knees following your toes, to parallel or lower.", "Drive up through your whole foot, chest up."], "Knees caving in, or heels lifting off the floor."],
    leg_press: [["Feet shoulder-width in the middle of the platform, back flat on the pad.", "Lower until your knees are bent deeply, without your hips rolling up.", "Push back up without locking your knees hard."], "Going so deep that your lower back curls off the pad."],
    rdl: [["Stand holding the bar, knees slightly bent.", "Push your hips back, sliding the bar down your thighs, back flat, until you feel a hamstring stretch.", "Stand up by driving your hips forward."], "Rounding your back to reach lower."],
    calf_raise: [["Balls of your feet on the edge of the step, heels hanging.", "Lower your heels as far as they go and pause.", "Rise up as high as you can and hold 1 second."], "Small bouncy reps without the stretch."],
    bar_curl: [["Stand holding the 20 kg bar, hands shoulder-width, palms forward.", "Curl up, elbows fixed at your sides, squeeze at the top.", "Lower for 3 seconds. When reps get easy, add a 2-second pause at the top."], "Leaning back to swing the bar up."],
    dips: [["Support yourself on the bars with straight arms, shoulders pushed down.", "Lean forward a little and lower until your elbows are at about 90°.", "Push back up to straight arms."], "Shrugging up to your ears at the bottom."],
    closegrip_pushup: [["Hands under your shoulders, body in one straight line.", "Lower your chest towards your hands, elbows brushing your ribs.", "Push back up to straight arms."], "Hips sagging or sticking up."],
    pike_pushup: [["Hands on the floor, hips high so your body makes an upside-down V.", "Bend your arms so your head moves down between your hands.", "Push back up. Feet on a chair makes it harder."], "Letting the hips drop, which turns it into a normal push-up."],
    bar_row: [["Hold the 20 kg bar, hinge forward to about 45° with a flat back.", "Pull the bar to your belly button and pause.", "Lower until your arms are straight."], "Standing up taller each rep to cheat the weight."],
    bar_press: [["Bar at your upper chest, glutes tight, ribs down.", "Press it straight up over your head.", "Lower slowly. This is a light day, keep it strict."], "Arching your lower back."],
    bar_rollout: [["Kneel holding the bar, shoulders over it, back slightly rounded like a hollow.", "Roll the bar forward only as far as your back stays flat.", "Pull back with your abs, not your hips."], "Letting the lower back sag at the far point."],
    hanging_knee_raise: [["Hang from the bar with straight arms, no swinging.", "Bring your knees up and curl your hips towards your chest.", "Lower slowly without swinging."], "Swinging to get the knees up."],
    dead_hang: [["Grab the bar and hang with straight arms.", "Relax your shoulders and breathe slowly.", "Reps are seconds: hang for the target time."], "Holding your breath."],
    thoracic_ext: [["Lie with a rolled towel or the bar across your upper back.", "Hands behind your head, let your upper back bend back over it.", "Each rep is one slow breath, then move it up or down a little."], "Bending at the lower back instead of the upper back."],
    cable_row: [["Sit with your feet braced, knees slightly bent, back tall, arms straight holding the handle.", "Pull the handle to your belly with elbows close to your sides, and squeeze your shoulder blades for 1 second.", "Let your arms straighten slowly while your chest stays up."], "Rocking your torso back and forth to move the weight."],
    lat_pulldown: [["Sit with your thighs under the pad and grab the bar a little wider than your shoulders. Lean back slightly.", "Pull the bar to the top of your chest, driving your elbows down and back.", "Let the bar rise slowly until your arms are straight."], "Pulling the bar behind your neck, or swinging to start the rep."],
    close_grip_pulldown: [["Attach the V-handle, sit tall with your thighs locked under the pad.", "Pull the handle to your upper chest with your elbows tight to your sides.", "Return slowly until your arms are fully straight and your lats stretch."], "Leaning far back so it turns into a row."],
    neutral_pullup: [["Grab the parallel handles with your palms facing each other and hang with straight arms.", "Pull until your chin is over the handles, elbows driving down to your ribs.", "Lower to a full hang under control."], "Kicking or swinging to finish the last reps."],
    pec_deck: [["Sit with your back flat on the pad, handles at chest height, a slight bend in your elbows.", "Squeeze the handles together in front of your chest and hold for 1 second.", "Open slowly until you feel a stretch across your chest, and no further."], "Letting the arms go too far back, which strains the shoulders."],
    seated_french_press: [["Sit upright holding one dumbbell in both hands behind your head, elbows pointing up.", "Straighten your arms to push the dumbbell overhead.", "Lower slowly behind your head until you feel a deep triceps stretch."], "Letting your elbows flare wide or arching your lower back."],
    shoulder_cars: [["Stand tall, one arm straight.", "Draw the biggest slow circle you can with that arm.", "Do the reps forward, then backward. Keep the rest of the body still."], "Going fast. Slow and controlled is the point."],
    hip_flexor_stretch: [["Kneel on one knee, the other foot flat in front.", "Tuck your hips under and lean forward slightly until the front of the back hip stretches.", "Reps are seconds per side."], "Arching the lower back instead of tucking the hips."],
  };

  function editor(ex, s, si, editing, nl) {
    const [wl, wu] = wLabel(ex), t = ex.target || {};
    const stp = (k, d, lab) => `<button class="wk-st" data-a="step" data-k="${k}" data-d="${d}" aria-label="${lab}">${ico(d < 0 ? "minus" : "plus", "lg")}</button>`;
    const fld = (k, label, val, unit, mode) => `<div class="wk-fld"><label class="wk-lbl" for="wk-${k}">${label}</label><div class="wk-num">${stp(k, -1, "Less, " + label)}<input id="wk-${k}" class="wk-in" data-k="${k}" type="text" inputmode="${mode}" autocomplete="off" enterkeyhint="done" value="${val}" placeholder="0">${stp(k, 1, "More, " + label)}</div><span class="wk-unit">${unit}</span></div>`;
    return `<li class="wk-cur" data-s="${si}">
      <div class="wk-ch"><b>Set ${si + 1}<span> of ${ex.sets.length}</span></b>${editing ? `<button class="wk-lnk" data-a="canceledit">Cancel</button>` : `<span class="wk-do">Do the set, then log it</span>`}</div>
      <div class="wk-fields">${nl ? `<div class="wk-fld"><span class="wk-lbl">Load</span><div class="wk-num wk-bwl">Bodyweight</div><span class="wk-unit">no added weight</span></div>` : fld("w", wl, s.w != null ? s.w : "", wu, "decimal")}${fld("r", "Reps", s.reps != null ? s.reps : "", "target " + rng(t.repLo, t.repHi), "numeric")}</div>
      <div class="wk-rir"><div class="wk-lbl" id="wk-rir-l">Reps left in the tank <span>optional</span></div>
        <div class="wk-rirb" role="group" aria-labelledby="wk-rir-l">${RIR.map(([v, l]) => `<button data-a="rpe" data-v="${v}" aria-pressed="${s.rpe === v}">${l}</button>`).join("")}</div>
        <p class="wk-cap">How many more good reps could you have done? Stop most sets with 1–2 left.</p></div>
      <button class="btn primary wk-log" data-a="done">${ico("check", "lg")}${editing ? "Save set " + (si + 1) : "Log set " + (si + 1)}</button>
    </li>`;
  }
  // ───────────────────────── progressive overload helpers
  function lastFor(exId, excl) {
    let best = null;
    for (const x of doneList()) { if (x.id === excl) continue; const ex = x.exercises.find(e => e.exId === exId && (e.sets || []).some(isDone)); if (ex && (!best || x.startWall > best.s.startWall)) best = { s: x, sets: ex.sets.filter(isDone) }; }
    return best;
  }
  function lastTxt(exId, sets, nl) {
    const bw = kindOf({ exId }) === "bodyweight", g = [];
    for (const x of sets) { const w = !(nl && bw) && +x.w > 0 ? +x.w : 0, l = g[g.length - 1]; if (l && l.w === w) l.r.push(x.reps); else g.push({ w, r: [x.reps] }); }
    return g.map(o => (o.w > 0 ? (bw ? "+" : "") + (+o.w.toFixed(2)) + (bw ? " kg × " : " × ") : "") + o.r.join(", ") + (o.w > 0 ? "" : bw ? " reps" : "")).join(" · ");
  }
  function priorBest(exId, excl) {
    let e = null, r = null, any = false;
    for (const x of doneList()) { if (x.id === excl) continue; for (const ex of x.exercises) if (ex.exId === exId) for (const st of (ex.sets || []).filter(isDone)) { any = true; const v = PR.e1rm(st.w, st.reps); if (v != null) e = Math.max(e == null ? 0 : e, v); r = Math.max(r == null ? 0 : r, st.reps); } }
    return any ? { e, r } : null;
  }
  function tgtOf(d, ex) {
    if (ex.skipped) return null; const t = ex.target || {}; let sg;
    try { sg = PR.suggest(ex.exId, doneList().filter(x => x.id !== d.id), { sets: ex.sets.length, repLo: t.repLo, repHi: t.repHi, restSec: t.restSec, hold: d.mode === "red" || d.mode === "exam", noLoad: noLoadOf(d) }); } catch (e) { return null; }
    if (!sg || sg.kind === "new") return null;
    const k = kindOf(ex), w = noLoadOf(d) && k === "bodyweight" ? null : sg.weight, rr = sg.repText || rng(t.repLo, t.repHi), wt = k === "fixedbar" ? "" : w > 0 ? (k === "bodyweight" ? "+" : "") + kg(w) : "", goal = sg.repGoal;
    const text = sg.kind === "up" ? `Try ${wt || "more"} × ${rr}` : sg.kind === "down" ? `Back off to ${wt || "a lighter load"} × ${rr}` : sg.kind === "tempo" ? "Same weight, slow 3 s lowering" : sg.kind === "hold" ? `Hold the load, ${rr} reps, stop 1–2 short` : `Same ${k === "fixedbar" ? "bar" : "weight"}, aim for ${goal} reps`;
    const wv = k === "fixedbar" ? null : w > 0 ? w : null, rv = goal != null ? goal : null;
    const applied = ex.sets.filter(x => !x.done).length > 0 && ex.sets.filter(x => !x.done).every(x => (+x.w || 0) === (wv || 0) && (rv == null || x.reps === rv));
    return { text, w: wv, reps: rv, applied, none: !ex.sets.some(x => !x.done) };
  }
  function badges(ex, s, si, lt, pb, nl) {
    let h = ""; const e = PR.e1rm(s.w, s.reps), cw = nl ? 0 : +s.w || 0;
    if (pb && (pb.e != null ? (e != null && e > pb.e + .05) : (e == null && cw <= 0 && pb.r != null && s.reps > pb.r))) h += `<span class="wk-bd pr">${ico("trophy", "sm")}New best</span>`;
    if (lt && lt.sets.length) {
      const p = lt.sets[Math.min(si, lt.sets.length - 1)], dw = cw - (nl ? 0 : +p.w || 0), dr = (s.reps || 0) - (p.reps || 0), n = v => Math.abs(v), rp = v => n(v) + " rep" + (n(v) > 1 ? "s" : "");
      if (dw > .01) h += `<span class="wk-bd up">${ico("arrow-up", "sm")}+${r1(dw)} kg</span>`;
      else if (dw < -.01) h += `<span class="wk-bd dn">${ico("arrow-up", "sm")}−${r1(n(dw))} kg</span>`;
      else if (dr > 0) h += `<span class="wk-bd up">${ico("arrow-up", "sm")}+${rp(dr)}</span>`;
      else if (dr < 0) h += `<span class="wk-bd dn">${ico("arrow-up", "sm")}−${rp(dr)}</span>`;
      else h += `<span class="wk-bd">${ico("minus", "sm")}Same</span>`;
    }
    return h ? `<span class="wk-bds">${h}</span>` : "";
  }
  function newEx(exId, hist, it, noLoad) {
    const def = PR.EXERCISES[exId], n = it ? it.sets : 3; let ti = it; if (!ti) for (const T of Object.values(PR.TEMPLATES)) { ti = (T.items || []).find(i => i.exId === exId); if (ti) break; }
    const lo = ti ? ti.repLo : 8, hi = ti ? ti.repHi : 12, rest = ti ? ti.restSec : 90, lt = lastFor(exId); let sg = {};
    try { sg = PR.suggest(exId, hist, { sets: n, repLo: lo, repHi: hi, restSec: rest, noLoad: !!noLoad }) || {}; } catch (e) { }
    const nl = !!noLoad && def.kind === "bodyweight", w0 = !nl && sg.weight > 0 ? sg.weight : null;
    const sets = Array.from({ length: n }, (_, i) => { if (lt) { const p = lt.sets[Math.min(i, lt.sets.length - 1)]; return { w: !nl && +p.w > 0 ? +p.w : null, reps: p.reps, rpe: null, done: false, at: null }; } return { w: w0, reps: lo, rpe: null, done: false, at: null }; });
    return { exId, name: def.name, hint: sg.text || "", target: { sets: n, repLo: lo, repHi: hi, restSec: rest, weight: w0 }, sets };
  }
  function addList(q) {
    const d = cur(), have = new Set(d ? d.exercises.map(x => x.exId) : []); q = (q || "").trim().toLowerCase(); const groups = {};
    for (const [id, def] of Object.entries(PR.EXERCISES)) {
      if (have.has(id)) continue; const ms = Object.keys(def.muscles);
      if (q && !(def.name.toLowerCase().includes(q) || ms.some(g => gName(g).toLowerCase().includes(q)) || (!ms.length && "mobility".includes(q)))) continue;
      const top = Object.entries(def.muscles).sort((a, b) => b[1] - a[1])[0], g = top ? top[0] : "mobility"; (groups[g] = groups[g] || []).push([id, def]);
    }
    const keys = [...ORDER, "mobility"].filter(g => groups[g]); if (!keys.length) return `<p class="small muted" style="padding:16px 0">No exercise matches "${esc(q)}".</p>`;
    return keys.map(g => `<div class="wk-ag">${gName(g)}</div>` + groups[g].map(([id, def]) => { const lt = lastFor(id); return `<button class="wk-arow" data-a="pickex" data-x="${id}">${thumbHTML(id)}<span class="wk-pn"><b>${esc(def.name)}</b><small>${lt ? "Last " + esc(lastTxt(id, lt.sets)) : "Not logged before"}</small></span>${ico("plus", "sm")}</button>`; }).join("")).join("");
  }
  function openAdd() {
    const a = live.el.querySelector("#wkAdd"); a.innerHTML = `<div class="wk-cin wk-addc" role="dialog" aria-label="Add exercise"><div class="wk-hh"><h2>Add exercise</h2><button class="ib" data-a="addclose" aria-label="Close">${ico("x", "lg")}</button></div><input id="wkAq" type="search" inputmode="search" autocomplete="off" placeholder="Search exercises or muscles" aria-label="Search exercises"><div id="wkAl" class="wk-alist">${addList("")}</div></div>`; a.hidden = false;
  }
  // ───────────────────────── start any workout
  function planForTpl(t) { const d = today(), i = PR.WEEK.indexOf(t), p = PR.planFor(PR.weekStart(d) + (i < 0 ? 0 : i), planOpts(d)); p.day = d; p.changed = true; return p; }
  function startEmpty() {
    const t = nowWall(), D = C && C.byDay.get(today());
    const doc = { id: "s-" + Date.now(), day: iso(Math.floor(t / D1)), templateId: null, title: "Workout", status: "active", startWall: t, endWall: null, startedAt: null, recoveryAtStart: D && D.recovery != null ? Math.round(D.recovery) : null, mode: "yellow", exercises: [], notes: "", sessionRpe: null, watch: null };
    Cloud.put("sessions", doc.id, doc); return doc;
  }
  function startActivity(kind, name) {
    const t = nowWall(), D = C && C.byDay.get(today()), nm = (ACT[kind] || ACT.other)[0];
    const doc = { id: "s-" + Date.now(), kind: "activity", activity: kind, day: iso(Math.floor(t / D1)), templateId: null, title: kind === "other" ? (String(name || "").trim() || "Workout") : nm, status: "active", startWall: t, endWall: null, startedAt: Date.now(), recoveryAtStart: D && D.recovery != null ? Math.round(D.recovery) : null, mode: "yellow", exercises: [], notes: "", sessionRpe: null, watch: null, distanceKm: null };
    Cloud.put("sessions", doc.id, doc); return doc;
  }
  function openOther() {
    if (activeOne()) return; closeOther(); closePast();
    const el = document.createElement("div"); el.className = "wk-conf wk-other"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Start a workout");
    const tpl = TPLS.filter(x => PR.TEMPLATES[x] && PR.TEMPLATES[x].items.length), chev = ico("chevron-right", "sm");
    el.innerHTML = `<div class="wk-cin wk-otherc"><div class="wk-hh"><h2>Start a workout</h2><button class="ib" data-a="ocancel" aria-label="Close">${ico("x", "lg")}</button></div><div class="wk-oscroll"><div class="wk-ag first">Sessions</div>`
      + tpl.map(t => { const T = PR.TEMPLATES[t]; return `<button class="wk-orow" data-a="otpl" data-t="${t}"><span class="wk-ths">${T.items.slice(0, 3).map(it => thumbHTML(it.exId)).join("")}</span><span class="wk-pn"><b>${esc(T.title)}</b><small>About ${T.minutes} min · ${T.items.length} exercises</small></span>${chev}</button>`; }).join("")
      + `<button class="wk-orow" data-a="oempty"><span class="wk-th none">${ico("plus")}</span><span class="wk-pn"><b>Empty workout</b><small>Add exercises as you go</small></span>${chev}</button>`
      + `<div class="wk-ag">Activity</div><div class="wk-acts" role="group" aria-label="Activity">${Object.entries(ACT).map(([k, [n, ic]]) => `<button class="wk-actb" data-a="oact" data-k="${k}" aria-pressed="false">${ico(ic)}<span>${n}</span></button>`).join("")}</div>`
      + `<div class="wk-oname" hidden><label class="field"><span>Name</span><input id="wkOn" maxlength="40" autocomplete="off" placeholder="For example Swim or Hike"></label></div><button class="btn primary wk-log wk-ostart" data-a="ostart" disabled>Start activity</button></div></div>`;
    document.body.appendChild(el); document.body.classList.add("locked");
    let kind = null;
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-a]"), a = b ? b.dataset.a : (e.target === el ? "ocancel" : "");
      if (a === "ocancel") closeOther();
      else if (a === "otpl") { const p = planForTpl(b.dataset.t); if (!p.items.length) return; closeOther(true); openLive(startSession(p).id); }
      else if (a === "oempty") { closeOther(true); const doc = startEmpty(); openLive(doc.id); if (live) openAdd(); }
      else if (a === "oact") { kind = b.dataset.k; el.querySelectorAll(".wk-actb").forEach(x => x.setAttribute("aria-pressed", x === b)); el.querySelector(".wk-oname").hidden = kind !== "other"; el.querySelector(".wk-ostart").disabled = false; el.querySelector(".wk-ostart").textContent = "Start " + ACT[kind][0].toLowerCase(); if (kind === "other") el.querySelector("#wkOn").focus(); else el.querySelector(".wk-ostart").scrollIntoView({ block: "nearest" }); }
      else if (a === "ostart" && kind) { const nm = el.querySelector("#wkOn").value; closeOther(true); openLive(startActivity(kind, nm).id); }
    });
  }
  function closeOther(keep) { const el = document.querySelector(".wk-other"); if (!el) return; el.remove(); if (!keep && !live && !rev) document.body.classList.remove("locked"); }

  function createPast(dayIso, tid) {
    const hist = doneList(), T = tid && PR.TEMPLATES[tid], t = PR.dayNum(dayIso) * D1 + 720;
    const doc = { id: "s-bf" + Date.now(), day: dayIso, templateId: T ? tid : null, title: T ? T.title : "Gym session", status: "done", imported: true, backfill: true, startWall: t, endWall: t, startedAt: null, recoveryAtStart: null, mode: "yellow",
      exercises: T ? T.items.map(it => newEx(it.exId, hist, it, T.where === "home")) : [], notes: "", sessionRpe: null, watch: null };
    Cloud.put("sessions", doc.id, doc); return doc;
  }
  function openPast() {
    closePast(); const el = document.createElement("div"); el.className = "wk-conf wk-past"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Log a past session");
    const t = today(), tpl = TPLS.filter(x => PR.TEMPLATES[x] && PR.TEMPLATES[x].items.length);
    el.innerHTML = `<div class="wk-cin"><div class="wk-hh"><h2>Log a past session</h2><button class="ib" data-a="pcancel" aria-label="Close">${ico("x", "lg")}</button></div><label class="field"><span>Date</span><input id="wkPd" type="date" value="${iso(t)}" max="${iso(t)}"></label><label class="field"><span>Session</span><select id="wkPt"><option value="">Blank: add exercises yourself</option>${tpl.map(x => `<option value="${x}">${esc(PR.TEMPLATES[x].title)}</option>`).join("")}</select></label><p class="small muted" style="margin:0 0 14px">No timer and no heart-rate review. Weights are prefilled from your last session.</p><button class="btn primary wk-log" data-a="pgo" style="margin-top:0">Start logging</button></div>`;
    document.body.appendChild(el); document.body.classList.add("locked");
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-a]"), a = b ? b.dataset.a : (e.target === el ? "pcancel" : ""); if (a === "pcancel") closePast();
      else if (a === "pgo") { const dv = el.querySelector("#wkPd").value, tv = el.querySelector("#wkPt").value; if (!/^\d{4}-\d\d-\d\d$/.test(dv) || PR.dayNum(dv) > today()) { toast("Pick a date that is not in the future"); return; } closePast(true); openLive(createPast(dv, tv).id); }
    });
  }
  function closePast(keep) { const el = document.querySelector(".wk-past"); if (!el) return; el.remove(); if (!keep && !live && !rev) document.body.classList.remove("locked"); }

  const TICK = `<svg class="wk-tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5.5 12.5l4.2 4.2L18.5 7.5"/></svg>`;
  function exHTML(ex, ei, open, d) {
    const t = ex.target || {}, sets = ex.sets || [], nd = sets.filter(s => s.done).length, all = sets.length && nd >= sets.length;
    if (!open) {
      const st = ex.skipped ? "Skipped" : all ? setsLine(ex) : nd ? `${nd} of ${sets.length} sets` : `${sets.length} × ${rng(t.repLo, t.repHi)}`;
      return `<section class="wk-ex col ${all && !ex.skipped ? "fin" : ""} ${ex.skipped ? "skip" : ""}" data-e="${ei}"><button class="wk-exrow" data-a="openex"><span class="wk-exk">${all && !ex.skipped ? TICK : ico(ex.skipped ? "skip-forward" : "dumbbell", "sm")}</span><span class="wk-exn">${esc(ex.name)}<small>${esc(st)}</small></span>${ico("chevron-down", "sm")}</button></section>`;
    }
    const ni = nextIdx(ex), ed = live.edit && live.edit.ei === ei ? live.edit.si : -1, lt = lastFor(ex.exId, d.id), pb = priorBest(ex.exId, d.id), nl = noLoadOf(d) && kindOf(ex) === "bodyweight";
    let li = ex.skipped ? "" : sets.map((s, si) => {
      if (si === ed || (ed < 0 && si === ni)) return editor(ex, s, si, si === ed, nl);
      if (s.done) return `<li class="wk-done${live.just && live.just.ei === ei && live.just.si === si ? " just" : ""}"><button class="wk-sr" data-a="edit" data-s="${si}" aria-label="Edit set ${si + 1}"><span class="wk-sk">${TICK}</span><span class="wk-sl">Set ${si + 1}</span><span class="wk-sv2"><span>${setSum(ex, s)}${s.rpe ? `<em>${rirTxt(s.rpe)}</em>` : ""}</span>${badges(ex, s, si, lt, pb, nl)}</span><span class="wk-se">${ico("pencil", "sm")}</span></button></li>`;
      return `<li class="wk-up"><span class="wk-sk"></span><span class="wk-sl">Set ${si + 1}</span><span class="wk-sv2">${rng(t.repLo, t.repHi)} reps</span></li>`;
    }).join("");
    const nx = d.exercises.findIndex((x, i) => i !== ei && !exDone(x));
    if ((all && ed < 0) || ex.skipped) li += `<li class="wk-fin"><p>${ex.skipped ? "Skipped." : `All ${sets.length} sets done.`}</p>${nx >= 0 ? `<button class="btn primary wk-log" data-a="goex" data-i="${nx}">Next: ${esc(d.exercises[nx].name)}${ico("chevron-right", "lg")}</button>` : `<button class="btn primary wk-log" data-a="finish">Finish workout</button>`}</li>`;
    const meta = `${sets.length} sets · ${rng(t.repLo, t.repHi)} reps · rest ${fmtClock(t.restSec || 60)}`, an = animBox(ex.exId, "cmp"), tg = tgtOf(d, ex);
    return `<section class="wk-ex on" data-e="${ei}">
      <header class="wk-exh"><div class="wk-ext"><h3>${esc(ex.name)}</h3><p>${meta}</p></div><button class="wk-how" data-a="how">${ico("info", "sm")}How to</button></header>
      ${an ? `<button class="wk-anb" data-a="how" aria-label="How to do ${esc(ex.name)}">${an}</button>` : ""}
      ${lt && !ex.skipped ? `<p class="wk-last"><b>Last time</b> (${esc(fmtShort(sDay(lt.s)))}): ${esc(lastTxt(ex.exId, lt.sets, nl))}</p>` : ""}
      ${tg && !tg.none ? `<button class="wk-tgt${tg.applied ? " on" : ""}" data-a="applytgt" aria-pressed="${tg.applied}"><span class="tt"><small>Today's target</small><b>${esc(tg.text)}</b></span><span class="tu">${tg.applied ? ico("check", "sm") + "Applied" : "Use"}</span></button>` : ""}
      ${!tg && ex.hint && !ex.skipped ? `<p class="wk-hint">${ico("trending-up", "sm")}<span>${esc(plainHint(ex.hint))}</span></p>` : ""}
      <ol class="wk-sets">${li}</ol>
      <div class="wk-exf">${ex.skipped ? `<button class="wk-lnk" data-a="unskip">${ico("rotate-ccw", "sm")}Undo skip</button>` : `<button class="wk-lnk" data-a="addset">${ico("plus", "sm")}Add set</button>${sets.length > 1 && !sets[sets.length - 1].done ? `<button class="wk-lnk" data-a="rmset">${ico("minus", "sm")}Remove set</button>` : ""}${all ? "" : `<button class="wk-lnk" data-a="skipex" style="margin-left:auto">${ico("skip-forward", "sm")}Skip</button>`}`}</div>
    </section>`;
  }
  const setsLine = ex => (ex.sets || []).filter(s => s.done).map(s => (+s.w > 0 ? (+(+s.w).toFixed(2)) + "×" : "") + (s.reps || 0)).join(", ") + (kindOf(ex) === "bodyweight" ? " reps" : "");
  function progress(d) { let a = 0, b = 0; for (const x of d.exercises) { if (x.skipped) continue; for (const s of x.sets || []) { b++; if (s.done) a++; } } return { a, b }; }
  function actWrap(doc) {
    const ic = actIcon(doc), dist = hasDist(doc.activity);
    return `<div class="wk-wrap wk-actw"><header class="wk-lh"><button class="ib" data-a="hide" aria-label="Minimise. The activity keeps running">${ico("chevron-down", "lg")}</button><div class="wk-lt"><b>${esc(doc.title)}</b><span class="wk-sub run"><i class="wk-dot"></i>In progress</span></div><button class="wk-lnk wk-endb" data-a="finish">Finish</button></header>
      <div class="wk-actbig"><span class="wk-actic">${ico(ic)}</span><div class="wk-bigclock" id="wkEl" role="timer" aria-label="Elapsed time">0:00</div><span class="wk-el">elapsed</span></div>
      ${dist ? `<div class="wk-fld wk-dfld"><label class="wk-lbl" for="wkDist">Distance <span>optional</span></label><div class="wk-num"><button class="wk-st" data-a="dist" data-d="-1" aria-label="Less distance">${ico("minus", "lg")}</button><input id="wkDist" class="wk-in" type="text" inputmode="decimal" autocomplete="off" value="${doc.distanceKm > 0 ? doc.distanceKm : ""}" placeholder="0.0"><button class="wk-st" data-a="dist" data-d="1" aria-label="More distance">${ico("plus", "lg")}</button></div><span class="wk-unit">km</span></div>` : ""}
      <label class="field wk-notes"><span>Notes</span><textarea id="wkNotes" rows="2" placeholder="Route, how it felt">${esc(doc.notes || "")}</textarea></label>
      <button class="btn primary wk-go" data-a="finish">Finish</button><button class="btn ghost wk-discard" data-a="discardact">Discard</button></div>`;
  }
  function liveWrap(doc) {
    if (isAct(doc)) return actWrap(doc);
    const fi = focusIdx(doc), p = progress(doc), past = !!(doc.imported && doc.backfill), run = !past && started(doc);
    return `<div class="wk-wrap"><header class="wk-lh"><button class="ib" data-a="hide" aria-label="${run ? "Minimise. The session keeps running" : "Close preview"}">${ico("chevron-down", "lg")}</button><div class="wk-lt"><b>${esc(doc.title)}</b>${run ? `<span class="wk-sub run"><i class="wk-dot"></i><span class="wk-clock" id="wkEl">0:00</span><span class="wk-sc">${p.a} of ${p.b} sets</span></span>` : past ? `<span class="wk-sub"><i class="wk-dot idle"></i>${esc(fmtDay(sDay(doc)))} · no timer</span>` : `<span class="wk-sub"><i class="wk-dot idle"></i>Preview · clock starts with your first set</span>`}</div><button class="wk-lnk wk-endb" data-a="finish">${past ? "Save" : "Finish"}</button></header>
      <div class="wk-pbar" role="progressbar" aria-label="Sets done" aria-valuemin="0" aria-valuemax="${p.b}" aria-valuenow="${p.a}"><i style="width:${p.b ? p.a / p.b * 100 : 0}%"></i></div>
      ${doc.exercises.length ? doc.exercises.map((x, i) => exHTML(x, i, i === fi, doc)).join("") : `<p class="wk-noex">No exercises yet. Add the first one to start logging.</p>`}
      <button class="btn wk-addex" data-a="addex">${ico("plus")}Add exercise</button>
      <label class="field wk-notes"><span>Notes</span><textarea id="wkNotes" rows="2" placeholder="How did it feel? Any pain, form notes">${esc(doc.notes || "")}</textarea></label>
      <button class="btn wk-go" data-a="finish">${past ? "Save session" : "Finish workout"}</button></div>`;
  }
  function liveHTML(doc) {
    return liveWrap(doc) + `
      <div class="wk-rest" id="wkRest" hidden><div class="wk-rbar"><i id="wkRB"></i></div><div class="wk-rin"><div class="wk-rt"><span id="wkRL">Rest</span><b id="wkRT">0:00</b></div><div class="wk-rb"><button class="btn sm" data-a="r-15" aria-label="15 seconds less">−15 s</button><button class="btn sm" data-a="r+15" aria-label="15 seconds more">+15 s</button><button class="btn sm" data-a="rskip">Skip</button></div></div></div>
      <div class="wk-conf" id="wkConf" hidden></div><div class="wk-conf" id="wkHow" hidden></div><div class="wk-conf" id="wkAdd" hidden></div>`;
  }
  function howHTML(ex) {
    const def = PR.EXERCISES[ex.exId] || {}, h = HOWTO[ex.exId], mus = Object.entries(def.muscles || {}).sort((a, b) => b[1] - a[1]).map(([g, c]) => `<span class="${c >= 1 ? "pri" : ""}">${MUSCLE[g] || g}</span>`).join("");
    const steps = h ? h[0] : [def.cue || ""];
    const q = encodeURIComponent(ex.name.replace(/^20 kg /, "") + " proper form");
    return `<div class="wk-cin wk-howc" role="document"><div class="wk-hh"><h2>${esc(ex.name)}</h2><button class="ib" data-a="howclose" aria-label="Close">${ico("x", "lg")}</button></div>
      ${animBox(ex.exId, "lg")}
      ${mus ? `<div class="wk-mus" aria-label="Muscles worked">${mus}</div>` : ""}
      <ol class="wk-steps">${steps.map((s, i) => `<li><span class="wk-sn2">${i + 1}</span><p>${esc(s)}</p></li>`).join("")}</ol>
      ${h ? `<p class="wk-mist">${ico("triangle-alert", "sm")}<span><b>Avoid:</b> ${esc(h[1])}</span></p>` : ""}
      <a class="btn wk-demo" href="https://www.youtube.com/results?search_query=${q}" target="_blank" rel="noopener noreferrer">${ico("play")}Watch a demo video</a></div>`;
  }
  function openLive(id) {
    if (live) return; const doc = Cloud.get("sessions", id); if (!doc || (doc.status !== "active" && !(doc.imported && doc.backfill))) return;
    closeRev(true);
    const el = document.createElement("div"); el.className = "wk-live"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Workout session");
    document.body.appendChild(el); document.body.classList.add("locked");
    live = { past: !!(doc.imported && doc.backfill), an: [], hw: [], just: null, el, id, t0: doc.imported ? null : doc.startedAt || (started(doc) ? +id.slice(2) : null), rest: null, saveT: null, wl: null, ei: null, edit: null };
    try { const r = JSON.parse(LSG("wk.rest") || "null"); if (r && r.id === id && r.end > Date.now() - 600000) live.rest = { end: r.end, total: r.total, over: false }; } catch (e) { }
    el.innerHTML = liveHTML(doc); mountIn(el, live.an); el.addEventListener("click", liveClick); el.addEventListener("input", liveInput); el.addEventListener("change", liveChange); el.addEventListener("focusin", liveFocus);
    LSS("wk.liveOpen", id); wake(); live.tick = setInterval(tick, 500); tick(); barSync();
  }
  function closeLive(keepLocked) {
    if (!live) return; clearInterval(live.tick); stopAll(live.an); stopAll(live.hw); flush(); try { live.wl && live.wl.release(); } catch (e) { }
    live.el.remove(); live = null; LSS("wk.liveOpen", null); if (!keepLocked && !rev) document.body.classList.remove("locked"); setTimeout(barSync, 0);
  }
  async function wake() { try { if (!live || !("wakeLock" in navigator) || (live.wl && !live.wl.released)) return; live.wl = await navigator.wakeLock.request("screen"); } catch (e) { } }
  function flush() { if (!live) return; clearTimeout(live.saveT); const d = cur(); if (d) Cloud.put("sessions", live.id, d); }
  function saveSoon() { if (!live) return; clearTimeout(live.saveT); live.saveT = setTimeout(flush, 500); }
  document.addEventListener("visibilitychange", () => { if (!live) return; if (document.visibilityState === "hidden") flush(); else { wake(); tick(); } });
  addEventListener("pagehide", () => { if (live) flush(); });
  function buzz() { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { } }
  function nextLabel() {
    const d = cur(); if (!d) return ""; const i = focusIdx(d), ex = d.exercises[i]; if (!ex) return "";
    const ni = nextIdx(ex); if (!ex.skipped && ni >= 0) return `next: set ${ni + 1} of ${ex.sets.length}`;
    const nx = d.exercises.findIndex(x => !exDone(x)); return nx >= 0 ? "next: " + d.exercises[nx].name : "";
  }
  function startRest(sec) { if (!live || live.past) return; live.rest = { end: Date.now() + sec * 1000, total: sec, over: false }; LSS("wk.rest", JSON.stringify({ id: live.id, end: live.rest.end, total: sec })); tick(); restShortcut(sec); }
  function endRest() { if (!live) return; live.rest = null; LSS("wk.rest", null); tick(); }
  function tick() {
    if (!live) return; const q = id => live.el.querySelector(id);
    const el = q("#wkEl"); if (el && live.t0) el.textContent = fmtClock((Date.now() - live.t0) / 1000);
    const bar = q("#wkRest"); if (!bar) return;
    if (!live.rest) { bar.hidden = true; live.el.classList.remove("resting"); return; }
    const left = (live.rest.end - Date.now()) / 1000, nl = nextLabel(); bar.hidden = false; live.el.classList.add("resting");
    if (left <= 0) {
      if (!live.rest.over) { live.rest.over = true; live.rest.overAt = Date.now(); buzz(); bar.classList.remove("over"); void bar.offsetWidth; bar.classList.add("over"); }
      q("#wkRL").textContent = "Rest over" + (nl ? " · " + nl : ""); q("#wkRT").textContent = "Go"; q("#wkRB").style.width = "0%"; bar.classList.remove("last");
      if (Date.now() - live.rest.overAt > 90000) endRest();
    } else { bar.classList.remove("over"); bar.classList.toggle("last", left <= 3); q("#wkRL").textContent = "Rest" + (nl ? " · " + nl : ""); q("#wkRT").textContent = fmtClock(left); q("#wkRB").style.width = Math.min(100, left / Math.max(1, live.rest.total) * 100) + "%"; }
  }
  function setW(doc, ei, si, nw, old) {
    const sets = doc.exercises[ei].sets; sets[si].w = nw;
    for (let j = si + 1; j < sets.length; j++) if (!sets[j].done && (sets[j].w === old || (sets[j].w == null && old == null))) sets[j].w = nw;
  }
  function ctx(e) { const x = e.target.closest(".wk-ex"), r = e.target.closest("[data-s]"); return { ei: x ? +x.dataset.e : -1, si: r ? +r.dataset.s : -1 }; }
  function liveFocus(e) { const i = e.target.closest && e.target.closest('.wk-in[data-k="w"]'); if (!i) return; const { ei, si } = ctx(e), d = cur(); if (d && ei >= 0 && si >= 0) live.wOld = { ei, si, v: d.exercises[ei].sets[si].w }; if (i.select) setTimeout(() => { try { i.select(); } catch (x) { } }, 0); }
  function liveInput(e) {
    if (e.target.id === "wkDist") { const dd = cur(); if (dd) { const v = num(e.target.value); dd.distanceKm = v > 0 ? v : null; saveSoon(); } return; }
    if (e.target.id === "wkAq") { live.el.querySelector("#wkAl").innerHTML = addList(e.target.value); return; }
    const d = cur(); if (!d) return; if (e.target.id === "wkNotes") { d.notes = e.target.value; saveSoon(); return; }
    const i = e.target.closest(".wk-in"); if (!i) return; const { ei, si } = ctx(e); if (ei < 0 || si < 0) return;
    const v = num(i.value); d.exercises[ei].sets[si][i.dataset.k === "w" ? "w" : "reps"] = i.dataset.k === "w" ? v : (v != null ? Math.round(v) : null); saveSoon();
  }
  function liveChange(e) {
    const i = e.target.closest && e.target.closest('.wk-in[data-k="w"]'); if (!i) return; const { ei, si } = ctx(e), d = cur(); if (!d || ei < 0 || si < 0) return;
    const o = live.wOld && live.wOld.ei === ei && live.wOld.si === si ? live.wOld.v : undefined; if (o !== undefined) { setW(d, ei, si, d.exercises[ei].sets[si].w, o); saveSoon(); }
  }
  function liveClick(e) {
    const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a, d = cur(); if (!d) return; const { ei, si } = ctx(e), ex = ei >= 0 ? d.exercises[ei] : null;
    const repaint = (scrollEx) => {
      const k = live.el.scrollTop; stopAll(live.an); live.el.querySelector(".wk-wrap").outerHTML = liveWrap(d); live.just = null; mountIn(live.el.querySelector(".wk-wrap"), live.an); live.el.scrollTop = k; tick();
      if (scrollEx != null) { const s = live.el.querySelector(`.wk-ex[data-e="${scrollEx}"]`); if (s) { const top = s.getBoundingClientRect().top - live.el.getBoundingClientRect().top + live.el.scrollTop - 72; live.el.scrollTo({ top, behavior: reduceMotion() ? "instant" : "smooth" }); } }
    };
    switch (a) {
      case "hide": if (!started(d)) { const id = live.id; closeLive(); Cloud.del("sessions", id); LSS("wk.rest", null); refreshUnder(); toast("Closed. Nothing was logged."); break; } closeLive(); refreshUnder(); break;
      case "openex": live.ei = ei; live.edit = null; repaint(ei); break;
      case "goex": live.ei = +b.dataset.i; live.edit = null; repaint(live.ei); break;
      case "edit": live.edit = { ei, si }; repaint(); break;
      case "canceledit": live.edit = null; repaint(); break;
      case "step": { const s = ex.sets[si], k = b.dataset.k, dir = +b.dataset.d;
        if (k === "w") { const prevW = si > 0 ? ex.sets[si - 1].w : null, base = s.w != null ? s.w : (prevW != null ? prevW : ex.target.weight || 0), nw = Math.max(0, Math.round((base + dir * (incStep(ex) || 2.5)) * 100) / 100); setW(d, ei, si, nw || null, s.w); }
        else { const base = s.reps != null ? s.reps : ex.target.repLo || 0, nr = Math.max(0, base + dir); s.reps = nr || null; }
        const inp = live.el.querySelector(`#wk-${k}`); if (inp) inp.value = k === "w" ? (s.w != null ? s.w : "") : (s.reps != null ? s.reps : "");
        saveSoon(); break; }
      case "rpe": { const s = ex.sets[si], v = +b.dataset.v; s.rpe = s.rpe === v ? null : v; live.el.querySelectorAll(".wk-rirb button").forEach(x => x.setAttribute("aria-pressed", s.rpe === +x.dataset.v)); saveSoon(); break; }
      case "done": { const s = ex.sets[si];
        if (live.edit) { live.edit = null; if (!(s.reps > 0)) s.reps = ex.target.repLo || 1; flush(); repaint(); break; }
        if (!started(d) && !live.past) { d.startedAt = Date.now() - 60000; d.startWall = nowWall() - 1; live.t0 = d.startedAt; } s.done = true; if (!(s.reps > 0)) s.reps = ex.target.repLo || 1; s.at = live.past ? d.startWall : nowWall(); live.just = { ei, si };
        { const n = ex.sets[si + 1]; if (n && !n.done && (n.reps == null || n.reps === ex.target.repLo)) n.reps = s.reps; }
        const finished = nextIdx(ex) < 0, nx = d.exercises.findIndex(x => !exDone(x));
        if (finished && nx >= 0) live.ei = nx;
        if (finished && nx < 0) live.ei = ei; else startRest(ex.target.restSec || 90);
        flush(); repaint(finished && nx >= 0 ? nx : null); break; }
      case "addset": { const l = ex.sets[ex.sets.length - 1] || { w: ex.target.weight, reps: ex.target.repLo }; ex.sets.push({ w: l.w, reps: l.reps, rpe: null, done: false, at: null }); live.ei = ei; flush(); repaint(); break; }
      case "rmset": if (ex.sets.length > 1 && !ex.sets[ex.sets.length - 1].done) { ex.sets.pop(); flush(); repaint(); } break;
      case "skipex": { ex.skipped = true; const nx = d.exercises.findIndex(x => !exDone(x)); live.ei = nx >= 0 ? nx : ei; live.edit = null; flush(); repaint(nx >= 0 ? nx : null); break; }
      case "unskip": ex.skipped = false; live.ei = ei; flush(); repaint(); break;
      case "how": { const h = live.el.querySelector("#wkHow"); stopAll(live.hw); h.innerHTML = howHTML(ex); h.hidden = false; mountIn(h, live.hw); break; }
      case "howclose": stopAll(live.hw); live.el.querySelector("#wkHow").hidden = true; break;
      case "r-15": if (live.rest) { live.rest.end -= 15000; live.rest.over = false; LSS("wk.rest", JSON.stringify({ id: live.id, end: live.rest.end, total: live.rest.total })); tick(); } break;
      case "r+15": { const r = live.rest || { end: Date.now(), total: 0 }; r.end = Math.max(r.end, Date.now()) + 15000; r.total = Math.max(15, r.total + 15); r.over = false; live.rest = r; LSS("wk.rest", JSON.stringify({ id: live.id, end: r.end, total: r.total })); tick(); break; }
      case "rskip": endRest(); break;
      case "applytgt": { const tg = tgtOf(d, ex); if (tg) { ex.sets.forEach(x => { if (!x.done) { x.w = tg.w; if (tg.reps != null) x.reps = tg.reps; } }); flush(); repaint(); } break; }
      case "addex": openAdd(); break;
      case "dist": { const nv = Math.max(0, r1((d.distanceKm || 0) + (+b.dataset.d) * .5)); d.distanceKm = nv > 0 ? nv : null; const inp = live.el.querySelector("#wkDist"); if (inp) inp.value = nv > 0 ? nv : ""; saveSoon(); break; }
      case "discardact": { const c = live.el.querySelector("#wkConf"); c.innerHTML = `<div class="wk-cin"><h2>Discard this ${esc(d.title.toLowerCase())}?</h2><p class="small sec" style="margin:4px 0 14px">It will not be saved.</p><div class="row"><button class="btn" data-a="fno">Keep going</button><button class="btn danger" data-a="discard">Discard</button></div></div>`; c.hidden = false; break; }
      case "addclose": live.el.querySelector("#wkAdd").hidden = true; break;
      case "pickex": { d.exercises.push(newEx(b.dataset.x, doneList().filter(x => x.id !== d.id), null, noLoadOf(d))); live.ei = d.exercises.length - 1; live.edit = null; live.el.querySelector("#wkAdd").hidden = true; flush(); repaint(live.ei); break; }
      case "finish": { if (live.past) { const id = live.id, n = stats(d).sets; closeLive(); if (!n) Cloud.del("sessions", id); refreshUnder(); toast(n ? "Session saved" : "Nothing was logged"); break; } if (isAct(d)) { const c0 = live.el.querySelector("#wkConf"); c0.innerHTML = `<div class="wk-cin"><h2>Finish this ${esc(d.title.toLowerCase())}?</h2><p class="small sec" style="margin:4px 0 14px">${esc(fmtClock((Date.now() - live.t0) / 1000))} so far. After the watch syncs you'll see your heart-rate review.</p><div class="row"><button class="btn" data-a="fno">Keep going</button><button class="btn primary" data-a="fgo">Finish</button></div></div>`; c0.hidden = false; break; }
        const st = stats(d), tot = progress(d).b, c = live.el.querySelector("#wkConf");
        c.innerHTML = `<div class="wk-cin"><h2>${st.sets ? "Finish this workout?" : "No sets logged yet"}</h2><p class="small sec" style="margin:4px 0 14px">${st.sets ? `${st.sets} of ${tot} sets done across ${st.exs} exercise${st.exs === 1 ? "" : "s"}. After the watch syncs you'll see your heart-rate review.` : "Nothing was logged. Keep going, or discard this session."}</p><div class="row">${st.sets ? "" : `<button class="btn danger" data-a="discard">Discard</button>`}<button class="btn" data-a="fno">Keep going</button>${st.sets ? `<button class="btn primary" data-a="fgo">Finish</button>` : ""}</div></div>`; c.hidden = false; break; }
      case "fno": live.el.querySelector("#wkConf").hidden = true; break;
      case "discard": { const id = live.id; closeLive(); Cloud.del("sessions", id); LSS("wk.rest", null); refreshUnder(); toast("Session discarded"); break; }
      case "fgo": { d.status = "done"; d.endWall = nowWall(); const id = live.id; closeLive(true); LSS("wk.rest", null); Cloud.put("sessions", id, d); openRev("s", id); break; }
    }
  }
  function refreshUnder() { try { if (tab === "today") renderToday(); else if (tab === "workouts") render(); } catch (e) { } }

  // ───────────────────────── Today card
  function todayCard(D, sel) {
    if (sel !== today()) return "";
    const p = todayPlan(), act = activeOne(), dl = doneList().filter(x => sDay(x) === sel).sort((a, b) => b.startWall - a.startWall), dn = dl.find(x => !isAct(x)), acts = dl.filter(isAct);
    const title = act ? act.title : dn ? dn.title : p.title;
    const foot = acts.map(a => `<button class="dayrow wk-trow3" data-a="review" data-id="${esc(a.id)}"><span class="gl wk-gl act">${ico(actIcon(a))}</span><span class="tx"><b>${esc(a.title)}</b>${durTxt(durMin(a))}${a.distanceKm > 0 ? " · " + r1(a.distanceKm) + " km" : ""}</span><span class="ch">${ico("chevron-right")}</span></button>`).join("") + (act ? "" : `<button class="wk-lnk wk-oth" data-a="other">${ico("plus", "sm")}Other workout</button>`);
    let h = `<section class="card wk-today" aria-label="Today's training"><div class="wk-trow1"><div class="wk-t-title sm">${esc(title)}</div>${p.items.length && !dn && !act ? chip(p.mode) : ""}</div>`;
    const th = `<div class="wk-ths">${p.items.slice(0, 3).map(it => thumbHTML(it.exId)).join("")}${p.items.length > 3 ? `<span class="wk-more">+${p.items.length - 3}</span>` : ""}</div>`;
    if (act) h += `<p class="small sec wk-tm">${isAct(act) ? "In progress · " + durTxt(durMin(act)) : started(act) ? "In progress · " + durTxt(durMin(act)) + " · " + stats(act).sets + " sets logged" : "Opened, not started"}</p><div class="wk-trow2">${isAct(act) ? `<span class="wk-actic sm">${ico(actIcon(act))}</span>` : th}<button class="btn primary" data-a="resume" data-id="${esc(act.id)}">${ico("play")}Resume</button></div>`;
    else if (dn) { const st = stats(dn); h += `<p class="small sec wk-tm">Done · ${dn.imported ? "" : durTxt(durMin(dn)) + " · "}${st.sets} sets${st.vol ? " · " + fmtN(st.vol) + " kg" : ""}</p><div class="wk-trow2"><span></span><button class="btn" data-a="review" data-id="${esc(dn.id)}">${ico("check")}Review</button></div>`; }
    else if (!p.items.length) {
      const ws = ((D && D.raw && D.raw.workouts) || []).filter(w => w[1] > w[0]);
      if (ws.length) h += ws.map(w => { let sv = ""; try { const v = reviewFor({ s: w[0], e: w[1] }).strain; if (v != null) sv = ` · strain ${v.toFixed(1)}`; } catch (e) { } return `<p class="small sec" style="margin:6px 0 0">${esc(w[2] || "Workout")} ${hm(w[0])}–${hm(w[1])}${sv}</p>`; }).join("");
      else h += `<p class="small muted" style="margin:6px 0 0">${esc(p.modeNote)}</p>`;
    } else h += `<p class="small sec wk-tm">About ${p.minutes} min · ${p.items.length} exercises · ${p.items.reduce((a, it) => a + it.sets, 0)} sets</p><div class="wk-trow2">${th}<button class="btn primary" data-a="start">${ico("play")}Start</button></div>`;
    return h + foot + `</section>`;
  }
  function wireToday(el) { if (!el || el._wkT) return; el._wkT = 1; el.addEventListener("click", onClick); }

  // ───────────────────────── tab render + actions
  function render(el) {
    root = el || root; if (!root) return; stopAll(anims);
    try { onNewData(); } catch (e) { }
    const tabs = [["plan", "Plan"], ["history", "History"], ["progress", "Progress"]];
    root.innerHTML = `<div class="seg wk-seg" role="group" aria-label="Workouts sections">${tabs.map(t => `<button data-a="view" data-v="${t[0]}" class="${view === t[0] ? "on" : ""}" aria-pressed="${view === t[0]}">${t[1]}</button>`).join("")}</div><div class="stack wk-body${entered[view] ? "" : " enter"}">${view === "plan" ? planHTML() : view === "history" ? histHTML() : progHTML()}</div>`;
    entered[view] = 1;
    if (!root._wk) { root._wk = 1; root.addEventListener("click", onClick); }
    if (view === "progress") { wireProgress(); wirePB(); }
    if (view === "plan" && pOpen >= 0) mountIn(root.querySelector(".wk-pex.open"), anims);
  }
  function onClick(e) {
    const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "view") { view = b.dataset.v; LSS("wk.view", view); render(); scrollTo({ top: 0, behavior: "instant" }); }
    else if (a === "start") { const p = todayPlan(); if (!p.items.length || activeOne()) return; const doc = startSession(p); openLive(doc.id); }
    else if (a === "resume") openLive(b.dataset.id || (activeOne() || {}).id);
    else if (a === "review") openRev("s", b.dataset.id);
    else if (a === "wreview") openRev("w", b.dataset.k);
    else if (a === "change") { chg = !chg; render(); }
    else if (a === "tpl") { LSS("wk.tpl", JSON.stringify({ d: today(), t: b.dataset.t })); chg = false; render(); }
    else if (a === "ai") runAI();
    else if (a === "aiapply") applyAI();
    else if (a === "aino") { ai = {}; render(); }
    else if (a === "past") openPast();
    else if (a === "other") openOther();
    else if (a === "more") { histN += 20; render(); }
    else if (a === "plx") { const i = +b.dataset.i, was = pOpen === i; stopAll(anims); root.querySelectorAll(".wk-pex").forEach(r => { r.classList.remove("open"); r.querySelector(".wk-pb").hidden = true; r.querySelector(".wk-prow").setAttribute("aria-expanded", "false"); }); pOpen = was ? -1 : i; if (!was) { const r = b.closest(".wk-pex"); r.classList.add("open"); r.querySelector(".wk-pb").hidden = false; b.setAttribute("aria-expanded", "true"); mountIn(r, anims); } }
    else if (a === "pex") {
      progEx = b.dataset.x; const box = root.querySelector('#wkStrength [aria-label="Exercise"]');
      if (!box) { render(); return; }
      box.querySelectorAll(".mchip").forEach(c => { const on = c.dataset.x === progEx; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); });
      wireProgress();
      if (b.dataset.scroll) { const c = box.querySelector(`.mchip[data-x="${progEx}"]`); if (c) box.scrollTo({ left: Math.max(0, c.offsetLeft - box.offsetLeft - 16), behavior: "instant" }); const sc = root.querySelector("#wkStrength"); scrollTo({ top: sc.getBoundingClientRect().top + scrollY - $("#hdr").offsetHeight - 8, behavior: reduceMotion() ? "instant" : "smooth" }); }
    }
    else if (a === "pball") { pbAll = !pbAll; const y = scrollY; render(); scrollTo({ top: y, behavior: "instant" }); }
  }

  function promptLines(a, b) {
    const all = doneList(), ss = all.filter(s => !isAct(s)), inR = ss.filter(s => sDay(s) >= a && sDay(s) <= b), actsR = all.filter(s => isAct(s) && sDay(s) >= a && sDay(s) <= b);
    let wl = []; try { wl = C ? PR.watchHistory(C, allSessions()).filter(w => w.day >= a && w.day <= b) : []; } catch (e) { }
    if (!inR.length && !wl.length && !actsR.length) return "";
    const withStrain = ss.map(s => { if (s.strain != null || s.watch || !C) return s; const w = appWin(s); let v = null; try { v = w ? reviewFor(w).strain : null; } catch (e) { } return v != null ? Object.assign({}, s, { strain: v }) : s; });
    let t = inR.length ? PR.promptLines(a, b, withStrain) : "";
    if (wl.length) t += (t ? "\n" : "") + "Other watch workouts: " + wl.map(w => `${PR.dayIso(w.day).slice(5)} ${w.type || "Workout"} ${Math.round(w.e - w.s)}min` + (w.review.strain != null ? ` strain${w.review.strain.toFixed(1)}` : "")).join(", ");
    try { const ps = pbSummary(a, b).pbs; if (ps.length) t += (t ? "\n" : "") + "Personal bests: " + ps.map(x => `${PR.dayIso(x.d).slice(5)} ${x.name} ${x.set} = ${x.text}`).join(", "); } catch (e) { }
    if (actsR.length) t += (t ? "\n" : "") + "Activities: " + actsR.map(x => { let v = null; try { const w = x.watch || appWin(x); v = w && C ? reviewFor(w).strain : null; } catch (e) { } return `${PR.dayIso(sDay(x)).slice(5)} ${x.title} ${durMin(x)}min` + (x.distanceKm > 0 ? ` ${r1(x.distanceKm)}km` : "") + (v != null ? ` strain${v.toFixed(1)}` : ""); }).join(", ");
    return t;
  }

  // ---- Global timer bar: visible on every tab while a started session exists and the overlay is closed. State comes from the store + localStorage (wk.rest), so it survives tab switches and reloads.
  // Optional iPhone Clock timer (default OFF): needs a Shortcut named "Rest Timer" that takes the seconds as text input.
  function restShortcut(sec) { try { if (LSG("wk.clockTimer") === "1") location.href = "shortcuts://x-callback-url/run-shortcut?name=Rest%20Timer&input=text&text=" + encodeURIComponent(sec); } catch (e) { } }
  const bar = { el: null, doc: null, t: null, last: 0, txt: "", num: null, lbl: null, fill: null };
  function barDoc() { const d = activeOne(); return d && started(d) && !(d.imported && d.backfill) ? d : null; }
  function barEnsure() {
    if (bar.el) return;
    const b = document.createElement("button"); b.type = "button"; b.id = "wkBar"; b.className = "wk-bar"; b.setAttribute("role", "status"); b.setAttribute("aria-label", "Workout timer, tap to return");
    const dot = document.createElement("i"); dot.className = "wk-bdot"; const l = document.createElement("span"); l.className = "wk-bl"; const n = document.createElement("b"); n.className = "wk-bn"; n.setAttribute("aria-live", "off");
    const g = document.createElement("span"); g.className = "wk-bg"; const f = document.createElement("i"); g.appendChild(f);
    const go = document.createElement("span"); go.className = "wk-bgo"; go.textContent = "Open"; go.setAttribute("aria-hidden", "true");
    b.append(dot, l, n, go, g); bar.el = b; bar.lbl = l; bar.num = n; bar.fill = f;
    b.addEventListener("click", () => { const d = barDoc(); if (!d) { barSync(); return; } try { const r = JSON.parse(LSG("wk.rest") || "null"); if (r && r.end <= Date.now()) LSS("wk.rest", null); } catch (e) { } openLive(d.id); });
    const app = document.getElementById("app"); if (app) app.insertBefore(b, app.firstChild); else document.body.prepend(b);
  }
  function barSync() {
    if (live) { barHide(); } else { bar.doc = barDoc(); if (!bar.doc) { barHide(); if (bar.t) { clearInterval(bar.t); bar.t = null; } return; } }
    if (!bar.t && (bar.doc || live)) bar.t = setInterval(barTick, 500);
    if (!live && bar.doc) { barEnsure(); bar.last = Date.now(); barTick(); }
    else if (live && bar.t) { /* overlay shows the timer; keep interval so the bar returns when it closes */ }
  }
  function barHide() { if (bar.el) { bar.el.remove(); bar.el = null; } document.body.classList.remove("wk-bar-on"); }
  function barTick() {
    if (live) { if (bar.el) barHide(); return; }
    if (Date.now() - bar.last > 2000) { bar.last = Date.now(); bar.doc = barDoc(); }
    if (!bar.doc) { barHide(); clearInterval(bar.t); bar.t = null; return; }
    barEnsure(); document.body.classList.add("wk-bar-on");
    let r = null; try { r = JSON.parse(LSG("wk.rest") || "null"); } catch (e) { }
    if (r && r.id !== bar.doc.id) r = null;
    const d = bar.doc, t0 = d.startedAt || +String(d.id).slice(2) || null, now = Date.now(); let mode, lbl, num, pct = 0;
    if (r && r.end > now) { mode = "rest"; lbl = "Rest"; num = fmtClock((r.end - now) / 1000); pct = Math.min(100, (r.end - now) / 1000 / Math.max(1, r.total) * 100); }
    else if (r && now - r.end < 90000) { mode = "over"; lbl = "Rest over, go!"; num = "GO"; }
    else { if (r) LSS("wk.rest", null); mode = "work"; lbl = "Workout"; num = t0 ? fmtClock((now - t0) / 1000) : "0:00"; }
    const el = bar.el; if (el.dataset.m !== mode) { el.dataset.m = mode; el.classList.toggle("rest", mode === "rest"); el.classList.toggle("over", mode === "over"); if (mode === "over") buzz(); }
    if (bar.lbl.textContent !== lbl) bar.lbl.textContent = lbl; if (bar.num.textContent !== num) bar.num.textContent = num; bar.fill.style.width = pct + "%";
  }
  (function wireClockToggle() { const c = document.getElementById("st-clock"); if (!c) return; c.checked = LSG("wk.clockTimer") === "1"; c.addEventListener("change", () => LSS("wk.clockTimer", c.checked ? "1" : null)); })();
  addEventListener("load", () => setTimeout(barSync, 800));
  addEventListener("pageshow", () => barSync());

  addEventListener("load", () => setTimeout(() => { try { const id = LSG("wk.liveOpen"); if (id && !live) openLive(id); } catch (e) { } }, 500));
  function showView(v) { view = v; LSS("wk.view", v); }
  return { render, todayCard, wireToday, promptLines, onNewData, pbSummary, showView };
})();
