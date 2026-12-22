// Auto-post everywhere + SEO rules.
//  GET  /api/autopost?title=&category=   owner: connected networks, categories, rules, and a preview for each network
//  POST /api/autopost {video,title,category,link,at}   queue one piece of content on every connected network
//  POST /api/autopost {playbook:{...}}   owner: save the SEO rules
// POST also accepts "Authorization: Bearer <CLIP_UPLOAD_TOKEN>" so the Mac pipeline can publish a finished clip.
import crypto from "crypto"; import { createRequire } from "module";
import { getStore } from "@netlify/blobs";
const req = createRequire(import.meta.url);
const T = req("../../lib/tiktok.cjs"), PB = req("../../lib/playbook.cjs"), feed = req("../../lib/autofeed.cjs");
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default async (request) => {
  const env = process.env, store = getStore("social"), url = new URL(request.url);
  const id = T.cookieId(request), owner = !!(id && T.session(id)?.owner);
  const bearer = !!env.CLIP_UPLOAD_TOKEN && same(request.headers.get("authorization") || "", `Bearer ${env.CLIP_UPLOAD_TOKEN}`);
  try {
    if (request.method === "GET") {
      if (!owner) return json({ errors: ["Owner only"] }, 403);
      const rules = await PB.load(store), title = (url.searchParams.get("title") || "").slice(0, 200), category = url.searchParams.get("category") || "";
      const content = { title: title || "My Best Clip Part 1", category };
      return json({ connected: await feed.connected(store, env), networks: PB.NETWORKS, categories: PB.CATEGORIES.map((k) => ({ id: k, label: PB.BASE[k].label })),
        category: PB.detect(content), playbook: rules, defaults: PB.rules(PB.detect(content), "", rules), preview: PB.NETWORKS.map((n) => PB.compose(n, content, rules)) });
    }
    if (request.method !== "POST") return json({ errors: ["Method not allowed"] }, 405);
    if (!owner && !bearer) return json({ errors: ["Owner only"] }, 403);
    // A browser must send JSON from this site; another site's form cannot.
    if (!bearer && !/^application\/json/.test(request.headers.get("content-type") || "")) return json({ errors: ["Send JSON"] }, 415);
    const b = await request.json().catch(() => null); if (!b) return json({ errors: ["Bad JSON"] }, 400);
    if (b.playbook) { if (!owner) return json({ errors: ["Owner only"] }, 403); return json({ ok: true, playbook: await PB.save(store, b.playbook) }); }
    const video = String(b.video || b.mediaUrl || "");
    if (video && !/^https:\/\/[^\s]+$/.test(video)) return json({ errors: ["The video link must start with https://"] }, 400);
    if (!video && !String(b.title || "").trim()) return json({ errors: ["Give a video link or a title"] }, 400);
    if (b.at && Number.isNaN(Date.parse(b.at))) return json({ errors: ["Bad time"] }, 400);
    const r = await feed.fanout(store, env, { video, title: String(b.title || "").slice(0, 200), category: PB.CATEGORIES.includes(b.category) ? b.category : "", link: /^https:\/\//.test(b.link || "") ? b.link : "", at: b.at || null });
    return json({ ok: true, ...r });
  } catch (e) { console.error("[autopost]", e.message); return json({ errors: [e.message] }, 500); }
};
export const config = { path: "/api/autopost" };
