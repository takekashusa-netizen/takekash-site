// Hands the newest proven, encrypted site backup to the owner's Google Drive script, and records the copy (lib/backup-offsite.cjs).
// Proof of identity: a Google identity token for the owner's verified email, pinned to that one script. No shared secret.
//   POST /api/backup-offsite {}                       -> { ready, upToDate | url, name, bytes, sha256 }
//   POST /api/backup-offsite {done:true, sha256, ...}  or {done:true, error}
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";
import g from "../../lib/google-oidc.cjs";
import offsite from "../../lib/backup-offsite.cjs";
const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const auth = req.headers.get("authorization") || "";
  const claims = auth.startsWith("Bearer ") ? await g.verify(auth.slice(7), { ownerEmail: access.ownerEmail(process.env), pinStore: getStore("keys"), pinKey: "drive-backup-aud" }).catch(() => null) : null;
  if (!claims) return json(401, { error: "unauthorized" });
  let body = {}; try { body = (await req.json()) || {}; } catch {}
  const store = getStore("backup-offsite");
  if (!body.done) return json(200, await offsite.next(store));
  const r = await offsite.done(store, body); console.log(`[backup-offsite] ${body.error ? "copy failed" : r.ok ? `copy proven in Google Drive, ${body.bytes} bytes` : r.error}`);
  return json(r.ok ? 200 : 409, r);
};
export const config = { path: "/api/backup-offsite" };
