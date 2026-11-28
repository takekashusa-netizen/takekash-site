// /api/crew-sync  (Authorization: Bearer <owner Admin Hub token>) — Clip Crew review queue in the Command Center.
// The owner's Mac (autoclip-pipeline/worker/crew_sync.py, every 5 min with the Mac worker) pushes each crew job's
// review queue + storyboards; the owner approves in the hub; the Mac pulls the decision, renders (and posts only
// when the owner ticked "post live"), then reports back. Nothing renders without a decision made here or on the Mac.
//   GET                      -> { jobs: [...], lastSync }
//   GET ?img=<job>/<clip>    -> storyboard JPEG
//   POST {action:"push", job, board, images}      Mac
//   POST {action:"decide", job, approve[], post}  hub (owner)
//   POST {action:"pull"}                          Mac -> pending decisions
//   POST {action:"applied", job, result}          Mac
import { getStore } from "@netlify/blobs";
import access from "../../lib/seo/access.cjs";

const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const JOB = /^[A-Za-z0-9_.-]{1,64}$/, CLIP = /^clip\d{2,3}$/;
const MAX_CLIPS = 40, MAX_IMG = 1_500_000;
const pick = (c) => ({ id: String(c.id), status: String(c.status || ""), score: Number.isFinite(c.score) ? c.score : null,
  decision: c.decision ? String(c.decision) : null, codes: Array.isArray(c.codes) ? c.codes.slice(0, 10).map(String) : [],
  title: String(c.title || "").slice(0, 120), archetype: String(c.archetype || "").slice(0, 40),
  src: Array.isArray(c.src) ? c.src.slice(0, 2).map(Number) : [], why: Array.isArray(c.why) ? c.why.slice(0, 6).map((x) => String(x).slice(0, 160)) : [],
  error: c.error ? String(c.error).slice(0, 300) : null, final: c.final ? String(c.final).split("/").pop() : null });

export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const auth = req.headers.get("authorization") || "";
  const email = auth.startsWith("Bearer ") ? access.verifyToken(auth.slice(7), process.env) : null;
  if (!email || !access.isOwner(email, process.env)) return json(401, { error: "unauthorized" });
  const store = getStore("crew");
  const url = new URL(req.url);

  if (req.method === "GET") {
    const img = url.searchParams.get("img");
    if (img) {
      const [job, clip] = img.split("/");
      if (!JOB.test(job || "") || !CLIP.test(clip || "")) return json(400, { error: "bad image id" });
      const b = await store.get(`img:${job}:${clip}`, { type: "arrayBuffer" });
      return b ? new Response(b, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=300" } }) : json(404, { error: "no storyboard" });
    }
    const jobs = [];
    for (const { key } of (await store.list({ prefix: "job:" })).blobs) {
      const j = await store.get(key, { type: "json" }); if (!j) continue;
      j.decision = await store.get(`decision:${j.job}`, { type: "json" });
      jobs.push(j);
    }
    jobs.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return json(200, { jobs, lastSync: await store.get("lastSync", { type: "json" }) });
  }
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let body; try { body = await req.json(); } catch { return json(400, { error: "bad json" }); }
  const now = new Date().toISOString();

  if (body.action === "pull") {
    await store.setJSON("lastSync", { at: now, keyExpires: Number.isFinite(body.keyExpires) ? body.keyExpires : null });
    const out = [];
    for (const { key } of (await store.list({ prefix: "decision:" })).blobs) {
      const d = await store.get(key, { type: "json" }); if (d && !d.applied) out.push(d);
    }
    return json(200, { decisions: out });
  }
  if (!JOB.test(String(body.job || ""))) return json(400, { error: "bad job" });
  const job = body.job;

  if (body.action === "push") {
    const b = body.board || {};
    const clips = (Array.isArray(b.clips) ? b.clips : []).slice(0, MAX_CLIPS).filter((c) => CLIP.test(String(c.id))).map(pick);
    await store.setJSON(`job:${job}`, { job, at: now, status: String(b.status || ""), source: String(b.source || "").split("/").pop().slice(0, 120),
      tokens: b.tokens || null, clips });
    let imgs = 0;
    for (const [cid, b64] of Object.entries(body.images || {})) {
      if (!CLIP.test(cid) || typeof b64 !== "string") continue;
      const buf = Buffer.from(b64, "base64");
      if (buf.length > MAX_IMG || buf[0] !== 0xff || buf[1] !== 0xd8) continue;          // JPEG only
      await store.set(`img:${job}:${cid}`, buf); imgs++;
    }
    const prev = (await store.get("lastSync", { type: "json" })) || {};
    await store.setJSON("lastSync", { ...prev, at: now });
    return json(200, { ok: true, clips: clips.length, images: imgs });
  }
  if (body.action === "decide") {
    const j = await store.get(`job:${job}`, { type: "json" });
    if (!j) return json(404, { error: "unknown job" });
    const ids = new Set(j.clips.map((c) => c.id));
    const approve = (Array.isArray(body.approve) ? body.approve : []).map(String).filter((x) => ids.has(x));
    if (!approve.length) return json(400, { error: "pick at least one clip" });
    const d = { job, approve, post: body.post === true, at: now, by: email, applied: false };
    await store.setJSON(`decision:${job}`, d);
    return json(200, { ok: true, decision: d });
  }
  if (body.action === "applied") {
    const d = await store.get(`decision:${job}`, { type: "json" });
    if (!d) return json(404, { error: "no decision" });
    await store.setJSON(`decision:${job}`, { ...d, applied: true, appliedAt: now, result: JSON.parse(JSON.stringify(body.result || {}).slice(0, 20000)) });
    return json(200, { ok: true });
  }
  return json(400, { error: "unknown action" });
};

export const config = { path: "/api/crew-sync" };
