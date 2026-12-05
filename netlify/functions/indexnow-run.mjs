// Every 6 hours: submit new or changed sitemap URLs to IndexNow (Bing, Yandex, Seznam, Naver).
// Remembers what it sent, so each URL goes out once per change. One small request per run.
import { getStore } from "@netlify/blobs";
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
import indexnow from "../../lib/indexnow.cjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export default async () => {
  if (process.env.INDEXNOW === "off") return;
  const store = getStore("seo");
  const entries = indexnow.parseSitemap(fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"));
  const seen = (await store.get("indexnow:seen", { type: "json" })) || {};
  const urls = indexnow.changed(entries, seen);
  if (!urls.length) return console.log("[indexnow-run] nothing new");
  try {
    const r = await indexnow.submit(urls);
    if (r.status === 200 || r.status === 202) {
      for (const e of entries) seen[e.loc] = e.lastmod;
      await store.setJSON("indexnow:seen", seen);
    }
    await store.setJSON("indexnow:last", { at: new Date().toISOString(), status: r.status, sent: r.sent });
    console.log("[indexnow-run]", r.status, r.sent, "urls");
  } catch (e) { console.error("[indexnow-run] failed", e?.message || e); }
};
export const config = { schedule: "7 */6 * * *" };
