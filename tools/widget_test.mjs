// Runs widget/WatchCoach.js against a fake Scriptable API (every widget size) to catch code errors
// before it goes to the phone. Uses the live /api/summary read-only. Run: node tools/widget_test.mjs
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../widget/WatchCoach.js", import.meta.url), "utf8");
const key = readFileSync(new URL("../data/sync-key.txt", import.meta.url), "utf8").trim();
const live = await (await fetch("https://YOUR-PROJECT.pages.dev/api/summary", { headers: { Authorization: "Bearer " + key, "User-Agent": "wc-test" } })).json();

function makeEnv(family, summary) {
  const log = [];
  class Color { constructor(h, a) { this.h = h; this.a = a; } static white() { return new Color("#fff"); } }
  class Size { constructor(w, h) { if (!(w >= 0 && h >= 0)) throw new Error("bad Size " + w + "," + h); this.w = w; this.h = h; } }
  class Point { constructor(x, y) { if (!isFinite(x) || !isFinite(y)) throw new Error("bad Point"); } }
  class Rect { constructor(x, y, w, h) { if (![x, y, w, h].every(isFinite)) throw new Error("bad Rect"); } }
  class Path { move() { } addLine() { } addRoundedRect() { } addRect() { } addEllipse() { } }
  class DrawContext { constructor() { this.size = null; } getImage() { if (!this.size) throw new Error("DrawContext without size"); return { img: true }; } }
  for (const m of ["setStrokeColor", "setLineWidth", "strokePath", "addPath", "setFillColor", "fillEllipse", "fillPath", "fillRect", "setTextAlignedCenter", "setFont", "setTextColor", "drawTextInRect"]) DrawContext.prototype[m] = function () { };
  const Font = new Proxy({}, { get: (_, k) => (n) => { if (!(n > 0)) throw new Error("bad font size " + k); return { k, n }; } });
  class Stack {
    constructor(d) { this.d = d; this.kids = []; }
    addStack() { const s = new Stack(this.d + 1); this.kids.push(s); return s; }
    addText(t) { if (t == null || /undefined|NaN|null/.test(String(t))) log.push("suspicious text: " + t); this.kids.push({ text: String(t) }); return {}; }
    addImage(i) { if (!i) throw new Error("addImage(null)"); this.kids.push({ img: 1 }); return {}; }
    addDate(d) { if (!(d instanceof Date) || isNaN(d)) throw new Error("bad date"); this.kids.push({ date: 1 }); return { applyRelativeStyle() { } }; }
    addSpacer() { } layoutVertically() { } layoutHorizontally() { } centerAlignContent() { } bottomAlignContent() { } topAlignContent() { } setPadding() { }
    texts() { return this.kids.flatMap(k => k instanceof Stack ? k.texts() : k.text ? [k.text] : []); }
  }
  class ListWidget extends Stack { constructor() { super(0); } async presentLarge() { } async presentMedium() { } async presentSmall() { } }
  class LinearGradient { }
  const SFSymbol = { named: n => ({ applyFont() { }, image: { sym: n } }) };
  const store = { "watchcoach.synckey": "k" };
  const Keychain = { contains: k => k in store, get: k => store[k], set: (k, v) => { store[k] = v; } };
  class Request { constructor(u) { this.u = u; } async loadJSON() { this.response = { statusCode: 200 }; return summary; } }
  let out = null;
  const Script = { setWidget: w => { out = w; }, complete() { } };
  const config = { widgetFamily: family, runsInApp: false, runsInWidget: !family.startsWith("accessory"), runsInAccessoryWidget: family.startsWith("accessory") };
  return { env: { Color, Size, Point, Rect, Path, DrawContext, Font, ListWidget, LinearGradient, SFSymbol, Keychain, Request, Script, config, Alert: class { }, args: {} }, log, get out() { return out; } };
}
const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;
let fails = 0;
const variants = { live, noSleep: { ...live, sleep: null, steps: null, rhr: null, bedtime: null }, noScore: { ...live, recovery: null, zone: null, zoneWord: null, strain: null }, empty: { ok: true, empty: true } };
for (const [name, S] of Object.entries(variants)) for (const fam of ["small", "medium", "large", "accessoryCircular", "accessoryRectangular", "accessoryInline"]) {
  const e = makeEnv(fam, S);
  try {
    await new AsyncFunction(...Object.keys(e.env), src)(...Object.values(e.env));
    if (!e.out) throw new Error("no widget set");
    const t = e.out.texts(); console.log(`ok   ${name.padEnd(8)} ${fam.padEnd(21)} ${t.slice(0, 6).join(" | ").slice(0, 110)}`);
    for (const l of e.log) { console.log("     WARN " + l); if (name === "live") fails++; }
  } catch (err) { fails++; console.log(`FAIL ${name} ${fam}: ${err.message}`); }
}
console.log(fails ? `\n${fails} problems` : "\nall sizes render"); process.exit(fails ? 1 : 0);
