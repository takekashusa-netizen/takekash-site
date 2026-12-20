# TakeKash own-everything kits
- `mail/`  own mail relay (Postal) + DNS checklist. Site side already supported by lib/mail.cjs.
- `git/`   own git server (Forgejo) + script that mirrors a GitHub repo to it. KashFlow's github_file action uses it.
- `model/` local model (Ollama) for routine Kash Bot jobs. KashFlow's llm action calls it.
All three need a server or machine you own; none sends data to an outside company. Nothing here runs by itself: each kit lists its few commands.
