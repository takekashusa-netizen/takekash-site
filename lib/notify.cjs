// Owner push alerts on Telegram, alongside the alert emails. Off (no-op) until TELEGRAM_BOT_TOKEN and
// TELEGRAM_OWNER_CHAT_ID are set; a Telegram failure never blocks the email path.
async function telegram(env, text, { fetchImpl = fetch } = {}) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_OWNER_CHAT_ID) return { sent: false, reason: "not configured" };
  try {
    const r = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_OWNER_CHAT_ID, text: String(text).slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
    return { sent: r.ok, reason: r.ok ? null : `telegram ${r.status}` };
  } catch (e) { return { sent: false, reason: e.message }; }
}
module.exports = { telegram };
