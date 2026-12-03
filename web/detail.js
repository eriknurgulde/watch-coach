"use strict";
/* Watch Coach: detail pages (tap a card on Today), a clean sleep timeline + sleep analysis,
   daily to-dos and trend insights. Loaded before app.js; only uses app.js globals inside functions. */

// ───────────────────────── sleep timeline
// The watch sometimes re-sends a revised version of a night. Every version is stored, so the raw stage
// minutes overlap and add up to far more than the night. Paint the rows in the order they arrived
// (newest last, so newest wins) onto a minute grid and read the stages from that.
function sleepTimeline(D) {
  const s = D && D.sleep; if (!s) return null; if (s._tl) return s._tl;
  const a = s.spanStart, b = s.spanEnd, n = Math.max(0, b - a), arr = new Array(n).fill(null);
  for (const r of D.raw.sleep) {
    if (r[3] !== s.src || r[2] === "inbed" || r[1] <= a || r[0] >= b) continue;
    for (let i = Math.max(0, r[0] - a), e = Math.min(n, r[1] - a); i < e; i++) if (!(r[2] === "asleep" && arr[i])) arr[i] = r[2];
  }
  const staged = s.hasStages;
  for (let i = 0; i < n; i++) { let k = arr[i] || "awake"; if (staged && k === "asleep") k = "core"; if (!staged && k !== "awake") k = "asleep"; arr[i] = k; }
  const segs = []; for (let i = 0; i < n; i++) { const L = segs[segs.length - 1]; if (L && L[2] === arr[i]) L[1]++; else segs.push([a + i, a + i + 1, arr[i]]); }
  const tot = { deep: 0, core: 0, rem: 0, awake: 0, asleep: 0 }; for (const k of arr) tot[k]++;
  return (s._tl = { a, b, arr, segs, tot, asleep: tot.deep + tot.core + tot.rem + tot.asleep, staged });
}
// replace the double-counted stage minutes with the clean ones (scores are already computed and don't use them)
function cleanStages(C) { for (const D of C.days) if (D.sleep) { const t = sleepTimeline(D); if (t) D.sleep.stages = { ...t.tot }; } }
const STAGE = { names: { deep: "Deep", core: "Light", rem: "REM", awake: "Awake", asleep: "Asleep" }, cols: { deep: "var(--deep)", core: "var(--core)", rem: "var(--rem)", awake: "var(--awake)", asleep: "var(--sleep)" } };
function hrAround(D) { const p = C.byDay.get(D.d - 1); return [...(p ? p.raw.hr : []), ...D.raw.hr]; }
function nearestHR(pts, m, maxGap = 10) {
  if (!pts.length) return null; let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][0] < m) lo = mid; else hi = mid; }
  const p = Math.abs(pts[lo][0] - m) <= Math.abs(pts[hi][0] - m) ? pts[lo] : pts[hi];
  return Math.abs(p[0] - m) <= maxGap ? p : null;
}

// hypnogram with a drag scrubber (Today card and the sleep page). o.hr adds the heart-rate line under it.
function sleepChart(el, D, o = {}) {
  const tl = sleepTimeline(D), rd = o.readout || $("#slRead");
  const W = Math.max(280, el.clientWidth || 320), P = { l: 48, r: 6, t: 6, b: 24 };
  const rows = tl.staged ? ["awake", "rem", "core", "deep"] : ["awake", "asleep"];
  const rh = 28, hrH = o.hr ? 70 : 0, gap = o.hr ? 16 : 0, rowsH = rows.length * rh, H = P.t + rowsH + gap + hrH + P.b;
  const a = tl.a, b = tl.b, x = m => P.l + (W - P.l - P.r) * (m - a) / (b - a || 1);
  let svg = svgEl(W, H, "Sleep stages through the night");
  rows.forEach((k, i) => { svg += `<text x="${P.l - 8}" y="${P.t + i * rh + rh / 2 + 4}" text-anchor="end" font-size="12" fill="var(--text-secondary)">${STAGE.names[k]}</text><line x1="${P.l}" x2="${W - P.r}" y1="${P.t + i * rh + rh / 2}" y2="${P.t + i * rh + rh / 2}" stroke="var(--grid)"/>`; });
  tl.segs.forEach((g, i) => { const ri = rows.indexOf(g[2]); if (ri < 0) return; svg += `<rect data-i="${i}" x="${x(g[0])}" y="${P.t + ri * rh + 5}" width="${Math.max(1.5, x(g[1]) - x(g[0]) - 1)}" height="${rh - 10}" rx="3" fill="${STAGE.cols[g[2]]}"/>`; });
  const hrPts = o.hr ? hrAround(D).filter(p => p[0] >= a && p[0] <= b) : [];
  let yH = null;
  if (o.hr) {
    const top = P.t + rowsH + gap;
    if (hrPts.length > 1) {
      const vs = hrPts.map(p => p[1]), lo = Math.floor(Math.min(...vs) / 5) * 5 - 2, hi = Math.ceil(Math.max(...vs) / 5) * 5 + 2;
      yH = v => top + hrH * (1 - (v - lo) / (hi - lo || 1));
      let d = "", prev = null; for (const [m, v] of hrPts) { d += (prev != null && m - prev <= MAX_GAP ? "L" : "M") + x(m).toFixed(1) + "," + yH(v).toFixed(1); prev = m; }
      svg += `<text x="${P.l - 8}" y="${top + 12}" text-anchor="end" font-size="12" fill="var(--text-secondary)">HR</text><text x="${P.l - 8}" y="${top + 28}" text-anchor="end" font-size="11" fill="var(--text-muted)">${Math.max(...vs)}</text><text x="${P.l - 8}" y="${top + hrH}" text-anchor="end" font-size="11" fill="var(--text-muted)">${Math.min(...vs)}</text><line x1="${P.l}" x2="${W - P.r}" y1="${top + hrH}" y2="${top + hrH}" stroke="var(--grid)"/><path d="${d}" fill="none" stroke="var(--rhr)" stroke-width="1.75" stroke-linejoin="round"/>`;
    } else svg += `<text x="${P.l}" y="${top + 30}" font-size="12" fill="var(--text-muted)">No heart rate recorded overnight</text>`;
  }
  // hour ticks on whole hours
  const ppm = (W - P.l - P.r) / (b - a || 1), step = 60 * Math.max(1, Math.ceil(46 / (ppm * 60)));
  svg += `<text x="${P.l}" y="${H - 6}" text-anchor="start" font-size="12" fill="var(--text-muted)">${hm(a)}</text>`;
  for (let m = Math.ceil(a / step) * step; m < b; m += step) if (x(m) - P.l >= 50 && W - P.r - x(m) >= 50) svg += `<text x="${x(m)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-muted)">${hm(m)}</text>`;
  svg += `<text x="${W - P.r}" y="${H - 6}" text-anchor="end" font-size="12" fill="var(--text-muted)">${hm(b)}</text>`;
  svg += `<rect class="hlr" rx="4" fill="none" stroke="var(--text-primary)" stroke-width="1.5" visibility="hidden"/><line class="xh" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-primary)" stroke-opacity=".6" visibility="hidden"/>${o.hr ? `<circle class="dt" r="4" fill="var(--rhr)" stroke="var(--surface-1)" stroke-width="2" visibility="hidden"/>` : ""}<rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/>`;
  el.innerHTML = svg + "</svg>";
  const sv = el.querySelector("svg"), xh = sv.querySelector(".xh"), hl = sv.querySelector(".hlr"), dt = sv.querySelector(".dt");
  const allHR = hrAround(D);
  const def = () => { rd.innerHTML = `<span class="muted">Drag across the chart to see what happened when</span>`; [xh, hl, dt].forEach(n => n && n.setAttribute("visibility", "hidden")); };
  def();
  const show = e => {
    const r = sv.getBoundingClientRect(), m = clamp(Math.round(a + ((e.clientX - r.left) * W / r.width - P.l) / (W - P.l - P.r) * (b - a)), a, b - 1);
    const gi = tl.segs.findIndex(g => m >= g[0] && m < g[1]); if (gi < 0) return; const g = tl.segs[gi], ri = rows.indexOf(g[2]);
    xh.setAttribute("x1", x(m)); xh.setAttribute("x2", x(m)); xh.setAttribute("visibility", "visible");
    hl.setAttribute("x", x(g[0]) - 1); hl.setAttribute("y", P.t + ri * rh + 4); hl.setAttribute("width", Math.max(3, x(g[1]) - x(g[0]) + 1)); hl.setAttribute("height", rh - 8); hl.setAttribute("visibility", "visible");
    const hp = nearestHR(allHR, m);
    if (dt) { if (hp && yH && hp[0] >= a && hp[0] <= b) { dt.setAttribute("cx", x(hp[0])); dt.setAttribute("cy", yH(hp[1])); dt.setAttribute("visibility", "visible"); } else dt.setAttribute("visibility", "hidden"); }
    rd.innerHTML = `<span class="rv" style="color:${STAGE.cols[g[2]]}">${STAGE.names[g[2]]}</span><span><b>${hm(m)}</b></span><span class="muted" title="${hm(g[0])}–${hm(g[1])}">${g[1] - g[0]} min block</span>${hp ? `<span class="hrv">${ico("heart-pulse", "sm")}<b>${hp[1]}</b></span>` : ""}`;
  };
  sv.addEventListener("pointerdown", show);
  sv.addEventListener("pointermove", show);
  sv.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") def(); });
  const out = e => { if (!el.contains(e.target)) { def(); document.removeEventListener("pointerdown", out); } };
  sv.addEventListener("pointerdown", () => { document.removeEventListener("pointerdown", out); setTimeout(() => document.addEventListener("pointerdown", out), 0); });
}

