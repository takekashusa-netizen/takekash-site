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
  {"slug": "fortnite", "name": "Fortnite", "tags": ["fortnite", "fortniteclips", "fortnitebattleroyale", "fortnitebuilds", "victoryroyale", "gaming"],
   "moments": ["victory royale", "box fight win", "1v3 endgame", "no-scope snipe", "last-zone clutch", "edit-course play"]},
  {"slug": "valorant", "name": "Valorant", "tags": ["valorant", "valorantclips", "valorantace", "valorantmoments", "fps", "gaming"],
   "moments": ["ace", "1v4 clutch", "Operator flick", "ninja defuse", "spike plant hold", "eco-round win"]},
  {"slug": "counter-strike-2", "name": "Counter-Strike 2", "tags": ["cs2", "counterstrike2", "csgo", "cs2clips", "fps", "gaming"],
   "moments": ["ace", "1v3 clutch", "AWP flick", "ninja defuse", "deagle one-tap", "pistol-round win"]},
  {"slug": "minecraft", "name": "Minecraft", "tags": ["minecraft", "minecraftclips", "minecraftmemes", "mcyt", "minecraftbuilds", "gaming"],
   "moments": ["MLG water bucket", "creeper jump scare", "speedrun moment", "PvP clutch", "build reveal", "near-death escape"]},
  {"slug": "league-of-legends", "name": "League of Legends", "tags": ["leagueoflegends", "lol", "lolclips", "leagueclips", "pentakill", "gaming"],
   "moments": ["pentakill", "Baron steal", "1v2 outplay", "flash dodge", "base race win", "comeback teamfight"]},
  {"slug": "rocket-league", "name": "Rocket League", "tags": ["rocketleague", "rocketleagueclips", "rlclips", "rocketleaguegoals", "rl", "gaming"],
   "moments": ["flip reset goal", "air dribble", "zero-second goal", "ceiling shot", "double tap", "overtime winner"]},
  {"slug": "overwatch-2", "name": "Overwatch 2", "tags": ["overwatch2", "overwatch", "ow2", "overwatchclips", "potg", "gaming"],
   "moments": ["team kill", "play of the game", "clutch ult", "1v3 hold", "boop off the map", "overtime save"]},
  {"slug": "marvel-rivals", "name": "Marvel Rivals", "tags": ["marvelrivals", "marvelrivalsclips", "rivals", "heroshooter", "potm", "gaming"],
   "moments": ["team wipe", "clutch ult", "1v3 hold", "overtime save", "insane combo", "comeback push"]},
  {"slug": "rainbow-six-siege", "name": "Rainbow Six Siege", "tags": ["rainbowsixsiege", "r6", "r6siege", "siegeclips", "fps", "gaming"],
   "moments": ["1v4 clutch", "ace", "spawn peek", "defuser plant clutch", "wall-bang", "last-second defuse"]},
  {"slug": "ea-sports-fc", "name": "EA Sports FC", "tags": ["easportsfc", "eafc", "fcultimateteam", "fifa", "fcclips", "gaming"],
   "moments": ["last-minute winner", "skill-move goal", "bicycle kick", "pack walkout", "comeback win", "keeper worldie save"]},
  {"slug": "madden", "name": "Madden NFL", "tags": ["madden", "maddennfl", "maddenclips", "mut", "nfl", "gaming"],
   "moments": ["pick six", "game-winning drive", "one-handed catch", "juke touchdown", "hail mary", "4th-down stop"]},
  {"slug": "gta-v", "name": "GTA V", "tags": ["gta5", "gtav", "gtaonline", "gtarp", "gtaclips", "gaming"],
   "moments": ["police chase escape", "heist finale", "RP moment", "stunt jump", "random encounter", "funny ragdoll"]},
  {"slug": "roblox", "name": "Roblox", "tags": ["roblox", "robloxclips", "robloxfunny", "robloxgames", "rblx", "gaming"],
   "moments": ["obby win", "funny fail", "jump scare", "trade win", "last-second escape", "speedrun moment"]},
  {"slug": "dead-by-daylight", "name": "Dead by Daylight", "tags": ["deadbydaylight", "dbd", "dbdclips", "dbdsurvivor", "dbdkiller", "gaming"],
   "moments": ["4K", "hatch escape", "flashlight save", "pallet stun", "last-second unhook", "insane loop"]},
  {"slug": "call-of-duty-black-ops", "name": "Call of Duty: Black Ops", "tags": ["blackops", "callofduty", "cod", "codclips", "zombies", "gaming"],
   "moments": ["nuke", "triple collateral", "zombies high round", "1v3 clutch", "knife kill", "last-second objective"]},
  {"slug": "pubg", "name": "PUBG: Battlegrounds", "tags": ["pubg", "pubgclips", "pubgbattlegrounds", "chickendinner", "battleroyale", "gaming"],
   "moments": ["chicken dinner", "squad wipe", "long-range snipe", "final-circle clutch", "vehicle play", "1v4 win"]},
  {"slug": "arc-raiders", "name": "ARC Raiders", "tags": ["arcraiders", "arcraidersclips", "extractionshooter", "arcraidersgameplay", "fps", "gaming"],
   "moments": ["extraction under fire", "squad wipe", "ARC machine takedown", "last-second evac", "1v3 clutch", "loot jackpot"]},
  {"slug": "delta-force", "name": "Delta Force", "tags": ["deltaforce", "deltaforcegame", "deltaforceclips", "extractionshooter", "fps", "gaming"],
   "moments": ["squad wipe", "extraction clutch", "long-range snipe", "vehicle play", "1v4 hold", "last-second extract"]},
  {"slug": "college-football-27", "name": "College Football 27", "tags": ["cfb27", "collegefootball27", "cfbclips", "eacollegefootball", "dynasty", "gaming"],
   "moments": ["pick six", "game-winning drive", "juke touchdown", "hail mary", "4th-down stop", "upset win"]},
  {"slug": "battlefield-6", "name": "Battlefield 6", "tags": ["battlefield6", "bf6", "battlefield", "bf6clips", "fps", "gaming"],
   "moments": ["building collapse kill", "tank takedown", "jet kill", "squad revive clutch", "objective hold", "rocket snipe"]},
  {"slug": "predecessor", "name": "Predecessor", "tags": ["predecessor", "predecessorgame", "moba", "predecessorclips", "pentakill", "gaming"],
   "moments": ["team wipe", "Fangtooth steal", "1v2 outplay", "base race win", "clutch ult", "comeback teamfight"]},
]
PAGE = open(os.path.join(ROOT, "scripts", "tool-template.html")).read()
def write(path, html):
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "w").write(html)
for g in GAMES:
    title = f"Free {g['name']} clip title, caption and hashtag generator"
    desc = f"Free tool: get {g['name']} clip titles, captions and hashtags for TikTok, Shorts and Reels. Built for {g['name']} streamers."
    ld = {"@context": "https://schema.org", "@type": "WebApplication", "name": title, "applicationCategory": "MultimediaApplication", "operatingSystem": "Any",
          "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "url": f"https://takekash.com/tools/{g['slug']}"}
    html = (PAGE.replace("{{TITLE}}", title).replace("{{DESC}}", desc).replace("{{SLUG}}", g["slug"]).replace("{{GAME}}", g["name"])
                .replace("{{LD}}", json.dumps(ld)).replace("{{DATA}}", json.dumps({"name": g["name"], "tags": g["tags"], "moments": g["moments"]})))
    write(os.path.join(ROOT, "tools", g["slug"], "index.html"), html)
# hub cards for pages this script does not generate; without them a rebuild leaves those pages with no link
EXTRA = '<a class="card" href="/tools/stream-overlay"><b>Stream overlay maker</b><span>Drag webcam, chat and alert boxes, download one file for OBS. Free.</span></a><a class="card" href="/talk"><b>Talk to our voice receptionist</b><span>Try the AI phone-style agent live in your browser. Free.</span></a><a class="card" href="/guides/meet-the-agents"><b>Meet the 7 Kash Bots</b><span>What each bot does, how it works, and who it is for.</span></a>'
CALC = '<a class="card" href="/editflow-app/rate-calculator"><b>Video editing quote calculator</b><span>Work out what to charge for an edit: quote, deposit and revision price. Free.</span></a>'
cards = EXTRA + '<a class="card" href="/tools/twitch-panels"><b>Twitch panel maker</b><span>About, Schedule, Donate panels in your colors. Download free.</span></a>' + CALC + "".join(f'<a class="card" href="/tools/{g["slug"]}"><b>{g["name"]}</b><span>Titles, captions and hashtags for {g["name"]} clips.</span></a>' for g in GAMES)
hub = PAGE.split("<!--TOOL-->")[0].replace("{{TITLE}}", "Free clip title, caption and hashtag tools for streamers").replace("{{DESC}}", "Free tools for streamers: clip titles, captions and hashtags for TikTok, YouTube Shorts and Reels, made for the games you stream.").replace("{{SLUG}}", "").replace("/tools/\"", "/tools\"").replace("{{GAME}}", "your game").replace("{{LD}}", json.dumps({"@context": "https://schema.org", "@type": "CollectionPage", "name": "Free creator tools", "url": "https://takekash.com/tools"}))
hub += f'<h1>Free clip tools for streamers</h1><p class="lede">Pick your game. Get titles, captions and hashtags that fit TikTok, Shorts and Reels, free.</p><div class="g">{cards}</div><a class="cta" href="/stream-clips?utm_source=tools"><b>Or skip the work: 3 clips from your stream, free →</b><span>Send a stream link. We find the moments, cut them vertical and add captions.</span></a></div><script src="/eco.js" defer></script></body></html>'
write(os.path.join(ROOT, "tools", "index.html"), hub)
sm = open(os.path.join(ROOT, "sitemap.xml")).read()
for u in ["tools", "tools/twitch-panels"] + [f"tools/{g['slug']}" for g in GAMES]:
    loc = f"https://takekash.com/{u}"
    if f"<loc>{loc}</loc>" not in sm: sm = sm.replace("</urlset>", f"  <url><loc>{loc}</loc><lastmod>2026-12-05</lastmod></url>\n</urlset>")
open(os.path.join(ROOT, "sitemap.xml"), "w").write(sm)
print(f"built {len(GAMES)} tool pages + hub")
