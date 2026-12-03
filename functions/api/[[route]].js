// Watch Coach API (Cloudflare Pages Functions). Bindings: DB (D1), AI (Workers AI), secret SYNC_KEY.
import { parseBody, toLine, fmtDay } from "../_lib/watch.js";
import { buildSummary, publicSummary, getKV, setKV, localWall } from "../_lib/summary.js";
import { vapidPublic } from "../_lib/push.js";
import { afterIngest, sendAll, DEFAULT_PREFS, KINDS } from "../_lib/notify.js";

// ---- Workers AI model choice -------------------------------------------------
// Chosen from the live catalog (wrangler ai models list, 2026-12-01) + pricing page:
// @cf/openai/gpt-oss-120b is the strongest general reasoning/instruct model that is NOT
// paid-plan-only, and it is cheap in neurons: 31,818/M in + 68,182/M out. One request of
// ~3k in + ~700 out (plus ~1k reasoning tokens) is ~0.2k neurons, so 20/day ~ 4k of the
// 10,000 neurons/day free allocation. Fallback: llama-3.3-70b-instruct-fp8-fast (non-reasoning,
// 26,668/204,805 neurons per M; ~220 neurons/request, 20/day ~ 4.5k), used if the primary errors.
const MODEL = "@cf/openai/gpt-oss-120b";
const FALLBACK_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const REASONING_PAD = 1200; // reasoning tokens count toward max_tokens on gpt-oss

// Vision (meal photo -> protein/kcal). Chosen from the live catalog (2026-12-01; `wrangler ai models list`):
// @cf/google/gemma-4-26b-a4b-it has vision, takes OpenAI-style image_url data URIs, and is the cheapest
// vision model there ($0.10/M in, $0.30/M out vs $0.27/$0.85 llama-4-scout, $0.35/$0.555 mistral-small)
// with only ~4B active params (fast). A meal photo + ~150 output tokens is a few hundred neurons, well inside
// the free 10k/day. It reasons by default, so we ask for low effort and pad max_tokens. Fallback: llama-4-scout
// (natively multimodal; no one-time license prompt, unlike llama-3.2-11b-vision).
const VISION_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const VISION_FALLBACK = "@cf/meta/llama-4-scout-17b-16e-instruct";
const MAX_IMAGE_CHARS = 1_500_000; // base64 data-URI length (~1.1 MB of JPEG)

const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

async function digest(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function authorized(request, env) {
  const key = env.SYNC_KEY; if (!key) return false; // fail closed
  const m = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "");
  if (!m) return false;
  const [a, b] = await Promise.all([digest(m[1].trim()), digest(key)]);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function onRequest({ request, env, params, waitUntil }) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { allow: "GET,POST,OPTIONS" } });
  if (!(await authorized(request, env))) return json({ ok: false, error: "unauthorized" }, 401, { "www-authenticate": "Bearer" });
  const route = [].concat(params.route || []).join("/");
  const url = new URL(request.url);
  try {
    if (route === "ingest" && request.method === "POST") { const r = await ingest(request, env, url); if (waitUntil) waitUntil(afterIngest(env).catch(() => { })); return r; }
    if (route === "summary" && request.method === "GET") return json(publicSummary(await buildSummary(env)));
    if (route === "settings" && request.method === "POST") return await saveSettings(request, env);
    if (route === "push/key" && request.method === "GET") return json({ ok: true, key: vapidPublic(env) });
    if (route === "push/subscribe" && request.method === "POST") return await pushSubscribe(request, env);
    if (route === "push/unsubscribe" && request.method === "POST") return await pushUnsubscribe(request, env);
    if (route === "push/test" && request.method === "POST") return await pushTest(env);
    if (route === "data" && request.method === "GET") return await data(env, url);
    if (route === "status" && request.method === "GET") return await status(env);
    if (route === "since" && request.method === "GET") return await since(env);
    if (route === "ai" && request.method === "POST") return await ai(request, env);
    if (route === "wipe" && request.method === "POST") return await wipe(request, env);
    if (route === "vision" && request.method === "POST") return await vision(request, env);
    if (route === "purge-test" && request.method === "POST") return await purgeTest(env);
    if (DOC_KINDS.includes(route)) {
      if (request.method === "GET") return await docsGet(env, route, url);
      if (request.method === "POST") return await docsPost(request, env, route);
    }
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) }, 500);
  }
  return json({ ok: false, error: "not found" }, 404);
}

