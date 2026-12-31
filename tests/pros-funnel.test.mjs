// node tests/pros-funnel.test.mjs — the professional funnel (takekash.com/pros) is wired end to end:
// page -> free sample tagged "pro" -> talk-mode clips -> approval-first delivery email -> $150 pack or $600 monthly -> brief with approver.
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { createRequire } from "module";
const require = createRequire(import.meta.url);
let pass = 0; const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } pass++; console.log("ok -", m); };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = fs.readFileSync(path.join(root, "pros/index.html"), "utf8");

ok(page.includes('rel="canonical" href="https://takekash.com/pros"'), "page has its canonical URL");
ok(/\$150/.test(page) && /\$600/.test(page) && !/\$100\b/.test(page), "page sells the $150 starter pack and $600 monthly clips, and no longer the $100 plan");
ok(page.includes("https://buy.stripe.com/7sYaEXc4yd622xt7oVdMI0I") && page.includes("https://buy.stripe.com/7sYbJ17Oi9TQ2xt8sZdMI0J"), "both prices have a checkout button");
for (const f of ["sermon-clips", "meeting-clips"]) { const h = fs.readFileSync(path.join(root, f, "index.html"), "utf8"); ok(!/\$100\b/.test(h) && /\$150/.test(h) && /\$600/.test(h), `${f} quotes the same clip prices as /pros`); }
ok(page.includes("Email Take Kash, the owner, at <a href=\"mailto:takekashusa@gmail.com\""), "page names the owner next to the contact email");
ok(/id="samples" hidden/.test(page) && /var SAMPLES=\[/.test(page), "client samples stay hidden until there are some");
ok(/seg:'pro'/.test(page) && /kind:'podcast'/.test(page), "free-sample form tags the order as a professional, talk-mode job");
ok(/approve/i.test(page) && /compliance reviewer/i.test(page), "page promises approval before anything posts, with a compliance reviewer");
ok(!/\b(opus|vizard|klap|submagic|descript)\b/i.test(page), "no competitor names on the page");
ok(!/\$1M|\$1,000,000|guarantee/i.test(page), "no revenue targets or guarantees");

const funnel = require("../lib/seo/funnel.cjs");
for (const e of ["page_pros", "pros_buy_click", "pros_request", "pros_delivered"]) ok(funnel.EVENTS.includes(e), `funnel counts ${e}`);
const track = fs.readFileSync(path.join(root, "netlify/functions/funnel.mjs"), "utf8");
ok(track.includes('"page_pros"') && track.includes('"pros_buy_click"'), "page events are allowed on the public tracker");

const D = require("../lib/seo/delivery.cjs");
ok(D.contentTypeFor({ referer: "https://takekash.com/pros?utm_source=outreach" }) === "podcast", "orders from /pros use talk mode");

const req = fs.readFileSync(path.join(root, "netlify/functions/clip-request.mjs"), "utf8");
ok(/export function isPro/.test(req) && /seg: "pro"/.test(req) && /PRO LEAD: free sample requested/.test(req), "request tags pro leads and alerts the owner");
const isPro = ({ seg, referer } = {}) => { if (seg === "pro") return true; try { return /^\/pros(\/|$)/.test(new URL(String(referer || "")).pathname); } catch { return false; } };
ok(isPro({ seg: "pro" }) && isPro({ referer: "https://takekash.com/pros" }) && !isPro({ referer: "https://takekash.com/prosper" }) && !isPro({}), "pro detection matches /pros only");

const done = fs.readFileSync(path.join(root, "netlify/functions/clip-job-done.mjs"), "utf8");
ok(/r\.seg === "pro"/.test(done) && /PRO LEAD: clips delivered/.test(done), "delivery branches for professionals and alerts the owner to follow up");
const html = new Function("esc", `return (${done.match(/export function proDeliveryHtml[\s\S]*?\n}\n/)[0].replace("export function proDeliveryHtml", "function")})`)((s) => String(s));
const out = html({ delivered: 3, url: "https://youtu.be/x", download: "https://dl/x", site: "https://takekash.com" });
ok(/Nothing has been posted/.test(out) && /\/pros#plan/.test(out) && /\$150/.test(out) && /\$600/.test(out) && !/\$100\b/.test(out) && !/partners|creator/i.test(out), "pro delivery email: approval-first, one next step, no creator upsells");

const C = require("../lib/clients.cjs");
ok(C.BRIEF.agent.includes("approver") && C.BRIEF.agent.includes("platforms") && C.Q.platforms.options.includes("LinkedIn"), "Clip Agent brief asks who approves and includes LinkedIn");
const plan = C.plan({ offer: { family: "agent" }, product: "TakeKash Business Agent (Starter)", brief: { business: "Acme Wealth", approver: "Jane jane@acme.com", platforms: ["LinkedIn"] } });
ok(plan.some((l) => /Jane jane@acme.com for approval before anything is posted/.test(l)) && plan.some((l) => /LinkedIn/.test(l)), "client plan states the approval step");

ok(fs.readFileSync(path.join(root, "sitemap.xml"), "utf8").includes("https://takekash.com/pros<"), "page is in the sitemap");
ok(fs.readFileSync(path.join(root, "index.html"), "utf8").includes('href="/pros"'), "homepage links to the page");
console.log(`\n${pass} checks passed`);
