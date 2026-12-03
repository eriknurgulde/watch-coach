// Watch Coach scheduled worker: every 15 minutes, sends the time-based notifications
// (bedtime, afternoon nudge, Sunday summary, morning fallback). Shares code and the D1 database with the Pages app.
import { runScheduled } from "../functions/_lib/notify.js";

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(runScheduled(env).catch(e => console.error("scheduled failed", e && e.message))); },
  // no public HTTP surface
  async fetch() { return new Response("Not found", { status: 404 }); },
};