// ---- ingest ------------------------------------------------------------------
async function readText(request) {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("multipart/form-data")) {
    const fd = await request.formData(); const parts = [];
    for (const [, v] of fd.entries()) parts.push(typeof v === "string" ? v : await v.text());
    return parts.join("\n");
  }
  const raw = await request.text();
  if (ct.includes("x-www-form-urlencoded") && /^[A-Za-z_][\w.-]*=/.test(raw)) { // real form post (field=...); else raw lines mislabeled by a client
    return [...new URLSearchParams(raw).values()].join("\n");
  }
  if (ct.includes("json") || /^\s*[{\[]/.test(raw)) {
    try {
      const j = JSON.parse(raw);
      if (typeof j === "string") return j;
      if (Array.isArray(j)) return j.join("\n");
      for (const k of ["text", "data", "lines", "body"]) {
        if (typeof j[k] === "string") return j[k];
        if (Array.isArray(j[k])) return j[k].join("\n");
      }
      return "";
    } catch { /* not JSON: treat as plain text */ }
  }
  return raw;
}

const UPSERT_ROWS = 20; // 5 bound params per row -> 100 params per statement (D1 limit); updated_at is inlined
const BATCH_STMTS = 100; // statements per DB.batch call
async function ingest(request, env, url) {
  const at = Date.now();
  const { rows, lines, bad } = parseBody(await readText(request));
  const head = "INSERT INTO samples(code,s,e,v,src,updated_at) VALUES ";
  // Only touch updated_at when the value actually changes, so re-ingesting identical data is a no-op.
  const tail = " ON CONFLICT(code,s,e,src) DO UPDATE SET v=excluded.v, updated_at=excluded.updated_at WHERE samples.v IS NOT excluded.v";
  const stmts = [];
  for (let i = 0; i < rows.length; i += UPSERT_ROWS) {
    const chunk = rows.slice(i, i + UPSERT_ROWS);
    const ph = chunk.map(() => `(?,?,?,?,?,${at})`).join(",");
    stmts.push(env.DB.prepare(head + ph + tail).bind(...chunk.flatMap(r => [r.code, r.s, r.e, r.v, r.src])));
  }
  let upserted = 0;
  for (let i = 0; i < stmts.length; i += BATCH_STMTS) {
    const res = await env.DB.batch(stmts.slice(i, i + BATCH_STMTS));
    for (const r of res) upserted += (r.meta && r.meta.changes) || 0;
  }
  const client = (request.headers.get("x-client") || request.headers.get("user-agent") || "").slice(0, 80);
  await env.DB.prepare("INSERT INTO ingests(at,lines,upserted,bad,client) VALUES (?,?,?,?,?)").bind(at, lines, upserted, bad, client).run();
  if (upserted > 0) await refreshStats(env); // one table scan per sync that changed something, not per app open
  if (url.searchParams.get("format") === "text")
    return new Response(`Synced ${upserted} new readings (${lines} received${bad ? `, ${bad} skipped` : ""})`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  return json({ ok: true, lines, upserted, bad, at });
}

// ---- settings / push --------------------------------------------------------------
// The app's profile settings + time zone, so the server can compute the same scores (widget, notifications).
async function saveSettings(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const num = (v, lo, hi) => { v = +v; return v >= lo && v <= hi ? v : null; };
  let tz = typeof b.tz === "string" ? b.tz.slice(0, 64) : "UTC"; try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { tz = "UTC"; }
  const st = { age: num(b.age, 10, 99), sex: b.sex === "f" ? "f" : "m", weight: num(b.weight, 30, 250), height: num(b.height, 120, 230), sleepGoal: num(b.sleepGoal, 5, 11) || 7.75, maxHR: num(b.maxHR, 150, 230), tz };
  await setKV(env, "settings", st);
  return json({ ok: true, settings: st });
}
function cleanPrefs(p) { const o = { ...DEFAULT_PREFS }; for (const k of KINDS) if (p && typeof p[k] === "boolean") o[k] = p[k]; return o; }
async function pushSubscribe(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const sub = b.subscription;
  if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return json({ ok: false, error: "bad subscription" }, 400);
  const clean = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
  await env.DB.prepare("INSERT INTO push_subs(endpoint,sub,prefs,created_at,fails) VALUES (?,?,?,?,0) ON CONFLICT(endpoint) DO UPDATE SET sub=excluded.sub, prefs=excluded.prefs, fails=0")
    .bind(clean.endpoint, JSON.stringify(clean), JSON.stringify(cleanPrefs(b.prefs)), Date.now()).run();
  return json({ ok: true, prefs: cleanPrefs(b.prefs) });
}
async function pushUnsubscribe(request, env) {
  let b; try { b = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  if (typeof b.endpoint === "string") await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(b.endpoint).run();
  return json({ ok: true });
}
async function pushTest(env) {
  if (!env.VAPID_PRIVATE_JWK) return json({ ok: false, error: "push keys not set up on the server" }, 500);
  const sent = await sendAll(env, null, { title: "Watch Coach", body: "Notifications work. You'll get your recovery after the morning sync.", tag: "test", url: "/#today" });
  return json({ ok: sent > 0, sent });
}

// ---- data (pull) ---------------------------------------------------------------
// Ordered by (updated_at, rowid). Client loop: GET ?since=S ; while X-More: GET ?since=S&after=<X-After> ;
// finally store X-Cursor as next since. (Re-pulling an overlap is harmless: lines are idempotent upserts.)
async function data(env, url) {
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
  const limit = Math.min(50000, Math.max(1, parseInt(url.searchParams.get("limit")) || 50000));
  const m = /^(\d+):(\d+)$/.exec(url.searchParams.get("after") || "");
  const au = m ? +m[1] : since, ar = m ? +m[2] : -1;
  const { results } = await env.DB.prepare(
    `SELECT rowid AS id, code, s, e, v, src, updated_at AS u FROM samples
     WHERE updated_at > ?1 AND (updated_at > ?2 OR (updated_at = ?2 AND rowid > ?3))
     ORDER BY updated_at, rowid LIMIT ?4`).bind(since, au, ar, limit + 1).all();
  const more = results.length > limit; const page = more ? results.slice(0, limit) : results;
  const last = page[page.length - 1];
  const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store",
    "x-cursor": String(last ? last.u : since), "access-control-expose-headers": "X-Cursor, X-More, X-After" };
  if (more) { headers["x-more"] = "1"; headers["x-after"] = `${last.u}:${last.id}`; }
  return new Response("#watchcoach v1\n" + page.map(toLine).join("\n") + (page.length ? "\n" : ""), { headers });
}

// ---- status ----------------------------------------------------------------------
// ---- since: where the Shortcut should start fetching Heart Rate and Steps ----------------
// Returns ISO 8601 with the local offset, e.g. "2026-12-03T07:51:00+05:00" = the older of the newest
// stored heart-rate and step readings, minus a 6 h margin (late or revised writes), never earlier than
// 2 days ago. The explicit offset keeps iOS "Get Dates from Input" from guessing a timezone.
// The Shortcut uses it as "Start Date is after <since>", so a sync sends ~tens of rows instead of ~800
// (the per-sample Repeat loop otherwise hits iOS's automation time limit). Each query reads 1 row (PK index).
async function since(env) {
  const top = async code => { const r = await env.DB.prepare("SELECT s FROM samples WHERE code = ? ORDER BY s DESC LIMIT 1").bind(code).first(); return r ? r.s : null; };
  const [h, p] = await Promise.all([top("H"), top("P")]);
  const settings = (await getKV(env, "settings")) || {};
  const now = localWall(settings.tz || "Asia/Almaty");
  const known = [h, p].filter(v => v != null);
  let from = known.length ? Math.min(...known) - 360 : now - 2 * 1440;
  from = Math.max(from, now - 2 * 1440);
  const t = new Date(from * 60000).toISOString(); // wall minutes are stored as UTC fields
  const off = Math.round((now - Date.now() / 60000) / 15) * 15, a = Math.abs(off);
  const tz = `${off < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
  return new Response(`${t.slice(0, 16)}:00${tz}`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

// Counting samples reads every row (D1 bills each one), so the counts are cached in kv
// and only recomputed when an ingest or purge changes the table.
async function refreshStats(env) {
  const { results } = await env.DB.prepare("SELECT code, COUNT(*) n, MIN(s) a, MAX(s) b FROM samples GROUP BY code").all();
  const t = { n: 0, a: null, b: null, byCode: {} };
  for (const r of results) { t.byCode[r.code] = r.n; t.n += r.n; if (t.a == null || r.a < t.a) t.a = r.a; if (t.b == null || r.b > t.b) t.b = r.b; }
  await setKV(env, "stats", t);
  return t;
}
async function status(env) {
  const l = (await env.DB.prepare("SELECT at, lines, upserted FROM ingests ORDER BY at DESC LIMIT 1").first()) || {};
  const t = (await getKV(env, "stats")) || (await refreshStats(env));
  const byCode = t.byCode || {};
  return json({ lastIngestAt: l.at ?? null, lastLines: l.lines ?? null, lastUpserted: l.upserted ?? null,
    total: t.n || 0, byCode, firstDay: t.a == null ? null : fmtDay(t.a), lastDay: t.b == null ? null : fmtDay(t.b) });
}

// ---- AI --------------------------------------------------------------------------
function extractText(res) {
  if (!res) return "";
  if (typeof res === "string") return res;
  if (typeof res.response === "string") return res.response;
  const c = res.choices && res.choices[0]; if (c) { const t = c.message ? c.message.content : c.text; if (typeof t === "string") return t; }
  if (Array.isArray(res.output)) // Responses-API style
    return res.output.filter(o => o.type === "message").flatMap(o => o.content || []).map(p => p.text || "").join("");
  return "";
}
const stripThink = s => s.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();

async function ai(request, env) {
  let body; try { body = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const messages = msgs.filter(m => m && ["system", "user", "assistant"].includes(m.role) && typeof m.content === "string").slice(-30);
  if (!messages.length) return json({ ok: false, error: "messages required" }, 400);
  if (messages.reduce((n, m) => n + m.content.length, 0) > 80000) return json({ ok: false, error: "too long" }, 413);
  const kind = body.kind === "report" ? "report" : "ask";
  const want = Math.min(2000, Math.max(50, parseInt(body.max_tokens) || (kind === "report" ? 1200 : 700)));
  const attempts = [
    [MODEL, { messages, max_tokens: want + REASONING_PAD, reasoning: { effort: "low" } }],
    [MODEL, { messages, max_tokens: want + REASONING_PAD }],
    [FALLBACK_MODEL, { messages, max_tokens: want }],
  ];
  let lastErr;
  for (const [model, input] of attempts) {
    try {
      const text = stripThink(extractText(await env.AI.run(model, input)));
      if (text) return json({ text, model });
      lastErr = new Error("empty response from " + model);
    } catch (err) { lastErr = err; }
  }
  return json({ ok: false, error: "ai failed: " + String((lastErr && lastErr.message) || lastErr) }, 502);
}

// ---- cloud docs: journal / sessions / plans -----------------------------------------
// One generic implementation; table name comes ONLY from the DOC_KINDS whitelist (never user input).
// Rows: id, data(JSON text), cts(client ms, LWW key), deleted(tombstone), updated_at(server ms, pull cursor).
// Pagination choice: GET returns items with updated_at > since ordered by (updated_at,id), max 2000, and
// cursor = max u returned. A strict `u > since` filter would lose rows that tie on the cut-off millisecond,
// so when truncating we drop the trailing rows sharing the last u (they are re-fetched next call because
// their u > the new cursor). All rows of one POST share one u, so groups stay whole. (If one single u group
// ever exceeded the limit we keep the page as-is rather than return nothing.)
const DOC_KINDS = ["journal", "sessions", "plans"];
const DOC_LIMIT = 2000, DOC_MAX_POST = 500, DOC_MAX_BYTES = 64 * 1024, DOC_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

async function docsGet(env, kind, url) {
  const since = Math.max(0, Math.floor(Number(url.searchParams.get("since")) || 0));
  const { results } = await env.DB.prepare(
    `SELECT id, data, cts, deleted, updated_at AS u FROM ${kind} WHERE updated_at > ?1 ORDER BY updated_at, id LIMIT ?2`).bind(since, DOC_LIMIT + 1).all();
  let page = results, more = false;
  if (results.length > DOC_LIMIT) {
    more = true; page = results.slice(0, DOC_LIMIT);
    const lastU = page[page.length - 1].u; let n = page.length;
    while (n > 0 && page[n - 1].u === lastU) n--; // keep whole u-groups only
    if (n > 0) page = page.slice(0, n);
  }
  const items = page.map(r => { let d = null; try { d = JSON.parse(r.data); } catch { } return { id: r.id, data: d, cts: r.cts, deleted: !!r.deleted, u: r.u }; });
  const cursor = page.length ? page[page.length - 1].u : since;
  return json(more ? { ok: true, items, cursor, more: true } : { ok: true, items, cursor });
}

async function docsPost(request, env, kind) {
  const raw = await request.text();
  if (raw.length > 8_000_000) return json({ ok: false, error: "too large" }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const items = body && body.items;
  if (!Array.isArray(items)) return json({ ok: false, error: "items[] required" }, 400);
  if (items.length > DOC_MAX_POST) return json({ ok: false, error: `max ${DOC_MAX_POST} items` }, 400);
  const u = Date.now(), clean = [];
  for (const it of items) {
    if (!it || typeof it !== "object") return json({ ok: false, error: "bad item" }, 400);
    if (typeof it.id !== "string" || !DOC_ID.test(it.id)) return json({ ok: false, error: "bad id" }, 400);
    if (!it.data || typeof it.data !== "object" || Array.isArray(it.data)) return json({ ok: false, error: `data must be an object (${it.id})` }, 400);
    const cts = Number(it.cts);
    if (!Number.isFinite(cts) || cts < 0 || cts > 4e12) return json({ ok: false, error: `bad cts (${it.id})` }, 400);
    const data = JSON.stringify(it.data);
    if (new TextEncoder().encode(data).length > DOC_MAX_BYTES) return json({ ok: false, error: `data too large (${it.id})` }, 413);
    const row = { id: it.id, data, cts: Math.floor(cts), del: it.deleted ? 1 : 0 };
    const j = clean.findIndex(c => c.id === it.id); // duplicate id in one batch: keep the newest cts (later wins ties)
    if (j < 0) clean.push(row); else if (row.cts >= clean[j].cts) clean[j] = row;
  }
  // LWW: a row only changes if incoming cts >= stored cts. 5 bound params/statement, well under D1's 100.
  const sql = `INSERT INTO ${kind}(id,data,cts,deleted,updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET data=excluded.data, cts=excluded.cts, deleted=excluded.deleted, updated_at=excluded.updated_at
    WHERE excluded.cts >= ${kind}.cts`;
  const stmts = clean.map(c => env.DB.prepare(sql).bind(c.id, c.data, c.cts, c.del, u));
  let saved = 0;
  for (let i = 0; i < stmts.length; i += BATCH_STMTS)
    for (const r of await env.DB.batch(stmts.slice(i, i + BATCH_STMTS))) saved += (r.meta && r.meta.changes) || 0;
  return json({ ok: true, saved, ignored: clean.length - saved, cursor: u });
}

// ---- vision: meal photo -> protein / kcal ---------------------------------------------
const clampN = (x, lo, hi) => { x = Number(x); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : 0; };
function parseMealJSON(text) {
  const t = stripThink(String(text || "")).replace(/```(?:json)?/gi, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) return null;
  let j; try { j = JSON.parse(t.slice(a, b + 1)); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  const items = (Array.isArray(j.items) ? j.items : []).slice(0, 12).map(i => ({
    name: String((i && i.name) || "item").slice(0, 60), protein_g: Math.round(clampN(i && i.protein_g, 0, 250)), kcal: Math.round(clampN(i && i.kcal, 0, 3000)) }));
  if (j.protein_g == null && j.kcal == null && !items.length) return null;
  const protein = j.protein_g != null ? clampN(j.protein_g, 0, 250) : clampN(items.reduce((n, i) => n + i.protein_g, 0), 0, 250);
  const kcal = j.kcal != null ? clampN(j.kcal, 0, 3000) : clampN(items.reduce((n, i) => n + i.kcal, 0), 0, 3000);
  const c = String(j.confidence).toLowerCase();
  return { protein_g: Math.round(protein), kcal: Math.round(kcal), items, confidence: ["low", "medium", "high"].includes(c) ? c : "low" };
}
async function vision(request, env) {
  let body; try { body = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const image = body && body.image;
  if (typeof image !== "string" || !/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) return json({ ok: false, error: "image must be a base64 data URI (jpeg/png/webp)" }, 400);
  if (image.length > MAX_IMAGE_CHARS) return json({ ok: false, error: "image too large (max ~1.5 MB)" }, 413);
  const note = typeof body.note === "string" ? body.note.slice(0, 300) : "";
  const prompt = "Estimate the nutrition of the meal in this photo (whole plate/serving shown)." + (note ? ` User note: ${note}` : "") +
    ' Reply with ONLY strict JSON, no prose: {"items":[{"name":string,"protein_g":number,"kcal":number}],"protein_g":number,"kcal":number,"confidence":"low"|"medium"|"high"}. ' +
    'protein_g and kcal are totals for the whole meal. If there is no food visible, return zeros with confidence "low".';
  const messages = [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image } }] }];
  const attempts = [
    [VISION_MODEL, { messages, max_tokens: 700 + REASONING_PAD, reasoning_effort: "low" }],
    [VISION_MODEL, { messages, max_tokens: 700 + REASONING_PAD }],
    [VISION_FALLBACK, { messages, max_tokens: 700 }],
  ];
  let lastErr;
  for (const [model, input] of attempts) {
    try {
      const parsed = parseMealJSON(extractText(await env.AI.run(model, input)));
      if (parsed) return json({ ok: true, ...parsed, model });
      lastErr = new Error("unparseable response from " + model);
    } catch (err) { lastErr = err; }
  }
  return json({ ok: false, error: "vision failed: " + String((lastErr && lastErr.message) || lastErr) }, 502);
}

