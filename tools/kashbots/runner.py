"""Runner, the autopilot Kash Bot. Drives a real browser through the repetitive online chores a business does every morning.

  kashbots runner "Log the open orders from the store dashboard into today's report"
Guardrails are built in: Runner stops before anything that pays, sends, posts, deletes or signs in with a password.
"""
import asyncio, datetime, json, os, sys
from pathlib import Path
from browser_use import Agent, Browser
sys.path.insert(0, str(Path(__file__).resolve().parent)); import brain

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots")); DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
RULES = """Hard rules: never buy, pay, transfer money, submit a payment form, type a password, accept terms,
send a message or email, post publicly, or delete anything. When the next step would do one of those, stop and
report exactly where you stopped and what needs a person. Work only in the sites named in the task."""

async def main(task: str):
    agent = Agent(task=task, llm=brain.browser_llm(),
                  browser=Browser("chromium", headless=True, user_data_dir=str(HOME / "runner-profile")),
                  extend_system_message=RULES)
    result = await agent.run(max_steps=int(os.environ.get("RUNNER_MAX_STEPS", 25)))
    out = result.final_result() if hasattr(result, "final_result") else str(result)
    with open(DATA / "runner.jsonl", "a") as f:
        f.write(json.dumps({"at": datetime.datetime.now().isoformat(timespec="seconds"), "task": task, "result": out}) + "\n")
    print(out)

if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]: print("runner: ok"); sys.exit(0)
    asyncio.run(main(" ".join(sys.argv[1:])))
