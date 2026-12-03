"use strict";
/* Evening check-in (Today) + "What affects your recovery" (Trends). Data: Cloud kind "journal", id = YYYY-MM-DD.
   Loaded before app.js: app.js globals (C, sel, today, ico, getKey, switchTab) are only used inside functions. */
const Journal = (() => {
  const TAGS = [
    ["caffeine_late", "Caffeine after 14:00", "caffeine after 14:00"],
    ["alcohol", "Alcohol", "alcohol"],
    ["screens_bed", "Screens in bed", "screens in bed"],
    ["late_meal", "Late heavy meal", "a late heavy meal"],
    ["stressful", "Stressful day", "a stressful day"],
  ];
  const WATER_STEP = 250, PROT_STEP = 20, MIN_N = 3;
  const SORE = ["None", "Light", "Moderate", "Heavy", "Very sore"], MOOD = ["Low", "Down", "Okay", "Good", "Great"];
  const TOTAL = TAGS.length + 2;
  const open = {};              // day iso -> true/false (user toggled expanded state)
  const prev = {};              // meter key -> last rendered % (a re-render animates only real changes)
  let photo = null;             // { day, state:"loading"|"result"|"error", res, msg }
  let noteT = null, saveT = null, bump = null, moment = null, lastAct = 0, win = 7;

  const dnum = s => Math.floor(Date.parse(s + "T00:00:00Z") / 86400000);
  const blank = day => ({ day, water_ml: 0, protein_g: 0, kcal: null, meals: [], tags: { caffeine_late: null, alcohol: null, screens_bed: null, late_meal: null, stressful: null }, soreness: null, mood: null, note: "" });
  const read = day => { const c = Cloud.get("journal", day); return c ? { ...blank(day), ...c, tags: { ...blank(day).tags, ...(c.tags || {}) } } : blank(day); };
  const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
  const fL = v => String(Math.round(v * 100) / 100);   // litres: 0.25, 1.5
  const hasInt = j => j && ((j.water_ml || 0) > 0 || (j.protein_g || 0) > 0);
  const answered = j => j && Object.values(j.tags || {}).filter(v => v === true || v === false).length;
  const complete = j => j && answered(j) === 5 && j.soreness && j.mood;
  const touched = j => j && (hasInt(j) || answered(j) || j.soreness || j.mood || j.note);
  const count = j => (answered(j) || 0) + (j.soreness ? 1 : 0) + (j.mood ? 1 : 0);

  function targets(d) {
    const D = C.byDay.get(d), W = +store.settings.weight || 82, hard = !!(D && D.strain != null && D.strain >= 10);
    return { protein: Math.round(W * 2.0), water: W * 0.035 + (hard ? 0.5 : 0), hard };
  }
  function patch(day, fn) { const j = read(day); fn(j); Cloud.put("journal", day, j); return j; }

  function intake(day) {
    const j = Cloud.get("journal", day); if (!j) return null;
    return { water_ml: +j.water_ml || 0, protein_g: +j.protein_g || 0, kcal: ok(+j.kcal) ? +j.kcal : null };
  }

  /* ---------------- Today card ---------------- */
  const frown = `<svg class="i sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><path d="M9 9h.01M15 9h.01"/></svg>`;

  /* One progress meter: big value, track with fill that animates from its previous width. */
  function meter(key, icon, label, val, target, unit, dec, color, big) {
    const pct = Math.min(100, target ? val / target * 100 : 0), from = prev[key] == null ? pct : prev[key];
    prev[key] = pct;
    const hit = target > 0 && val >= target;
    return `<div class="jr-m${hit ? " hit" : ""}${big ? "" : " sm"}"><div class="jr-mh"><span class="jr-ml">${ico(icon, "sm")}${label}</span>${hit ? `<span class="jr-mhit">${ico("check", "sm")}Target reached</span>` : `<span class="jr-mt">${Math.round(pct)}% of target</span>`}</div>
      <div class="jr-mv${bump === key ? " bump" : ""}"><b>${dec ? fL(val) : Math.round(val)}</b><span>${unit}</span><em>of ${dec ? f1(target) : Math.round(target)} ${unit}</em></div>
      <div class="jr-bar" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i class="jr-fm" style="width:${from}%;background:${color}" data-to="${pct}"></i></div></div>`;
  }
  function quick(day, j, T) {
    const w = (j.water_ml || 0) / 1000, p = Math.round(j.protein_g || 0), hasKey = !!getKey(), busy = photo && photo.state === "loading";
    return `<div class="jr-q">
      <div>${meter(day + "w", "glass-water", "Water", w, T.water, "L", 1, "var(--strain)", true)}
        <div class="jr-btns"><button class="btn jr-main" type="button" data-act="water" data-n="${WATER_STEP}">${ico("plus")}250 ml</button><button class="btn jr-undo" type="button" data-act="water" data-n="-${WATER_STEP}" aria-label="Undo 250 ml" ${w <= 0 ? "disabled" : ""}>${ico("rotate-ccw")}</button></div></div>
      <div>${meter(day + "p", "drumstick", "Protein", p, T.protein, "g", 0, "var(--rhr)", true)}
        <div class="jr-btns"><button class="btn jr-main" type="button" data-act="prot" data-n="${PROT_STEP}">${ico("plus")}20 g</button><button class="btn jr-undo" type="button" data-act="prot" data-n="-${PROT_STEP}" aria-label="Undo 20 g" ${p <= 0 ? "disabled" : ""}>${ico("rotate-ccw")}</button>
        ${hasKey ? `<button class="btn ghost jr-photo-b" type="button" data-act="photo" ${busy ? "disabled" : ""}>${ico("camera")}Meal photo</button>` : ""}</div>
        ${hasKey ? "" : `<p class="micro muted jr-hint">Meal photos need a sync key (Settings).</p>`}</div>
    </div>${photoBox()}`;
  }
  function photoBox() {
    if (!photo) return "";
    if (photo.state === "loading") return `<div class="jr-photo est" role="status"><div class="jr-scan" aria-hidden="true">${ico("camera", "lg")}<i></i></div><div class="jr-est"><b>Reading your meal</b><span class="small muted">Estimating protein and energy. A few seconds.</span><div class="jr-sk" aria-hidden="true"><i style="width:78%"></i><i style="width:52%"></i></div></div></div>`;
    if (photo.state === "error") return `<div class="jr-photo err"><p class="small jr-errp">${ico("triangle-alert", "sm")}<span>${esc(photo.msg)} You can log it with +20 g instead.</span></p><div class="row"><button class="btn sm" type="button" data-act="pcancel">Dismiss</button><button class="btn sm" type="button" data-act="photo">Try again</button></div></div>`;
    const r = photo.res, items = (r.items || []).map(i => `<li><span>${esc(i.name || "item")}</span><b>${Math.round(+i.protein_g || 0)} g</b></li>`).join("");
    return `<div class="jr-photo"><div class="jr-ph-h"><b>Estimate</b><span class="chip ${r.confidence === "high" ? "good" : r.confidence === "low" ? "warn" : ""}">${esc(r.confidence || "medium")} confidence</span></div>
      ${items ? `<ul class="jr-items">${items}</ul>` : ""}
      <div class="jr-edit"><label class="field"><span>Protein (g)</span><input id="jr-ep" type="number" inputmode="numeric" min="0" max="300" value="${Math.round(r.protein_g || 0)}"></label><label class="field"><span>Energy (kcal)</span><input id="jr-ek" type="number" inputmode="numeric" min="0" max="3000" value="${Math.round(r.kcal || 0)}"></label></div>
      <div class="row"><button class="btn" type="button" data-act="pcancel">Cancel</button><button class="btn primary" type="button" data-act="padd">Add to today</button></div></div>`;
  }
  function scale(j, key, label, words, ends) {
    const v = j[key];
    return `<div class="jr-scale"><div class="jr-sh"><span>${label}</span><span class="jr-sv${v ? "" : " muted"}">${v ? words[v - 1] : "Not answered"}</span></div>
      <div class="jr-sc" role="group" aria-label="${label}, 1 to 5">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-sc="${key}" data-v="${n}" class="${v === n ? "on" : ""}" aria-pressed="${v === n}" aria-label="${n}, ${words[n - 1]}">${n}</button>`).join("")}</div>
      <div class="jr-ends micro muted"><span>${ends[0]}${words[0]}</span><span>${words[4]}${ends[1]}</span></div></div>`;
  }
  function form(j) {
    const n = count(j);
    const rows = TAGS.map(([k, label]) => {
      const v = j.tags[k], st = v === true ? "yes" : v === false ? "no" : "none";
      return `<div class="jr-tag" data-s="${st}"><span class="jr-st" aria-hidden="true">${st === "none" ? "" : ico(st === "yes" ? "check" : "x", "sm")}</span><span class="jr-tl">${label}</span>
        <div class="jr-yn" role="group" aria-label="${label}"><button type="button" data-tag="${k}" data-v="true" class="${v === true ? "on" : ""}" aria-pressed="${v === true}">Yes</button><button type="button" data-tag="${k}" data-v="false" class="${v === false ? "on" : ""}" aria-pressed="${v === false}">No</button></div></div>`;
    }).join("");
    const pips = Array.from({ length: TOTAL }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
    return `<div class="jr-form"><div class="jr-prog${n === TOTAL ? " all" : ""}"><div class="jr-pips" aria-hidden="true">${pips}</div><span class="jr-pt" aria-live="polite">${n === TOTAL ? `${ico("check", "sm")}All answered` : `<b>${n}</b> of ${TOTAL} answered`}</span></div>
      <div class="jr-tags">${rows}</div>${scale(j, "soreness", "Soreness", SORE, ["", ""])}${scale(j, "mood", "Mood", MOOD, [frown, ico("smile", "sm")])}
      <label class="field jr-note"><span>Note (optional)</span><textarea id="jr-note" rows="2" maxlength="400" placeholder="Anything that might affect tomorrow">${esc(j.note || "")}</textarea></label></div>`;
  }
  function doneView(j, just) {
    const yes = TAGS.filter(([k]) => j.tags[k] === true).length;
    const stat = (v, u, l) => `<div class="jr-stat"><span class="micro muted">${l}</span><b>${v}</b><span class="micro muted">${u}</span></div>`;
    return `<div class="jr-dn${just ? " just" : ""}"><span class="jr-badge" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength="1"/></svg></span><div class="jr-dt"><h2>Checked in</h2><span class="small muted">${yes ? `Yes to ${yes} of ${TAGS.length} habits` : "No habits flagged"}</span></div><button class="btn sm" type="button" data-act="edit">Edit</button></div>
      <div class="jr-stats">${stat(fL((j.water_ml || 0) / 1000), "L water", "Water")}${stat(Math.round(j.protein_g || 0), "g protein", "Protein")}${stat(j.soreness + "/5", SORE[j.soreness - 1].toLowerCase(), "Soreness")}${stat(j.mood + "/5", MOOD[j.mood - 1].toLowerCase(), "Mood")}</div>${photoBox()}`;
  }
  function summary(j) {
    const bits = [];
    if ((j.water_ml || 0) > 0) bits.push(`${f1(j.water_ml / 1000)} L water`);
    if ((j.protein_g || 0) > 0) bits.push(`${Math.round(j.protein_g)} g protein`);
    return bits.join(" · ");
  }
  function inner(d, status) {
    const day = iso(d), j = read(day), t = today(), T = targets(d);
    const isToday = d === t, early = isToday && (nowWall() % 1440) < 18 * 60;
    let exp = open[day];
    if (exp === undefined) exp = isToday && !early && !complete(j);
    const st = `<span class="jr-save micro muted" id="jr-save" aria-live="polite">${status || ""}</span>`;
    if (exp) return `<div class="card-h"><h2>Evening check-in</h2>${st}</div>${quick(day, j, T)}${form(j)}<div class="row jr-foot"><button class="btn" type="button" data-act="done">${ico("check")}Done</button></div>`;
    if (complete(j)) return doneView(j, moment === day);
    if (isToday && early) return `<div class="card-h"><h2>Evening check-in</h2>${st}</div><p class="small muted jr-sub">Log water and protein as you go. The full check-in is for tonight.</p>${quick(day, j, T)}<div class="row jr-foot"><button class="btn sm ghost" type="button" data-act="edit">Open full check-in${ico("chevron-right", "sm")}</button></div>`;
    const s = summary(j);
    return `<div class="card-h"><h2>Evening check-in</h2><button class="btn sm" type="button" data-act="edit">${touched(j) ? "Edit" : "Add"}</button></div><p class="small muted jr-sub">${s ? esc(s) : "Not logged for this day."}</p>`;
  }
  function todayCard(d) {
    if (typeof Cloud === "undefined" || d > today()) return "";
    return `<section class="card jr" id="jr-card" aria-label="Evening check-in">${inner(d)}</section>`;
  }
  function growFills(root) {
    const els = root.querySelectorAll(".jr-fm[data-to]"); if (!els.length) return;
    void root.offsetWidth;
    requestAnimationFrame(() => els.forEach(e => { e.style.width = e.dataset.to + "%"; }));
  }

  function wireToday(root, d) {
    const card = root.querySelector("#jr-card"); if (!card) return;
    const day = iso(d);
    const fileIn = document.createElement("input"); fileIn.type = "file"; fileIn.accept = "image/*"; fileIn.hidden = true; card.appendChild(fileIn);
    const status = () => { const n = Cloud.dirtyCount(); return n && getKey() ? "Saved · syncs when online" : n ? "Saved on this device" : "Saved"; };
    const redraw = msg => { card.innerHTML = inner(d, msg); card.appendChild(fileIn); wireNote(); growFills(card); bump = null; };
    const saved = () => { redraw(status()); clearTimeout(saveT); saveT = setTimeout(() => { const el = card.querySelector("#jr-save"); if (el && el.isConnected) el.textContent = Cloud.dirtyCount() ? status() : "Saved"; }, 2600); };
    const note = () => { const ta = card.querySelector("#jr-note"); if (!ta) return; clearTimeout(noteT); patch(day, j => { j.note = ta.value.slice(0, 400); }); const el = card.querySelector("#jr-save"); if (el) el.textContent = status(); };
    function wireNote() { const ta = card.querySelector("#jr-note"); if (!ta) return; ta.oninput = () => { clearTimeout(noteT); noteT = setTimeout(note, 700); }; ta.onblur = note; }
    wireNote(); growFills(card);
    /* the last answer: a short beat on the full form (progress reads "All answered"), then collapse to the summary with the completion moment */
    function answerDone(was) {
      saved();
      if (was || !complete(read(day)) || !card.querySelector(".jr-form")) return;
      const tok = lastAct;
      setTimeout(() => {
        if (tok !== lastAct || !card.isConnected || !complete(read(day))) return;
        note(); open[day] = false; moment = day; redraw();
        setTimeout(() => { if (moment === day) moment = null; }, 1800);
      }, 1000);
    }

    fileIn.onchange = async () => {
      const f = fileIn.files && fileIn.files[0]; fileIn.value = ""; if (!f) return;
      photo = { day, state: "loading" }; redraw();
      try {
        const img = await downscale(f);
        const r = await fetch("/api/vision", { method: "POST", headers: { Authorization: "Bearer " + getKey(), "Content-Type": "application/json" }, body: JSON.stringify({ image: img }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(r.status === 401 ? "The sync key was rejected." : r.status === 404 ? "Meal photos aren't available on this server yet." : (j.error ? "The estimate failed (" + String(j.error).slice(0, 80) + ")." : "The estimate failed."));
        photo = { day, state: "result", res: j };
      } catch (e) { photo = { day, state: "error", msg: e && e.message && !/Failed to fetch|Load failed|NetworkError/i.test(e.message) ? e.message : "Couldn't reach the server." }; }
      if (card.isConnected) redraw();
    };

    card.onclick = e => {
      const b = e.target.closest("button"); if (!b || !card.contains(b)) return;
      const act = b.dataset.act, was = !!complete(read(day));
      lastAct++;
      if (b.dataset.tag) { const k = b.dataset.tag, v = b.dataset.v === "true"; patch(day, j => { j.tags[k] = j.tags[k] === v ? null : v; }); return answerDone(was); }
      if (b.dataset.sc) { const k = b.dataset.sc, v = +b.dataset.v; patch(day, j => { j[k] = j[k] === v ? null : v; }); return answerDone(was); }
      if (act === "water") { const n = +b.dataset.n; patch(day, j => { j.water_ml = Math.max(0, Math.round((j.water_ml || 0) + n)); }); bump = n > 0 ? day + "w" : null; return saved(); }
      if (act === "prot") { const n = +b.dataset.n; patch(day, j => { j.protein_g = Math.max(0, Math.round((j.protein_g || 0) + n)); if (n > 0) j.meals = (j.meals || []).concat({ at: Date.now(), protein_g: n, kcal: null, desc: "", src: "tap" }); else j.meals = (j.meals || []).slice(0, -1); }); bump = n > 0 ? day + "p" : null; return saved(); }
      if (act === "photo") { if (!getKey()) return toast("Meal photos need a sync key"); fileIn.click(); return; }
      if (act === "pcancel") { photo = null; return redraw(); }
      if (act === "padd") {
        const p = Math.max(0, Math.round(+card.querySelector("#jr-ep").value || 0)), k = Math.max(0, Math.round(+card.querySelector("#jr-ek").value || 0));
        const desc = ((photo && photo.res.items) || []).map(i => i.name).filter(Boolean).join(", ").slice(0, 120);
        patch(day, j => { j.protein_g = Math.round((j.protein_g || 0) + p); if (k) j.kcal = Math.round((j.kcal || 0) + k); j.meals = (j.meals || []).concat({ at: Date.now(), protein_g: p, kcal: k || null, desc, src: "photo" }); });
        photo = null; bump = day + "p"; return saved();
      }
      if (act === "edit") { open[day] = true; moment = null; return redraw(); }
      if (act === "done") { note(); open[day] = false; return redraw(); }
    };
  }

  function downscale(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        try {
          const s = Math.min(1, 768 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
          const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(im, 0, 0, w, h);
          URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.7));
        } catch (e) { rej(e); }
      };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("That image couldn't be read.")); };
      im.src = url;
    });
  }

  /* ---------------- Impact analysis ---------------- */
  function docs() { return Cloud.all("journal").filter(j => j && typeof j.day === "string" && /^\d{4}-\d\d-\d\d$/.test(j.day)); }
  function analyse() {
    const js = docs(), out = [], need = [];
    for (const [k, label, phrase] of TAGS) {
      const yes = [], no = [];
      for (const j of js) {
        const v = j.tags && j.tags[k]; if (v !== true && v !== false) continue;
        const D = C.byDay.get(dnum(j.day) + 1); if (!D || !ok(D.recovery)) continue;
        (v ? yes : no).push(D.recovery);
      }
      if (yes.length >= MIN_N && no.length >= MIN_N) {
        const my = mean(yes), mn = mean(no), diff = my - mn;
        out.push({ k, label, phrase, ny: yes.length, nn: no.length, my, mn, diff, pct: mn > 0 ? diff / mn * 100 : null });
      } else need.push({ label, ny: yes.length, nn: no.length, ay: Math.max(0, MIN_N - yes.length), an: Math.max(0, MIN_N - no.length) });
    }
    out.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    return { out, need, js };
  }
  const sgn = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v);
  function windowIntake(n) {
    const t = today(); let ws = 0, ps = 0, wt = 0, pt = 0, logged = 0;
    for (let d = t - n + 1; d <= t; d++) {
      const g = intake(iso(d)); if (!g || !(g.water_ml > 0 || g.protein_g > 0)) continue;
      const T = targets(d); logged++; ws += g.water_ml / 1000; ps += g.protein_g; wt += T.water; pt += T.protein;
    }
    return logged ? { n, logged, water: ws / logged, wT: wt / logged, prot: ps / logged, pT: pt / logged } : { n, logged: 0 };
  }
  const NEUTRAL = 1.5;   // pts of recovery below which a gap is reported as "no clear difference"
  function finding(o, mx) {
    const pct = o.pct == null ? 0 : o.pct, flat = Math.abs(o.diff) < NEUTRAL, neg = o.diff < 0;
    const ap = Math.abs(Math.round(pct)), w = Math.max(flat ? 0 : 2, Math.min(50, Math.abs(pct) / mx * 50));
    const dir = flat ? "flat" : neg ? "down" : "up";
    const sentence = flat ? `After ${o.phrase}, your recovery looks about the same` : `After ${o.phrase}, your recovery is ${ap}% ${neg ? "lower" : "higher"}`;
    const val = flat ? "No clear difference" : `${sgn(Math.round(pct))}%`;
    const icon = flat ? "" : ico(neg ? "trending-down" : "trending-up", "sm");
    return `<li class="jr-dv ${dir}" aria-label="${esc(sentence)}. ${Math.round(o.my)} percent after ${o.ny} yes days, ${Math.round(o.mn)} percent after ${o.nn} no days.">
      <div class="jr-dh"><p class="jr-dsent">${esc(sentence)}</p><span class="jr-dval">${icon}<b>${esc(val)}</b></span></div>
      <div class="jr-track" aria-hidden="true"><i class="jr-zero"></i><i class="jr-fill" style="${neg ? "right" : "left"}:50%;width:${w}%;border-radius:${neg ? "5px 0 0 5px" : "0 5px 5px 0"}"></i></div>
      <div class="jr-dn2 micro muted"><span>${Math.round(o.my)}% recovery after ${o.ny} yes ${o.ny === 1 ? "day" : "days"} · ${Math.round(o.mn)}% after ${o.nn} no</span><span class="jr-pts">${sgn(Math.round(o.diff * 10) / 10)} pts</span></div></li>`;
  }
  function locked(n) {
    const pip = (have, need) => `<span class="jr-pp" aria-hidden="true">${Array.from({ length: need }, (_, i) => `<i class="${i < have ? "on" : ""}"></i>`).join("")}</span>`;
    const left = n.ay + n.an;
    return `<li class="jr-lk"><div class="jr-lkh"><span>${esc(n.label)}</span><span class="small muted">Needs ${left} more ${left === 1 ? "day" : "days"}</span></div>
      <div class="jr-lkb micro muted"><span>Yes ${pip(Math.min(n.ny, MIN_N), MIN_N)} ${Math.min(n.ny, MIN_N)}/${MIN_N}</span><span>No ${pip(Math.min(n.nn, MIN_N), MIN_N)} ${Math.min(n.nn, MIN_N)}/${MIN_N}</span></div></li>`;
  }
  function intakeMeter(key, icon, label, v, t, unit, dec, color, logged, n) {
    const m = meter("win" + n + key, icon, label, v, t, unit, dec, color, false);
    return m;
  }
  function intakeBlock() {
    const w = windowIntake(win);
    const tabs = `<div class="seg jr-win-seg" role="group" aria-label="Averaging window">${[7, 30].map(n => `<button type="button" data-win="${n}" class="${win === n ? "on" : ""}" aria-pressed="${win === n}">${n} days</button>`).join("")}</div>`;
    let h = `<div class="jr-ih"><h3>Water and protein</h3>${tabs}</div>`;
    if (!w.logged) return h + `<p class="small muted jr-none">Nothing logged in the last ${win} days.</p>`;
    h += `<p class="micro muted jr-ilog">Average on the ${w.logged} of ${w.n} days you logged</p><div class="jr-ims">`;
    h += intakeMeter("w", "glass-water", "Water", w.water, w.wT, "L", 1, "var(--strain)", w.logged, win);
    h += intakeMeter("p", "drumstick", "Protein", w.prot, w.pT, "g", 0, "var(--rhr)", w.logged, win);
    return h + `</div>`;
  }
  function impactCard() {
    if (typeof Cloud === "undefined" || !C) return "";
    const { out, need, js } = analyse();
    const any = js.some(touched);
    if (!any) return `<section class="card jr-imp" id="jr-imp"><div class="card-h"><h2>What affects your recovery</h2></div><div class="empty jr-empty">${ico("clipboard-check")}<h3>Nothing logged yet</h3><p>Answer the evening check-in on Today for a couple of weeks. Then this shows how caffeine, alcohol, late screens and more line up with next-morning recovery.</p><div class="row"><button class="btn primary" type="button" id="jr-go">Go to Today</button></div></div></section>`;
    let h = `<section class="card jr-imp" id="jr-imp"><div class="card-h"><h2>What affects your recovery</h2><span class="aside">${js.filter(touched).length} check-ins</span></div>`;
    if (out.length) {
      const mx = Math.max(10, ...out.map(o => Math.abs(o.pct == null ? 0 : o.pct)));
      h += `<p class="small muted jr-sub">Next-morning recovery after a yes, compared with a no.</p><ol class="jr-div">${out.map(o => finding(o, mx)).join("")}</ol>
        <div class="jr-axis micro muted" aria-hidden="true"><span>${ico("trending-down", "sm")}Lower recovery</span><span>Higher recovery${ico("trending-up", "sm")}</span></div>`;
    } else h += `<p class="small sec jr-sub">Not enough yes and no answers yet to compare. Each habit needs at least ${MIN_N} of each, with a recovery score the next morning.</p>`;
    if (need.length) h += `<div class="jr-lh">${out.length ? "Still collecting" : "What's still needed"}</div><ul class="jr-lks">${need.map(locked).join("")}</ul>`;
    h += `<p class="micro muted jr-cav">${ico("info", "sm")}<span>These are patterns, not proof. Sleep, training and illness also move recovery from day to day.</span></p>`;
    h += `<div class="jr-intake" id="jr-intake">${intakeBlock()}</div>`;
    return h + `</section>`;
  }
  function wireImpact(root) {
    const b = root.querySelector("#jr-go"); if (b) b.onclick = () => switchTab("today");
    const box = root.querySelector("#jr-intake"); if (!box) return;
    growFills(box);
    box.onclick = e => {
      const t = e.target.closest("[data-win]"); if (!t) return;
      win = +t.dataset.win; box.innerHTML = intakeBlock(); growFills(box);
    };
  }

  /* ---------------- AI prompt lines ---------------- */
  function promptLines(a, b) {
    if (typeof Cloud === "undefined") return "";
    const rows = [];
    for (let d = a; d <= b; d++) {
      const j = Cloud.get("journal", iso(d)); if (!j || !touched(j)) continue;
      const yes = TAGS.filter(([k]) => j.tags && j.tags[k] === true).map(t => t[0]).join("+") || "-";
      rows.push([iso(d).slice(5), (j.water_ml || 0) ? f1(j.water_ml / 1000) : "-", (j.protein_g || 0) ? Math.round(j.protein_g) : "-", yes, j.soreness || "-", j.mood || "-", (j.note || "").replace(/\s+/g, " ").slice(0, 60)].join(" | "));
    }
    if (!rows.length) return "";
    let s = "Evening check-ins (date | water L | protein g | yes-tags | soreness 1-5 | mood 1-5 | note):\n" + rows.join("\n");
    try {
      const { out } = analyse();
      if (out.length) s += "\nNext-morning recovery impact (yes vs no, correlation only): " + out.slice(0, 3).map(o => `${o.label} ${sgn(Math.round(o.diff))} pts (${o.ny} yes/${o.nn} no)`).join("; ");
    } catch (e) { }
    return s.length > 1500 ? s.slice(0, 1500) : s;
  }

  return { todayCard, wireToday, impactCard, wireImpact, intake, promptLines };
})();
