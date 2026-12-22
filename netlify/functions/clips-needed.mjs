// GET /api/clips-needed (Authorization: Bearer CLIP_UPLOAD_TOKEN): video files the post queue needs in the next 14 hours,
// one per line. The Mac uploader sends whatever is listed, so re-spread posts get their video without editing the script.
import crypto from "crypto"; import { createRequire } from "module";
import { getStore } from "@netlify/blobs";
const req2 = createRequire(import.meta.url), Q = req2("../../lib/xqueue.cjs"), TT = req2("../../lib/ttdrafts.cjs");
export default async (req) => {
  const want = process.env.CLIP_UPLOAD_TOKEN || "", got = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (want.length < 24 || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return new Response("", { status: 401 });
  const store = getStore("social");
  const names = [...new Set([...(await Q.mediaNeeded(store)), ...(await TT.mediaNeeded(store))])].slice(0, 5);   // 5 files fit the clip host
  return new Response(names.map((n) => n + "\n").join(""), { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
};
export const config = { path: "/api/clips-needed" };
