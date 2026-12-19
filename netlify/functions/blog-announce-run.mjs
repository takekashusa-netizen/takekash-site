// Daily: queue the next unannounced blog post: Facebook in TakeKash Social (caption emailed when due), plus X, Threads and LinkedIn in our own post queue when connected.
import { getStore } from "@netlify/blobs";
import announce from "../../lib/blog-announce.cjs";
import blog from "../../scripts/build-blog.cjs";
export default async () => {
  try { console.log("[blog-announce-run]", JSON.stringify(await announce.run(getStore("social"), blog.load(), new Date(), 1, { env: process.env }))); }
  catch (e) { console.error("[blog-announce-run] failed", e?.message || e); }
};
export const config = { schedule: "13 15 * * *" };
