// One-time move of the site's data and settings from Netlify to this Mac.
//   NETLIFY_TOKEN=... DATA_DIR=~/.takekash/site-data ENV_OUT=~/.takekash/site.env node export-netlify.mjs
// - Every Netlify Blobs store -> DATA_DIR/blobs/<store>/<base64url key>  (the layout server/blobs-shim reads)
// - Netlify environment variables -> ENV_OUT (KEY=value, mode 600). Values Netlify hides (marked secret)
//   are listed in ENV_OUT as "KEY=" so install.sh can ask for them.
// Safe to re-run: files are overwritten with Netlify's current copy; nothing is deleted on Netlify.
import fs from "fs"; import path from "path";
import { getStore, listStores } from "@netlify/blobs";

const SITE_ID = process.env.NETLIFY_SITE_ID || "af2e3c08-6d6b-44bf-a0d4-f56222453140";
const ACCOUNT = process.env.NETLIFY_ACCOUNT || "takekashusa-netizen";
const token = process.env.NETLIFY_TOKEN;
const DATA_DIR = process.env.DATA_DIR, ENV_OUT = process.env.ENV_OUT;
if (!token || !DATA_DIR || !ENV_OUT) { console.error("need NETLIFY_TOKEN, DATA_DIR, ENV_OUT"); process.exit(2); }

const safe = (name) => String(name).replace(/[^a-zA-Z0-9_-]/g, "_");          // same rule as the shim
const enc = (k) => Buffer.from(String(k)).toString("base64url");

async function exportBlobs() {
  const { stores } = await listStores({ siteID: SITE_ID, token });
  let total = 0;
  for (const name of stores) {
    const dir = path.join(DATA_DIR, "blobs", safe(name));
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const store = getStore({ name, siteID: SITE_ID, token });
    let n = 0;
    for await (const page of store.list({ paginate: true })) {
      for (const { key } of page.blobs) {
        const buf = await store.get(key, { type: "arrayBuffer" });
        if (buf === null) continue;
        const file = path.join(dir, enc(key)), tmp = file + ".tmp";
        fs.writeFileSync(tmp, Buffer.from(buf), { mode: 0o600 }); fs.renameSync(tmp, file);
        n++;
      }
    }
    console.log(`  ${name}: ${n} item(s)`); total += n;
  }
  console.log(`data: ${stores.length} store(s), ${total} item(s) -> ${path.join(DATA_DIR, "blobs")}`);
}

async function exportEnv() {
  const r = await fetch(`https://api.netlify.com/api/v1/accounts/${ACCOUNT}/env?site_id=${SITE_ID}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Netlify env API ${r.status}`);
  const vars = await r.json(), lines = [], hidden = [];
  for (const v of vars) {
    const val = (v.values || []).find((x) => x.context === "production") || (v.values || []).find((x) => x.context === "all");
    if (val && typeof val.value === "string" && val.value !== "") lines.push(`${v.key}=${JSON.stringify(val.value)}`);
    else { lines.push(`${v.key}=`); hidden.push(v.key); }
  }
  fs.mkdirSync(path.dirname(ENV_OUT), { recursive: true, mode: 0o700 });
  fs.writeFileSync(ENV_OUT, lines.join("\n") + "\n", { mode: 0o600 });
  console.log(`settings: ${vars.length} -> ${ENV_OUT}${hidden.length ? ` (hidden by Netlify, will ask: ${hidden.join(", ")})` : ""}`);
}

await exportEnv();
await exportBlobs();
