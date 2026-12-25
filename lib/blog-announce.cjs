// Announce new blog posts on the owner's accounts through TakeKash Social (lib/social.cjs):
// one post per day, scheduled for 17:00 UTC (11 AM Central). Social emails the ready-to-paste caption
// when it's due (it never holds network passwords). Store "social": blog-announced:<slug>.
// X, Threads, LinkedIn and Facebook go out by themselves through our own post queue (lib/xqueue.cjs) when that network is connected.
const social = require('./social.cjs');
const xq = require('./xqueue.cjs');
const SITE = 'https://takekash.com';
const PLATFORMS = ['facebook'];
const AUTO = ['x', 'threads', 'linkedin', 'facebook'];   // posted unattended by the queue, only if connected

function caption(p) {
  const url = `${SITE}/blog/${p.slug}?utm_source=social&utm_medium=blog_announce`;
  const tags = (p.tags || []).slice(0, 2).map((t) => '#' + String(t).replace(/[^a-z0-9]/gi, '')).filter((t) => t.length > 1).join(' ');
  let title = p.title;
  const room = 280 - 'New post: '.length - url.length - 1 - (tags ? tags.length + 1 : 0);
  if (title.length > room) title = title.slice(0, room - 1).replace(/\s+\S*$/, '') + '…';
  return `New post: ${title}\n${url}${tags ? '\n' + tags : ''}`;
}

function slotFor(now) {
  const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 17, 0));
  if (t <= now) t.setUTCDate(t.getUTCDate() + 1);
  return t;
}

// posts: [{slug,title,date,tags,draft}] newest first or any order. Queues at most `max` per run, oldest unannounced first.
async function run(store, posts, now = new Date(), max = 1, { env = null } = {}) {
  const today = now.toISOString().slice(0, 10);
  const todo = [];
  for (const p of posts.filter((x) => !x.draft && x.date <= today).sort((a, b) => a.date.localeCompare(b.date) || a.slug.localeCompare(b.slug))) {
    if (!(await store.get(`blog-announced:${p.slug}`, { type: 'json' }))) todo.push(p);
  }
  const queued = [];
  for (const p of todo.slice(0, max)) {
    const at = slotFor(now);
    // When the queue can post to Facebook itself, no "paste this" reminder is made (it would post the blog twice).
    const byHand = !(env && (await xq.authStatus(store, env, 'facebook')).connected);
    const post = byHand ? (await social.upsert(store, { platforms: PLATFORMS, caption: caption(p), title: p.title, account: 'takekashgaming', scheduledAt: at.toISOString(), schedule: true, contentId: `blog:${p.slug}` }, now)).post : null;
    const auto = [];
    if (env) for (const pl of AUTO) {
      if (!(await xq.authStatus(store, env, pl)).connected) continue;
      await xq.seed(store, [{ id: `blog-${pl}-${p.slug}`.slice(0, 60), platform: pl, text: caption(p).replace('utm_source=social', `utm_source=${pl}`), at: at.toISOString(), label: `Blog: ${p.title}`.slice(0, 80) }]);
      auto.push(pl);
    }
    await store.setJSON(`blog-announced:${p.slug}`, { postId: post?.id || null, auto, at: now.toISOString() });
    queued.push(p.slug);
  }
  return { queued, waiting: todo.length - queued.length };
}
module.exports = { caption, slotFor, run, PLATFORMS, AUTO };
