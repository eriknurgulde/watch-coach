// Shared parsing/normalization. parseT, typeCode, sleepKind, num are copied VERBATIM
// from web/index.html so server-side normalization matches the client. If you change
// them there, change them here too.

// wall minutes since epoch (local wall time treated as UTC) - same as the client
const wall = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) / 60000;

export function parseT(str) {
  if (!str) return null; const t = str.trim(); let m;
  if ((m = t.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/))) return wall(2000 + +m[1], +m[2], +m[3], +m[4], +m[5]);
  if ((m = t.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/))) return wall(+m[1], +m[2], +m[3], +m[4], +m[5]);
  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/))) return wall(+m[1], +m[2], +m[3], +m[4], +m[5]);
  const ms = Date.parse(t.replace(" at ", " "));
  if (!isNaN(ms)) { const d = new Date(ms); return wall(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()); }
  return null;
}
export function typeCode(name) {
  const t = (name || "").trim(); if (/^[HRVBOSPW]$/.test(t)) return t;
  const l = t.toLowerCase();
  if (/variab|hrv|вариаб/.test(l)) return "V";
  if (/resting|в покое/.test(l)) return "R";
  if (/respir|дыхан/.test(l)) return "B";
  if (/oxygen|spo2|кислород/.test(l)) return "O";
  if (/sleep|сон|сна/.test(l)) return "S";
  if (/step|шаг/.test(l)) return "P";
  if (/workout|трениров/.test(l)) return "W";
  if (/heart|пульс|сердц/.test(l)) return "H";
  return null;
}
const SLEEP_ENUM = ["inbed", "asleep", "awake", "core", "deep", "rem"];
export function sleepKind(v) {
  const l = (v || "").trim().toLowerCase();
  if (/^\d$/.test(l)) return SLEEP_ENUM[+l] || "asleep";
  if (/in ?bed|в постели/.test(l)) return "inbed";
  if (/awake|бодр/.test(l)) return "awake";
  if (/rem|быстр/.test(l)) return "rem";
  if (/deep|глуб/.test(l)) return "deep";
  if (/core|light|основ|лёгк|легк/.test(l)) return "core";
  return "asleep";
}
export function num(raw, code) {
  let s = String(raw).replace(/[\s  ]/g, "").replace(/[^\d.,\-]/g, "");
  if (code === "P" && /^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, ""); else s = s.replace(",", ".");
  return parseFloat(s);
}

const clean = s => (s || "").replace(/[\r\n|]/g, " ").trim().slice(0, 80);
/** Workout type from iOS Shortcuts: "HKWorkoutActivityTypeBadminton" -> "Badminton", "TraditionalStrengthTraining" -> "Traditional Strength Training"; empty -> "Workout". */
export function cleanWorkoutType(raw) {
  let t = clean(raw).replace(/^HKWorkoutActivityType/i, "").replace(/[_]+/g, " ");
  if (!/\s/.test(t)) t = t.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2"); // split CamelCase only for single tokens
  t = t.replace(/\s+/g, " ").trim();
  return t || "Workout";
}
const fmtNum = v => String(Math.round(v * 1000) / 1000);

/** Parse one raw line -> {code, s, e, v, src} or null (bad). Mirrors client ingest() validation. */
export function normalizeLine(line) {
  const p = line.split("|");
  const code = typeCode(p[0]); const s = parseT(p[1]);
  if (!code || s == null) return null;
  const e = parseT(p[2]) ?? s; const raw = (p[3] || "").trim(); const src = clean(p[4]);
  let v;
  if (code === "H") { const x = num(raw); if (!(x > 25 && x < 250)) return null; v = String(Math.round(x)); }
  else if (code === "S") v = sleepKind(raw);
  else if (code === "W") v = cleanWorkoutType(raw); // extra fields (p[5+]: duration/energy/distance) are ignored
  else { let x = num(raw, code); if (!isFinite(x)) return null; if (code === "O" && x <= 1) x *= 100; v = fmtNum(x); }
  return { code, s, e, v, src };
}

/** wall minutes -> yyMMddHHmm */
export function fmtT(min) {
  const d = new Date(min * 60000), z = n => String(n).padStart(2, "0");
  return z(d.getUTCFullYear() % 100) + z(d.getUTCMonth() + 1) + z(d.getUTCDate()) + z(d.getUTCHours()) + z(d.getUTCMinutes());
}
export const fmtDay = min => new Date(min * 60000).toISOString().slice(0, 10);
export const toLine = r => `${r.code}|${fmtT(r.s)}|${fmtT(r.e)}|${r.v}|${r.src || ""}`;

/** Parse a whole text body. Returns {rows, lines, bad} */
export function parseBody(text) {
  const rows = []; let lines = 0, bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue; lines++;
    const r = normalizeLine(line);
    if (r) rows.push(r); else bad++;
  }
  return { rows, lines, bad };
}
