// Sundays 4:23 PM UTC (10:23 AM Central): email this week's new blog posts to Growth Kit subscribers.
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import lists from "../../lib/lists.cjs";
import digest from "../../lib/blog-digest.cjs";
import blog from "../../scripts/build-blog.cjs";
export default async () => {
  try {
    await access.ensureSigningSecret(getStore("keys"));
    const store = getStore("mail");
    const r = await digest.run(store, blog.load(), (subject, html) => lists.broadcast(store, process.env, "creator-kit", subject, html));
    console.log("[blog-digest-run]", JSON.stringify(r));
  } catch (e) { console.error("[blog-digest-run] failed", e?.message || e); }
};
export const config = { schedule: "23 16 * * 0" };
