// GET /api/thumb?f=<name>.jpg : the custom thumbnail made for a posted video. Public because Instagram fetches it.
import fs from "fs"; import path from "path"; import { createRequire } from "module";
const thumb = createRequire(import.meta.url)("../../lib/thumb.cjs");
export default async (request) => {
  const name = new URL(request.url).searchParams.get("f") || "";
  if (!thumb.NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  let data; try { data = fs.readFileSync(path.join(thumb.dir(), name)); } catch { return new Response("Not found", { status: 404 }); }
  return new Response(data, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400" } });
};
export const config = { path: "/api/thumb" };
