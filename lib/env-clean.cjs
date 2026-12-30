// Keys pasted into a dashboard often carry a trailing newline or space (copying highlighted text adds one).
// OAuth providers then reject the key ("invalid_client", "client_key"). Strip edge whitespace from every
// credential-shaped variable once, at boot, so a pasted key can never break a sign-in again.
const CRED = /(_ID|_KEY|_SECRET|_TOKEN)$/;
function clean(env = process.env) {
  const fixed = [];
  for (const k of Object.keys(env)) {
    const v = env[k];
    if (!CRED.test(k) || typeof v !== "string") continue;
    const t = v.trim();
    if (t !== v) { env[k] = t; fixed.push(k); }
  }
  return fixed;
}
// An example value left in a dashboard ("sk_live_...HERE") is not a key: drop it, so the site and the health check see "not set".
const PLACEHOLDER = /(HERE|REPLACE_ME|CHANGE_ME|YOUR_KEY)$/i;
function dropPlaceholders(env = process.env) {
  const dropped = Object.keys(env).filter((k) => CRED.test(k) && PLACEHOLDER.test(String(env[k]).trim()));
  for (const k of dropped) delete env[k];
  return dropped;
}
// SITE_URL and PORTAL_URL go into emails to buyers. A host's temporary address left over from a move (…up.railway.app,
// …netlify.app) must never reach them: keep the path, use the real domain.
const TEMP_HOST = /(^|\.)(up\.railway\.app|netlify\.app)$/i;
function realAddress(env = process.env, home = "https://takekash.com") {
  const fixed = [];
  for (const k of ["SITE_URL", "PORTAL_URL"]) {
    let u; try { u = new URL(env[k]); } catch { continue; }
    if (TEMP_HOST.test(u.hostname)) { env[k] = home + (u.pathname + u.search).replace(/\/$/, ""); fixed.push(k); }
  }
  return fixed;
}
module.exports = { clean, dropPlaceholders, realAddress };