// generic time-of-day chart with a scrubber (strain build-up, stress)
function tsChart(el, o) {
  const W = Math.max(280, el.clientWidth || 320), H = o.h || 160, P = { l: 36, r: 6, t: 8, b: 24 };
  const x = m => P.l + (W - P.l - P.r) * (m - o.x0) / (o.x1 - o.x0 || 1), y = v => P.t + (H - P.t - P.b) * (1 - (v - o.yMin) / (o.yMax - o.yMin || 1));
  let s = svgEl(W, H, o.label || "chart") + axisY(W, P, y, o.ticks, o.tickFmt);
  if (o.band) s += `<rect x="${P.l}" y="${y(o.band[1])}" width="${W - P.l - P.r}" height="${y(o.band[0]) - y(o.band[1])}" fill="${o.bandColor || "var(--accent)"}" opacity=".12"/>`;
  const pts = o.pts;
  if (o.bars) pts.forEach(([m, v]) => { const top = y(Math.max(v, o.yMin + (o.yMax - o.yMin) * .02)); s += `<rect x="${x(m) + .5}" y="${top}" width="${Math.max(1, x(m + o.bars) - x(m) - 1)}" height="${y(o.yMin) - top}" rx="1.5" fill="${o.colorOf ? o.colorOf(v) : o.color}"/>`; });
  else { let d = "", prev = null; for (const [m, v] of pts) { d += (prev != null && m - prev <= (o.gap || 20) ? "L" : "M") + x(m).toFixed(1) + "," + y(v).toFixed(1); prev = m; } s += `<path d="${d}" fill="none" stroke="${o.color}" stroke-width="2" stroke-linejoin="round"/>`; }
  for (const h of [0, 6, 12, 18, 24]) { const m = o.x0 + h * 60; if (m < o.x0 || m > o.x1) continue; s += `<text x="${x(m)}" y="${H - 6}" text-anchor="${h === 0 ? "start" : h === 24 ? "end" : "middle"}" font-size="12" fill="var(--text-muted)">${String(h).padStart(2, "0")}:00</text>`; }
  s += `<line class="xh" y1="${P.t}" y2="${H - P.b}" stroke="var(--text-muted)" visibility="hidden"/><circle class="dt" r="4.5" fill="${o.color || "var(--text-primary)"}" stroke="var(--surface-1)" stroke-width="2" visibility="hidden"/><rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent"/></svg>`;
  el.innerHTML = s;
  const sv = el.querySelector("svg"), xh = sv.querySelector(".xh"), dt = sv.querySelector(".dt"), rd = o.readout;
  const def = () => { if (rd) rd.innerHTML = o.def || ""; xh.setAttribute("visibility", "hidden"); dt.setAttribute("visibility", "hidden"); };
  def(); if (!pts.length) return;
  const show = e => {
    const r = sv.getBoundingClientRect(), m = o.x0 + ((e.clientX - r.left) * W / r.width - P.l) / (W - P.l - P.r) * (o.x1 - o.x0);
    const p = nearestHR(pts, o.bars ? m - o.bars / 2 : m, 1e9); if (!p) return;
    const cx = o.bars ? x(p[0] + o.bars / 2) : x(p[0]);
    xh.setAttribute("x1", cx); xh.setAttribute("x2", cx); xh.setAttribute("visibility", "visible");
    dt.setAttribute("cx", cx); dt.setAttribute("cy", y(p[1])); dt.setAttribute("visibility", "visible"); if (o.colorOf) dt.setAttribute("fill", o.colorOf(p[1]));
    if (rd) rd.innerHTML = o.fmt(p);
  };
  sv.addEventListener("pointerdown", show); sv.addEventListener("pointermove", show);
  sv.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") def(); });
  const out = e => { if (!el.contains(e.target)) { def(); document.removeEventListener("pointerdown", out); } };
  sv.addEventListener("pointerdown", () => { document.removeEventListener("pointerdown", out); setTimeout(() => document.addEventListener("pointerdown", out), 0); });
}

