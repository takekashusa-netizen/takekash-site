// node tests/sources.test.mjs — visit/order attribution by ?ref= source
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext, getStore } from "@netlify/blobs";
import fs from "fs"; import os from "os"; import path from "path";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const srv = new BlobsServer({ directory: fs.mkdtempSync(path.join(os.tmpdir(), "src-")), token: "t", port: 0 }); const { port } = await srv.start();
setEnvironmentContext({ siteID: "s", token: "t", edgeURL: `http://localhost:${port}` });
const funnel = (await import("../lib/seo/funnel.cjs")).default;
ok(funnel.source("yt") === "youtube" && funnel.source("TT") === "tiktok" && funnel.source("ig") === "instagram", "aliases map to platforms");
ok(funnel.source("weird-site") === "other" && funnel.source("") === null, "unknown -> other, none -> null");
const store = getStore("funnel");
ok(await funnel.track(store, "src_youtube") && await funnel.track(store, "src_youtube") && await funnel.track(store, "order_src_youtube"), "source events accepted");
ok(!(await funnel.track(store, "src_evil")), "made-up source events refused");
const r = await funnel.report(store, 7);
ok(r.sources.youtube.visits === 2 && r.sources.youtube.orders === 1 && r.sources.tiktok.visits === 0, "report splits visits and orders by source");
const fn = (await import("../netlify/functions/funnel.mjs")).default;
const res = await fn(new Request("https://takekash.netlify.app/api/track", { method: "POST", headers: { "content-type": "application/json", origin: "https://takekash.com" }, body: JSON.stringify({ event: "src_tiktok" }) }), { ip: "1.2.3.4" });
ok(res.status === 200, "public /api/track accepts src_ events");
console.log(`sources: ${pass} passed`); await srv.stop(); process.exit(0);
