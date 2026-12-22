// GET /api/clips-needed (Authorization: Bearer CLIP_UPLOAD_TOKEN): video files the post queue needs in the next 14 hours,
// one per line. The Mac uploader sends whatever is listed, so re-spread posts get their video without editing the script.
import crypto from "crypto"; import { createRequire } from "module";
import { getStore } from "@netlify/blobs";
const Q = createRequire(import.meta.url)("../../lib/xqueue.cjs");
export default async (req) => {
  const want = process.env.CLIP_UPLOAD_TOKEN || "", got = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (want.length < 24 || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return new Response("", { status: 401 });
  const names = await Q.mediaNeeded(getStore("social"));
  return new Response(names.map((n) => n + "\n").join(""), { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
};
export const config = { path: "/api/clips-needed" };
