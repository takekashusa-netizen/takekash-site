// IndexNow: tell Bing, Yandex and other IndexNow engines which sitemap URLs are new or changed,
// so fresh guides and blog posts get crawled in hours instead of weeks.
// Pure helpers are exported for tests; submit() does the network call.
const KEY = '04610a11465b9b57aac2d689902c66b4';   // served at /<KEY>.txt (repo root file)
const HOST = 'takekash.com';

// [{loc, lastmod}] from sitemap XML; only takekash.com URLs.
function parseSitemap(xml) {
  const out = [];
  const re = /<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g;
  let m;
  while ((m = re.exec(String(xml)))) if (m[1].startsWith('https://' + HOST + '/') || m[1] === 'https://' + HOST) out.push({ loc: m[1], lastmod: m[2] || '' });
  return out;
}

// URLs whose lastmod differs from what we last submitted. seen: {loc: lastmod}
function changed(entries, seen) {
  return entries.filter((e) => !seen || seen[e.loc] !== e.lastmod).map((e) => e.loc);
}

function payload(urls) {
  return { host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls.slice(0, 10000) };
}

async function submit(urls, fetchImpl = fetch) {
  if (!urls.length) return { status: 0, sent: 0 };
  const r = await fetchImpl('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(payload(urls)) });
  return { status: r.status, sent: urls.length };
}

module.exports = { KEY, HOST, parseSitemap, changed, payload, submit };
