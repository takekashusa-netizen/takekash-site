# Kash Bots: the Beacon's Seven

Seven bots that run on your own Mac (Intel or Apple silicon), all inside one Linux container. No cloud servers, no Railway credits and, by default, no API bills: every bot thinks with free open models running on the Mac. Ports bind to the Mac only, and phone calls come in through a Cloudflare tunnel so the home IP is never exposed.

| Bot | Job | Engine (self-hosted, open source) | License |
|---|---|---|---|
| Ringer | Voice receptionist: a Talk-to-us button for any website (free, no phone number), plus an optional phone line | pipecat-ai 1.19.0, local Whisper ears, local Piper voice, local Llama 3.2 3B brain | BSD-2-Clause |
| Builder | Builds whole websites file by file | cline CLI 3.0.77 with Claude Sonnet | Apache-2.0 |
| Herald | Social desk: drafts and schedules posts across channels for several brands | Postiz (docker) | AGPL-3.0 |
| Oracle | Company brain: answers from a business's own documents | AnythingLLM (docker) | MIT |
| Kash | Crew boss: splits one mission across the crew (hierarchical crew) | crewAI 1.15.54 | MIT |
| Runner | Browser autopilot for repetitive online chores | browser-use 1.0.12 + Chromium | MIT |
| Scout | Lead machine: public business sites to structured lead lists | Firecrawl (docker) + private SearXNG search | AGPL-3.0 |

## Install (one paste in Terminal on the 2016 Mac)
    curl -fsSL https://takekash.com/tools/kashbots/install.sh | bash

Safe to re-run. It keeps its own copy of everything in `~/kashbots/kit`, installs the free container engine (Colima), and builds one image with every bot inside. Nothing is compiled on the Mac. Then run `kashbots up`; the first start downloads the free model (about 5 GB). No keys needed.

Why a container: Intel Macs no longer get ready-made packages for several of the bots' libraries (a cryptography library, the vector database and an audio library), so installing them directly made the Mac try to compile Rust and fail. Linux still gets ready-made packages for all of them, so the bots run in Linux on the Mac.

## Use
    kashbots up                      # start Oracle, Scout's crawler and search, Herald
    kashbots scout "plumbers in Rancho Cucamonga CA" 20
    kashbots kash "find 15 HVAC companies with weak sites and draft a week of posts"
    kashbots runner "open the store dashboard and list today's unfilled orders"
    kashbots builder "smith-hvac" "one-page site for Smith HVAC, Rancho Cucamonga, 24/7 repairs"
    kashbots ringer                  # prints the tunnel address for the phone number's voice webhook
    kashbots down                    # stop everything and free the memory

## The free brain
`KASHBOTS_BRAIN=local` (the default) runs llama.cpp's server in a container: Qwen 2.5 7B on port 8081 for planning, tools and writing (Kash, Scout's extraction, Oracle, Runner, Builder), and Llama 3.2 3B on port 8082 for fast replies on live conversations (Ringer). Set `KASHBOTS_BRAIN=claude` and add `ANTHROPIC_API_KEY` only for jobs that need a stronger model.

## Ringer's web voice line
On takekash.com: `kashbots ringer` also starts our own relay. The Mac dials out to takekash.com (no open port, no tunnel service), and callers on https://takekash.com/talk are piped to Ringer. The first time, the owner gets an "Approve Ringer on your Mac" email: tap Approve and it goes live. `kashbots ringer-stop` turns it off.

On other websites:
`kashbots ringer` prints a one-line `<script>` tag. Put it on any site and a "Talk to us" button appears. The audio travels through the Cloudflare tunnel's websocket, never peer to peer, so callers never see the Mac's address. `RINGER_SITES` limits which sites may embed it. Every conversation lands in `~/kashbots/data/calls.jsonl`.

## Optimizations
- Each bot has its own Python environment inside the image, so one bot's update can never break another. Versions are pinned, so a rebuild gets the exact same bots.
- Free by default: open models on the Mac. The 7B model loads with `kashbots up`; the 3B voice model loads only while Ringer runs.
- Ringer's ears, voice and brain all run locally, and the web voice line needs no phone number, so a conversation costs nothing.
- The containers start on demand (`kashbots up`/`down`). The Colima VM gets 4 CPUs and 10 GB, enough for the 7B model plus the services, and `kashbots down` gives it all back.
- Scout searches through its own SearXNG instead of a paid search API, skips sites already on the lead list, and caps each run at 25.
- Every run writes to `~/kashbots/data` (leads.csv, calls/bookings/messages.jsonl, runner.jsonl, kash-last-report.md).

## Guardrails (built into the prompts)
Businesses only. The bots never pay, buy, publish, send messages, delete or type passwords. Herald only saves drafts. Runner stops at any of those steps and reports where it stopped. Ringer never takes card numbers.

## License note
Herald's and Scout's engines are AGPL-3.0. We run them unmodified. If we ever change their code and offer it to clients over a network, we must publish those changes.
