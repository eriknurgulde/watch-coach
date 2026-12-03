// Watch Coach widget for the Scriptable app (iPhone). Setup: widget/README.md.
// Run it once inside Scriptable to paste your sync key (kept only in the iPhone Keychain).
// Sizes: small (2×2), medium (4×2), large (4×4) on the Home Screen; circular / rectangular / inline on the Lock Screen.

const BASE = "https://YOUR-PROJECT.pages.dev";
const KEY_NAME = "watchcoach.synckey";
const hex = (h, a = 1) => new Color(h, a);
const C = {
  text: hex("#f3f4f6"), sec: hex("#c9ccd3"), muted: hex("#9ba0aa"), track: hex("#ffffff", .1), tile: hex("#ffffff", .06),
  strain: hex("#4d9bff"), sleep: hex("#a99cff"), steps: hex("#22c08a"), rhr: hex("#ff7a45"),
  green: hex("#2bd96a"), yellow: hex("#ffc233"), red: hex("#ff5d5b"), grey: hex("#9ba0aa"),
};
const zoneColor = z => z === "green" ? C.green : z === "yellow" ? C.yellow : z === "red" ? C.red : C.grey;
const zoneTop = z => z === "green" ? "#0f261a" : z === "yellow" ? "#2a2210" : z === "red" ? "#2c1315" : "#1a1c20";

// ───────── setup + data
async function setupKey() {
  const a = new Alert(); a.title = "Watch Coach widget";
  a.message = "Paste your sync key (Watch Coach → Settings → Sync key). It's stored only in this iPhone's Keychain.";
  a.addSecureTextField("Sync key", ""); a.addAction("Save"); a.addCancelAction("Cancel");
  if (await a.present() === -1) return false;
  const k = a.textFieldValue(0).trim(); if (!k) return false;
  Keychain.set(KEY_NAME, k); return true;
}
async function load() {
  const r = new Request(BASE + "/api/summary");
  r.headers = { Authorization: "Bearer " + Keychain.get(KEY_NAME), "User-Agent": "WatchCoachWidget" };
  r.timeoutInterval = 20;
  let j; try { j = await r.loadJSON(); } catch (e) { j = null; }
  const code = r.response && r.response.statusCode;
  if (code === 401) throw new Error("Sync key rejected. Open Scriptable, tap this script and choose Change sync key.");
  if (!j || !code || code >= 400 || !j.ok) throw new Error((j && j.error) || "Couldn't reach Watch Coach.");
  try { Keychain.set("watchcoach.last", JSON.stringify(j)); } catch (e) { }
  return j;
}
function cached() { try { return Keychain.contains("watchcoach.last") ? JSON.parse(Keychain.get("watchcoach.last")) : null; } catch (e) { return null; } }

