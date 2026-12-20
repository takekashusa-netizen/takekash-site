"""Kash, the crew boss. One person gives Kash a mission; Kash splits it across the other six Kash Bots,
each with its own role, and hands back one report. This is the monthly-retainer engine.

  kashbots kash "Find 15 HVAC companies in Rancho Cucamonga with weak sites and draft a week of posts for our feed"
"""
import json, os, subprocess, sys
from pathlib import Path
import requests
from crewai import LLM, Agent, Crew, Process, Task
from crewai.tools import tool

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots")); DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
KIT = Path(__file__).resolve().parent
RUNNER_PY = HOME / "venvs" / "runner" / "bin" / "python"
CHEAP = os.environ.get("KASH_MODEL", "anthropic/claude-haiku-5-5")       # routine work stays cheap
SMART = os.environ.get("KASH_BOSS_MODEL", "anthropic/claude-sonnet-5-5")  # only the boss plans

@tool("scout_find_leads")
def scout_find_leads(query: str, limit: int = 10) -> str:
    """Find businesses matching the query from public websites and save them to the lead list. Returns the new leads."""
    sys.path.insert(0, str(KIT)); import scout
    return json.dumps(scout.find(query, min(int(limit), 25)))[:6000]

@tool("oracle_ask")
def oracle_ask(question: str, workspace: str = "takekash") -> str:
    """Ask the company brain: answers from the business's own uploaded documents."""
    r = requests.post(f"{os.environ.get('ORACLE_URL', 'http://127.0.0.1:3001')}/api/v1/workspace/{workspace}/chat",
                      headers={"Authorization": f"Bearer {os.environ.get('ORACLE_KEY', '')}"},
                      json={"message": question, "mode": "query", "sessionId": "kash"}, timeout=180)
    r.raise_for_status(); return r.json().get("textResponse") or "No answer in the documents."

@tool("herald_draft_posts")
def herald_draft_posts(posts_json: str) -> str:
    """Save social posts as DRAFTS in the social desk for review. Input: JSON list of {"text": str, "date": ISO time}.
    Drafts go to every connected channel; nothing is published by this tool."""
    base = os.environ.get("HERALD_URL", "http://127.0.0.1:4007/api"); h = {"Authorization": os.environ.get("HERALD_KEY", "")}
    chans = [c for c in requests.get(f"{base}/public/v1/integrations", headers=h, timeout=30).json() if not c.get("disabled")]
    made = 0
    for p in json.loads(posts_json)[:30]:
        body = {"type": "draft", "shortLink": False, "date": p["date"], "tags": [],
                "posts": [{"integration": {"id": c["id"]}, "value": [{"content": p["text"], "image": []}],
                           "settings": {"__type": c["identifier"]}} for c in chans]}
        requests.post(f"{base}/public/v1/posts", headers=h, json=body, timeout=60).raise_for_status(); made += 1
    return f"{made} drafts saved across {len(chans)} channels"

@tool("runner_do")
def runner_do(task: str) -> str:
    """Have Runner do a repetitive browser chore. Runner stops before paying, sending, posting, deleting or typing passwords."""
    out = subprocess.run([str(RUNNER_PY), str(KIT / "runner.py"), task], capture_output=True, text=True, timeout=1800)
    return (out.stdout or out.stderr)[-4000:]

@tool("builder_build_site")
def builder_build_site(project: str, brief: str) -> str:
    """Have Builder write a complete website, file by file, into its own folder. Returns the folder and the build log tail."""
    site = HOME / "sites" / "".join(ch for ch in project.lower().replace(" ", "-") if ch.isalnum() or ch == "-")
    site.mkdir(parents=True, exist_ok=True)
    if not (site / ".git").exists(): subprocess.run(["git", "init", "-q"], cwd=site)
    prompt = (f"Build a fast, accessible, mobile-first static website in this folder for: {brief}\n"
              "Plain HTML/CSS/JS, no frameworks, one index.html plus pages as needed, real copy (no lorem ipsum), "
              "SEO title/description/canonical on every page, footer 'Made by TakeKash'. Commit when done.")
    out = subprocess.run(["cline", "-y", "-P", "anthropic", "-m", os.environ.get("BUILDER_MODEL", "claude-sonnet-5-5"),
                          "-c", str(site), "-t", "1800", prompt], capture_output=True, text=True, timeout=2000)
    return f"{site}\n" + (out.stdout or out.stderr)[-3000:]

@tool("ringer_recent_calls")
def ringer_recent_calls(limit: int = 20) -> str:
    """Read the latest calls, messages and bookings Ringer took on the phone line."""
    rows = []
    for kind in ("bookings", "messages", "calls"):
        p = DATA / f"{kind}.jsonl"
        if p.exists(): rows += [{"kind": kind, **json.loads(l)} for l in p.read_text().splitlines()[-int(limit):]]
    return json.dumps(rows)[-6000:] or "No calls yet."

RULES = ("Businesses only. Never contact anyone, publish, pay, buy or delete; you prepare work for the owner to approve. "
         "Social posts are saved as drafts. Keep tool calls few: each one costs money.")

def crew(mission: str) -> Crew:
    cheap, smart = LLM(model=CHEAP, max_tokens=2000), LLM(model=SMART, max_tokens=3000)
    def bot(role, goal, tools): return Agent(role=role, goal=goal, backstory=RULES, tools=tools, llm=cheap, allow_delegation=False, max_iter=6)
    team = [bot("Scout", "Build clean lead lists of businesses that need our services", [scout_find_leads]),
            bot("Oracle", "Answer from the company's own documents", [oracle_ask]),
            bot("Herald", "Write on-brand posts and save them as drafts", [herald_draft_posts]),
            bot("Runner", "Clear repetitive browser chores", [runner_do]),
            bot("Builder", "Ship complete websites", [builder_build_site]),
            bot("Ringer", "Report on calls, messages and bookings", [ringer_recent_calls])]
    boss = Agent(role="Kash, crew boss", goal="Split the mission across the crew and return one clear report with next steps",
                 backstory=RULES + " You lead the Kash Bots for TakeKash.", llm=smart, allow_delegation=True)
    job = Task(description=mission, expected_output="A short report: what each bot did, files and lists made, and what needs the owner.")
    return Crew(agents=team, tasks=[job], manager_agent=boss, process=Process.hierarchical, verbose=False)

if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]: crew("check"); print("kash: ok"); sys.exit(0)
    result = crew(" ".join(sys.argv[1:])).kickoff()
    (DATA / "kash-last-report.md").write_text(str(result)); print(result)
