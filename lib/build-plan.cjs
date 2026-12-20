// Turns a custom-build request (what they need + budget + timeline) into a scoped plan and a price range.
// Prices match the public /build page; the owner confirms the plan in a personal reply.
// Builds are sold monthly or annual only (no one-time prices, no deposits). Rule: a plan's monthly price is the
// old starting price divided by 10, so it pays back within 10 months; annual is 10x monthly (2 months free).
// Sites, fixes, bots and AI tools ride on plans that already exist: the $49 site plan and the $100 agent plan,
// and both are inside All-Access Annual ($997/yr).
const ALL_ACCESS = 997;
const KINDS = {
  "Landing page": { monthly: 49, annual: ALL_ACCESS, allAccess: true, days: "3–5 days", parts: ["One fast, mobile-first page with your copy, images and a contact or checkout button", "Basic SEO: title, description, share image, sitemap", "Hosting and updates included while you're subscribed"] },
  "Business website": { monthly: 49, annual: ALL_ACCESS, allAccess: true, days: "1–2 weeks", parts: ["Up to 6 pages (home, services, about, contact and more)", "Contact form, booking or payment links wired in", "SEO setup, analytics, hosting and updates included"] },
  "Online store": { monthly: 120, annual: 1200, days: "2–3 weeks", parts: ["Product pages with Stripe checkout (you keep the profit, no store-builder fee)", "Order emails to you and your buyer", "Discount codes, shipping settings, hosting and updates included"] },
  "Bot or automation": { monthly: 100, annual: ALL_ACCESS, allAccess: true, days: "3–7 days", parts: ["A Kash Bot that does the repetitive work (Discord, Twitch, email, spreadsheets, forms)", "Runs on its own on a schedule or when something happens", "Kept running and tuned every month, with a monthly report"] },
  "Web app or dashboard": { monthly: 250, annual: 2500, days: "2–6 weeks", parts: ["Logins, a database and the screens your users need", "Admin view for you", "Built in stages so you see it working early, then hosted and maintained"] },
  "Mobile app": { monthly: 400, annual: 4000, days: "4–8 weeks", parts: ["iPhone and Android from one codebase", "App Store and Google Play submission help", "Updates for new phone versions included"] },
  "AI tool or chatbot": { monthly: 100, annual: ALL_ACCESS, allAccess: true, days: "1–2 weeks", parts: ["An AI assistant trained on your info (FAQ, products, docs)", "On your site, Discord or text", "Hands off to you when it can't answer, tuned every month"] },
  "Fix or update my code": { monthly: 49, annual: ALL_ACCESS, allAccess: true, days: "1–3 days", parts: ["We find the bug or make the change, then keep it working on the site plan", "Tested before handoff", "A plain-English note on what changed"] },
};
const CARE = 49; // the site plan: hosting, updates and fixes
function kindOf(t) { return KINDS[t] ? t : "Not sure yet"; }
function fmt(n) { return "$" + Number(n).toLocaleString("en-US"); }
function budgetMax(b) {
  const m = String(b || "").replace(/,/g, "").match(/\$(\d+)\s*(?:–|-|to)\s*\$?(\d+)|\$(\d+)\+|Under \$(\d+)/i);
  if (!m) return null;
  return Number(m[2] || m[3] || m[4]);
}
function priceText(k) {
  return k.allAccess ? `${fmt(k.monthly)}/mo, or included in All-Access (${fmt(ALL_ACCESS)}/yr)` : `${fmt(k.monthly)}/mo or ${fmt(k.annual)}/yr`;
}
function plan(r) {
  const kind = kindOf(r.type), who = r.company || r.name || "you";
  const k = KINDS[kind];
  if (!k) {
    return { kind, headline: `A custom build plan for ${who}`, price: "Quoted after a quick look",
      lines: ["Tell us the problem in one or two sentences and we'll pick the cheapest plan that solves it: a page, a bot, an app or a fix.", "Monthly or annual only: no deposits and no one-time invoices.", `Or get everything with All-Access for ${fmt(ALL_ACCESS)} a year.`],
      timeline: "Depends on scope", care: CARE, fitsBudget: null };
  }
  const max = budgetMax(r.budget);
  const fitsBudget = max == null ? null : max >= k.monthly;
  const lines = [...k.parts, "Monthly or annual: no deposits, no one-time invoice. Annual gets 2 months free.", "You own the code and the accounts. Nothing is locked to us."];
  if (r.rush) lines.push("Rush: we start within 24 hours (+25% on the first month).");
  return { kind, headline: `${kind} for ${who}`, price: priceText(k), monthly: k.monthly, annual: k.annual, lines, timeline: k.days, care: CARE, fitsBudget };
}
module.exports = { plan, KINDS, CARE, ALL_ACCESS, budgetMax };
