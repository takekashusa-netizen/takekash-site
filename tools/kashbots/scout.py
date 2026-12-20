"""Scout, the lead-machine Kash Bot. Turns public business websites into clean, structured lead lists,
using our own self-hosted crawler (no paid lead databases). Businesses only, public business contact info only.

  kashbots scout "dentists in Rancho Cucamonga CA" 20
"""
import csv, datetime, os, sys
from pathlib import Path
from firecrawl import Firecrawl

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots")); DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
FIELDS = ["found", "query", "business", "website", "phone", "email", "city", "has_online_booking", "site_quality_notes"]
SCHEMA = {"type": "object", "properties": {
    "business": {"type": "string"}, "phone": {"type": "string"}, "email": {"type": "string", "description": "a public business address only"},
    "city": {"type": "string"}, "has_online_booking": {"type": "boolean"},
    "site_quality_notes": {"type": "string", "description": "one line: what is missing or broken on this site"}}}

def client():
    return Firecrawl(api_key=os.environ.get("SCOUT_KEY", "local"), api_url=os.environ.get("SCOUT_URL", "http://127.0.0.1:3002"))

def find(query: str, limit: int = 10):
    fc = client(); rows = []
    hits = fc.search(query, limit=limit)
    urls = [getattr(h, "url", None) or (h.get("url") if isinstance(h, dict) else None) for h in (getattr(hits, "web", None) or [])]
    seen = {r["website"] for r in read_all()}
    for url in [u for u in urls if u and u not in seen]:
        try:
            doc = fc.scrape(url, formats=[{"type": "json", "schema": SCHEMA}], only_main_content=True, timeout=45000)
            j = getattr(doc, "json", None) or {}
        except Exception as e:
            j = {"site_quality_notes": f"could not read: {type(e).__name__}"}
        rows.append({"found": datetime.date.today().isoformat(), "query": query, "website": url, **{k: j.get(k, "") for k in FIELDS[3:] if k != "website"}, "business": j.get("business", "")})
    new = not (DATA / "leads.csv").exists()
    with open(DATA / "leads.csv", "a", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, extrasaction="ignore")
        if new: w.writeheader()
        w.writerows(rows)
    return rows

def read_all():
    p = DATA / "leads.csv"
    return list(csv.DictReader(open(p))) if p.exists() else []

if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]: client(); print("scout: ok"); sys.exit(0)
    q = sys.argv[1]; n = int(sys.argv[2]) if len(sys.argv) > 2 else 10
    for r in find(q, n): print(r["business"] or r["website"], "|", r["phone"], "|", r["site_quality_notes"])