// ───────────────────────── sleep analysis
const bedN = m => { let v = ((m % DAY) + DAY) % DAY; if (v < 720) v += DAY; return v; };
const wakeN = m => ((m % DAY) + DAY) % DAY;
function usualSleep(d) {
  const ps = C.days.filter(x => x.d < d && x.d >= d - 7 && x.sleep); if (ps.length < 3) return null;
  return { bed: mean(ps.map(x => bedN(x.sleep.start))), wake: mean(ps.map(x => wakeN(x.sleep.end))), n: ps.length };
}
function sleepAnalysis(D) {
  const s = D.sleep, tl = sleepTimeline(D); if (!tl) return null;
  const A = { s, tl, good: [], bad: [], tonight: [] }, sl = tl.asleep || 1;
  A.pct = { deep: tl.tot.deep / sl * 100, core: tl.tot.core / sl * 100, rem: tl.tot.rem / sl * 100 };
  const segs = tl.segs, fi = segs.findIndex(g => g[2] !== "awake");
  let li = -1; segs.forEach((g, i) => { if (g[2] !== "awake") li = i; });
  A.wakeups = segs.filter((g, i) => g[2] === "awake" && i > fi && i < li).length;
  A.awakeMin = tl.tot.awake;
  let cur = 0; A.longest = 0; for (const k of tl.arr) { if (k === "awake") cur = 0; else A.longest = Math.max(A.longest, ++cur); }
  const fd = segs.find(g => g[2] === "deep"); A.firstDeep = fd && fi >= 0 ? fd[0] - segs[fi][0] : null;
  let ep = 0, le = -1e9; for (const g of segs) if (g[2] === "rem") { if (g[0] - le > 15) ep++; le = g[1]; } A.remEp = ep;
  const mid = (s.start + s.end) / 2; let d1 = 0; for (const g of segs) if (g[2] === "deep") d1 += Math.max(0, Math.min(g[1], mid) - g[0]);
  A.deepEarly = tl.tot.deep ? d1 / tl.tot.deep * 100 : null;
  const hr = hrAround(D).filter(p => p[0] >= s.start && p[0] <= s.end);
  if (hr.length >= 6) { A.hrAvg = mean(hr.map(p => p[1])); const mn = hr.reduce((m, p) => p[1] < m[1] ? p : m); A.hrMin = mn[1]; A.hrMinAt = mn[0]; A.hrMinPos = (mn[0] - s.start) / (s.end - s.start || 1); }
  A.usual = usualSleep(D.d); A.bedDiff = A.usual ? bedN(s.start) - A.usual.bed : null;
  const good = (h, b) => A.good.push({ h, b }), bad = (h, b) => A.bad.push({ h, b });
  const short = D.need * 60 - s.asleep;
  if (short <= 0) good("You met your sleep need", `${dur(s.asleep)} asleep against ${dur(D.need * 60)} needed.`);
  else if (short > 45) bad(`${dur(short)} short of your need`, `You needed about ${dur(D.need * 60)} (more after hard days or short nights). Too little sleep is the biggest drag on recovery.`);
  else good("Close to your sleep need", `Only ${dur(short)} under ${dur(D.need * 60)}.`);
  if (tl.staged) {
    const dp = Math.round(A.pct.deep), rp = Math.round(A.pct.rem);
    if (dp >= 13) good(`Plenty of deep sleep (${dp}%)`, "Deep sleep is when your body repairs muscle. Typical is 13–23%.");
    else if (dp < 10) bad(`Little deep sleep (${dp}%)`, "Typical is 13–23%. Alcohol, caffeine after midday, a warm room and hard late training all cut deep sleep.");
    if (rp >= 20) good(`Good REM sleep (${rp}%)`, "REM supports memory, mood and learning new movements. Typical is 20–25%.");
    else if (rp < 15) bad(`Low REM sleep (${rp}%)`, "Most REM comes in the last hours of the night, so a short night or an early alarm cuts REM first.");
  }
  const broken = A.wakeups >= 4 || A.awakeMin >= 30;
  if (broken) bad(`Broken sleep: ${A.wakeups} wake-ups, ${A.awakeMin} min awake`, "Noise, light, a warm room, a full bladder or alcohol are the usual reasons.");
  else if (A.wakeups <= 2 && A.awakeMin < 20) good(A.wakeups ? `Few interruptions (${A.wakeups} brief wake-up${A.wakeups > 1 ? "s" : ""})` : "No interruptions", `Longest unbroken stretch: ${dur(A.longest)}.`);
  const late = A.bedDiff != null && A.bedDiff > 60;
  if (late) bad(`Asleep ${dur(A.bedDiff)} later than usual`, `You fell asleep at ${hm(s.start)}; your 7-night average is ${hm(A.usual.bed)}. Moving bedtime around makes your body clock lag, like mild jet lag.`);
  else if (A.bedDiff != null && Math.abs(A.bedDiff) <= 30) good("On your usual schedule", `Asleep at ${hm(s.start)}, within 30 min of your average (${hm(A.usual.bed)}).`);
  const clock = wakeN(s.start);
  if (!late && clock >= 60 && clock < 720) bad(`Late night: asleep at ${hm(s.start)}`, `With a ${hm(s.end)} wake-up you'd need to be asleep by ${hm(s.end - D.need * 60)} to cover your need.`);
  if (A.hrMinPos != null) {
    if (A.hrMinPos > 0.66) bad(`Heart rate settled late (lowest ${A.hrMin} bpm at ${hm(A.hrMinAt)})`, "When heart rate only bottoms out near morning, the body was still busy early in the night. A late or heavy dinner, alcohol, a late workout or stress are common reasons.");
    else if (A.hrMinPos < 0.5) good(`Heart rate dropped early (lowest ${A.hrMin} bpm at ${hm(A.hrMinAt)})`, "A sign your body settled down quickly after you fell asleep.");
  }
  if (D.cons != null && D.cons < 0.7) bad("Irregular sleep times", "Bed and wake times have moved around over the last nights. Keeping both within 30 min every day is one of the easiest recovery wins.");
  // tonight
  const t = (ic, h, b) => A.tonight.push({ ic, h, b });
  const bt = bedtimeFor(C, D.d, D.need);
  if (bt != null) {
    t("bed", `In bed by ${hm(bt)}`, `Gives you about ${dur(D.need * 60)} of sleep before your usual wake-up.`);
    t("clock", `Last coffee or energy drink before ${hm(bt - 480)}`, "Caffeine keeps working for 6–8 hours and mostly cuts deep sleep.");
    if (A.hrMinPos > 0.66) t("drumstick", `Finish dinner by ${hm(bt - 180)}`, "Gives digestion time to settle before you sleep.");
    t("moon", `Dim lights and put the phone away from ${hm(bt - 45)}`, "Bright light late pushes your body clock later.");
  }
  if (tl.staged && A.pct.deep < 13) t("wind", "Cool, dark room and no alcohol tonight", "Around 18 °C is ideal. Even 1–2 drinks noticeably cut deep sleep.");
  if (broken) t("glass-water", "Go easy on drinks in the last 1–2 hours", "Fewer trips to the bathroom, fewer wake-ups.");
  if (A.usual && (late || (D.cons != null && D.cons < 0.7))) t("rotate-ccw", `Get up at ${hm(A.usual.wake)} tomorrow`, "Even after a late night: a fixed wake-up time resets your body clock fastest.");
  const p = D.sleepPerf;
  A.verdict = !ok(p) ? "Last night" : p >= 85 ? "A good night" : p >= 70 ? "An OK night" : "A rough night";
  return A;
}

// ───────────────────────── strain helpers
function strainCurve(D) {
  if (D.raw.hr.length < 6) return [];
  const mins = fillGaps(D.raw.hr), [a, b] = C.male ? [0.64, 1.92] : [0.86, 1.67], rest = D.restUsed, mx = C.maxHR; let tr = 0; const out = [];
  mins.forEach(([m, bpm], i) => { const r = clamp((bpm - rest) / (mx - rest), 0, 1); if (r >= .25) tr += r * a * Math.exp(b * r); if (i % 3 === 0 || i === mins.length - 1) out.push([m, 21 * (1 - Math.exp(-tr / 125))]); });
  return out;
}
// minutes at a given heart-rate reserve that move strain from cur to tgt (same formula as the engine)
function minsToStrain(cur, tgt, hrr) {
  const T = v => -125 * Math.log(1 - Math.min(v, 20.9) / 21), per = hrr * (C.male ? .64 : .86) * Math.exp((C.male ? 1.92 : 1.67) * hrr);
  return Math.max(0, Math.ceil((T(tgt) - T(cur)) / per / 5) * 5);
}
const mins = n => n >= 90 ? dur(n).replace(/ 00m$/, "") : n + " min";
const bpmAt = (D, hrr) => Math.round(D.restUsed + hrr * (C.maxHR - D.restUsed));

