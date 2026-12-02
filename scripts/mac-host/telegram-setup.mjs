// One command to finish the Telegram owner agent on the Mac. You only do two things by hand:
//   1. In Telegram, message @BotFather: /newbot, pick a name, copy the token.
//   2. Put TELEGRAM_BOT_TOKEN=<token> in ~/.takekash/site.env, open your new bot in Telegram and send it /start.
// Then run:  node scripts/mac-host/telegram-setup.mjs
// It makes the webhook secret, finds your chat id from the /start you sent, writes both into site.env (the token
// is never printed), registers https://takekash.com/api/agent-bot with Telegram and restarts the site.
// Safe to re-run: keeps an existing secret and chat id. Options: --site <url>, --no-restart.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import { execFileSync } from "child_process";

const ENV = process.env.TAKEKASH_ENV || path.join(os.homedir(), ".takekash", "site.env");
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const SITE = (opt("--site") || "https://takekash.com").replace(/\/$/, "");

export function parseEnv(text) {
  const out = {};
  for (const l of String(text).split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
  return out;
}
// Set or replace KEY=value lines, keep every other line (comments included) as it was.
export function setEnv(text, vals) {
  const lines = String(text || "").split("\n"), seen = new Set();
  const outLines = lines.map((l) => { const m = l.match(/^\s*([A-Z0-9_]+)\s*=/); if (m && m[1] in vals) { seen.add(m[1]); return `${m[1]}=${vals[m[1]]}`; } return l; });
  while (outLines.length && outLines[outLines.length - 1] === "") outLines.pop();
  for (const [k, v] of Object.entries(vals)) if (!seen.has(k)) outLines.push(`${k}=${v}`);
  return outLines.join("\n") + "\n";
}
// The private chat that sent /start (or any message) to the bot, newest first.
export function chatFromUpdates(updates = []) {
  for (const u of [...updates].reverse()) {
    const m = u.message || u.edited_message;
    if (m && m.chat && m.chat.type === "private") return { id: String(m.chat.id), name: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(" ") || m.chat.username || "" };
  }
  return null;
}
export const validToken = (t) => /^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(String(t || ""));

async function tg(token, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
  return j.result;
}

async function main() {
  if (!fs.existsSync(ENV)) { console.error(`No ${ENV}. Create it and add TELEGRAM_BOT_TOKEN=<token from @BotFather>.`); process.exit(2); }
  const text = fs.readFileSync(ENV, "utf8"), env = parseEnv(text), token = env.TELEGRAM_BOT_TOKEN;
  if (!validToken(token)) { console.error(`TELEGRAM_BOT_TOKEN is missing or not a BotFather token in ${ENV}.`); process.exit(2); }
  const me = await tg(token, "getMe");
  console.log(`bot: @${me.username}`);
  const vals = {};
  vals.TELEGRAM_WEBHOOK_SECRET = /^[A-Za-z0-9_-]{32,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET || "") ? env.TELEGRAM_WEBHOOK_SECRET : crypto.randomBytes(32).toString("base64url");
  let chat = env.TELEGRAM_OWNER_CHAT_ID ? { id: env.TELEGRAM_OWNER_CHAT_ID, name: "(kept)" } : null;
  if (!chat) {
    await tg(token, "deleteWebhook", { drop_pending_updates: false });   // getUpdates only works with no webhook set
    chat = chatFromUpdates(await tg(token, "getUpdates", { limit: 100, timeout: 0 }));
    if (!chat) { console.error(`No message found. Open https://t.me/${me.username} in Telegram, send /start, then run this again.`); process.exit(3); }
  }
  vals.TELEGRAM_OWNER_CHAT_ID = chat.id;
  fs.writeFileSync(ENV, setEnv(text, vals), { mode: 0o600 }); fs.chmodSync(ENV, 0o600);
  console.log(`owner chat: ${chat.id} ${chat.name}`.trim());
  console.log(`saved TELEGRAM_WEBHOOK_SECRET and TELEGRAM_OWNER_CHAT_ID in ${ENV}`);
  if (!args.includes("--no-restart")) {
    try { execFileSync("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/com.takekash.site`]); console.log("site restarted"); await new Promise((r) => setTimeout(r, 8000)); }
    catch { console.log("could not restart the site service; restart it yourself, then run this again"); }
  }
  await tg(token, "setWebhook", { url: `${SITE}/api/agent-bot`, secret_token: vals.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message", "edited_message"], drop_pending_updates: true });
  const info = await tg(token, "getWebhookInfo");
  console.log(`webhook: ${info.url}${info.last_error_message ? ` (last error: ${info.last_error_message})` : ""}`);
  console.log(`Done. Send /status to @${me.username}.`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
