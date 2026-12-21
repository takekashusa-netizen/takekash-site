// Weekly blog digest for Growth Kit subscribers (TakeKash Lists, list "creator-kit"):
// posts published in the last 7 days, sent once per ISO week. Nothing new = nothing sent.
const SITE = 'https://takekash.com';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function weekKey(now) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear(), w = Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
function recent(posts, now, days = 7) {
  const from = new Date(now.getTime() - days * 864e5).toISOString().slice(0, 10), to = now.toISOString().slice(0, 10);
  return posts.filter((p) => !p.draft && p.date > from && p.date <= to).sort((a, b) => b.date.localeCompare(a.date));
}
function email(posts) {
  const subject = posts.length === 1 ? `New on the blog: ${posts[0].title}` : `${posts.length} new posts to grow your stream`;
  const items = posts.map((p) => `<p style="margin:0 0 16px"><a href="${SITE}/blog/${p.slug}?utm_source=email&utm_medium=digest" style="font-size:17px;font-weight:700;color:#E8452F;text-decoration:none">${esc(p.title)}</a><br><span style="color:#444">${esc(p.description)}</span></p>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;font-size:15px;line-height:1.5;color:#111"><p>Hey {{first_name}},</p><p>Here's what's new this week on the TakeKash blog:</p>${items}` +
    `<p>Want your streams turned into clips for you? <a href="${SITE}/clip-studio?utm_source=email&utm_medium=digest#club">Clip Club starts at $5 a month</a>, and your first 3 clips are free.</p><p>TakeKash Gaming</p></div>`;
  return { subject, html };
}
async function run(store, posts, send, now = new Date()) {
  const wk = weekKey(now);
  if (await store.get(`digest:${wk}`, { type: 'json' })) return { skipped: 'already sent', week: wk };
  const fresh = recent(posts, now);
  if (!fresh.length) return { skipped: 'no new posts', week: wk };
  const { subject, html } = email(fresh);
  const r = await send(subject, html);
  await store.setJSON(`digest:${wk}`, { at: now.toISOString(), posts: fresh.map((p) => p.slug), sent: r && r.sent });
  return { week: wk, posts: fresh.length, sent: r && r.sent };
}
module.exports = { weekKey, recent, email, run };