// ───────────────────────── to-dos (Today) and day review (past days)
const todoKey = d => "watchcoach.todo." + iso(d);
function todoState(d) { try { return JSON.parse(LS.get(todoKey(d)) || "{}") || {}; } catch (e) { return {}; } }
function stepsTarget(D) { const p = C.days.filter(x => x.d < D.d && x.d >= D.d - 14 && x.steps != null).map(x => x.steps); return clamp(Math.round((p.length ? mean(p) * 1.1 : 8000) / 500) * 500, 7000, 12000); }
function todosFor(D) {
  const T = [], add = (id, ic, h, b, o = {}) => T.push({ id, ic, h, b, ...o });
  const z = zone(D.recovery), [lo, hi] = strainTarget(D.recovery), cur = D.strain || 0;
  if (cur >= lo) add("strain", "activity", `Strain ${lo}–${hi}`, cur > hi ? `At ${cur.toFixed(1)}: past your target, keep the rest of the day easy.` : `Done: ${cur.toFixed(1)} so far.`, { auto: true, prog: [cur, lo] });
  else {
    const w = minsToStrain(cur, lo, .4), r = minsToStrain(cur, lo, .65);
    add("strain", "activity", `Reach strain ${lo}–${hi}`, z === "red" ? `Keep it light: about ${mins(w)} of walking (heart rate around ${bpmAt(D, .4)}) gets you there.` : `Today's workout, about ${mins(r)} of cardio at ${bpmAt(D, .65)} bpm, or ${mins(w)} of brisk walking.`, { prog: [cur, lo], go: WK() && z !== "red" ? "workouts" : null });
  }
  if (D.steps != null || D.d === today()) { const st = D.steps || 0, tg = stepsTarget(D); add("steps", "footprints", `Walk ${fmtN(tg)} steps`, st >= tg ? `Done: ${fmtN(st)} steps.` : `${fmtN(st)} so far, ${fmtN(tg - st)} to go. A 10-min walk is about 1,200 steps.`, { auto: st >= tg, prog: [st, tg] }); }
  const nowMin = nowWall() % DAY;
  if (D.sleep) { const short = D.need * 60 - D.sleep.asleep; if (short > 45 && nowMin < 15 * 60) add("nap", "moon", "Take a 20-minute nap before 15:00", `You're ${dur(short)} short on sleep. Keep it under 30 min so tonight isn't affected.`); }
  if (ok(D.rhr) && D.rhrBase.n >= 3 && D.rhr - D.rhrBase.mean >= 5) add("easy", "heart-pulse", "No max efforts today", `Resting heart rate is ${Math.round(D.rhr - D.rhrBase.mean)} bpm above your normal. Train lighter and drink extra water.`);
  const W = store.settings.weight;
  if (W && J()) {
    const g = safe(() => Journal.intake(iso(D.d)), null) || {}, hard = cur >= 10, wT = W * 0.035 + (hard ? .5 : 0), pT = Math.round(W * 2), wv = (g.water_ml || 0) / 1000, pv = g.protein_g || 0;
    add("water", "glass-water", `Drink ${wT.toFixed(1)} L of water`, `${wv.toFixed(1)} L logged. Log it in the check-in below.`, { auto: wv >= wT, prog: [wv, wT] });
    add("protein", "drumstick", `Eat ${pT} g of protein`, `${Math.round(pv)} g logged. About 2 g per kg helps you build muscle.`, { auto: pv >= pT, prog: [pv, pT] });
  }
  if (D.stress && D.stress.highMin >= 60) add("breath", "wind", "5 minutes of slow breathing", `About ${dur(D.stress.highMin)} of high stress so far. Breathe in for 4 s, out for 6 s.`);
  const bt = bedtimeFor(C, D.d, D.need);
  if (bt != null) {
    add("caf", "clock", `No caffeine after ${hm(bt - 480)}`, "It keeps working for 6–8 hours and cuts deep sleep.");
    add("bed", "bed", `In bed by ${hm(bt)}`, `So you get about ${dur(D.need * 60)} of sleep before your usual wake-up.`);
  }
  return T;
}
function todoCard(D) {
  const T = todosFor(D), st = todoState(D.d); if (!T.length) return "";
  T.forEach(t => t.done = !!(t.auto || st[t.id]));
  const n = T.filter(t => t.done).length;
  return `<section class="card todo" aria-label="Today's to-dos"><div class="card-h"><h2>Today's to-dos</h2><span class="aside">${n} of ${T.length} done</span></div><ul class="todos">${T.map(t => {
    const pr = t.prog && !t.done ? `<div class="bar"><i style="width:${clamp(t.prog[0] / (t.prog[1] || 1) * 100, 0, 100)}%;background:var(--accent)"></i></div>` : "";
    return `<li class="${t.done ? "done" : ""}"><button class="tk" data-todo="${t.id}" ${t.auto ? "disabled" : ""} aria-pressed="${t.done}" aria-label="${t.done ? "Done" : "Mark done"}: ${esc(t.h)}">${ico("check", "sm")}</button><div class="tt"><div class="h">${esc(t.h)}</div><div class="b">${esc(t.b)}</div>${pr}</div>${t.go && !t.done ? `<button class="btn sm" data-go="${t.go}">Open</button>` : ""}</li>`;
  }).join("")}</ul></section>`;
}
function wireTodos(el, D) {
  el.querySelectorAll("[data-todo]").forEach(b => b.onclick = e => { e.stopPropagation(); const st = todoState(D.d), k = b.dataset.todo; if (st[k]) delete st[k]; else st[k] = 1; LS.set(todoKey(D.d), JSON.stringify(st)); renderToday(); });
  el.querySelectorAll("[data-go]").forEach(b => b.onclick = e => { e.stopPropagation(); switchTab(b.dataset.go); });
}
function dayReview(D) {
  const R = [], add = (s, h, b) => R.push({ s, h, b });
  const [lo, hi] = strainTarget(D.recovery);
  if (D.strain != null) { if (D.strain >= lo && D.strain <= hi) add(1, `Strain ${D.strain.toFixed(1)}: right in your target ${lo}–${hi}`, "Load matched how recovered you were."); else if (D.strain > hi) add(-1, `Strain ${D.strain.toFixed(1)}: above your target ${lo}–${hi}`, "Extra load on a day you weren't fully recovered for it."); else add(0, `Strain ${D.strain.toFixed(1)}: under your target ${lo}–${hi}`, "A lighter day. Fine as a rest day."); }
  if (D.sleep) { const short = D.need * 60 - D.sleep.asleep; if (short <= 15) add(1, `Slept ${dur(D.sleep.asleep)}: enough`, `You needed about ${dur(D.need * 60)}.`); else add(-1, `Slept ${dur(D.sleep.asleep)}: ${dur(short)} short`, `You needed about ${dur(D.need * 60)}.`); }
  if (D.steps != null) { const tg = stepsTarget(D); if (D.steps >= tg) add(1, `${fmtN(D.steps)} steps`, `Above your ${fmtN(tg)} target.`); else add(D.steps < tg * .6 ? -1 : 0, `${fmtN(D.steps)} steps`, `Target was ${fmtN(tg)}.`); }
  const nx = C.byDay.get(D.d + 1), bt = bedtimeFor(C, D.d, D.need);
  if (nx && nx.sleep && bt != null) { const df = bedN(nx.sleep.start) - bedN(bt); add(df <= 30 ? 1 : -1, `Asleep at ${hm(nx.sleep.start)} that night`, df <= 30 ? `On time for the ${hm(bt)} target.` : `${dur(df)} after the ${hm(bt)} target.`); }
  if (!R.length) return "";
  const c = { 1: ["check", "var(--ring-good)"], 0: ["minus", "var(--text-muted)"], "-1": ["x", "var(--ring-bad)"] };
  return `<section class="card" aria-label="How the day went"><div class="card-h"><h2>How the day went</h2></div><ul class="ins tight">${R.map(r => `<li style="--c:${c[r.s][1]}"><span class="g">${ico(c[r.s][0])}</span><span class="t"><div class="h">${esc(r.h)}</div><div class="b">${esc(r.b)}</div></span></li>`).join("")}</ul></section>`;
}

