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
module.exports = { clean };
