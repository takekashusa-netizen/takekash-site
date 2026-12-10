// Engine tickets carry the clip-picking mode (gaming = action, podcast = what's said) so talks, meetings and sermons
// aren't scored like gameplay. Run: node tests/content-type.test.mjs
import { createRequire } from "module";
import crypto from "crypto";
const require = createRequire(import.meta.url);
const D = require("../lib/seo/delivery.cjs");
let n = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } n++; };
const ct = D.contentTypeFor;
ok(ct({ kind: "gaming" }) === "gaming", "explicit gaming");
ok(ct({ kind: "PODCAST" }) === "podcast", "explicit podcast, any case");
ok(ct({ kind: "bogus", referer: "https://takekash.com/stream-clips/" }) === "gaming", "bad kind falls back to the page");
ok(ct({ referer: "https://takekash.com/stream-clips" }) === "gaming", "stream page = gaming");
for (const p of ["podcast-clips", "webinar-clips", "keynote-clips", "conference-clips", "course-clips", "events", "pros"]) ok(ct({ referer: `https://takekash.com/${p}/` }) === "podcast", `${p} = podcast`);
ok(ct({ referer: "https://takekash.com/" }) === null, "homepage: engine decides from the link");
ok(ct({ referer: "not a url" }) === null && ct({}) === null, "no referer: engine decides");
const { privateKey } = crypto.generateKeyPairSync("ed25519");
const read = (t) => JSON.parse(Buffer.from(t.ticket, "base64").toString());
ok(read(D.makeTicket(privateKey, { jid: "j1", url: "https://vimeo.com/1", clips: 3, cbk: "k", ct: "podcast" })).ct === "podcast", "ticket carries ct");
ok(!("ct" in read(D.makeTicket(privateKey, { jid: "j1", url: "https://vimeo.com/1", clips: 3, ct: "evil" }))), "unknown ct never signed");
ok(!("ct" in read(D.makeTicket(privateKey, { jid: "j1", url: "https://vimeo.com/1", clips: 3 }))), "no ct when not set");
console.log(`content-type: ${n} passed`);