// ───────── drawing helpers
function arcPath(cx, cy, r, from, frac) {
  const n = Math.max(2, Math.round(160 * frac)), p = new Path();
  for (let i = 0; i <= n; i++) { const a = from + 2 * Math.PI * frac * i / n, pt = new Point(cx + r * Math.cos(a), cy + r * Math.sin(a)); i ? p.addLine(pt) : p.move(pt); }
  return p;
}
// recovery ring (thick, zone colour) with the strain ring inside (thin, blue), number in the middle
function ringImage(S, size, o = {}) {
  const ctx = new DrawContext(); ctx.size = new Size(size, size); ctx.opaque = false; ctx.respectScreenScale = true;
  const cx = size / 2, cy = size / 2, top = -Math.PI / 2;
  const stroke = (r, w, frac, col) => { ctx.addPath(arcPath(cx, cy, r, top, frac)); ctx.setStrokeColor(col); ctx.setLineWidth(w); ctx.strokePath();
    if (frac > 0.02 && frac < 0.999) { const a = top + 2 * Math.PI * frac; [[top], [a]].forEach(([b]) => { ctx.setFillColor(col); ctx.fillEllipse(new Rect(cx + r * Math.cos(b) - w / 2, cy + r * Math.sin(b) - w / 2, w, w)); }); } };
  const w1 = size * .095, r1 = size / 2 - w1 / 2 - 1;
  stroke(r1, w1, 1, o.track || C.track);
  if (S.recovery != null) stroke(r1, w1, Math.max(.015, S.recovery / 100), o.mono ? hex("#ffffff") : zoneColor(S.zone));
  if (!o.noStrain) {
    const w2 = size * .04, r2 = r1 - w1 / 2 - w2 / 2 - size * .035;
    stroke(r2, w2, 1, o.track || C.track); if (S.strain != null) stroke(r2, w2, Math.max(.015, S.strain / 21), C.strain);
  }
  ctx.setTextAlignedCenter();
  const big = size * (o.noStrain ? .36 : .27), unit = big * .42;
  ctx.setFont(Font.boldRoundedSystemFont(big)); ctx.setTextColor(o.mono ? hex("#ffffff") : C.text);
  const num = S.recovery != null ? String(S.recovery) : "–";
  ctx.drawTextInRect(num, new Rect(0, cy - big * .66 - (o.noStrain ? 0 : size * .03), size, big * 1.25));
  if (!o.noStrain) {
    ctx.setFont(Font.semiboldRoundedSystemFont(size * .085)); ctx.setTextColor(zoneColor(S.zone));
    ctx.drawTextInRect(S.recovery != null ? `${S.zoneWord ? S.zoneWord.toUpperCase() : ""}` : "RECOVERY", new Rect(0, cy + big * .5, size, size * .13));
  }
  return ctx.getImage();
}
// horizontal progress bar with an optional target band
function barImage(frac, col, w, h, band) {
  const ctx = new DrawContext(); ctx.size = new Size(w, h); ctx.opaque = false; ctx.respectScreenScale = true;
  const rr = (x, wd, c) => { const p = new Path(); p.addRoundedRect(new Rect(x, 0, Math.max(h, wd), h), h / 2, h / 2); ctx.addPath(p); ctx.setFillColor(c); ctx.fillPath(); };
  rr(0, w, C.track);
  if (band) rr(w * band[0], w * (band[1] - band[0]), hex("#ffffff", .14));
  if (frac > 0) rr(0, w * Math.min(1, frac), col);
  return ctx.getImage();
}
const sym = (name, size, col) => { const s = SFSymbol.named(name); if (!s) return null; s.applyFont(Font.semiboldSystemFont(size)); const i = s.image; return { i, col }; };
function addSym(stack, name, size, col) { const s = sym(name, size, col); if (!s) return; const im = stack.addImage(s.i); im.imageSize = new Size(size + 2, size + 2); im.tintColor = col; return im; }
function T(stack, s, font, color, lines = 1, scale = .65) { const t = stack.addText(String(s)); t.font = font; t.textColor = color; t.lineLimit = lines; t.minimumScaleFactor = scale; return t; }
const F = { num: n => Font.boldRoundedSystemFont(n), semi: n => Font.semiboldSystemFont(n), med: n => Font.mediumSystemFont(n), reg: n => Font.systemFont(n), rsemi: n => Font.semiboldRoundedSystemFont(n) };
const fmtN = n => n == null ? "–" : Math.round(n).toLocaleString("en-GB");
const shortDur = t => t ? t.replace("h ", "h").replace(/^0h/, "") : "–";

function background(w, S) { const g = new LinearGradient(); g.colors = [hex(zoneTop(S.zone)), hex("#0c0d0f")]; g.locations = [0, .85]; w.backgroundGradient = g; }
function footer(w, S, extra) {
  const f = w.addStack(); f.centerAlignContent();
  if (S.lastSync) { addSym(f, "arrow.triangle.2.circlepath", 8, C.muted); f.addSpacer(3); const d = f.addDate(new Date(S.lastSync)); d.applyRelativeStyle(); d.font = F.reg(10); d.textColor = C.muted; }
  if (S.offline) T(f, " · offline, last known", F.reg(10), C.yellow);
  else if (S.stale) T(f, " · no data today yet", F.reg(10), C.yellow);
  if (extra) { f.addSpacer(); extra(f); }
}
// one metric tile (large widget)
function tile(row, icon, col, label, value, unit, sub, frac, band) {
  const t = row.addStack(); t.layoutVertically(); t.backgroundColor = C.tile; t.cornerRadius = 14; t.setPadding(8, 10, 8, 10); t.size = new Size(96, 84);
  const h = t.addStack(); h.centerAlignContent(); addSym(h, icon, 10, col); h.addSpacer(4); T(h, label, F.semi(11), C.muted);
  t.addSpacer(4);
  const v = t.addStack(); v.bottomAlignContent(); T(v, value, F.num(20), C.text); if (unit) { v.addSpacer(2); T(v, unit, F.med(10), C.muted); }
  t.addSpacer();
  t.addImage(barImage(frac || 0, col, 76, 5, band)).imageSize = new Size(76, 5);
  t.addSpacer(4); T(t, sub, F.reg(10), C.sec);
}