// ───────────────────────── trend insights (Trends page)
function trendInsights(A, B, label) {
  const good = [], bad = [], f0 = v => Math.round(v), say = `the previous ${label}`;
  const G = (m, h, b) => good.push({ m, h, b }), Bd = (m, h, b, todo) => bad.push({ m, h, b, todo });
  const has = v => ok(v);
  if (has(A.rec) && has(B.rec)) { const dv = A.rec - B.rec; if (dv >= 3) G("recovery", `Recovery up ${f0(dv)} points`, `Averaging ${f0(A.rec)}% against ${f0(B.rec)}% in ${say}. Your body is handling your training well.`); else if (dv <= -3) Bd("recovery", `Recovery down ${f0(-dv)} points`, `Averaging ${f0(A.rec)}% against ${f0(B.rec)}% in ${say}. You're recovering less than before.`, "Put sleep first and keep 1–2 easy days a week until it climbs back."); }
  if (has(A.rec) && !bad.some(x => x.m === "recovery") && !good.some(x => x.m === "recovery")) { if (A.rec >= 67) G("recovery", `High recovery: ${f0(A.rec)}% on average`, "You're consistently ready to train hard."); else if (A.rec < 34) Bd("recovery", `Low recovery: ${f0(A.rec)}% on average`, "Your body has been asking for rest most days.", "Cut one hard session and add 30–60 min of sleep a night."); }
  if (has(A.sleepH) && has(B.sleepH)) { const dm = (A.sleepH - B.sleepH) * 60; if (dm >= 15) G("sleep", `Sleeping ${f0(dm)} min more a night`, `${dur(A.sleepH * 60)} on average against ${dur(B.sleepH * 60)} before. More sleep is the fastest way to better recovery.`); else if (dm <= -15) Bd("sleep", `Sleeping ${f0(-dm)} min less a night`, `${dur(A.sleepH * 60)} on average against ${dur(B.sleepH * 60)} before.`, `Move bedtime ${Math.max(15, Math.round(-dm / 15) * 15)} min earlier.`); }
  if (has(A.sleepH) && has(A.need)) { const gap = (A.need - A.sleepH) * 60; if (gap > 30) Bd("sleep", `Short on sleep by ${dur(gap)} a night`, `You average ${dur(A.sleepH * 60)} but need about ${dur(A.need * 60)}. Only ${A.met} of ${A.nights} nights covered your need.`, `Aim to be in bed ${Math.round(gap / 15) * 15} min earlier on most nights.`); else if (A.nights >= 3 && A.met / A.nights >= .7) G("sleep", `Enough sleep on ${A.met} of ${A.nights} nights`, "You're covering your sleep need most of the time."); }
  if (has(A.cons)) { if (A.cons < 70) Bd("sleep", `Irregular sleep times (${f0(A.cons)}% consistency)`, "Your bed and wake times move around a lot. That alone lowers sleep quality and recovery.", "Pick one wake-up time and keep it every day, weekends too (±30 min)."); else if (A.cons >= 80) G("sleep", `Steady sleep schedule (${f0(A.cons)}% consistency)`, "Regular bed and wake times keep your body clock stable."); }
  const bedAvg = ds => { const v = ds.filter(D => D.sleep).map(D => bedN(D.sleep.start)); return v.length >= 3 ? mean(v) : null; };
  const ba = bedAvg(A.ds), bb = bedAvg(B.ds);
  if (ba != null && bb != null) { const df = ba - bb; if (df >= 30) Bd("sleep", `Going to bed ${dur(df)} later`, `Average sleep start ${hm(ba)}, up from ${hm(bb)}.`, `Bring bedtime back toward ${hm(bb)}.`); else if (df <= -30) G("sleep", `Going to bed ${dur(-df)} earlier`, `Average sleep start ${hm(ba)}, down from ${hm(bb)}.`); }
  if (has(A.rhr) && has(B.rhr)) { const dv = A.rhr - B.rhr; if (dv <= -1) G("rhr", `Resting heart rate down ${Math.abs(dv).toFixed(1)} bpm`, `${f0(A.rhr)} bpm on average. A falling resting heart rate usually means fitness is improving and you're well recovered.`); else if (dv >= 1.5) Bd("rhr", `Resting heart rate up ${dv.toFixed(1)} bpm`, `${f0(A.rhr)} bpm on average, against ${f0(B.rhr)} before. Short sleep, stress, alcohol, illness or a build-up of hard training push it up.`, "Add an easy day and sleep more. If it keeps rising and you feel unwell, rest."); }
  if (has(A.steps) && has(B.steps) && B.steps > 0) { const r = A.steps / B.steps - 1; if (r >= .1) G("steps", `${f0(r * 100)}% more steps`, `${fmtN(A.steps)} a day against ${fmtN(B.steps)} before.`); else if (r <= -.1) Bd("steps", `${f0(-r * 100)}% fewer steps`, `${fmtN(A.steps)} a day against ${fmtN(B.steps)} before.`, "Add a 20–30 min walk a day (about 3,000 steps)."); }
  if (has(A.steps) && A.steps < 6000 && !bad.some(x => x.m === "steps")) Bd("steps", `Low daily movement (${fmtN(A.steps)} steps)`, "Under 6,000 steps a day. Easy movement speeds up recovery between workouts.", "Walk after meals: 10 min after lunch and dinner adds about 2,500 steps.");
  if (has(A.stress) && has(B.stress)) { const dv = A.stress - B.stress; if (dv <= -.2) G("strain", `Less daytime stress (${A.stress.toFixed(1)} of 3)`, "Your heart rate sat closer to resting during the day."); else if (dv >= .2) Bd("strain", `More daytime stress (${A.stress.toFixed(1)} of 3)`, "Your heart rate sat higher above resting while you weren't exercising.", "Take 5 min of slow breathing or a short walk on busy days."); }
  if (has(A.rec) && has(A.strain)) { if (A.rec < 50 && A.strain >= 12) Bd("strain", "Training harder than you recover", `Strain averages ${A.strain.toFixed(1)} while recovery averages ${f0(A.rec)}%.`, "Swap one hard session a week for an easy one until recovery is back above 50%."); else if (A.rec >= 67 && A.strain < 8) G("strain", "Room to train harder", `Recovery averages ${f0(A.rec)}% while strain is only ${A.strain.toFixed(1)}. You can handle more on green days.`); }
  // strength: PBs are a sign training and recovery are in balance; a long stall while training often isn't
  if (A.P && typeof Workouts !== "undefined" && Workouts.pbSummary) {
    const S = safe(() => Workouts.pbSummary(A.P.a, A.P.b), null);
    if (S && S.pbs.length) G("pbs", `${S.pbs.length} new personal best${S.pbs.length > 1 ? "s" : ""}`, `${S.pbs.slice(0, 3).map(x => x.name).join(", ")}${S.pbs.length > 3 ? " and more" : ""}. Getting stronger means your training and recovery are working together.`);
    else if (S && S.sessions >= 4 && (S.lastPB == null || today() - S.lastPB >= 28)) Bd("pbs", "Strength has stalled", `${S.sessions} lifting sessions in the last ${label} without a new personal best${S.lastPB != null ? ` (last one ${fmtShort(S.lastPB)})` : ""}.`, "Check sleep and protein first; if both are fine, take a lighter week, then push again.");
  }
  return { good, bad };
}

// ───────────────────────── detail pages
let dpage = null;
const DP_TITLE = { recovery: "Recovery", strain: "Strain", sleep: "Sleep", rhr: "Resting heart rate", steps: "Steps", stress: "Stress" };
function openDetail(kind) {
  if (!C || !C.byDay.get(sel)) return;
  if (dpage) { dpage.kind = kind; paintDetail(); dpage.el.scrollTop = 0; return; }
  const el = document.createElement("div"); el.className = "dpage"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
  el.innerHTML = `<div class="dp-h"><button class="ib" data-dback aria-label="Back">${ico("chevron-left", "lg")}</button><div class="dp-tt"><h1 id="dpT"></h1><span id="dpS"></span></div><button class="ib" data-dnav="-1" aria-label="Previous day">${ico("chevron-left")}</button><button class="ib" data-dnav="1" aria-label="Next day">${ico("chevron-right")}</button></div><div class="dp-b stack"></div>`;
  document.body.appendChild(el); document.body.classList.add("locked");
  dpage = { el, kind };
  el.querySelector("[data-dback]").onclick = () => leaveDetail();
  el.querySelectorAll("[data-dnav]").forEach(b => b.onclick = () => { const d = sel + +b.dataset.dnav; if (d < firstDay() || d > today()) return; selectDay(d, { top: false, snap: true }); paintDetail(); el.scrollTop = 0; });
  try { history.pushState({ dp: kind }, ""); } catch (e) { }
  paintDetail();
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("on")));
}
function closeDetail() {
  if (!dpage) return; const el = dpage.el; dpage = null; el.classList.remove("on");
  setTimeout(() => el.remove(), reduceMotion() ? 0 : 280);
  if (!document.querySelector(".sheet.on")) document.body.classList.remove("locked");
}
let afterPop = null;
addEventListener("popstate", () => { if (dpage) closeDetail(); const f = afterPop; afterPop = null; if (f) f(); });
// leave the page and then run fn (pops our history entry first so the hash never changes under us)
function leaveDetail(fn) { if (history.state && history.state.dp) { afterPop = fn; history.back(); } else { closeDetail(); fn && fn(); } }

