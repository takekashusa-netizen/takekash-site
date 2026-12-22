"""Post Desk (kit side): publishes what you queued on takekash.com, from this Mac, with your own tokens.
  kashbots post add "caption" https://public-video-link.mp4 "2026-12-23 18:41"   queue a Reel (Central time)
  kashbots post list | cancel ID | once | run
Settings in ~/kashbots/.env: TAKEKASH_TOKEN (Mac key from the hub), TAKEKASH_SITE, INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID.
Instagram only for now; the video link must be a public https link Instagram can fetch."""
import json, os, sys, time, urllib.request, urllib.error
from datetime import datetime
from zoneinfo import ZoneInfo

SITE = os.environ.get("TAKEKASH_SITE", "https://takekash.com").rstrip("/")
GRAPH = "https://graph.facebook.com/v22.0"
TZ = ZoneInfo("America/Chicago")


def _req(url, body=None, headers=None, timeout=60):
    data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
    r = urllib.request.Request(url, data=data, method="POST" if data is not None else "GET", headers=headers or {})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read()[:300].decode('utf-8', 'replace')}")


def desk(body=None):
    tok = os.environ.get("TAKEKASH_TOKEN")
    if not tok:
        sys.exit("TAKEKASH_TOKEN is not set in ~/kashbots/.env (hub > Command Center > Your Mac > Copy Mac key)")
    h = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    return _req(f"{SITE}/api/post-desk", body, h)


def publish_instagram(post):
    tok, uid = os.environ.get("INSTAGRAM_ACCESS_TOKEN"), os.environ.get("INSTAGRAM_USER_ID")
    if not tok or not uid:
        raise RuntimeError("INSTAGRAM_ACCESS_TOKEN / INSTAGRAM_USER_ID not set in ~/kashbots/.env")
    from urllib.parse import urlencode
    form = lambda d: urlencode(d).encode()
    c = _req(f"{GRAPH}/{uid}/media", form({"media_type": "REELS", "video_url": post["video_url"], "caption": post["caption"], "access_token": tok}),
             {"Content-Type": "application/x-www-form-urlencoded"})
    cid = c["id"]
    for _ in range(120):                                           # up to ~10 min for Instagram to fetch and process the video
        s = _req(f"{GRAPH}/{cid}?fields=status_code&access_token={tok}")
        if s.get("status_code") == "FINISHED":
            break
        if s.get("status_code") in ("ERROR", "EXPIRED"):
            raise RuntimeError(f"Instagram could not process the video ({s.get('status_code')})")
        time.sleep(5)
    else:
        raise RuntimeError("Instagram took too long to process the video")
    m = _req(f"{GRAPH}/{uid}/media_publish", form({"creation_id": cid, "access_token": tok}), {"Content-Type": "application/x-www-form-urlencoded"})
    return {"media_id": m.get("id")}


def once():
    done = 0
    for post in desk({"action": "pull"}).get("due", []):
        try:
            res = {}
            for n in post.get("networks", ["instagram"]):
                if n == "instagram":
                    res[n] = publish_instagram(post)
                else:
                    raise RuntimeError(f"no publisher for {n}")
            desk({"action": "report", "id": post["id"], "ok": True, "result": res}); done += 1
            print(f"[post-desk] posted {post['id']}")
        except Exception as e:
            desk({"action": "report", "id": post["id"], "ok": False, "result": {"error": str(e)[:500]}})
            print(f"[post-desk] FAILED {post['id']}: {e}")
    print(f"[post-desk] posted {done}")


def main():
    a = sys.argv[1:]
    cmd = a[0] if a else "once"
    if cmd == "add" and len(a) == 4:
        at = datetime.strptime(a[3], "%Y-%m-%d %H:%M").replace(tzinfo=TZ).isoformat()
        r = desk({"action": "add", "caption": a[1], "video_url": a[2], "at": at}); print("queued", r["post"]["id"], "for", a[3], "Central")
    elif cmd == "list":
        for p in desk()["items"]: print(p["status"].ljust(9), p["at"][:16], p["id"], p["caption"][:60].replace("\n", " "))
    elif cmd == "cancel" and len(a) == 2:
        desk({"action": "cancel", "id": a[1]}); print("cancelled")
    elif cmd == "once":
        once()
    elif cmd == "run":
        while True:
            try: once()
            except Exception as e: print("[post-desk] error:", e)
            time.sleep(300)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
