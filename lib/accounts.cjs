// Several accounts per network on one browser session.
// s.accounts[pid] is the one in use (what posting and the queue read). s.saved[pid] = { [accountId]: account }
// holds the others, so every login lives in exactly one place and a renewed token is never left behind as a stale copy.
const without = (o, k) => { const c = { ...(o || {}) }; delete c[k]; return c; };

// A finished sign-in. A new account never pushes the one in use aside.
function add(s, pid, fresh) {
  const cur = s.accounts?.[pid];
  if (!cur || cur.id === fresh.id)
    return { used: true, s: { ...s, accounts: { ...s.accounts, [pid]: fresh }, saved: { ...s.saved, [pid]: without(s.saved?.[pid], fresh.id) } } };
  return { used: false, s: { ...s, saved: { ...s.saved, [pid]: { ...s.saved?.[pid], [fresh.id]: fresh } } } };
}

// Switch which account is in use. null when this session does not hold that account.
function use(s, pid, accountId) {
  const cur = s.accounts?.[pid];
  if (cur && String(cur.id) === accountId) return s;
  const next = Object.values(s.saved?.[pid] || {}).find((a) => String(a.id) === accountId);
  if (!next) return null;
  const rest = without(s.saved[pid], next.id);
  if (cur) rest[cur.id] = cur;
  return { ...s, accounts: { ...s.accounts, [pid]: next }, saved: { ...s.saved, [pid]: rest } };
}

// Remove one account (default: the one in use). Removing the one in use puts the next saved one in its place.
function remove(s, pid, accountId) {
  const cur = s.accounts?.[pid], id = accountId || String(cur?.id ?? "");
  if (cur && String(cur.id) === id) {
    const [promoted, ...others] = Object.values(s.saved?.[pid] || {});
    const accounts = without(s.accounts, pid);
    if (promoted) accounts[pid] = promoted;
    return { removed: cur, promoted: promoted || null, s: { ...s, accounts, saved: { ...s.saved, [pid]: Object.fromEntries(others.map((a) => [a.id, a])) } } };
  }
  const removed = Object.values(s.saved?.[pid] || {}).find((a) => String(a.id) === id);
  return { removed: removed || null, promoted: null, s: removed ? { ...s, saved: { ...s.saved, [pid]: without(s.saved[pid], removed.id) } } : s };
}

const list = (s, pid) => [s.accounts?.[pid], ...Object.values(s.saved?.[pid] || {})].filter(Boolean)
  .map((a) => ({ id: String(a.id), label: a.label || String(a.id), active: a === s.accounts?.[pid] }))
  .sort((a, b) => a.label.localeCompare(b.label));

module.exports = { add, use, remove, list };
