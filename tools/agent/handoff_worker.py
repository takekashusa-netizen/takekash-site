#!/usr/bin/env python3
"""Hand-off board worker for a local AI agent (any agent app that can run a terminal command).

  handoff_worker.py ping                  check the token and show what is waiting in the agent lane
  handoff_worker.py next                  take the most urgent task (prints it as JSON, or {"task": null})
  handoff_worker.py complete ID "note"    finish a task (note: 160 characters, what was done and where the files are)
  handoff_worker.py fail ID "reason"      give a task back with the real reason (3 failures hand it to the owner)
  handoff_worker.py flag "title" "detail" tell the owner or Claude something this agent could not do itself

The token is read from the HANDOFF_TOKEN environment variable or the file ~/.takekash/handoff_token (mode 600).
It is never printed. Only the Python standard library is used.
"""
import json, os, sys, urllib.request, urllib.error

BASE = os.environ.get("HANDOFF_URL", "https://takekash.com").rstrip("/")


def token():
    t = os.environ.get("HANDOFF_TOKEN", "").strip()
    if not t:
        try:
            t = open(os.path.expanduser("~/.takekash/handoff_token")).read().strip()
        except OSError:
            pass
    if not t:
        sys.exit("No token. Put it in ~/.takekash/handoff_token (chmod 600).")
    return t


def call(method, body=None):
    req = urllib.request.Request(BASE + "/api/handoff", method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            msg = json.load(e).get("error", "")
        except Exception:
            msg = ""
        sys.exit("Board said %s %s" % (e.code, msg))
    except Exception as e:
        sys.exit("Could not reach the board: %s" % e)


def main(a):
    if not a:
        sys.exit(__doc__)
    c = a[0]
    if c == "ping":
        d = call("GET")
        mine = [t for t in d["tasks"] if t["owner"] == "agent" and t["status"] in ("open", "claimed")]
        print(json.dumps({"ok": True, "waiting_in_agent_lane": len(mine), "titles": [t["title"] for t in mine][:10]}))
    elif c == "next":
        print(json.dumps(call("POST", {"action": "next", "owner": "agent", "who": "agent"}), indent=2))
    elif c == "complete" and len(a) >= 2:
        print(json.dumps(call("POST", {"action": "complete", "id": a[1], "note": " ".join(a[2:])[:160]})["ok"]))
    elif c == "fail" and len(a) >= 2:
        print(json.dumps(call("POST", {"action": "fail", "id": a[1], "reason": " ".join(a[2:]) or "no reason given"})["ok"]))
    elif c == "flag" and len(a) >= 2:
        print(json.dumps(call("POST", {"action": "add", "title": a[1], "detail": " ".join(a[2:]), "owner": "claude", "priority": 2})["ok"]))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
