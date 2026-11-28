// node tests/crew-sync.test.mjs — Clip Crew review queue: owner-only, Mac push -> hub decide -> Mac pull/applied
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "crew-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
delete process.env.SEO_TOKEN_SECRET; delete process.env.STRIPE_WEBHOOK_SECRET; delete process.env.OWNER_EMAIL;
const access = (await import("../lib/seo/access.cjs")).default;
const { getStore } = await import("@netlify/blobs"); await access.ensureSigningSecret(getStore("keys"));
const fn = (await import("../netlify/functions/crew-sync.mjs")).default;
const owner = access.signToken("takekashusa@gmail.com", process.env), fan = access.signToken("fan@x.com", process.env);
const call = (tok, body, qs = "") => fn(new Request("https://site.example/api/crew-sync" + qs, body ? { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { authorization: `Bearer ${tok}` } }));
ok((await call(fan)).status === 401 && (await call(fan, { action: "pull" })).status === 401, "non-owner refused");
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(100)]).toString("base64");
let r = await (await call(owner, { action: "push", job: "stream1", board: { status: "awaiting_approval", source: "/Users/a/stream.mp4",
  clips: [{ id: "clip01", status: "queued", score: 88, codes: ["NONE"], title: "Why did nobody see this?" }, { id: "clip02", status: "held", score: 64 }, { id: "../x" }] },
  images: { clip01: jpeg, clip02: Buffer.from("notajpeg").toString("base64") } })).json();
ok(r.clips === 2 && r.images === 1, "push keeps valid clips, only real JPEG storyboards");
let g = await (await call(owner)).json();
ok(g.jobs[0].job === "stream1" && g.jobs[0].source === "stream.mp4" && g.lastSync, "hub lists the job (no local paths leaked)");
const img = await call(owner, null, "?img=stream1/clip01");
ok(img.status === 200 && img.headers.get("content-type") === "image/jpeg", "storyboard served to the owner");
ok((await call(owner, null, "?img=../etc/clip01")).status === 400, "image path checked");
ok((await call(owner, { action: "decide", job: "stream1", approve: ["clip99"] })).status === 400, "can't approve a clip that isn't in the queue");
r = await (await call(owner, { action: "decide", job: "stream1", approve: ["clip01", "clip99"], post: true })).json();
ok(r.decision.approve.join() === "clip01" && r.decision.post === true, "owner decision stored (unknown ids dropped)");
let p = await (await call(owner, { action: "pull", keyExpires: 1800000000000 })).json();
ok((await (await call(owner)).json()).lastSync.keyExpires === 1800000000000, "Mac key expiry shown to the owner");
ok(p.decisions.length === 1 && p.decisions[0].approve[0] === "clip01", "Mac pulls the pending decision");
ok((await call(owner, { action: "applied", job: "stream1", result: { rendered: ["clip01.final.mp4"] } })).status === 200, "Mac reports it applied");
p = await (await call(owner, { action: "pull" })).json();
ok(p.decisions.length === 0, "applied decisions are not pulled again (no double render)");
console.log(`crew-sync: ${pass} passed`); await srv.stop(); process.exit(0);