// ───────── widgets
function small(S) {
  const w = new ListWidget(); background(w, S); w.setPadding(12, 12, 10, 12); w.url = BASE + "/#today";
  const top = w.addStack(); top.addSpacer(); top.addImage(ringImage(S, 92)).imageSize = new Size(92, 92); top.addSpacer();
  w.addSpacer(6);
  const r = w.addStack(); r.centerAlignContent();
  addSym(r, "flame.fill", 10, C.strain); r.addSpacer(3); T(r, S.strain != null ? S.strain.toFixed(1) : "–", F.rsemi(13), C.text); T(r, `/${S.target[1]}`, F.reg(10), C.muted);
  r.addSpacer();
  addSym(r, "moon.fill", 10, C.sleep); r.addSpacer(3); T(r, S.sleep ? shortDur(S.sleep.text) : "–", F.rsemi(13), C.text);
  return w;
}
function medium(S) {
  const w = new ListWidget(); background(w, S); w.setPadding(14, 14, 12, 16); w.url = BASE + "/#today";
  const row = w.addStack(); row.centerAlignContent();
  row.addImage(ringImage(S, 116)).imageSize = new Size(116, 116); row.addSpacer(14);
  const col = row.addStack(); col.layoutVertically();
  T(col, S.call, F.semi(16), zoneColor(S.zone)); T(col, `Aim for strain ${S.target[0]}–${S.target[1]}`, F.reg(12), C.sec);
  col.addSpacer(8);
  const line = (icon, c, label, val, frac, band) => {
    const s = col.addStack(); s.centerAlignContent(); addSym(s, icon, 10, c); s.addSpacer(5); T(s, label, F.med(12), C.sec); s.addSpacer(); T(s, val, F.rsemi(13), C.text);
    col.addSpacer(3); col.addImage(barImage(frac, c, 168, 4, band)).imageSize = new Size(168, 4); col.addSpacer(5);
  };
  line("flame.fill", C.strain, "Strain", S.strain != null ? S.strain.toFixed(1) : "–", (S.strain || 0) / 21, [S.target[0] / 21, S.target[1] / 21]);
  line("moon.fill", C.sleep, "Sleep", S.sleep ? `${S.sleep.text}` : "–", S.sleep ? S.sleep.asleep / S.sleep.need : 0);
  line("figure.walk", C.steps, "Steps", fmtN(S.steps), (S.steps || 0) / (S.stepsTarget || 8000));
  return w;
}
function large(S) {
  const w = new ListWidget(); background(w, S); w.setPadding(16, 16, 12, 16); w.url = BASE + "/#today";
  // header
  const h = w.addStack(); h.centerAlignContent();
  addSym(h, "heart.text.square.fill", 12, zoneColor(S.zone)); h.addSpacer(5); T(h, "WATCH COACH", F.semi(11), C.muted);
  h.addSpacer(); T(h, new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }), F.med(11), C.muted);
  w.addSpacer(8);
  // hero: ring + the day's call
  const hero = w.addStack(); hero.centerAlignContent();
  hero.addImage(ringImage(S, 104)).imageSize = new Size(104, 104); hero.addSpacer(14);
  const c = hero.addStack(); c.layoutVertically();
  T(c, S.call, F.num(20), zoneColor(S.zone), 1, .6);
  T(c, `Aim for strain ${S.target[0]}–${S.target[1]}`, F.med(13), C.text);
  c.addSpacer(8);
  const info = (icon, col, txt) => { const s = c.addStack(); s.centerAlignContent(); addSym(s, icon, 10, col); s.addSpacer(5); T(s, txt, F.reg(12), C.sec); c.addSpacer(3); };
  if (S.rhr != null) info("heart.fill", C.rhr, `Resting HR ${S.rhr} (normal ${S.rhrNormal})`);
  if (S.sleep && S.sleep.perf != null) info("moon.zzz.fill", C.sleep, `Sleep score ${S.sleep.perf}%`);
  if (S.bedtime) info("bed.double.fill", C.sleep, `Bed by ${S.bedtime} tonight`);
  w.addSpacer(10);
  // three tiles
  const row = w.addStack();
  tile(row, "flame.fill", C.strain, "Strain", S.strain != null ? S.strain.toFixed(1) : "–", "/21", `target ${S.target[0]}–${S.target[1]}`, (S.strain || 0) / 21, [S.target[0] / 21, S.target[1] / 21]);
  row.addSpacer(8);
  tile(row, "moon.fill", C.sleep, "Sleep", S.sleep ? shortDur(S.sleep.text) : "–", "", S.sleep ? `of ${shortDur(fmtMin(S.sleep.need))} needed` : "no sleep yet", S.sleep ? S.sleep.asleep / S.sleep.need : 0);
  row.addSpacer(8);
  tile(row, "figure.walk", C.steps, "Steps", S.steps != null ? (S.steps >= 10000 ? (S.steps / 1000).toFixed(1) + "k" : fmtN(S.steps)) : "–", "", `of ${fmtN(S.stepsTarget)}`, (S.steps || 0) / (S.stepsTarget || 8000));
  w.addSpacer(10);
  // to-dos
  const todos = (S.todos || []).filter(t => t.id !== "bed").slice(0, 3), done = (S.todos || []).filter(t => t.done).length;
  const th = w.addStack(); th.centerAlignContent(); T(th, "TODAY'S TO-DOS", F.semi(11), C.muted); th.addSpacer(); T(th, `${done} of ${(S.todos || []).length} done`, F.med(11), C.muted);
  w.addSpacer(6);
  for (const t of todos) {
    const r = w.addStack(); r.centerAlignContent();
    addSym(r, t.done ? "checkmark.circle.fill" : "circle", 13, t.done ? C.green : C.muted); r.addSpacer(8);
    T(r, t.h, F.med(13), t.done ? C.muted : C.text); r.addSpacer(6);
    T(r, t.detail, F.reg(11), C.muted, 1, .5);
    w.addSpacer(4);
  }
  w.addSpacer();
  footer(w, S);
  return w;
}
const fmtMin = m => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, "0")}m`;
function lock(S, family) {
  const w = new ListWidget(); w.url = BASE + "/#today";
  if (family === "accessoryCircular") { w.addImage(ringImage(S, 64, { noStrain: true, mono: true, track: hex("#ffffff", .25) })); return w; }
  if (family === "accessoryInline") { T(w, `${S.recovery ?? "–"}% recovery · strain ${S.strain ?? "–"}/${S.target[1]}`, F.reg(12), Color.white()); return w; }
  const a = w.addStack(); a.centerAlignContent(); addSym(a, "heart.fill", 11, Color.white()); a.addSpacer(4); T(a, `${S.recovery ?? "–"}% · ${S.call}`, F.semi(13), Color.white());
  T(w, `Strain ${S.strain ?? "–"} of ${S.target[0]}–${S.target[1]}`, F.reg(12), Color.white());
  T(w, S.bedtime ? `Slept ${S.sleep ? S.sleep.text : "–"} · bed ${S.bedtime}` : `Slept ${S.sleep ? S.sleep.text : "–"}`, F.reg(12), Color.white());
  return w;
}
function message(msg) {
  const w = new ListWidget(); w.backgroundColor = hex("#0c0d0f"); w.url = BASE; w.setPadding(14, 14, 14, 14);
  const h = w.addStack(); h.centerAlignContent(); addSym(h, "heart.text.square.fill", 12, C.green); h.addSpacer(5); T(h, "Watch Coach", F.semi(13), C.text);
  w.addSpacer(6); T(w, msg, F.reg(12), C.muted, 5); return w;
}

// ───────── main
const family = config.widgetFamily || "large";
let cancelled = false;
if (config.runsInApp) {
  if (!Keychain.contains(KEY_NAME)) await setupKey();
  else { const a = new Alert(); a.title = "Watch Coach"; a.addAction("Show preview"); a.addAction("Change sync key"); a.addCancelAction("Cancel"); const i = await a.present(); if (i === 1) await setupKey(); if (i === -1) cancelled = true; }
}
let widget;
if (cancelled) widget = null;
else if (!Keychain.contains(KEY_NAME)) widget = message("Open Scriptable and tap this script once to add your sync key.");
else {
  let S = null, err = null;
  try { S = await load(); } catch (e) { err = e.message; S = cached(); if (S) S.offline = true; }
  if (!S) widget = message(err || "Couldn't load your data.");
  else if (S.empty) widget = message("No data yet. Open Huawei Health so your watch syncs.");
  else widget = family.startsWith("accessory") ? lock(S, family) : family === "small" ? small(S) : family === "medium" ? medium(S) : large(S);
}
if (widget) {
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget);
  else await widget.presentLarge();
}
Script.complete();
