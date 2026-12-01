// node tests/partners-board.test.mjs — partner leaderboard: hidden under 3 partners, first names only, orders counted
import partners from "../lib/partners.cjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); },
  list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const s = mem();
const mk = (code, name, n) => ({ code, email: code + "@x.test", name, kind: "affiliate", visits: 0, orders: Array.from({ length: n }, (_, i) => ({ id: code + i })) });
await s.setJSON("p:A1", mk("A1", "maria lopez", 2)); await s.setJSON("p:B2", mk("B2", "Sam", 0));
let b = await partners.board(s);
ok(b.shown === false && b.partners.length === 0, "hidden with two partners");
await s.setJSON("p:C3", mk("C3", "", 1));
b = await partners.board(s);
ok(b.shown === true && b.partners.length === 2, "shown at three partners; partners with no orders left out");
ok(b.partners[0].name === "Maria" && b.partners[0].orders === 2, "first name only, capitalised, sorted by orders");
ok(b.partners[1].name === "Partner" && b.partners[1].orders === 1, "blank name shows as Partner");
ok(!JSON.stringify(b).includes("lopez") && !JSON.stringify(b).includes("@"), "no surnames or emails leak");
console.log(`\n${pass} checks passed`);
// owed-rewards CSV for the monthly settlement
const csvPartners = [{ code: "A1", name: 'Maria "M" Lopez', email: "m@x.test", kind: "affiliate", orders: [{ id: "o1", reward: "commission: owed", amount: 4999, at: "2026-11-02T00:00:00Z" }, { id: "o2", reward: "commission: done", amount: 1000, at: "2026-11-03T00:00:00Z" }] }];
const csv = partners.owedCsv(csvPartners).trim().split("\n");
ok(csv.length === 2 && csv[1].includes('"o1"') && !csv[1].includes("o2"), "CSV lists only rewards still owed");
ok(csv[1].includes('"49.99"') && csv[1].includes('"Maria ""M"" Lopez"'), "amount in dollars, quotes escaped");
console.log(`\n${pass} checks passed (with CSV)`);
