// Watch Coach service worker: only receives push notifications and opens the app when one is tapped.
// It deliberately does NOT cache anything (no fetch handler), so updates always load fresh.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Watch Coach", {
    body: d.body || "", icon: "icon.png", badge: "icon.png", tag: d.tag || undefined, renotify: !!d.tag,
    data: { url: d.url || "./#today" },
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./#today", self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { try { await c.navigate(url); } catch (x) { } return c.focus(); }
    return self.clients.openWindow(url);
  })());
});
