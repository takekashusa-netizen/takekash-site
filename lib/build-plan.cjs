// Turns a custom-build request (what they need + budget + timeline) into a scoped plan and a price range.
// Prices are starting ranges from the public /build page; the owner confirms the final quote in a personal reply.
const KINDS = {
  "Landing page": { from: 300, to: 750, days: "3–5 days", parts: ["One fast, mobile-first page with your copy, images and a contact or checkout button", "Basic SEO: title, description, share image, sitemap", "Hosting set up on your domain"] },
  "Business website": { from: 750, to: 2500, days: "1–2 weeks", parts: ["Up to 6 pages (home, services, about, contact and more)", "Contact form, booking or payment links wired in", "SEO setup, analytics and Google Search Console"] },
  "Online store": { from: 1200, to: 3500, days: "2–3 weeks", parts: ["Product pages with Stripe checkout (you keep the profit, no store-builder monthly fee)", "Order emails to you and your buyer", "Discount codes and shipping settings"] },
  "Bot or automation": { from: 400, to: 1500, days: "3–7 days", parts: ["A bot or automation that does the repetitive work (Discord, Twitch, email, spreadsheets, forms)", "Runs on its own on a schedule or when something happens", "A short how-to so you can run it yourself"] },
  "Web app or dashboard": { from: 2500, to: 8000, days: "2–6 weeks", parts: ["Logins, a database and the screens your users need", "Admin view for you", "Built in stages so you see it working early"] },
  "Mobile app": { from: 4000, to: 12000, days: "4–8 weeks", parts: ["iPhone and Android from one codebase", "App Store and Google Play submission help", "Push notifications and in-app payments if needed"] },
  "AI tool or chatbot": { from: 600, to: 3000, days: "1–2 weeks", parts: ["An AI assistant trained on your info (FAQ, products, docs)", "On your site, Discord or text", "Hands off to you when it can't answer"] },
  "Fix or update my code": { from: 150, to: 900, days: "1–3 days", parts: ["We find the bug or make the change", "Tested before handoff", "A plain-English note on what changed"] },
};
const CARE = 100; // optional monthly hosting + updates
function kindOf(t) { return KINDS[t] ? t : "Not sure yet"; }
function fmt(n) { return "$" + Number(n).toLocaleString("en-US"); }
function budgetMax(b) {
  const m = String(b || "").replace(/,/g, "").match(/\$(\d+)\s*(?:–|-|to)\s*\$?(\d+)|\$(\d+)\+|Under \$(\d+)/i);
  if (!m) return null;
  return Number(m[2] || m[3] || m[4]);
}
function plan(r) {
  const kind = kindOf(r.type), who = r.company || r.name || "you";
  const k = KINDS[kind];
  if (!k) {
    return { kind, headline: `A custom build plan for ${who}`, price: "Quoted after a quick look",
      lines: ["Tell us the problem in one or two sentences and we'll pick the cheapest way to solve it: a page, a bot, an app or a fix.", "You get a fixed price before any work starts.", "50% to start, 50% when you approve the finished build."],
      timeline: "Depends on scope", care: CARE, fitsBudget: null };
  }
  const max = budgetMax(r.budget);
  const fitsBudget = max == null ? null : max >= k.from;
  const lines = [...k.parts, "Fixed price agreed up front. 50% to start, 50% when you approve the finished build.", "You own the code and the accounts. Nothing is locked to us."];
  if (r.rush) lines.push("Rush: we start within 24 hours (+25%).");
  return { kind, headline: `${kind} for ${who}`, price: `${fmt(k.from)}–${fmt(k.to)}`, from: k.from, to: k.to, lines, timeline: k.days, care: CARE, fitsBudget };
}
module.exports = { plan, KINDS, CARE, budgetMax };
