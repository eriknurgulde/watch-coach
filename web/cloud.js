"use strict";
/* Cloud docs sync for check-ins, gym sessions and plans (see /api/{journal,sessions,plans}).
   Local cache: store.cloud = { journal:{id:{data,cts,deleted}}, sessions:{}, plans:{}, cur:{kind:ms}, dirty:{kind:{id:1}} }.
   Last-writer-wins on cts (client ms). Works offline: dirty rows are pushed on the next sync. */
const Cloud = (() => {
  const KINDS = ["journal", "sessions", "plans"];
  const listeners = [];
  let busy = null, pushT = null;
  const st = () => {
    const c = store.cloud || (store.cloud = {});
    for (const k of KINDS) c[k] = c[k] || {};
    c.cur = c.cur || {}; c.dirty = c.dirty || {};
    for (const k of KINDS) c.dirty[k] = c.dirty[k] || {};
    return c;
  };
  const key = () => (typeof getKey === "function" ? getKey() : "");
  const hdr = () => ({ Authorization: "Bearer " + key(), "Content-Type": "application/json" });

  function get(kind, id) { const r = st()[kind][id]; return r && !r.deleted ? r.data : null; }
  function all(kind) { return Object.values(st()[kind]).filter(r => !r.deleted).map(r => r.data); }
  function put(kind, id, data) {
    const c = st(), cts = Math.max(Date.now(), ((c[kind][id] || {}).cts || 0) + 1);
    data.cts = cts; c[kind][id] = { data, cts, deleted: 0 }; c.dirty[kind][id] = 1; save(); schedule();
  }
  function del(kind, id) {
    const c = st(), cts = Math.max(Date.now(), ((c[kind][id] || {}).cts || 0) + 1);
    c[kind][id] = { data: {}, cts, deleted: 1 }; c.dirty[kind][id] = 1; save(); schedule();
  }
  function schedule(ms = 1500) { clearTimeout(pushT); pushT = setTimeout(() => sync().catch(() => { }), ms); }

  async function push(kind, keepalive) {
    const c = st(), ids = Object.keys(c.dirty[kind]); if (!ids.length) return 0;
    let n = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200), sent = {};
      const items = chunk.map(id => { const r = c[kind][id]; sent[id] = r.cts; return { id, data: r.deleted ? {} : r.data, cts: r.cts, deleted: r.deleted ? 1 : 0 }; });
      const r = await fetch("/api/" + kind, { method: "POST", headers: hdr(), body: JSON.stringify({ items }), keepalive: !!keepalive });
      if (!r.ok) throw Object.assign(new Error("push " + kind + " " + r.status), { status: r.status });
      for (const id of chunk) if (c[kind][id] && c[kind][id].cts === sent[id]) delete c.dirty[kind][id]; // unchanged while in flight
      n += chunk.length;
    }
    save(); return n;
  }
  async function pull(kind) {
    const c = st(); let since = c.cur[kind] || 0, after = "", changed = 0, pages = 0, cursor = since;
    for (; ;) {
      const r = await fetch(`/api/${kind}?since=${since}${after ? "&after=" + encodeURIComponent(after) : ""}`, { headers: hdr(), cache: "no-store" });
      if (!r.ok) throw Object.assign(new Error("pull " + kind + " " + r.status), { status: r.status });
      const j = await r.json();
      for (const it of j.items || []) {
        const loc = c[kind][it.id];
        if (loc && c.dirty[kind][it.id] && loc.cts > it.cts) continue; // our unsent edit is newer
        if (!loc || it.cts >= loc.cts) {
          let data = it.data; if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { data = {}; } }
          if (!loc || loc.cts !== it.cts || loc.deleted !== (it.deleted ? 1 : 0)) changed++;
          c[kind][it.id] = { data: data || {}, cts: it.cts, deleted: it.deleted ? 1 : 0 };
          if (it.cts >= (loc ? loc.cts : 0)) delete c.dirty[kind][it.id];
        }
      }
      if (ok(+j.cursor) && +j.cursor > cursor) cursor = +j.cursor;
      if (j.more && ++pages < 100) { if (j.after) after = j.after; else since = cursor; continue; }
      break;
    }
    c.cur[kind] = Math.max(0, cursor - 5000); // small overlap; re-pulled rows are no-ops (LWW)
    save(); return changed;
  }
  async function sync() {
    if (!key()) return { skipped: true };
    if (busy) return busy;
    busy = (async () => {
      const changedKinds = [];
      for (const k of KINDS) {
        try { await push(k); } catch (e) { if (e.status === 404) return { unsupported: true }; }
        try { if (await pull(k)) changedKinds.push(k); } catch (e) { }
      }
      if (changedKinds.length) for (const f of listeners) { try { f(changedKinds); } catch (e) { console.error(e); } }
      return { changed: changedKinds };
    })();
    try { return await busy; } finally { busy = null; }
  }
  // flush unsent edits when the app goes to the background (e.g. mid-workout)
  addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && key()) for (const k of KINDS) if (Object.keys(st().dirty[k]).length) push(k, true).catch(() => { });
  });
  const dirtyCount = () => KINDS.reduce((n, k) => n + Object.keys(st().dirty[k]).length, 0);
  return { get, all, put, del, sync, onChange: f => listeners.push(f), dirtyCount, KINDS };
})();
