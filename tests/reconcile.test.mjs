// node tests/reconcile.test.mjs — partner payouts: every partner order has a credit, and every credit has an order
import reconcile from "../lib/reconcile.cjs";
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const orders = [{ id: "order:a", partner: "AB12" }, { id: "order:b", partner: "CD34" }, { id: "order:c" }];
const partnerList = [{ code: "AB12", orders: [{ id: "order:a", kind: "paid_order" }] }, { code: "CD34", orders: [] }];
let r = reconcile.compare({ orders, partnerList });
ok(!r.ok && r.missingCredit.length === 1 && r.missingCredit[0].id === "order:b", "a paid order with no credit is reported");
ok(r.matched === 1, "matched orders counted (the partner-less order is ignored)");
r = reconcile.compare({ orders: [{ id: "order:a", partner: "AB12" }], partnerList: [{ code: "AB12", orders: [{ id: "order:a", kind: "paid_order" }, { id: "order:zz", kind: "paid_order" }] }] });
ok(r.unknownCredit.length === 1 && r.unknownCredit[0].id === "order:zz", "a credit with no order is reported");
ok(reconcile.compare({ orders: [{ id: "order:a", partner: "AB12" }], partnerList: [{ code: "AB12", orders: [{ id: "order:a", kind: "paid_order" }] }] }).ok, "all matched: ok");
ok(reconcile.compare({ orders: [{ id: "order:a", partner: "XX11" }], partnerList: [{ code: "AB12", orders: [{ id: "order:a", kind: "paid_order" }] }] }).missingCredit.length === 1, "credit on the wrong partner is a mismatch");
console.log(`\n${pass} checks passed`);
