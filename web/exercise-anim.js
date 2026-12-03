"use strict";
/* Watch Coach exercise animations: hand-authored, one consistent style, inline SVG, no assets.
   API: ExAnim.mount(el, exId, opts) -> {stop()} · ExAnim.thumb(exId) -> svg string · ExAnim.has(exId) -> bool
   opts: { t: 0..1 fixed phase (debug / stills), reduced: force reduced-motion pair, label: aria-label }
   Rig: 2D skeletal figure (side view facing right, or front view), fixed bone lengths, angle-based kinematics plus
   two-bone IK so hands stay on bars and feet on the floor. The body is drawn as tapered capsules (limbs, chest-to-waist
   torso, head) with a background-colour outline on near-side parts so arms read in front of the torso.
   Phase s: 0 = start of the lift (stretched / lowered), 1 = peak contraction. Timing = concentric, hold, eccentric, hold.
   Each exercise's viewBox is auto-fitted (sampled over the whole loop) so the figure fills the frame. */
const ExAnim = (() => {
  const L = { tor: 48, ua: 27, fa: 25, th: 40, sh: 38, ft: 13, nk: 19, hr: 11.4 };   // bone lengths / head (viewBox px)
  const FY = 206, AY = 201.5, HY = 123.5;       // floor line, standing ankle y, standing hip y
  const BG = "var(--surface-1,#16171a)", FG = "var(--text-primary)", AC = "var(--accent)", MU = "var(--text-muted)";
  let K = 1, W = 1;                             // K: equipment stroke multiplier, W: body thickness multiplier (thumbs are thicker)

  // ───────────── math helpers
  const R = Math.PI / 180, dir = a => [Math.cos(a * R), Math.sin(a * R)];
  const add = (p, a, l) => { const d = dir(a); return [p[0] + d[0] * l, p[1] + d[1] * l]; };
  const mix = (a, b, s) => a + (b - a) * s, mixp = (p, q, s) => [mix(p[0], q[0], s), mix(p[1], q[1], s)];
  const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) / R, dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n1 = v => Math.round(v * 10) / 10, pts = a => a.map(p => n1(p[0]) + " " + n1(p[1])).join(" L");
  const ez = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;      // cubic in/out
  const hdc = (t, k) => k * (-90 - t);                                           // head counter-rotation (keeps gaze forward)

  // two-bone IK: root r, target g, lengths l1,l2, bend side b (+1 = joint swings clockwise on screen) -> [joint, end]
  function ik(r, g, l1, l2, b) {
    const d = Math.min(l1 + l2 - .02, Math.max(Math.abs(l1 - l2) + .5, dist(r, g))), base = ang(r, g);
    const A = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))) / R;
    return [add(r, base + b * A, l1), add(r, base, d)];
  }
  const ikUp = (r, g, l1, l2) => { const a = ik(r, g, l1, l2, 1), b = ik(r, g, l1, l2, -1); return a[0][1] < b[0][1] ? a[0] : b[0]; };
  const limb = (r, sp, l1, l2) => Array.isArray(sp) ? (j => [j, add(j, sp[1], l2)])(add(r, sp[0], l1)) : ik(r, sp.to, l1, l2, sp.b);

  // side-view joints. o: hip | sh (anchor), t torso angle, hd head offset, arm/arm2, leg/leg2 ([a1,a2] angles or {to,b} IK), fa/fa2 foot angle
  function build(o) {
    let hip = o.hip, sh = o.sh; const t = o.t;
    if (sh) hip = add(sh, t + 180, L.tor); else sh = add(hip, t, L.tor);
    const a1 = limb(sh, o.arm, L.ua, L.fa), a2 = limb([sh[0] - 3, sh[1] - 2], o.arm2 || o.arm, L.ua, L.fa);   // far shoulder sits a touch behind
    const l1 = limb(hip, o.leg, L.th, L.sh), l2 = limb(hip, o.leg2 || o.leg, L.th, L.sh);
    const fa = o.fa || 0, fb = o.fa2 == null ? fa : o.fa2;
    return { hip, sh, head: add(sh, t + (o.hd || 0), L.nk), n: a1, f: a2, ln: [l1[0], l1[1], add(l1[1], fa, L.ft)], lf: [l2[0], l2[1], add(l2[1], fb, L.ft)] };
  }
  // front-view joints; arm = right arm [ua,fa]; arm2 = left arm in the same (right-hand) sense, mirrored here
  function bf(o) {   // o.seat: seated front view; o.top: top-down view (facing up the screen)
    const hy = o.top ? 168 : o.seat ? 150 : HY, cy = o.top ? 128 : hy - L.tor, hw = o.top ? 18 : 17;
    const c = [160, cy], shR = [160 + hw, cy], shL = [160 - hw, cy];
    const mir = a => Array.isArray(a) ? [180 - a[0], 180 - a[1]] : { to: [320 - a.to[0], a.to[1]], b: -a.b };
    const R_ = limb(shR, o.arm, L.ua, L.fa), L_ = limb(shL, mir(o.arm2 || o.arm), L.ua, L.fa);
    const leg = sx => { const hp = [160 + sx * 6, hy], an = [160 + sx * 13, AY]; return o.seat ? [[160 + sx * 7, hy], [160 + sx * 17, hy + 8], [160 + sx * 18, AY], [160 + sx * 29, AY]] : [hp, mixp(hp, an, .5), an, [an[0] + sx * 11, AY]]; };
    return { front: true, hip: [160, hy], c, shL, shR, head: [160, o.top ? cy - 6 : cy - L.nk], arms: [L_, R_], legs: o.top ? [] : [leg(-1), leg(1)] };
  }

  // ───────────── body drawing: tapered capsules; near parts get a background outline
  const dot = (c, r) => `<circle cx="${n1(c[0])}" cy="${n1(c[1])}" r="${n1(r * W)}"/>`;
  const cap = (a, b, r1, r2) => {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), nx = -Math.sin(t), ny = Math.cos(t), f = (p, r, s) => n1(p[0] + nx * r * W * s) + "," + n1(p[1] + ny * r * W * s);
    return `<polygon points="${f(a, r1, 1)} ${f(b, r2, 1)} ${f(b, r2, -1)} ${f(a, r1, -1)}"/>` + dot(a, r1) + dot(b, r2);
  };
  const part = (s, tint) => `<g fill="${BG}" stroke="${BG}" stroke-width="${n1(7 * W)}" stroke-linejoin="round">${s}</g><g fill="${FG}" stroke="none">${s}</g>` +
    (tint ? `<g fill="${AC}" fill-opacity=".62" stroke="none">${tint}</g>` : "");
  const armS = (sh, a) => ({ ua: cap(sh, a[0], 7, 6), fa: cap(a[0], a[1], 5.7, 4.6) + dot(a[1], 5.2) });
  const legS = (hip, l) => ({ th: cap(hip, l[0], 8.2, 6.8), shin: cap(l[0], l[1], 6.4, 4.8), ft: cap(l[1], l[2], 4.8, 3.8) });
  const torS = P => { const w = mixp(P.hip, P.sh, .4), c = mixp(P.hip, P.sh, .78); return { lo: cap(P.hip, w, 12, 10.5), mid: cap(w, c, 10.5, 14.5), up: cap(c, P.sh, 14.5, 11.5) }; };
  const all = o => Object.values(o).join(""), pick = (o, keys) => keys.map(k => o[k] || "").join("");
  const headS = P => cap(P.sh, P.head, 5.5, 5) + dot(P.head, L.hr);
  const tintDots = (keys, P) => (keys.includes("delt") ? `<circle cx="${n1(P.sh[0])}" cy="${n1(P.sh[1])}" r="${n1(9 * W)}"/>` : "") + (keys.includes("glute") ? `<circle cx="${n1(P.hip[0])}" cy="${n1(P.hip[1])}" r="${n1(9 * W)}"/>` : "");
  const dotG = (s) => s ? `<g fill="${AC}" fill-opacity=".62" stroke="none">${s}</g>` : "";

  function side(P, hl) {
    const nearK = hl.filter(k => !/F$/.test(k)), farK = hl.map(k => k.replace(/F$/, ""));
    const aN = armS(P.sh, P.n), aF = armS([P.sh[0] - 3, P.sh[1] - 2], P.f), lN = legS(P.hip, P.ln), lF = legS(P.hip, P.lf), T = torS(P);
    const tt = nearK.includes("torso") ? all(T) : nearK.includes("torsoUp") ? T.mid + T.up : nearK.includes("core") ? T.lo + T.mid : "";
    return `<g opacity=".42"><g fill="${FG}" stroke="none">${all(aF)}${all(lF)}</g>${dotG(pick(aF, farK) + pick(lF, farK))}</g>` +
      part(all(T), tt) + part(all(lN), pick(lN, nearK)) + part(headS(P)) + part(all(aN), pick(aN, nearK)) + dotG(tintDots(nearK, P));
  }
  function front(P, hl) {
    const m = P.hip, w = mixp(m, P.c, .45), tors = cap(m, w, 11, 10) + cap(w, P.c, 10, 13) + cap(P.shL, P.shR, 6.5, 6.5);
    const lg = P.legs.map(l => legS(l[0], l.slice(1))), ar = P.arms.map((a, i) => armS(i ? P.shR : P.shL, a));
    const dl = hl.includes("delt") ? `<circle cx="${P.shL[0]}" cy="${P.shL[1]}" r="${9 * W}"/><circle cx="${P.shR[0]}" cy="${P.shR[1]}" r="${9 * W}"/>` : "";
    return lg.map(l => part(all(l))).join("") + part(tors, hl.includes("torso") ? tors : "") + part(headS({ sh: P.c, head: P.head })) +
      ar.map(a => part(all(a), pick(a, hl))).join("") + dotG(dl);
  }

  // ───────────── equipment (muted stroke group; K applied)
  const ln = (a, w = 3, op = 1) => `<path d="M${pts(a)}" stroke-width="${n1(w * K)}"${op < 1 ? ` opacity="${op}"` : ""}/>`;
  const ci = (c, r, f) => `<circle cx="${n1(c[0])}" cy="${n1(c[1])}" r="${r}" stroke-width="${n1(2.2 * K)}"${f ? ` fill="${MU}" fill-opacity="${f}"` : ""}/>`;
  const plate = (c, r = 14) => ci(c, r, .24) + ci(c, 2.2, .9);
  const db = c => ci(c, 7.5, .6);
  const cable = (a, b) => ln([a, b], 1.8, .9);
  const col = (x, top = 20) => ln([[x, top], [x, FY]], 5, .5);
  const hip0 = P => P.hip;
  const SL = (x = 150) => ({ to: [x, AY], b: -1 });             // straight standing leg
  const BAR = [160, 22];
  const bench = (x1, x2, y) => ln([[x1, y], [x2, y]], 9, .55) + ln([[x1 + 12, y + 5], [x1 + 12, FY]]) + ln([[x2 - 12, y + 5], [x2 - 12, FY]]);
  const pullBar = () => ln([[215, FY], [215, BAR[1]], BAR], 3) + ci(BAR, 4, .9);
  const incBench = (hip, t) => { const p0 = add(hip, t - 90, 17), y = hip[1] + 17;
    return ln([add(p0, t + 180, 12), add(p0, t, 100)], 8, .55) + ln([[hip[0] - 32, y], [hip[0] + 16, y]], 8, .55) + ln([[hip[0] - 4, y + 5], [hip[0] - 4, FY]]) + ln([add(p0, t, 60), [add(p0, t, 60)[0] + 14, FY]]); };

  // ───────────── exercise library
  const X = {};
  const ohp = pr => ({ hl: ["delt"], ts: .5,    // vertical bar path past the face; head tilts back to let it through
    pose: s => { const sh = [150, HY - 48]; return { hip: [150, HY], t: -90, hd: -20 * Math.sin(Math.PI * Math.min(1, s * 1.6)),
      arm: { to: [157, mix(sh[1] - 1.5, sh[1] - 50.5, s)], b: 1 }, leg: SL() }; },
    eq: P => ["", plate(P.n[1], pr)] });
  X.overhead_press = ohp(14); X.bar_press = ohp(8);

  X.bench_press = { hl: ["torsoUp"], ts: .6,    // both arms drive the bar up over the lower chest
    pose: s => ({ hip: [185, 148], t: 180, arm: { to: [mix(153, 143, s), mix(134, 99, s)], b: 1 }, leg: { to: [214, AY], b: -1 } }),
    eq: P => [bench(104, 198, 167), plate(P.n[1])] };

  X.incline_db_press = { hl: ["torsoUp"], ts: .6,
    pose: s => { const hip = [200, 142], sh = add(hip, 210, 48);
      return { hip, t: 210, arm: { to: [mix(sh[0] + 25, sh[0] + 6, s), mix(sh[1] - 3, sh[1] - 51, s)], b: 1 }, leg: { to: [228, AY], b: -1 } }; },
    eq: P => [incBench([200, 142], 210), db(P.n[1])] };

  X.chest_row = { hl: ["torso"], ts: .9,
    pose: s => { const hip = [110, 148], t = -55, sh = add(hip, t, 48);
      return { hip, t, hd: -15, arm: { to: mixp([sh[0] + 20, sh[1] + 50], [sh[0] - 10, sh[1] + 30], s), b: 1 }, leg: { to: [165, AY], b: -1 } }; },
    eq: P => { const p = add(P.hip, -55 + 90, 19), h = P.n[1];
      return [ln([add(p, 125, 8), add(p, -55, 66)], 8, .55) + ln([[82, 165], [138, 165]], 8, .55) + ln([[110, 170], [110, FY]]) + ln([add(p, -55, 20), [add(p, -55, 20)[0] + 6, FY]]) + ln([h, [212, 124], [212, FY]], 4, .6), ci(h, 4.5, .9)]; } };

  // pull-up family: hands fixed on the bar, body rises
  const hang = (x0, x1, t1, hl, extra, barFn) => ({ hl, ts: .6,
    pose: s => { const S = [mix(x0, x1, s), mix(73, 29, s)], t = mix(-90, t1, s), hip = add(S, t + 180, 48);
      return { sh: S, t, hd: 4 * s, arm: { to: BAR, b: 1 }, leg: { to: [hip[0] - 14, hip[1] + 64], b: -1 }, fa: 20 }; },
    eq: P => [(barFn || pullBar)(), extra ? ln([P.hip, [P.hip[0] + 3, P.hip[1] + 14]], 1.6, .9) + plate([P.hip[0] + 3, P.hip[1] + 22], 8) : ""] });
  X.pullup = hang(152, 141, -98, ["torso"]);
  X.weighted_pullup = hang(152, 141, -98, ["torso"], 1);
  X.chinup = hang(152, 144, -93, ["torso", "ua"]);

  X.hanging_knee_raise = { hl: ["core"], ts: .8,
    pose: s => ({ sh: [152, 73], t: mix(-90, -97, s), arm: { to: BAR, b: 1 }, leg: [mix(84, -12, s), mix(100, 102, s)], fa: mix(10, 40, s) }),
    eq: () => [pullBar(), ""] };
  X.dead_hang = { hl: ["delt"], T: [3, .4, 3, .4], ts: .5,
    pose: s => ({ sh: [152, mix(72, 73.5, s)], t: -90, arm: { to: BAR, b: 1 }, leg: [mix(86, 94, s), 95], fa: 20 }),
    eq: () => [pullBar(), ""] };

  // lateral raises: FRONT view
  const latArm = s => [mix(84, 3, s), mix(88, -6, s)];
  X.lateral_raise = { view: "front", hl: ["delt", "ua"], ts: .8,
    pose: s => ({ arm: latArm(s) }), eq: P => ["", P.arms.map(a => db(a[1])).join("")] };
  X.cable_lateral_raise = { view: "front", hl: ["delt", "ua"], ts: .8,
    pose: s => ({ arm: [55, 150], arm2: latArm(s) }),
    eq: P => [col(280) + ci([270, 178], 5), cable([270, 178], P.arms[0][1]) + ci(P.arms[0][1], 3.5, .8)] };

  X.face_pull = { hl: ["delt"], ts: .95,        // rope ends at eye level, elbows high and back
    pose: s => ({ hip: [150, HY], t: -90, arm: { to: mixp([202, 70], [167, 54], s), b: -1 }, leg: SL() }),
    eq: P => { const h = P.n[1]; return [col(272) + ci([264, 60], 5), cable([264, 60], h) + ln([h, [h[0] - 9, h[1] - 6]], 2.6) + ln([h, [h[0] - 9, h[1] + 6]], 2.6)]; } };

  X.incline_db_curl = { hl: ["ua"], ts: .8,
    pose: s => ({ hip: [170, 150], t: 235, arm: [mix(98, 90, s), mix(95, -45, s)], leg: { to: [218, AY], b: -1 } }),
    eq: P => [incBench([170, 150], 235), db(P.n[1])] };
  X.hammer_curl = { hl: ["ua"], ts: .8,
    pose: s => ({ hip: [150, HY], t: -90, arm: [92, mix(88, -42, s)], leg: SL() }), eq: P => ["", db(P.n[1])] };
  X.bar_curl = { hl: ["ua"], ts: .8,
    pose: s => ({ hip: [150, HY], t: -90, arm: [90, mix(86, -55, s)], leg: SL() }), eq: P => ["", plate(P.n[1], 8)] };

  X.cable_pushdown = { hl: ["ua"], ts: .5,
    pose: s => ({ hip: [150, HY], t: -86, arm: [92, mix(-8, 88, s)], leg: SL() }),
    eq: P => [col(236, 14) + ci([226, 22], 5), cable([226, 22], P.n[1]) + ci(P.n[1], 3.5, .8)] };
  X.overhead_tri_ext = { hl: ["ua"], ts: .5,
    pose: s => ({ hip: [150, 128], t: -84, arm: [-86, mix(140, -88, s)], leg: { to: [170, AY], b: -1 }, leg2: { to: [124, AY], b: -1 } }),
    eq: P => [col(62, 40) + ci([70, 150], 5), cable([70, 150], P.n[1]) + ci(P.n[1], 3.5, .8)] };

  X.squat = { hl: ["th"], ts: .15,
    pose: s => { const hip = [mix(128, 150, s), mix(166, HY, s)], t = mix(-52, -90, s), sh = add(hip, t, 48);
      return { hip, t, hd: hdc(t, .6), arm: { to: [sh[0] - 7, sh[1] - 2], b: -1 }, leg: { to: [150, AY], b: -1 } }; },
    eq: P => ["", plate(P.n[1])] };

  X.leg_press = { hl: ["th"], ts: .5,
    pose: s => ({ hip: [110, 160], t: 225, arm: { to: [96, 148], b: 1 }, leg: { to: mixp([158, 130], [167, 112.4], s), b: -1 }, fa: -130 }),
    eq: P => { const a = P.ln[1], c = add(a, -40, 9), p0 = add(P.hip, 135, 13);
      return [ln([add(p0, 225 + 180, 12), add(p0, 225, 70)], 8, .55) + ln([[P.hip[0] - 10, P.hip[1] + 18], [P.hip[0] - 10, FY]]) + ln([[100, 188], [205, 98]], 3, .7) + ln([add(c, -130, 34), add(c, 50, 22)], 5, .8), ""]; } };

  X.rdl = { hl: ["th", "glute"], ts: .1,
    pose: s => { const hip = [mix(120, 150, s), mix(132, HY, s)], t = mix(-25, -90, s);
      return { hip, t, hd: hdc(t, .3), arm: [92, 92], leg: { to: [150, AY], b: -1 } }; },
    eq: P => ["", plate(P.n[1])] };

  X.calf_raise = { hl: ["shin"], ts: .9,        // forefoot on a step, heel drops below it then rises high
    pose: s => { const a = mix(-28, 62, s), ank = [172 - 13 * Math.cos(a * R), 185.7 - 13 * Math.sin(a * R)], hip = [ank[0], ank[1] - 77], sh = [hip[0], hip[1] - 48];
      return { hip, t: -90, arm: { to: [196, 98], b: 1 }, leg: { to: ank, b: -1 }, fa: a }; },
    eq: () => [ln([[196, 30], [196, FY]], 4, .6) + ln([[150, 198], [250, 198]], 15, .55), ""] };

  X.dips = { hl: ["ua"], ts: .4,                // supported between the bars, feet off the floor, knees bent behind
    pose: s => { const S = mixp([160, 86], [152, 66], s), t = mix(-65, -80, s), hip = add(S, t + 180, 48);
      return { sh: S, t, hd: hdc(t, .6), arm: { to: [152, 118], b: 1 }, leg: { to: [hip[0] - 26, hip[1] + 50], b: -1 }, fa: 70 }; },
    eq: () => [ln([[112, 125], [196, 125]], 5) + ln([[112, 125], [112, FY]]) + ln([[196, 125], [196, FY]]), ""] };

  X.closegrip_pushup = { hl: ["ua"], ts: .5,
    pose: s => { const A = [80, 190], Sy = mix(182, 150, s), S = [A[0] + Math.sqrt(126 * 126 - (190 - Sy) ** 2), Sy], hip = mixp(A, S, 78 / 126);
      return { hip, t: ang(hip, S), arm: { to: [200, AY], b: 1 }, leg: { to: A, b: -1 }, fa: 55 }; }, eq: () => ["", ""] };
  X.pike_pushup = { hl: ["delt"], ts: .5,
    pose: s => { const A = [66, 190], S = mixp([162, 170], [164, 152], s), hip = ikUp(A, S, 78, 48);
      return { hip, t: ang(hip, S), arm: { to: [178, AY], b: 1 }, leg: { to: A, b: -1 }, fa: 55 }; }, eq: () => ["", ""] };

  X.bar_row = { hl: ["torso"], ts: .8,
    pose: s => { const hip = [125, 130], sh = add(hip, -45, 48);
      return { hip, t: -45, hd: hdc(-45, .5), arm: { to: mixp([sh[0] + 2, sh[1] + 51], [sh[0] - 6, sh[1] + 30], s), b: 1 }, leg: { to: [150, AY], b: -1 } }; },
    eq: P => ["", plate(P.n[1], 8)] };

  X.bar_rollout = { hl: ["core"], ts: .5,       // s=0 rolled out, s=1 folded back in
    pose: s => { const K2 = [120, 197], th = mix(150, 80, s), hip = add(K2, th + 180, 40), t = mix(-30, -20, s), sh = add(hip, t, 48);
      return { hip, t, arm: { to: [sh[0] + Math.sqrt(Math.max(0, 51.5 ** 2 - (197 - sh[1]) ** 2)), 197], b: 1 }, leg: [th, 180], fa: 180 }; },
    eq: P => ["", plate(P.n[1], 8)] };

  // mobility
  X.thoracic_ext = { hl: ["torsoUp"], T: [2.5, .6, 3, .4], ts: .8,
    pose: s => { const hip = [200, 192], sh = add(hip, 203, 48), hd = mix(0, -50, s), hc = add(sh, 203 + hd, L.nk);
      return { hip, t: 203, hd, arm: { to: [hc[0] - 3, hc[1] - 6], b: 1 }, leg: { to: [238, AY], b: -1 } }; },
    eq: () => [ci([156, 197], 8, .35) + ci([156, 197], 3.5), ""] };
  X.hip_flexor_stretch = { hl: ["thF"], T: [2.5, 1, 3, .5], ts: .9,
    pose: s => { const K2 = [110, 197], th = mix(-74, -58, s), hip = add(K2, th, 40);
      return { hip, t: mix(-92, -86, s), arm: [mix(60, -95, s), mix(10, -90, s)], leg: { to: [170, AY], b: -1 }, leg2: [ang(hip, K2), 180], fa: 0, fa2: 180 }; },
    eq: () => ["", ""] };
  X.shoulder_cars = { hl: ["delt"], cont: 6, ts: .3,
    pose: u => { const p = 90 - 360 * u; return { hip: [150, HY], t: -90, arm: [p, p], arm2: [90, 90], leg: SL() }; },
    eq: () => [`<circle cx="150" cy="${HY - 48}" r="54" stroke="${AC}" stroke-dasharray="2 6" opacity=".55" stroke-width="${n1(2 * K)}"/>`, ""] };

  // ── added from the gym log
  X.neutral_pullup = hang(152, 141, -98, ["torso"], 0, () => ln([[215, FY], [215, BAR[1]], [172, BAR[1]]], 3) + ln([[148, BAR[1]], [172, BAR[1]]], 5, .95));

  X.cable_row = { hl: ["torso"], ts: .9,        // seated, feet on the platform, torso upright, handle to the belly
    pose: s => { const hip = [110, 178], t = mix(-72, -94, s), sh = add(hip, t, 48);
      return { hip, t, hd: hdc(t, .5), arm: { to: mixp([sh[0] + 52, 160], [hip[0] + 14, hip[1] - 22], s), b: 1 }, leg: { to: [186, 176], b: -1 }, fa: -90 }; },
    eq: P => [ln([[80, 195], [140, 195]], 8, .55) + ln([[110, 200], [110, FY]]) + ln([[194, 150], [194, FY]], 5, .7) + col(272, 60) + ci([262, 160], 5),
      cable([262, 160], P.n[1]) + ln([[P.n[1][0], P.n[1][1] - 6], [P.n[1][0], P.n[1][1] + 6]], 3, .9)] };

  X.lat_pulldown = { view: "front", seat: 1, hl: ["torso"], ts: .6,   // front view: wide bar from the high pulley to the upper chest
    pose: s => ({ seat: 1, arm: { to: mixp([200, 56], [200, 112], s), b: 1 } }),
    eq: P => { const a = P.arms[0][1], b = P.arms[1][1];
      return [ln([[130, 168], [190, 168]], 8, .5) + ln([[160, 10], a], 1.8, .9) + ln([[160, 10], b], 1.8, .9) + ci([160, 10], 5) + ln([[160, 4], [160, 10]], 2),
        ln([[128, 150], [192, 150]], 9, .6) + ln([a, b], 4.5, .95)]; } };

  X.close_grip_pulldown = { hl: ["torso"], ts: .6,   // V-handle from the high pulley, elbows tight to the sides
    pose: s => { const hip = [105, 168], t = mix(-82, -98, s), sh = add(hip, t, 48);
      return { hip, t, hd: hdc(t, .5), arm: { to: mixp([sh[0] + 28, sh[1] - 46], [sh[0] + 11, sh[1] + 8], s), b: 1 }, leg: { to: [166, AY], b: -1 } }; },
    eq: P => { const h = P.n[1], k = P.ln[0];
      return [ln([[hip0(P)[0] - 26, 185], [hip0(P)[0] + 34, 185]], 8, .55) + ln([[hip0(P)[0] + 4, 190], [hip0(P)[0] + 4, FY]]) + ln([[232, 12], [232, FY]], 5, .5) + ln([[232, 12], [208, 12]], 4, .5) + ci([208, 12], 5),
        cable([208, 12], [h[0] + 3, h[1] - 10]) + ln([[h[0] + 3, h[1] - 10], h], 2.4) + ln([[h[0] + 8, h[1] - 7], h], 2.4) + ci([k[0] - 6, k[1] - 14], 7, .6) + ln([[k[0] - 6, k[1] - 14], [k[0] + 8, k[1] - 40]], 4, .6)]; } };

  X.pec_deck = { view: "front", top: 1, hl: ["torso"], ts: 1,   // top-down: arms hug in front of the chest
    pose: s => ({ top: 1, arm: [mix(15, -45, s), mix(-70, -165, s)] }),
    eq: P => [ln([[132, 184], [188, 184]], 10, .55) + ln([P.arms[0][0], P.arms[0][1]], 13, .5) + ln([P.arms[1][0], P.arms[1][1]], 13, .5) +
      ln([[96, 128], [96, 190]], 5, .45) + ln([[224, 128], [224, 190]], 5, .45), ""] };

  X.seated_french_press = { hl: ["ua"], ts: .7,   // one dumbbell held overhead in both hands, elbows up, lowers behind the head
    pose: s => ({ hip: [150, 152], t: -88, arm: [-86, mix(145, -88, s)], leg: { to: [200, AY], b: -1 } }),
    eq: P => { const h = P.n[1];
      return [ln([[100, 169], [190, 169]], 9, .55) + ln([[112, 174], [112, FY]]) + ln([[180, 174], [180, FY]]) + ln([[132, 169], [132, 92]], 8, .55),
        ln([[h[0], h[1] - 12], [h[0], h[1] + 12]], 4) + ci([h[0], h[1] - 14], 5, .7) + ci([h[0], h[1] + 14], 5, .7)]; } };

  // ───────────── rendering, fitting, playback
  function frame(id, s, kk, noFloor, ww) {
    K = kk || 1; W = ww || 1; const x = X[id], o = x.pose(s), fr = x.view === "front", P = fr ? bf(o) : build(o), e = x.eq(P, s);
    return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${noFloor ? "" : `<path d="M-600 ${FY}H900" stroke="var(--line)" stroke-width="${n1(2.5 * K)}"/>`}` +
      `<g stroke="${MU}">${e[0]}</g>${(fr ? front : side)(P, x.hl || [])}<g stroke="${MU}">${e[1]}</g></g>`;
  }
  const fits = {};
  function fit(id, ar) {          // union bounds over the whole loop (measured once via a hidden svg), padded, expanded to aspect ar
    const key = id + ar; if (fits[key]) return fits[key];
    let b = [0, 0, 320, 220];
    try {
      const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), g = document.createElementNS(NS, "g");
      svg.setAttribute("style", "position:absolute;left:-9999px;top:0;width:0;height:0;visibility:hidden"); svg.appendChild(g); document.body.appendChild(svg);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i <= 8; i++) { g.innerHTML = frame(id, i / 8, 1, true); const r = g.getBBox(); x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.width); y1 = Math.max(y1, r.y + r.height); }
      svg.remove();
      if (x1 > x0 && y1 > y0) {
        const pw = (x1 - x0) * .08 + 9, ph = (y1 - y0) * .08 + 9; x0 -= pw; x1 += pw; y0 -= ph; y1 += ph;
        const w = Math.max(x1 - x0, (y1 - y0) * ar), h = w / ar, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        b = [cx - w / 2, cy - h / 2, w, h];
      }
    } catch (e) { /* no DOM: default box */ }
    return (fits[key] = b);
  }
  function sAt(ms, T) {
    const [u, h1, d, h2] = T, tot = (u + h1 + d + h2) * 1000; let t = (ms % tot) / 1000;
    if (t < u) return ez(t / u); t -= u; if (t < h1) return 1; t -= h1; if (t < d) return 1 - ez(t / d); return 0;
  }
  const has = id => !!X[id];
  const vbs = b => b.map(n1).join(" ");

  function mount(el, id, opts) {
    opts = opts || {}; const x = X[id];
    if (!x) { el.innerHTML = ""; return { stop() {} }; }
    const fb = fit(id, 320 / 220), T = x.T || [1, .35, 1.6, .3];
    el.innerHTML = `<svg viewBox="${vbs(fb)}" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:auto" role="img" aria-label="${(opts.label || id).replace(/"/g, "")} form animation"><g></g></svg>`;
    const g = el.firstChild.firstChild;
    const reduced = opts.reduced != null ? opts.reduced : (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (opts.t != null) { g.innerHTML = frame(id, opts.t); return { stop() {} }; }
    if (reduced) {   // start and end pose side by side with an arrow, no motion
      const k = Math.min(150 / fb[2], 190 / fb[3]) * Math.min(1, fb[2] / 320 * 1.6), cx = fb[0] + fb[2] / 2, cy = fb[1] + fb[3] / 2;
      el.firstChild.setAttribute("viewBox", "0 0 320 220");
      const cell = (px, s) => `<g transform="translate(${px} 110) scale(${n1(k)}) translate(${n1(-cx)} ${n1(-cy)})">${frame(id, s, 1.4, false, 1.15)}</g>`;
      g.innerHTML = cell(80, 0) + cell(240, x.cont ? .5 : 1) + `<path d="M148 110H172M165 103L172 110L165 117" fill="none" stroke="${AC}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      return { stop() {} };
    }
    let raf = 0, vis = true, dead = false, t0 = 0, io = null;
    const loop = now => {
      raf = 0; if (dead) return;
      if (!el.isConnected) { stop(); return; }
      if (!vis) return;
      if (!t0) t0 = now;
      g.innerHTML = frame(id, x.cont ? ((now - t0) / 1000 % x.cont) / x.cont : sAt(now - t0, T));
      raf = requestAnimationFrame(loop);
    };
    function stop() { dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; if (io) io.disconnect(); }
    if (window.IntersectionObserver) { io = new IntersectionObserver(es => { vis = es[es.length - 1].isIntersecting; if (vis && !raf && !dead) raf = requestAnimationFrame(loop); }); io.observe(el); }
    raf = requestAnimationFrame(loop);
    return { stop };
  }
  function thumb(id) {            // tight auto-fit crop, thicker body and strokes, mid-rep frame
    const x = X[id]; if (!x) return "";
    const fb = fit(id, 56 / 40);
    return `<svg viewBox="${vbs(fb)}" width="56" height="40" role="img" aria-hidden="true">${frame(id, x.ts == null ? .55 : x.ts, 2.2, false, 1.3)}</svg>`;
  }
  return { mount, thumb, has, _frame: frame, _ids: () => Object.keys(X) };
})();
