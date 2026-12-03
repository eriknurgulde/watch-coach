"use strict";
/* Watch Coach: push notifications (Settings → Notifications) and sending your profile settings to the server
   so it can compute the same scores for the widget and notifications. Loaded before app.js; uses its globals
   (LS, getKey, toast, ico, esc) only inside functions. */
const NOTIF_KINDS = [
  ["morning", "Morning recovery", "After your morning sync: recovery, the day's strain target and bedtime."],
  ["bedtime", "Bedtime reminder", "30 minutes before your recommended bedtime."],
  ["nudge", "Afternoon nudge", "At 16:00, only if strain, steps, water or protein are well behind."],
  ["weekly", "Sunday summary", "Sunday 19:00: your week's recovery, sleep and new personal bests."],
  ["stale", "Sync alert", "If no new heart rate has arrived for 5 hours (09:00–23:00)."],
  ["train", "Training call", "At 10:00: today's planned session and how hard to go, from your recovery."],
  ["strain", "Strain target reached", "Once you hit the day's strain target, so you don't overdo it."],
  ["midday", "Midday water and protein", "At 13:00, only if you're well behind on water or protein."],
  ["checkin", "Check-in reminder", "At 21:00, if you haven't filled in the evening check-in."],
];
const notif = { prefs: Object.fromEntries(NOTIF_KINDS.map(([k]) => [k, true])), sub: null, busy: false, ready: false };
try { Object.assign(notif.prefs, JSON.parse(localStorage.getItem("watchcoach.notif") || "{}")); } catch (e) { }
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// register the service worker early so iOS treats the app as push-capable
async function swReg() {
  if (!("serviceWorker" in navigator)) return null;
  try { return await navigator.serviceWorker.register("sw.js"); } catch (e) { return null; }
}
const swReady = swReg().then(async r => { if (r && pushSupported()) { try { notif.sub = await r.pushManager.getSubscription(); } catch (e) { } } notif.ready = true; return r; });

async function api(path, body) {
  const r = await fetch("/api/" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + getKey(), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `Server error ${r.status}`);
  return j;
}
// profile + time zone -> server (only when they change)
function settingsPayload() { const s = store.settings; return { age: s.age, sex: s.sex, weight: s.weight, height: s.height, sleepGoal: s.sleepGoal, maxHR: s.maxHR, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }; }
async function pushSettings(force) {
  if (!getKey()) return; const p = settingsPayload(), sig = JSON.stringify(p);
  if (!force && LS.get("watchcoach.setsig") === sig) return;
  try { await api("settings", p); LS.set("watchcoach.setsig", sig); } catch (e) { }
}
const u8 = b64 => { b64 = b64.replace(/-/g, "+").replace(/_/g, "/"); while (b64.length % 4) b64 += "="; const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
async function notifOn() {
  if (notif.busy) return; notif.busy = true; paintNotif();
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked. Allow them in iPhone Settings → Notifications → Watch Coach." : "Notifications weren't allowed.");
    const reg = await swReady; if (!reg) throw new Error("Couldn't start the notification service. Reload the app and try again.");
    const { key } = await api("push/key"); if (!key) throw new Error("The server isn't set up for notifications yet.");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
    await pushSettings(true);
    await api("push/subscribe", { subscription: sub.toJSON(), prefs: notif.prefs });
    notif.sub = sub; toast("Notifications are on");
  } catch (e) { toast(e.message || "Couldn't turn on notifications", 6000); }
  notif.busy = false; paintNotif();
}
async function notifOff() {
  const sub = notif.sub; if (!sub) return;
  try { await api("push/unsubscribe", { endpoint: sub.endpoint }); } catch (e) { }
  try { await sub.unsubscribe(); } catch (e) { }
  notif.sub = null; paintNotif(); toast("Notifications are off");
}
async function savePrefs() {
  localStorage.setItem("watchcoach.notif", JSON.stringify(notif.prefs));
  if (!notif.sub) return;
  try { await api("push/subscribe", { subscription: notif.sub.toJSON(), prefs: notif.prefs }); } catch (e) { toast("Couldn't save: " + e.message); }
}
async function notifTest() {
  try { const r = await api("push/test", {}); toast(r.sent ? "Test sent. It should arrive in a few seconds." : "Nothing was sent"); }
  catch (e) { toast(e.message, 6000); }
}
function paintNotif() {
  const box = $("#notifBox"); if (!box) return;
  let h = "";
  if (!getKey()) h = `<p class="small muted" style="margin:0">Add your sync key above first.</p>`;
  else if (!pushSupported()) h = `<p class="small sec" style="margin:0">${isIOS && !isStandalone() ? "Open Watch Coach from its Home Screen icon (not Safari) to turn on notifications. iPhone only allows them for apps added to the Home Screen." : "This browser can't receive notifications."}</p>`;
  else if (Notification.permission === "denied") h = `<p class="small sec" style="margin:0">Notifications are blocked. Allow them in iPhone <b>Settings → Notifications → Watch Coach</b>, then come back here.</p>`;
  else if (!notif.sub) h = `<p class="small sec" style="margin:0 0 10px">Get your recovery in the morning, a bedtime reminder and more, even when the app is closed.</p><button class="btn primary" id="nOn" ${notif.busy || !notif.ready ? "disabled" : ""}>${ico("bell")}${notif.busy ? "Turning on…" : "Turn on notifications"}</button>`;
  else {
    h = `<div class="nfy">${NOTIF_KINDS.map(([k, t, d]) => `<label class="nrow"><span class="nt"><b>${t}</b><span>${d}</span></span><input type="checkbox" class="sw" data-k="${k}" ${notif.prefs[k] ? "checked" : ""} aria-label="${t}"></label>`).join("")}</div>
      <div class="row" style="margin-top:10px"><button class="btn" id="nTest">Send a test</button><button class="btn ghost" id="nOff">Turn off</button></div>`;
  }
  box.innerHTML = h;
  const on = $("#nOn"); if (on) on.onclick = notifOn;
  const t = $("#nTest"); if (t) t.onclick = notifTest;
  const off = $("#nOff"); if (off) off.onclick = notifOff;
  box.querySelectorAll("input[data-k]").forEach(i => i.onchange = () => { notif.prefs[i.dataset.k] = i.checked; savePrefs(); });
}
swReady.then(() => paintNotif());
