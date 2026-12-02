// The host serving takekash.com should follow GitHub main within minutes (Mac auto-publish every 10 min, Railway on
// every push). Alert when the served commit has differed from main for longer than GRACE_MIN. A short gap right
// after a push is normal; the first sighting of a gap is remembered in the health store so alerts are not early.
const GRACE_MIN = 45;
// store: health store; served: SITE_VERSION; main: newest main sha (null when GitHub is unreachable: no verdict).
async function check(store, { served, main }, now = Date.now()) {
  if (!served || !main || served === "unknown") return [];
  if (served === main) { await store.delete("behind:since").catch(() => {}); return []; }
  let since = await store.get("behind:since", { type: "json" });
  if (!since || since.main !== main && since.served !== served) { since = { at: new Date(now).toISOString(), served, main }; await store.setJSON("behind:since", since); }
  const min = Math.round((now - Date.parse(since.at)) / 60e3);
  if (min < GRACE_MIN) return [];
  return [{ id: "site-behind", text: `takekash.com is serving ${served}, but main is ${main} (behind for ${min} min). On the Mac: bash scripts/mac-host/auto-update.sh status` }];
}
async function mainSha(fetcher = fetch) {
  try {
    const r = await fetcher("https://api.github.com/repos/takekashusa-netizen/takekash-site/commits/main", { headers: { Accept: "application/vnd.github.sha", "User-Agent": "takekash-health" }, signal: AbortSignal.timeout(5000) });
    return r.ok ? (await r.text()).trim().slice(0, 7) : null;
  } catch { return null; }
}
module.exports = { GRACE_MIN, check, mainSha };
