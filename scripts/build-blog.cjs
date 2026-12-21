#!/usr/bin/env node
// Renders the blog from content/blog/<slug>.json into blog/<slug>/index.html, blog/index.html (newest first),
// blog/feed.xml (RSS) and merges the URLs into sitemap.xml (never removes other entries).
// Post JSON: { slug, title, description, date: "YYYY-MM-DD", tags: [], body: "<html>", draft?: true }
// Body tokens: {{AD}} ad slot, {{CLUB}} Clip Club call to action, {{GEAR}} deals call to action.
// Usage: node scripts/build-blog.cjs           (build)
//        node scripts/build-blog.cjs --check   (validate only, exit 1 on problems)
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://takekash.com';
const DIR = path.join(ROOT, 'content/blog');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const xesc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const human = (d) => { const [y, m, day] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${day}, ${y}`; };
const rfc822 = (d) => new Date(d + 'T14:00:00Z').toUTCString();

function load(dir = DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

// Problems that would publish a broken or unsafe page.
function validate(p) {
  const out = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug || '')) out.push('slug must be lowercase-words-with-dashes');
  if (p.file && p.file !== `${p.slug}.json`) out.push(`file name must be ${p.slug}.json`);
  if (!p.title || p.title.length > 110) out.push('title required, max 110 chars');
  if (!p.description || p.description.length < 70 || p.description.length > 170) out.push('description must be 70-170 chars');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) out.push('date must be YYYY-MM-DD');
  if (!p.body || p.body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length < 400) out.push('body must be at least 400 words');
  if (/<script|on\w+\s*=|javascript:/i.test(p.body || '')) out.push('no scripts or inline handlers in body');
  if (/google\.com\/url/i.test(p.body || '')) out.push('no google.com/url wrapped links');
  if (/amazon\.com/i.test(p.body || '') && !/data-q=/.test(p.body)) out.push('use data-q buy buttons for Amazon links (tag added automatically)');
  if (!/<h2>/.test(p.body || '')) out.push('body needs <h2> sections');
  return out;
}

function related(p, all, n = 3) {
  const score = (q) => (q.tags || []).filter((t) => (p.tags || []).includes(t)).length;
  return all.filter((q) => q.slug !== p.slug).sort((a, b) => score(b) - score(a) || b.date.localeCompare(a.date)).slice(0, n);
}

function page(tpl, { title, desc, urlPath, ld, body, suffix, headExtra = '' }) {
  return tpl.replace('%%TITLE%%', esc(title)).replace('%%DESC%%', esc(desc)).replace(/%%PATH%%/g, urlPath)
    .replace('%%LD%%', `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`)
    .replace('%%SUFFIX%%', suffix).replace('%%HEADEXTRA%%', headExtra)
    .split('%%TITLE%%').join(esc(title)).split('%%DESC%%').join(esc(desc)).replace('%%BODY%%', () => body);
}

function build({ root = ROOT, write = true } = {}) {
  // per-post share image from scripts/blog-og.py when it exists, otherwise the shared guides image
  const ogFor = (p) => fs.existsSync(path.join(root, 'og/blog', `${p.slug}.png`)) ? `${SITE}/og/blog/${p.slug}.png` : `${SITE}/og/guides.png`;
  const tpl = fs.readFileSync(path.join(root, 'scripts/blog-template.html'), 'utf8');
  const blocks = JSON.parse(fs.readFileSync(path.join(root, 'content/blog/_blocks.json'), 'utf8'));
  const posts = load(path.join(root, 'content/blog')).filter((p) => !p.draft);
  const problems = posts.flatMap((p) => validate(p).map((m) => `${p.file}: ${m}`));
  const slugs = posts.map((p) => p.slug); slugs.forEach((s, i) => { if (slugs.indexOf(s) !== i) problems.push(`duplicate slug ${s}`); });
  if (problems.length || !write) return { posts, problems, files: [] };
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
  const fill = (s) => s.replace(/\{\{(AD|CLUB|GEAR)\}\}/g, (_, k) => blocks[k]);
  const files = [];
  const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); files.push(rel); };
  const card = (q) => `<a class="card" href="/blog/${q.slug}"><b>${esc(q.title)}</b><span>${esc(q.description)}</span></a>`;
  for (const p of posts) {
    const urlPath = `/blog/${p.slug}`;
    const ld = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.description, datePublished: p.date, dateModified: p.updated || p.date,
      author: { '@type': 'Organization', name: 'TakeKash Gaming', url: `${SITE}/watch` }, publisher: { '@type': 'Organization', name: 'TakeKash', logo: { '@type': 'ImageObject', url: `${SITE}/icon-512.png` } },
      image: ogFor(p), mainEntityOfPage: SITE + urlPath, keywords: (p.tags || []).join(', ') };
    const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Blog', item: `${SITE}/blog` }, { '@type': 'ListItem', position: 2, name: p.title, item: SITE + urlPath }] };
    const rel = related(p, posts);
    const body = `<div class="k">TAKEKASH BLOG</div><h1>${esc(p.title)}</h1><p class="meta">By TakeKash Gaming · ${human(p.updated || p.date)}</p>\n${fill(p.body)}` +
      (rel.length ? `\n<h2>Keep reading</h2>\n<div class="g">\n${rel.map(card).join('\n')}\n</div>\n` : '');
    put(`blog/${p.slug}/index.html`, page(tpl, { title: p.title, desc: p.description, urlPath, ld: { '@context': 'https://schema.org', '@graph': [{ ...ld, '@context': undefined }, { ...crumbs, '@context': undefined }] }, body, suffix: ' | TakeKash Blog' }).split(`${SITE}/og/guides.png`).join(ogFor(p)).replace('<meta property="og:type" content="article">', '<meta property="og:type" content="article"><meta property="og:url" content="' + SITE + urlPath + '">'));
  }
  const idxTitle = 'TakeKash Blog: grow your stream'; const idxDesc = 'Growth playbooks, stream title ideas and community tips for small streamers and creators, from TakeKash Gaming.';
  put('blog/index.html', page(tpl, { title: idxTitle, desc: idxDesc, urlPath: '/blog', suffix: '',
    ld: { '@context': 'https://schema.org', '@type': 'Blog', name: idxTitle, url: `${SITE}/blog`, blogPost: posts.slice(0, 20).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}/blog/${p.slug}`, datePublished: p.date })) },
    headExtra: '<link rel="alternate" type="application/rss+xml" title="TakeKash Blog" href="/blog/feed.xml">',
    body: `<div class="k">TAKEKASH BLOG</div><h1>Grow your stream from zero.</h1><p class="lede">Playbooks and ideas from a working streamer. New posts every week. Looking for gear? See the <a href="/guides">buying guides</a>.</p>\n<div class="g">\n${posts.map(card).join('\n')}\n</div>\n${blocks.CLUB}` }));
  put('blog/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>TakeKash Blog</title><link>${SITE}/blog</link><description>${xesc(idxDesc)}</description>` +
    posts.slice(0, 30).map((p) => `<item><title>${xesc(p.title)}</title><link>${SITE}/blog/${p.slug}</link><guid>${SITE}/blog/${p.slug}</guid><description>${xesc(p.description)}</description><pubDate>${rfc822(p.date)}</pubDate></item>`).join('') +
    '</channel></rss>\n');
  // "Latest from the blog" on /guides, between <!--blog-latest--> markers
  const gi = path.join(root, 'guides/index.html');
  if (fs.existsSync(gi)) {
    const g = fs.readFileSync(gi, 'utf8'); const m = g.match(/<!--blog-latest-->[\s\S]*?<!--\/blog-latest-->/);
    if (m) {
      const block = `<!--blog-latest--><h2 style="margin-top:34px">Latest from the blog</h2>\n<div class="g">\n${posts.slice(0, 3).map(card).join('\n')}\n</div>\n<p><a href="/blog">All blog posts →</a></p><!--/blog-latest-->`;
      if (m[0] !== block) { fs.writeFileSync(gi, g.replace(m[0], () => block)); files.push('guides/index.html'); }
    }
  }
  // sitemap: add missing blog URLs, refresh their lastmod; leave everything else untouched
  const smFile = path.join(root, 'sitemap.xml'); let sm = fs.readFileSync(smFile, 'utf8');
  const latest = posts.reduce((m, p) => ((p.updated || p.date) > m ? p.updated || p.date : m), '0000');
  for (const [loc, mod] of [[`${SITE}/blog`, latest], ...posts.map((p) => [`${SITE}/blog/${p.slug}`, p.updated || p.date])]) {
    const re = new RegExp(`<url><loc>${loc.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}</loc><lastmod>[^<]*</lastmod></url>`);
    const entry = `<url><loc>${loc}</loc><lastmod>${mod}</lastmod></url>`;
    sm = re.test(sm) ? sm.replace(re, entry) : sm.replace('</urlset>', `  ${entry}\n</urlset>`);
  }
  fs.writeFileSync(smFile, sm); files.push('sitemap.xml');
  return { posts, problems, files };
}

module.exports = { load, validate, related, build };
if (require.main === module) {
  const r = build({ write: !process.argv.includes('--check') });
  if (r.problems.length) { console.error(r.problems.join('\n')); process.exit(1); }
  console.log(`blog: ${r.posts.length} posts${r.files.length ? `, wrote ${r.files.length} files` : ' valid'}`);
}