const dpList = (items, kind) => items.length ? `<ul class="ins tight">${items.map(x => { const c = kind === "good" ? ["check", "var(--ring-good)"] : kind === "bad" ? ["triangle-alert", "var(--ring-bad)"] : [x.ic || "check", "var(--accent)"]; return `<li style="--c:${c[1]}"><span class="g">${ico(c[0])}</span><span class="t"><div class="h">${esc(x.h)}</div>${x.b ? `<div class="b">${esc(x.b)}</div>` : ""}${x.todo ? `<div class="b do">${ico("arrow-up", "sm")}${esc(x.todo)}</div>` : ""}</span></li>`; }).join("")}</ul>` : "";
const dpCard = (title, body, aside = "") => `<section class="card"><div class="card-h"><h2>${title}</h2>${aside ? `<span class="aside">${aside}</span>` : ""}</div>${body}</section>`;
const dpHero = (val, unit, word, col, note) => `<section class="card dp-hero tint" style="--c:${col}"><div class="dp-big">${val}${unit ? `<small>${unit}</small>` : ""}</div>${word ? `<div class="dp-word" style="color:${col}">${word}</div>` : ""}${note ? `<p>${note}</p>` : ""}</section>`;
const askBtn = q => `<button class="btn dp-ask" data-ask="${esc(q)}">${ico("sparkles")}Ask the coach about this</button>`;
function factorRow(label, val, c, note) {
  const w = clamp(Math.abs(c) / 3 * 50, 2, 50), pos = c >= 0, word = Math.abs(c) < .3 ? "Neutral" : pos ? "Helping" : "Pulling down";
  return `<div class="fac"><div class="fac-h"><span>${label}</span><b>${val}</b></div><div class="fac-bar"><i style="${pos ? "left:50%" : `left:${50 - w}%`};width:${w}%;background:${Math.abs(c) < .3 ? "var(--text-muted)" : pos ? "var(--ring-good)" : "var(--ring-bad)"}"></i><span class="mid"></span></div><div class="fac-n"><span class="${Math.abs(c) < .3 ? "muted" : pos ? "gd" : "bd"}">${word}</span> · ${note}</div></div>`;
}
function trendChart(D, M, days, id) { const bks = bucketsFor(days, D.d).map(b => fillBucket(b, M)); return { bks, draw: () => { const v = bks.map(b => b.val).filter(ok), avg = v.length ? mean(v) : null; drawTrend($("#" + id), bks, M, { h: 160, readout: $("#" + id + "R"), def: `<span>${days}-day average <b>${ok(avg) ? M.fmt(avg) : "—"}</b></span><span class="hint">Tap a bar to open that day</span>`, dim: true, avg, onOpen: b => { selectDay(Math.min(b.open, today()), { top: false, snap: true }); paintDetail(); } }); } }; }

