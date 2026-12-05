#!/usr/bin/env python3
"""Free creator tools, one page per game: clip title ideas, captions and hashtags for TikTok, Shorts and Reels.
Add a game to GAMES and run: python3 scripts/build-tools.py  (writes tools/<slug>/index.html, tools/index.html, sitemap)."""
import json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAMES = [
  {"slug": "warzone", "name": "Warzone", "tags": ["warzone", "callofduty", "warzoneclips", "cod", "warzonesnipes", "gaming"],
   "moments": ["1v4 clutch", "last-circle win", "sniper collateral", "gulag comeback", "rebirth wipe", "loadout drop fight"]},
  {"slug": "apex-legends", "name": "Apex Legends", "tags": ["apexlegends", "apex", "apexclips", "apexlegendsclips", "battleroyale", "gaming"],
   "moments": ["third-party wipe", "champion squad", "solo 1v3", "Kraber headshot", "final-ring clutch", "Wraith portal escape"]},
  {"slug": "nba-2k27", "name": "NBA 2K27", "tags": ["nba2k27", "2k27", "2kcommunity", "nba2k", "parkplays", "gaming"],
   "moments": ["game-winner", "ankle breaker", "contact dunk", "park win streak", "posterizer", "comeback in the 4th"]},
  {"slug": "modern-warfare-4", "name": "Modern Warfare 4", "tags": ["mw4", "modernwarfare4", "callofduty", "codclips", "cod", "gaming"],
   "moments": ["nuke", "triple collateral", "camo grind moment", "1v3 clutch", "spawn trap flip", "last-second objective"]},
]
PAGE = open(os.path.join(ROOT, "scripts", "tool-template.html")).read()
def write(path, html):
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "w").write(html)
for g in GAMES:
    title = f"Free {g['name']} clip title, caption and hashtag generator"
    desc = f"Free tool: get {g['name']} clip titles, captions and hashtags for TikTok, YouTube Shorts and Reels in one tap. Built by a working {g['name']} streamer."
    ld = {"@context": "https://schema.org", "@type": "WebApplication", "name": title, "applicationCategory": "MultimediaApplication", "operatingSystem": "Any",
          "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "url": f"https://takekash.com/tools/{g['slug']}"}
    html = (PAGE.replace("{{TITLE}}", title).replace("{{DESC}}", desc).replace("{{SLUG}}", g["slug"]).replace("{{GAME}}", g["name"])
                .replace("{{LD}}", json.dumps(ld)).replace("{{DATA}}", json.dumps({"name": g["name"], "tags": g["tags"], "moments": g["moments"]})))
    write(os.path.join(ROOT, "tools", g["slug"], "index.html"), html)
cards = "".join(f'<a class="card" href="/tools/{g["slug"]}"><b>{g["name"]}</b><span>Titles, captions and hashtags for {g["name"]} clips.</span></a>' for g in GAMES)
hub = PAGE.split("<!--TOOL-->")[0].replace("{{TITLE}}", "Free clip title, caption and hashtag tools for streamers").replace("{{DESC}}", "Free tools for streamers: clip titles, captions and hashtags for TikTok, YouTube Shorts and Reels, made for the games you stream.").replace("{{SLUG}}", "").replace("/tools/\"", "/tools\"").replace("{{GAME}}", "your game").replace("{{LD}}", json.dumps({"@context": "https://schema.org", "@type": "CollectionPage", "name": "Free creator tools", "url": "https://takekash.com/tools"}))
hub += f'<h1>Free clip tools for streamers</h1><p class="lede">Pick your game. Get titles, captions and hashtags that fit TikTok, Shorts and Reels, free.</p><div class="g">{cards}</div><a class="cta" href="/stream-clips?utm_source=tools"><b>Or skip the work: 3 clips from your stream, free →</b><span>Send a stream link. We find the moments, cut them vertical and add captions.</span></a></div><script src="/eco.js" defer></script></body></html>'
write(os.path.join(ROOT, "tools", "index.html"), hub)
sm = open(os.path.join(ROOT, "sitemap.xml")).read()
for u in ["tools"] + [f"tools/{g['slug']}" for g in GAMES]:
    loc = f"https://takekash.com/{u}"
    if f"<loc>{loc}</loc>" not in sm: sm = sm.replace("</urlset>", f"  <url><loc>{loc}</loc><lastmod>2026-12-05</lastmod></url>\n</urlset>")
open(os.path.join(ROOT, "sitemap.xml"), "w").write(sm)
print(f"built {len(GAMES)} tool pages + hub")
