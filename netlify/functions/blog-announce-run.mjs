// Daily: queue the next unannounced blog post on X and Facebook in TakeKash Social (owner gets the caption by email when due).
import { getStore } from "@netlify/blobs";
import announce from "../../lib/blog-announce.cjs";
import blog from "../../scripts/build-blog.cjs";
export default async () => {
  try { console.log("[blog-announce-run]", JSON.stringify(await announce.run(getStore("social"), blog.load()))); }
  catch (e) { console.error("[blog-announce-run] failed", e?.message || e); }
};
export const config = { schedule: "13 15 * * *" };