// ---- purge-test: delete ONLY test rows (samples src='TEST', ingests client TEST*, docs id TEST*) ----
async function purgeTest(env) {
  const stmts = [env.DB.prepare("DELETE FROM samples WHERE src = 'TEST'"), env.DB.prepare("DELETE FROM ingests WHERE substr(client,1,4) = 'TEST'"),
    ...DOC_KINDS.map(k => env.DB.prepare(`DELETE FROM ${k} WHERE substr(id,1,4) = 'TEST'`))];
  const res = await env.DB.batch(stmts); const n = i => (res[i].meta && res[i].meta.changes) || 0;
  if (n(0)) await refreshStats(env);
  return json({ ok: true, samples: n(0), ingests: n(1), journal: n(2), sessions: n(3), plans: n(4) });
}

// ---- wipe: delete ALL cloud data (body must be {"confirm":"DELETE"}) ----------------
async function wipe(request, env) {
  let body = {}; try { body = await request.json(); } catch (e) { }
  if (!body || body.confirm !== "DELETE") return json({ ok: false, error: 'send {"confirm":"DELETE"}' }, 400);
  const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM samples").first();
  await env.DB.batch([env.DB.prepare("DELETE FROM samples"), env.DB.prepare("DELETE FROM ingests"), env.DB.prepare("DELETE FROM kv"), env.DB.prepare("DELETE FROM push_subs"), ...DOC_KINDS.map(k => env.DB.prepare(`DELETE FROM ${k}`))]);
  return json({ ok: true, deleted: (before && before.n) || 0 });
}
