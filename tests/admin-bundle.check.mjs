// Usage: OLD_LEAKED_KEY=<retired key> node tests/admin-bundle.check.mjs <bundle path>
// Run after bundling functions with zip-it-and-ship-it: node tests/admin-bundle.check.mjs /tmp/zisi/admin-data/admin-data.mjs
globalThis.Netlify = { env: { get: (k) => process.env[k] } };
process.env.STRIPE_WEBHOOK_SECRET = "whsec_x"; process.env.OWNER_EMAIL = "owner@x.com"; // The retired key is read from OLD_LEAKED_KEY (never hardcoded). If unset, that single check is skipped.
const entry = process.argv[2];
const mod = await import(entry); const fn = mod.default || (mod.handler);
const { createRequire } = await import("module"); const require = createRequire(import.meta.url);
const access = require("../lib/seo/access.cjs");
const call = async (h) => (await fn(new Request("https://x/api/admin-data", { headers: h }))).status;
if (process.env.OLD_LEAKED_KEY) console.log("old leaked key ->", await call({ "x-admin-key": process.env.OLD_LEAKED_KEY }));
else console.log("old leaked key -> skipped (set OLD_LEAKED_KEY to check the retired key)");
console.log("member token ->", await call({ authorization: "Bearer " + access.signToken("someone@x.com", process.env) }));
console.log("owner token ->", await call({ authorization: "Bearer " + access.signToken("owner@x.com", process.env) }));
