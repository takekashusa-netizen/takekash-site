// Every 5 minutes: add any new posts from content/x-queue.json, then send the X posts that are due.
import { getStore } from "@netlify/blobs"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { createRequire } from "module";
const req = createRequire(import.meta.url), Q = req("../../lib/xqueue.cjs"), mail = req("../../lib/mail.cjs"), access = req("../../lib/seo/access.cjs");
const SEEDS = ["x-queue.json", "clip-queue.json"].map((n) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../content/" + n));
export default async () => {
  const env = process.env, store = getStore("social");
  let seeded = 0;
  for (const f of SEEDS) { try { seeded += await Q.seed(store, JSON.parse(fs.readFileSync(f, "utf8"))); } catch (e) { if (e.code !== "ENOENT") console.error("[x-queue] seed file unreadable:", f, e.message); } }
  const r = await Q.runDue(store, { env, notify: (subject, text) => mail.send(env, { to: access.ownerEmail(env), subject: `⚠️ ${subject}`, html: `<pre style="white-space:pre-wrap;font:14px sans-serif">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]))}</pre>` }) });
  if (seeded || r.posted || r.failed || r.missed) console.log("[x-queue]", { seeded, ...r });
};
export const config = { schedule: "*/5 * * * *" };
