"""Keeps Ringer reachable from takekash.com/talk with no tunnel service and no open port on the Mac.

The Mac dials OUT to takekash.com and holds one control socket. When a caller presses Talk to us, the site asks
for a call; this script opens a fresh socket for that call and pipes it to Ringer's local /web voice line.
First run: makes this Mac's own secret (kept in ~/kashbots/data/relay.json), registers it, and the owner gets an
email with an Approve link. Nothing connects until that link is tapped.
"""
import asyncio, hashlib, hmac, json, os, secrets, socket, sys, urllib.request
from pathlib import Path
from websockets.asyncio.client import connect

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots")); DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
SITE = os.environ.get("RELAY_SITE", "https://takekash.com").rstrip("/")
WSS = SITE.replace("https://", "wss://").replace("http://", "ws://")
LOCAL = os.environ.get("RINGER_LOCAL", "ws://127.0.0.1:8765/web")
KEY = DATA / "relay.json"

def identity():
    if KEY.exists(): return json.loads(KEY.read_text())
    me = {"agent": "mac-" + secrets.token_hex(8), "secret": secrets.token_hex(32)}
    KEY.write_text(json.dumps(me)); os.chmod(KEY, 0o600); return me

def proof(secret, msg): return hmac.new(secret.encode(), msg.encode(), hashlib.sha256).hexdigest()

def register(me):
    body = json.dumps({"agent": me["agent"], "secret": me["secret"], "name": socket.gethostname()[:40]}).encode()
    req = urllib.request.Request(SITE + "/api/voice/register", data=body, headers={"content-type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r: return json.loads(r.read()).get("status")

async def pipe(a, b):
    try:
        async for m in a: await b.send(m)
    except Exception: pass
    finally:
        await b.close()

async def leg(me, call):
    url = f"{WSS}/api/voice/leg?agent={me['agent']}&id={call}&h={proof(me['secret'], 'leg:' + call)}"
    async with connect(url, max_size=2**20) as up, connect(LOCAL, origin=SITE, max_size=2**20) as down:
        await asyncio.gather(pipe(up, down), pipe(down, up))

async def control(me):
    async with connect(f"{WSS}/api/voice/agent?agent={me['agent']}", max_size=2**16) as ws:
        async for raw in ws:
            m = json.loads(raw)
            if m.get("t") == "challenge": await ws.send(json.dumps({"t": "proof", "h": proof(me["secret"], "ctl:" + m["n"])}))
            elif m.get("t") == "ready": print("relay: online at", SITE + "/talk", flush=True)
            elif m.get("t") == "call": asyncio.create_task(leg(me, m["id"]))

async def main():
    me = identity(); status = register(me)
    if status != "approved": print("relay: waiting for the owner to tap Approve in the email (checks every minute)", flush=True)
    wait = 5
    while True:
        try:
            await control(me); wait = 5
        except Exception as e:
            if "4003" in str(e): wait = 60      # not approved yet
            print("relay: reconnecting in", wait, "s:", type(e).__name__, flush=True)
        await asyncio.sleep(wait); wait = min(wait * 2, 120)

if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]: identity(); print("relay: ok"); sys.exit(0)
    asyncio.run(main())
