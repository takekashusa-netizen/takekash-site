// Tests every buy button from click to delivery once a day, and every hour while one is broken (lib/buy-check.cjs).
import { getStore } from "@netlify/blobs";
import buy from "../../lib/buy-check.cjs";
export default async () => {
  const store = getStore("health"), last = await store.get("buy-check", { type: "json" }); if (!buy.due(last)) return;
  const up = process.uptime(); if (up < 180) await new Promise((r) => setTimeout(r, (180 - up) * 1000));   // just deployed: let the old copy finish closing first
  const r = await buy.run({ files: getStore("ebook-files") }); await store.setJSON("buy-check", r);
  console.log(`[buy-check] ${r.links} payment links, ${r.live} confirmed on. ${r.problems.length ? "PROBLEMS: " + r.problems.map((p) => `${p.id} (${p.text})`).join(" | ") : "all buy buttons work"}${r.notes.length ? ". " + r.notes.join("; ") : ""}`);
};
export const config = { schedule: "22 * * * *" };   // before health-run (:37), so its email has the fresh result
