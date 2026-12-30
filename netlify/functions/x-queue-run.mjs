// Every 5 minutes: add new posts from content/, give every queued video its missing networks, then send what is due.
import { getStore } from "@netlify/blobs"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { createRequire } from "module";
const req = createRequire(import.meta.url), Q = req("../../lib/xqueue.cjs"), mail = req("../../lib/mail.cjs"), access = req("../../lib/seo/access.cjs"), feed = req("../../lib/autofeed.cjs"), tt = req("../../lib/ttdrafts.cjs");
const SEEDS = ["x-queue.json", "clip-queue.json", "planned-queue.json"].map((n) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content/" + n));
export default async () => {
  const env = process.env, store = getStore("social");
  let seeded = 0;
  for (const f of SEEDS) { try { seeded += await Q.seed(store, JSON.parse(fs.readFileSync(f, "utf8"))); } catch (e) { if (e.code !== "ENOENT") console.error("[x-queue] seed file unreadable:", f, e.message); } }
  const mirrored = await feed.mirror(store, env).catch((e) => (console.error("[autofeed]", e.message), { queued: 0, tiktok: 0 }));
  const r = await Q.runDue(store, { env, notify: (subject, text) => mail.send(env, { to: access.ownerEmail(env), subject: `⚠️ ${subject}`, html: `<pre style="white-space:pre-wrap;font:14px sans-serif">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}</pre>` }) });
  const drafts = await tt.run(store, { env }).catch((e) => (console.error("[tt-drafts]", e.message), { sent: 0, failed: 0 }));
  if (seeded || mirrored.queued || mirrored.tiktok || r.posted || r.failed || r.missed || drafts.sent || drafts.failed) console.log("[x-queue]", { seeded, mirrored, drafts, ...r });
};
export const config = { schedule: "*/5 * * * *" };
