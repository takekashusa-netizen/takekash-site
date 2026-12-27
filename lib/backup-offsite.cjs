// The second home of the live site's backup: the owner's Google Drive, so losing the Railway account does not lose the backups too.
// drive-backup/Code.gs runs in the owner's Google account, asks for the newest proven copy, saves it and sends back the SHA-256 that Google
// computed for the file it holds. A copy counts only when that matches the one this site opened and checked. The file is always encrypted.
const live = require("./backup-live.cjs"), S3 = require("./s3.cjs");
const STALE_H = 48, LINK_S = 1800, KEY = "backups/latest.tkb";
function bucket(env) {   // same choice as scripts/railway-boot.mjs
  const c = env.BACKUP_ENDPOINT ? { endpoint: env.BACKUP_ENDPOINT, bucket: env.BACKUP_BUCKET, region: env.BACKUP_REGION || "auto", accessKeyId: env.BACKUP_KEY_ID, secretAccessKey: env.BACKUP_SECRET }
    : { endpoint: env.MOVE_ENDPOINT, bucket: env.MOVE_BUCKET, region: env.MOVE_REGION || "auto", accessKeyId: env.MOVE_KEY_ID, secretAccessKey: env.MOVE_SECRET };
  return c.endpoint && c.bucket && c.accessKeyId && c.secretAccessKey ? c : null;
}
const state = async (store) => (await store.get("state", { type: "json" })) || null;
// What the Drive script should copy now: a link to the encrypted file that stops working after 30 minutes.
async function next(store, { env = process.env, backup = live.read(), now = Date.now() } = {}) {
  const s = live.summary(backup, now), c = bucket(env);
  if (!c || !s || !s.at || !backup.sha256 || s.failed || Date.parse(backup.verifiedAt || "") < Date.parse(s.at)) return { ready: false };
  const have = await state(store); if (have && have.sha256 === backup.sha256) return { ready: true, upToDate: true, sha256: backup.sha256 };
  return { ready: true, sha256: backup.sha256, bytes: backup.bytes, name: `takekash-site-${s.at.slice(0, 16).replace(":", "")}.tkb`, url: S3.presign(c, "GET", KEY, { expires: LINK_S, now }) };
}
async function done(store, body, { backup = live.read(), now = Date.now() } = {}) {
  const old = (await state(store)) || {}, at = new Date(now).toISOString();
  if (body.error) { await store.setJSON("state", { ...old, error: String(body.error).replace(/https?:\/\/\S+/g, "[link]").slice(0, 200), errorAt: at }); return { ok: true }; }
  if (!backup || !backup.sha256 || body.sha256 !== backup.sha256 || body.bytes !== backup.bytes) return { ok: false, error: "copy does not match the checked backup" };
  await store.setJSON("state", { at, sha256: body.sha256, bytes: body.bytes, files: backup.files, copies: Number(body.copies) || 1, error: "" });
  return { ok: true };
}
// Nothing to report until the first copy or the first error, so a site without the script stays quiet.
function problems(s, now = Date.now()) {
  if (!s) return []; const h = Math.round((now - Date.parse(s.at || "")) / 3600e3);
  if (h <= STALE_H) return [];
  return [{ id: "offsite-backup", text: `${s.at ? `No new copy of the site backup has reached your Google Drive for ${h} hours.` : "The site backup has not reached your Google Drive yet."}${s.error ? ` Last error: ${s.error}.` : ""} Open script.google.com, project "TakeKash Drive backup", and run setup again.` }];
}
module.exports = { next, done, state, problems, bucket, STALE_H };
