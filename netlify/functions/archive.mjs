// GET /api/archive (owner only): every archived day. ?format=csv for a spreadsheet; ?from=&to= (YYYY-MM-DD) to narrow.
import { getStore } from "@netlify/blobs";
import archive from "../../lib/archive.cjs";
import access from "../../lib/seo/access.cjs";
export default async (req) => {
  await access.ensureSigningSecret(getStore("keys"));
  const auth = req.headers.get("authorization") || "";
  const email = auth.startsWith("Bearer ") ? access.verifyToken(auth.slice(7), process.env) : null;
  if (!email || !access.isOwner(email, process.env)) return new Response(JSON.stringify({ error: "Owner only" }), { status: 401, headers: { "Content-Type": "application/json" } });
  const u = new URL(req.url), rows = await archive.all(getStore("archive"), { from: u.searchParams.get("from") || undefined, to: u.searchParams.get("to") || undefined });
  if (u.searchParams.get("format") === "csv") return new Response(archive.toCSV(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="takekash-analytics.csv"', "Cache-Control": "no-store" } });
  return new Response(JSON.stringify({ days: rows.length, rows }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
};
export const config = { path: ["/api/archive"] };
