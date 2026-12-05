// GET /go/<slug>  -> clean, branded affiliate link (no hop.clickbank.net / long tracking URLs on the page).
// Reads go-links.json. ClickBank: {vendor[, page]} + clickbankNick -> https://hop.clickbank.net/?affiliate=NICK&vendor=V[&page=P]
// Plain partners: {url}. Unknown or not-yet-configured slugs land on /deals so no click is wasted.
// Each click is counted (store "go", key count:<slug>) and noindexed so search engines don't follow it.
import { getStore } from "@netlify/blobs";
import fs from "fs";
let cache = null, at = 0;
function cfg() {
  if (cache && Date.now() - at < 60e3) return cache;
  try { cache = JSON.parse(fs.readFileSync(new URL("../../go-links.json", import.meta.url), "utf8")); } catch { cache = { links: {} }; }
  at = Date.now(); return cache;
}
export function target(c, slug) {
  const L = (c.links || {})[slug]; if (!L) return null;
  if (L.vendor) {
    if (!c.clickbankNick) return null;
    const u = new URL("https://hop.clickbank.net/");
    u.searchParams.set("affiliate", c.clickbankNick); u.searchParams.set("vendor", L.vendor); if (L.page) u.searchParams.set("page", L.page);
    u.searchParams.set("tid", slug.slice(0, 24));
    return u.href;
  }
  try { const u = new URL(L.url); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}
export default async (req) => {
  const slug = new URL(req.url).pathname.replace(/^\/go\/?/, "").replace(/[^a-z0-9-]/gi, "").toLowerCase().slice(0, 60);
  const to = target(cfg(), slug);
  if (to) { try { const s = getStore("go"); const k = `count:${slug}`; const n = (await s.get(k, { type: "json" })) || 0; await s.setJSON(k, n + 1); } catch {} }
  return new Response(null, { status: 302, headers: { Location: to || "/deals?from=go", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "strict-origin-when-cross-origin" } });
};
export const config = { path: ["/go", "/go/*"] };
