// Deploy TakeKash Edge (edge/worker.mjs + edge/protocol.mjs) to Cloudflare with plain Node (no wrangler,
// so it works on old macOS). Safe to re-run: updates the code, keeps the secret unless asked to rotate.
//   CF_API_TOKEN=... EDGE_SECRET=... node deploy-edge.mjs
// Token needs: Account > Workers Scripts:Edit, Zone > Workers Routes:Edit, Zone > DNS:Edit, Zone > Zone:Read
// (Cloudflare's "Edit Cloudflare Workers" template has all of these).
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../edge");
const SCRIPT = "takekash-edge", DOMAIN = process.env.EDGE_DOMAIN || "takekash.com";
const HOSTS = [DOMAIN, "www." + DOMAIN];
const { CF_API_TOKEN: TOKEN, EDGE_SECRET } = process.env;
if (!TOKEN || !EDGE_SECRET) { console.error("need CF_API_TOKEN and EDGE_SECRET"); process.exit(2); }

const API = "https://api.cloudflare.com/client/v4";
async function cf(method, p, body, raw = false) {
  const r = await fetch(API + p, { method, headers: { Authorization: `Bearer ${TOKEN}`, ...(raw || !body ? {} : { "content-type": "application/json" }) },
    body: raw ? body : body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const msg = (j.errors || []).map((e) => `${e.code}: ${e.message}`).join("; ") || r.status;
    const err = new Error(`${method} ${p} -> ${msg}`); err.cf = j; err.status = r.status; throw err;
  }
  return j.result;
}

const zones = await cf("GET", `/zones?name=${DOMAIN}`);
if (!zones.length) throw new Error(`${DOMAIN} is not in this Cloudflare account yet. Add it in the Cloudflare dashboard first.`);
const zone = zones[0], account = zone.account.id;
console.log(`zone ${DOMAIN}: ${zone.status}${zone.status !== "active" ? " (set the nameservers at your registrar to: " + zone.name_servers.join(", ") + ")" : ""}`);

// 1. code + Durable Object (migration only on first deploy)
let tag = null;
try { tag = (await cf("GET", `/accounts/${account}/workers/scripts/${SCRIPT}/settings`))?.migration_tag ?? null; } catch (e) { if (e.status !== 404) throw e; }
const metadata = {
  main_module: "worker.mjs", compatibility_date: "2025-11-01",
  bindings: [{ type: "durable_object_namespace", name: "HUB", class_name: "Hub" }],
  ...(tag === "v1" ? {} : { migrations: { new_tag: "v1", new_sqlite_classes: ["Hub"] } }),
  keep_bindings: ["secret_text"],
  observability: { enabled: true },
};
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
for (const f of ["worker.mjs", "protocol.mjs"])
  form.append(f, new Blob([fs.readFileSync(path.join(DIR, f))], { type: "application/javascript+module" }), f);
await cf("PUT", `/accounts/${account}/workers/scripts/${SCRIPT}`, form, true);
console.log("code: deployed");

// 2. secret the Mac agent proves itself with
await cf("PUT", `/accounts/${account}/workers/scripts/${SCRIPT}/secrets`, { name: "EDGE_SECRET", text: EDGE_SECRET, type: "secret_text" });
console.log("secret: set");

// 3. takekash.com + www -> this Worker. Old A/AAAA/CNAME records for these names point elsewhere, so they
//    are removed first (mail records like MX/TXT are left alone).
for (const host of HOSTS) {
  const recs = await cf("GET", `/zones/${zone.id}/dns_records?name=${host}&per_page=100`);
  for (const r of recs.filter((r) => ["A", "AAAA", "CNAME"].includes(r.type) && !r.meta?.read_only)) {
    await cf("DELETE", `/zones/${zone.id}/dns_records/${r.id}`);
    console.log(`  removed old ${r.type} ${host} -> ${r.content}`);
  }
  await cf("PUT", `/accounts/${account}/workers/domains`, { hostname: host, service: SCRIPT, environment: "production", zone_id: zone.id });
  console.log(`domain: ${host} -> ${SCRIPT}`);
}
console.log("edge deployed");