function paintDetail() {
  if (!dpage) return;
  const el = dpage.el, k = dpage.kind, D = C.byDay.get(sel), body = el.querySelector(".dp-b");
  el.querySelector("#dpT").textContent = DP_TITLE[k] || "";
  el.querySelector("#dpS").textContent = fmtLong(sel);
  el.querySelector('[data-dnav="-1"]').disabled = sel <= firstDay(); el.querySelector('[data-dnav="1"]').disabled = sel >= today();
  if (!D) { body.innerHTML = `<section class="card empty">${ico("calendar-x")}<h3>No data for this day</h3><p>Try another day.</p></section>`; return; }
  const after = [];
  let h = "";
  if (k === "recovery") {
    const rec = D.recovery, z = zone(rec), col = zoneFill(rec), [lo, hi] = strainTarget(rec);
    h += dpHero(rec != null ? Math.round(rec) : "–", rec != null ? "%" : "", rec != null ? zoneWord(z) + " recovery" : "No score", col, rec != null ? `Recovery says how ready your body is to take on strain today. ${z === "green" ? "You're ready to push" : z === "yellow" ? "A normal day: train, but don't go all out" : "Your body is asking for an easy day"}: aim for a strain of ${lo}–${hi}.` : "Recovery needs resting heart rate or last night's sleep.");
    const hasHRV = ok(D.hrv); let f = "";
    if (hasHRV) f += factorRow("Heart rate variability", `${Math.round(D.hrv)} ms`, clamp(zOf(D.hrvBase, Math.log(D.hrv)), -3, 3), `your normal is ${Math.round(Math.exp(D.hrvBase.mean))} ms`);
    if (ok(D.rhr)) { const c = -clamp(zOf(D.rhrBase, D.rhr), -3, 3), dl = D.rhr - D.rhrBase.mean; f += factorRow(`Resting heart rate${D.rhrEst ? " (estimated)" : ""}`, `${Math.round(D.rhr)} bpm`, c, `${Math.abs(dl) < 1 ? "same as" : `${Math.abs(Math.round(dl))} bpm ${dl > 0 ? "above" : "below"}`} your normal (${Math.round(D.rhrBase.mean)})`); }
    if (ok(D.sleepPerf)) f += factorRow("Sleep score", `${Math.round(D.sleepPerf)}%`, clamp((D.sleepPerf / 100 - .85) / .12, -3, 2), "85% is neutral; above it helps");
    if (f) h += dpCard("What drove it", f + `<p class="micro muted" style="margin:10px 0 0">${hasHRV ? "Recovery is mostly HRV (55%), plus resting heart rate (25%) and sleep (15%)." : "Your watch has no HRV, so recovery is 60% resting heart rate (compared with your last 30 days) and 40% sleep."}${D.calibrating ? " Still learning your normal, so scores will get more personal." : ""}</p>`);
    const td = [];
    if (z === "green") td.push({ ic: "dumbbell", h: `Train hard: strain ${lo}–${hi}`, b: "A good day for your heaviest session or a PR attempt." });
    else if (z === "yellow") td.push({ ic: "dumbbell", h: `Train normally: strain ${lo}–${hi}`, b: "Do your planned session, but leave a rep or two in the tank." });
    else if (z === "red") td.push({ ic: "footprints", h: `Easy day: strain ${lo}–${hi}`, b: "Walk, stretch or mobility. Lifting heavy today digs the hole deeper." });
    if (ok(D.rhr) && D.rhr - D.rhrBase.mean >= 5) td.push({ ic: "heart-pulse", h: "Find why your resting heart rate is up", b: "Short sleep, alcohol, a late heavy meal, stress or a cold coming on are the usual reasons. Drink extra water today." });
    if (D.sleep && D.need * 60 - D.sleep.asleep > 45) td.push({ ic: "moon", h: "Pay back sleep", b: "A 20-min nap before 15:00 or an earlier night is the quickest way to lift tomorrow's recovery." });
    const bt = bedtimeFor(C, D.d, D.need); if (bt != null) td.push({ ic: "bed", h: `In bed by ${hm(bt)}`, b: "Sleep is 40% of tomorrow's score." });
    td.push({ ic: "glass-water", h: "No alcohol tonight", b: "It raises resting heart rate overnight and is the most common reason for a low score." });
    h += dpCard("What to do", dpList(td, "todo"));
    const tc = trendChart(D, METRICS.recovery, 14, "dpc1"); after.push(tc.draw);
    h += dpCard("Last 14 days", `<div class="readout" id="dpc1R"></div><div class="chart" id="dpc1"></div>`);
    h += askBtn(`Why is my recovery ${rec != null ? Math.round(rec) + "%" : "missing"} on ${iso(sel)}, and what should I do to improve it?`);
  } else if (k === "strain") {
    const [lo, hi] = strainTarget(D.recovery), s = D.strain, isT = sel === today();
    h += dpHero(s != null ? s.toFixed(1) : "–", "/ 21", s == null ? "Watch not worn" : s < lo ? "Under target" : s > hi ? "Above target" : "On target", "var(--strain)", `Strain is the total load on your heart today, from 0 to 21. Your target for ${z2w(D.recovery)} recovery is ${lo}–${hi}.`);
    const cv = strainCurve(D);
    if (cv.length) { after.push(() => tsChart($("#dpSt"), { pts: cv, x0: D.d * DAY, x1: D.d * DAY + DAY, yMin: 0, yMax: Math.max(hi + 2, Math.ceil((s || 0) + 1)), ticks: [0, lo, hi].filter((v, i, a) => a.indexOf(v) === i), band: [lo, hi], bandColor: "var(--strain)", color: "var(--strain)", label: "Strain building up through the day", readout: $("#dpStR"), def: `<span>Shaded band = today's target</span><span class="hint">Drag to inspect</span>`, fmt: p => `<span class="rv">${p[1].toFixed(1)}</span><span>by <b>${hm(p[0])}</b></span>` })); h += dpCard("How it built up", `<div class="readout" id="dpStR"></div><div class="chart" id="dpSt"></div>`); }
    const td = [];
    if (s == null) td.push({ ic: "info", h: "Wear the watch", b: "Strain comes from heart rate, so it needs the watch on your wrist." });
    else if (s < lo) { const w = minsToStrain(s, lo, .4), r = minsToStrain(s, lo, .65); td.push({ ic: "footprints", h: `${mins(w)} of brisk walking`, b: `Heart rate around ${bpmAt(D, .4)} bpm gets you to ${lo}.` }); td.push({ ic: "activity", h: `or ${mins(r)} of cardio`, b: `Running, cycling or a fast circuit at about ${bpmAt(D, .65)} bpm.` }); if (WK()) td.push({ ic: "dumbbell", h: "or do today's workout", b: "Lifting raises strain less than cardio for the same time, so add a walk if you finish under target.", go: 1 }); }
    else if (s <= hi) td.push({ ic: "check", h: "You're in your target range", b: "More is fine if you feel good, but past " + hi + " is extra load to recover from." });
    else td.push({ ic: "moon", h: "Above target: recover tonight", b: "Eat well, drink water and protect your sleep. Tomorrow's need goes up after a hard day." });
    if (isT || s != null) h += dpCard(s != null && s < lo ? `To reach ${lo}` : "What to do", dpList(td, "todo") + (td.some(x => x.go) ? `<button class="btn sm" data-go="workouts" style="margin-top:8px">${ico("dumbbell", "sm")}Open Workouts</button>` : ""));
    if (D.zones) {
      const names = ["", "Zone 1 · very light", "Zone 2 · light", "Zone 3 · moderate", "Zone 4 · hard", "Zone 5 · max"], pc = [0, 50, 60, 70, 80, 90, 100], mx = Math.max(1, ...D.zones.slice(1));
      h += dpCard("Time in heart-rate zones", D.zones.slice(1).map((m, i) => { const z = i + 1; return `<div class="zrow"><div class="zl"><span>${names[z]}</span><span class="muted">${Math.round(pc[z] / 100 * C.maxHR)}–${Math.round(pc[z + 1] / 100 * C.maxHR)} bpm</span></div><div class="zb"><i style="width:${m / mx * 100}%;opacity:${.35 + z * .13}"></i></div><b>${Math.round(m)} min</b></div>`; }).join("") + `<p class="micro muted" style="margin:8px 0 0">Zones 2–3 build endurance; zones 4–5 build the most strain per minute. Max heart rate used: ${C.maxHR}.</p>`, ok(D.kcal) ? `${Math.round(D.kcal)} kcal from heart rate` : "");
    }
    const tc = trendChart(D, METRICS.strain, 14, "dpc1"); after.push(tc.draw);
    h += dpCard("Last 14 days", `<div class="readout" id="dpc1R"></div><div class="chart" id="dpc1"></div>`);
    h += askBtn(`My strain on ${iso(sel)} is ${s != null ? s.toFixed(1) : "unknown"} with a target of ${lo}-${hi}. How should I train today and this week?`);
  } else if (k === "sleep") {
    if (!D.sleep) { h += `<section class="card empty">${ico("moon")}<h3>No sleep recorded</h3><p>Wear the watch to bed, then open Huawei Health in the morning so it syncs.</p></section>`; }
    else {
      const A = sleepAnalysis(D), s = D.sleep, tl = A.tl;
      h += dpHero(dur(s.asleep), "", A.verdict, "var(--sleep)", `${hm(s.start)} – ${hm(s.end)} · needed ${dur(D.need * 60)}${ok(D.sleepPerf) ? ` · sleep score ${Math.round(D.sleepPerf)}%` : ""}`);
      const comp = (lbl, v, wt, note) => `<div class="fac"><div class="fac-h"><span>${lbl} <span class="muted">· ${wt}</span></span><b>${v != null ? Math.round(v * 100) + "%" : "—"}</b></div><div class="bar"><i style="width:${v != null ? v * 100 : 0}%;background:var(--sleep)"></i></div><div class="fac-n">${note}</div></div>`;
      if (ok(D.sleepPerf)) h += dpCard("Sleep score breakdown", comp("Hours vs need", D.hvn, "60%", `${dur(s.asleep)} of ${dur(D.need * 60)}`) + comp("Consistency", D.cons, "20%", "bed and wake times vs your last nights") + comp("Efficiency", D.eff, "20%", `asleep ${dur(s.asleep)} of ${dur(s.span)} in bed`), `${Math.round(D.sleepPerf)}%`);
      after.push(() => sleepChart($("#dpSl"), D, { hr: true, readout: $("#dpSlR") }));
      let st = "";
      if (tl.staged) {
        const rng = { deep: [13, 23], core: [45, 60], rem: [20, 25] };
        st = `<div class="stagerows">${["deep", "core", "rem"].map(k2 => { const p = A.pct[k2], r = rng[k2], c = p < r[0] - 3 ? "bad" : p > r[1] + 5 ? "warn" : "good"; return `<div><span class="dot" style="background:${STAGE.cols[k2]}"></span><span class="nm">${STAGE.names[k2]}</span><b>${dur(tl.tot[k2])}</b><span class="pc">${Math.round(p)}%</span><span class="chip ${c}">${c === "good" ? "normal" : c === "bad" ? "low" : "high"}</span><span class="rg muted">usual<br>${r[0]}–${r[1]}%</span></div>`; }).join("")}<div><span class="dot" style="background:var(--awake)"></span><span class="nm">Awake</span><b>${dur(tl.tot.awake)}</b><span class="pc"></span><span></span><span class="rg muted">${A.wakeups} wake-up${A.wakeups === 1 ? "" : "s"}</span></div></div>`;
      }
      h += dpCard("Through the night", `<div class="readout" id="dpSlR"></div><div class="chart" id="dpSl"></div><div class="legend">${(tl.staged ? ["deep", "core", "rem", "awake"] : ["asleep", "awake"]).map(k2 => `<span>${mdot(STAGE.cols[k2])}${STAGE.names[k2]}</span>`).join("")}</div>${st}`);
      const kv = [["Fell asleep", hm(s.start) + (A.usual ? ` <span class="muted">usual ${hm(A.usual.bed)}</span>` : "")], ["Woke up", hm(s.end) + (A.usual ? ` <span class="muted">usual ${hm(A.usual.wake)}</span>` : "")], ["Longest unbroken sleep", dur(A.longest)]];
      if (A.firstDeep != null) kv.push(["First deep sleep after", dur(A.firstDeep)]);
      if (tl.staged) kv.push(["Sleep cycles (REM periods)", `${A.remEp} <span class="muted">usually 4–5</span>`]);
      if (A.deepEarly != null) kv.push(["Deep sleep in first half", Math.round(A.deepEarly) + "%"]);
      if (A.hrAvg != null) kv.push(["Heart rate asleep", `${Math.round(A.hrAvg)} avg · ${A.hrMin} lowest at ${hm(A.hrMinAt)}`]);
      h += dpCard("Night details", `<div class="kv">${kv.map(([a, b]) => `<div>${a}</div><div>${b}</div>`).join("")}</div>`);
      if (A.good.length) h += dpCard("What went well", dpList(A.good, "good"));
      if (A.bad.length) h += dpCard("What hurt your sleep", dpList(A.bad, "bad"));
      if (A.tonight.length) h += dpCard(sel === today() ? "Tonight's plan" : "Plan for the next night", dpList(A.tonight, "todo"));
      const tc = trendChart(D, METRICS.sleep, 7, "dpc1"); after.push(tc.draw);
      h += dpCard("Last 7 nights", `<div class="readout" id="dpc1R"></div><div class="chart" id="dpc1"></div><div class="legend"><span>${mdot("var(--sleep)")}Slept</span><span><i class="dash"></i>Needed</span></div>`);
      h += askBtn(`Analyse my sleep on the night before ${iso(sel)} and tell me the 3 most useful things to improve it.`);
    }
  } else if (k === "rhr") {
    const v = D.rhr, b = D.rhrBase, dl = ok(v) ? v - b.mean : null;
    const word = dl == null ? "No reading" : dl >= 5 ? "Elevated" : dl >= 2 ? "Slightly up" : dl <= -3 ? "Below normal" : "Normal";
    const col = dl == null ? "var(--text-muted)" : dl >= 5 ? "var(--ring-bad)" : dl >= 2 ? "var(--ring-warn)" : "var(--ring-good)";
    h += dpHero(ok(v) ? Math.round(v) : "–", "bpm", word, col, `Your normal is ${Math.round(b.mean)} bpm (usual range ${Math.round(b.mean - b.sd)}–${Math.round(b.mean + b.sd)}).${D.rhrEst ? " Estimated from your heart rate while asleep." : ""} It's ${ok(D.hrv) ? "25%" : "60%"} of your recovery score.`);
    const td = dl != null && dl >= 2 ? [{ ic: "moon", h: "Sleep more tonight", b: "The most common cause of a raised resting heart rate is short or poor sleep." }, { ic: "glass-water", h: "Hydrate and skip alcohol", b: "Dehydration and alcohol both raise it for a day or two." }, { ic: "activity", h: "Keep training moderate", b: "Hard sessions on top of a raised heart rate slow recovery." }, { ic: "info", h: "Watch for illness", b: "If it's raised 3+ days in a row and you feel off, a cold may be coming. Rest." }] : [{ ic: "check", h: "Keep doing what you're doing", b: "A steady or falling resting heart rate is a sign of good fitness and recovery." }, { ic: "activity", h: "Zone 2 cardio lowers it over time", b: "2–3 sessions of 30–45 min a week at an easy, conversational pace." }];
    h += dpCard(dl != null && dl >= 2 ? "What to do" : "Keep it low", dpList(td, "todo"));
    const tc = trendChart(D, METRICS.rhr, 30, "dpc1"); after.push(tc.draw);
    h += dpCard("Last 30 days", `<div class="readout" id="dpc1R"></div><div class="chart" id="dpc1"></div><div class="legend"><span>${mdot("var(--rhr)")}Resting HR</span><span>${mdot("var(--surface-3)")}Your normal</span></div>`);
    h += askBtn(`My resting heart rate on ${iso(sel)} is ${ok(v) ? Math.round(v) : "unknown"} vs a normal of ${Math.round(b.mean)}. What does it say about me and what should I do?`);
  } else if (k === "steps") {
    const v = D.steps, tg = stepsTarget(D);
    h += dpHero(v != null ? fmtN(v) : "–", "", v == null ? "No steps" : v >= tg ? "Target reached" : `${fmtN(tg - v)} to go`, "var(--steps)", `Your target is ${fmtN(tg)}: a bit above your recent average. Easy walking speeds recovery between workouts without adding much strain.`);
    h += dpCard("Easy ways to add steps", dpList([{ ic: "footprints", h: "Walk 10 min after meals", b: "About 1,200 steps each, and it helps blood sugar too." }, { ic: "clock", h: "Walk while on calls", b: "A 20-min call is about 2,000 steps." }, { ic: "person-standing", h: "Take the stairs and get off a stop early", b: "Small bits add up to 1,000–2,000 a day." }], "todo"));
    const tc = trendChart(D, METRICS.steps, 14, "dpc1"); after.push(tc.draw);
    h += dpCard("Last 14 days", `<div class="readout" id="dpc1R"></div><div class="chart" id="dpc1"></div>`);
  } else if (k === "stress") {
    const S = D.stress, av = S && S.avg;
    const word = av == null ? "No data" : av < 1 ? "Low" : av < 2 ? "Medium" : "High";
    h += dpHero(av != null ? av.toFixed(1) : "–", "/ 3", word, av == null ? "var(--text-muted)" : av < 1 ? "var(--ring-good)" : av < 2 ? "var(--stress)" : "var(--ring-bad)", `Stress is how far your heart rate sits above resting while you're not exercising. ${S && S.highMin ? `About ${dur(S.highMin)} was high.` : S ? "None of it was high." : ""}`);
    if (S && S.pts.length) {
      const cl = v => v < 1 ? "var(--steps)" : v < 2 ? "var(--stress)" : "var(--ring-bad)";
      after.push(() => tsChart($("#dpSs"), { pts: S.pts, bars: 15, x0: D.d * DAY, x1: D.d * DAY + DAY, yMin: 0, yMax: 3, ticks: [0, 1, 2, 3], colorOf: cl, color: "var(--stress)", label: "Stress through the day", readout: $("#dpSsR"), def: `<span class="hint" style="margin-left:0">Drag to inspect · each bar is 15 min</span>`, fmt: p => `<span class="rv" style="color:${cl(p[1])}">${p[1].toFixed(1)}</span><span><b>${hm(p[0])}–${hm(p[0] + 15)}</b></span><span class="muted">${p[1] < 1 ? "low" : p[1] < 2 ? "medium" : "high"}</span>` }));
      h += dpCard("Through the day", `<div class="readout" id="dpSsR"></div><div class="chart" id="dpSs"></div><div class="legend"><span>${mdot("var(--steps)")}Low</span><span>${mdot("var(--stress)")}Medium</span><span>${mdot("var(--ring-bad)")}High</span></div>`);
    }
    h += dpCard("What helps", dpList([{ ic: "wind", h: "Slow breathing for 5 min", b: "In for 4 s, out for 6 s. Lowers heart rate within minutes." }, { ic: "footprints", h: "A short walk outside", b: "Breaks up long stressful stretches at a desk." }, { ic: "clock", h: "Cut caffeine late in the day", b: "It raises heart rate for hours and can read as stress." }], "todo"));
  }
  body.innerHTML = h;
  body.querySelectorAll("[data-ask]").forEach(b => b.onclick = () => { const q = b.dataset.ask; leaveDetail(() => { switchTab("coach"); setTimeout(() => sendQ(q, { fresh: true }), 60); }); });
  body.querySelectorAll("[data-go]").forEach(b => b.onclick = () => leaveDetail(() => switchTab(b.dataset.go)));
  after.forEach(f => safe(f));
}
const z2w = r => r == null ? "unknown" : zoneWord(zone(r)).toLowerCase();
