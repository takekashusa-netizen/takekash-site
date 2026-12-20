# Kash Bots: the Beacon's Seven

Seven bots that run on the 2016 MacBook Pro (macOS 12). No cloud servers and no Railway credits. Ports bind to the Mac only, and phone calls come in through a Cloudflare tunnel so the home IP is never exposed.

| Bot | Job | Engine (self-hosted, open source) | License |
|---|---|---|---|
| Ringer | Phone agent: answers calls, books appointments, takes messages | pipecat-ai 1.19.0, local Whisper speech-to-text, local Piper voice, Claude Haiku | BSD-2-Clause |
| Builder | Builds whole websites file by file | cline CLI 3.0.77 with Claude Sonnet | Apache-2.0 |
| Herald | Social desk: drafts and schedules posts across channels for several brands | Postiz (docker) | AGPL-3.0 |
| Oracle | Company brain: answers from a business's own documents | AnythingLLM (docker) | MIT |
| Kash | Crew boss: splits one mission across the crew (hierarchical crew) | crewAI 1.15.54 | MIT |
| Runner | Browser autopilot for repetitive online chores | browser-use 1.0.12 + Chromium | MIT |
| Scout | Lead machine: public business sites to structured lead lists | Firecrawl (docker) + private SearXNG search | AGPL-3.0 |

## Install (one paste in Terminal on the 2016 Mac)
    curl -fsSL https://takekash.com/tools/kashbots/install.sh | bash

Safe to re-run. It keeps its own copy of everything in `~/kashbots/kit`. Then put the Claude API key in `~/kashbots/.env` and run `kashbots up`.

## Use
    kashbots up                      # start Oracle, Scout's crawler and search, Herald
    kashbots scout "plumbers in Rancho Cucamonga CA" 20
    kashbots kash "find 15 HVAC companies with weak sites and draft a week of posts"
    kashbots runner "open the store dashboard and list today's unfilled orders"
    kashbots builder "smith-hvac" "one-page site for Smith HVAC, Rancho Cucamonga, 24/7 repairs"
    kashbots ringer                  # prints the tunnel address for the phone number's voice webhook
    kashbots down                    # stop everything and free the memory

## Optimizations
- Each bot has its own Python environment (uv), so one bot's update can never break another.
- Cheap by default: Haiku for routine work and live calls, Sonnet only for Kash's planning and Builder. Ringer uses prompt caching and a 300-token reply cap.
- Ringer's speech recognition and voice run locally (Whisper base int8, Piper), so the only per-minute cost is the phone line.
- The containers start on demand (`kashbots up`/`down`). The Colima VM is capped at 4 CPUs and 8 GB, leaving the Mac half its memory.
- Scout searches through its own SearXNG instead of a paid search API, skips sites already on the lead list, and caps each run at 25.
- Every run writes to `~/kashbots/data` (leads.csv, calls/bookings/messages.jsonl, runner.jsonl, kash-last-report.md).

## Guardrails (built into the prompts)
Businesses only. The bots never pay, buy, publish, send messages, delete or type passwords. Herald only saves drafts. Runner stops at any of those steps and reports where it stopped. Ringer never takes card numbers.

## License note
Herald's and Scout's engines are AGPL-3.0. We run them unmodified. If we ever change their code and offer it to clients over a network, we must publish those changes.
