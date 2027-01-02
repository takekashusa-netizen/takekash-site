# TakeKash decisions ledger

Final decisions only, newest first. One line each: date, decision, why.

## 2026-12-25: Clips live in the storage bucket, not the 500 MB site volume
- **Decision (owner):** keep the site running without hitting the 500 MB volume limit by moving the clip files out to the storage bucket (4 GB budget, 21-day keep), and shrinking the clips we make.
- **Why:** the volume sat at about 432 of 500 MB and clip uploads to takekash.com were refused (507), which stalled the posting queue.
- **Built:** lib/clipstore.cjs (bucket storage for clips: upload, download with Range, list, delete, trim by age and size, move old volume clips across at boot, safe fallback to the volume if the bucket is down; 14 tests), switched on with CLIP_STORE=bucket (PR #144). All 26 clips moved (353 MB); the volume dropped to about 63 MB used.
- **Smaller clips:** the 26 NBA 2K Raquan Game 1 clips were re-encoded to about half size (119 MB instead of 239 MB, same 1080x1920 and length) in events_g1/vertical_small, and stage_raquan.sh now uploads from there.
- **Visible status:** takekash.com/clips/status (PR #145) is one readable page showing where clips are stored, how many, space used and left, and where any one clip is (add ?name=clip.mp4). Clip downloads carry an x-clip-source header (bucket or volume). 5 tests.
- **Left as is:** the safety reserve (60 MB) was not lowered, it was not needed. Do not remove CLIP_STORE: the moved clips exist only in the bucket.

## 2026-12-21: KashTown, the Kash Bots' neighborhood
- **Decision (owner):** build our own town where each AI agent lives like a person in an American neighborhood, all-black look, set in Rancho Cucamonga, CA. Assignments are Task Force missions: the officers squad up, lace up and deploy until the task is complete, and the zombies (the GtaxZombies tie-in) get through only when work is blocked.
- **Built:** lib/kashtown.cjs (deterministic town from the bots' real reports: houses, jobs, daily routine on Pacific time, ranks from finished steps, squads, zombie waves, outbreak contained), /api/town (owner sign-in or worker token only), /town page with a preview roster until you sign in, 9 tests, link from the Admin Hub's Kash Bots card.
- **Not used:** the "cracker killers" slogan (a racial slur). Not on the site, the code or the docs.

## 2026-12-20: Everything runs off Kash Bots and takekash.com
- **Decision (owner):** run everything off the Kash Bots, with no other services or companies except takekash.com. Replace outside tools with our own wherever they can be replaced.
- **Built:** KashFlow, the site's own workflow engine (lib/kashflow.cjs, /api/kashflow, a 5-minute runner that reports as the Workflow Runner Kash Bot, 8 tests); kits in selfhost/ for an own mail relay (Postal), an own git server (Forgejo) and a local model (Ollama). Every fallback address that pointed at the old Netlify address now points at takekash.com. Typefully is already gone from the code; posts go through the own queue.
- **Still outside, to switch off once the kits are running:** Metricool, Resend, Zapier, the Netlify folder and config, Supermetrics, GitHub itself.
- **Cannot be replaced, only used (set by others):** the social networks' posting approval, the card payment itself (Stripe), and Twitch as the source of VODs.

## 2026-12-05
- **autoclip-pipeline PR #9 merged:** Instagram publisher accepts Reels 3 s to 15 min (was a wrong 90 s cap that would have rejected every 2 to 5 minute clip).
- **First two posts confirmed live on both networks (checked Dec 6, 10:40am):** Dec 5 6pm on Instagram (https://www.instagram.com/reel/DglhvDkiXya/) and TikTok (https://www.tiktok.com/@takekashgaming/video/7715975938932018445); Dec 6 10am on Instagram (https://www.instagram.com/reel/DgnPMcGyKhy/) and TikTok (https://www.tiktok.com/@takekashgaming/video/7716222544344288525). TikTok shows "awaiting confirmation" in Metricool for a while on long videos; that is processing, not a failure.
- **TikTok portal updated (6:06 PM).** Description now "Turns your streams into captioned vertical clips and posts them to your TikTok with your own title and privacy." (no podcasts); app-review text says any creator posts their own content and tokens are encrypted. The podcast demo clip stays attached only because TikTok refuses to save a draft with no video; it gets replaced by the real Sandbox recording before submitting. takekash.com verified for PULL_FROM_URL by URL-prefix signature file (DNS is locked in the old DNSimple account); set TIKTOK_PULL_FROM_URL=1 once verified.
- **TikTok posting opened to every connected creator (PR, handoff phase 2).** Owner-only posting removed: TikTok rejects "team upload utilities for accounts you manage", so takekash.com/tiktok is now a Clip Studio customer feature and the owner accounts use it like any customer (they still get the clip library). Tokens moved from memory-only to an AES-256-GCM encrypted store in DATA_DIR (key derived from TIKTOK_CLIENT_SECRET, or TIKTOK_TOKEN_KEY if set), so restarts no longer log creators out. PULL_FROM_URL from takekash.com/clips switches on with TIKTOK_PULL_FROM_URL=1 after the domain is verified in the portal; FILE_UPLOAD until then. takekash.com/clip-studio/connect forwards to /tiktok instead of a second posting page.
- **Clean exports for API posts (autoclip-pipeline PR #10).** finalize.sh keeps a logo-free outputs/<job>.clean.mp4 twin; tiktok_publish always posts the clean copy and refuses branded files without one. export_formats.py --watermark adds .branded.mp4 copies for Metricool/manual posts.
- **TikTok portal check (production app 7682268384540559381, status Draft after 3 rejections).** Last rejection (Oct 12): Website/Privacy/Terms links inaccessible and site "not fully developed"; all three load today. Open before resubmitting: the demo-video slot holds a podcast clip, not a screen recording of the posting flow; the description says "streams and podcasts" (third-party content is not allowed through the API); takekash.com not yet verified for PULL_FROM_URL.
- **TikTok Direct Post goes through takekash.com/tiktok (PR #82).** The 3 earlier rejections (Sep 21, Oct 1, Oct 12) were for inaccessible Website/Privacy/Terms links and an unfinished site; those pages now load. Direct Post needs a demo video of TikTok's required posting screen, recorded with the Sandbox ("TakeKash Dev", target user @takekashgaming), so the site got that screen instead of relying on the Mac script. Uploads use FILE_UPLOAD (no domain verification). Production app: Direct Post switched on and text updated in the form, but TikTok won't save without the demo video, so it gets re-entered at submission.

- **First batch scheduled (Metricool Free, @takekashgaming TikTok + Instagram Reels):** 7 Seth Godin interview clips (2 to 5 minutes, vertical), one a day at Metricool's TikTok peak hours (10am or 6pm Central), Dec 5 to Dec 11. A 5-second leftover clip (window 19) was skipped. Not posted to YouTube: the brand's YouTube is the GtaxZombies gaming channel and the clips run past the 3-minute Shorts limit. Metricool copies each video when scheduled, so the clip drop only needs to hold one batch at a time.
- **Incident 21:05 to about 21:13 UTC: takekash.com crash loop.** The first clip push (widescreen and square copies) filled the 500 MB site volume and the unhandled disk error crashed the server on every restart. Fixed for good in PR #78: startup frees space before anything writes, uploads are refused (507) if they would leave under 150 MB free, and disk errors can't crash the server. PR #79 adds token-protected delete. The push script now sends vertical 9:16 clips only, 8 at a time, removes wrong-format uploads and stops cleanly when storage is full.
- **No paid scheduler for now.** Metricool stays on Free (1 brand, 20 posts a month) until the 30-day test shows a return; Starter 5 ($25 a month) was declined. Supermetrics is not used (trial ended); TikTok numbers come from Metricool for free.
- **Clip host built (PR #76).** takekash.com/clips takes clips pushed from the Mac with a private token and serves them by public URL for schedulers. Old clips are deleted after 21 days and the folder stays under 420 MB of the 500 MB volume.
- **Twitch: Always Publish VODs turned on** (Store past broadcasts was already on), so streams stay on the channel for 7 days for clipping.
- **TikTok baseline (Metricool, Sep 6 to Dec 5):** 148 posts, 125,657 views, median 280. Interview clips median 282 with 15 posts over 1,000; Apex median 376; promo posts median 108.
- **Niche TikTok handles reserved for creation:** @takekashwarzone, @takekashapex, @takekash2k, @takekashmw4.
- **Growth plan section 4 built.** 30-day playbook delivered as a PDF: posting matrix (about 6 posts a day in week 1, about 13 with niche accounts), 60-second rewards-lane spec, Instagram send-clip checklist, Twitch 9:16 library rule. Keep a format only if it reaches 2x its Week 1 baseline over 10 posts.
- **5 new tool pages (PR #74).** ARC Raiders, Delta Force, College Football 27, Battlefield 6, Predecessor. 'Built by a {game} streamer' changed to 'Built for {game} streamers' on all 25 pages (the old line was untrue for most games). All tool descriptions now 148 characters or less.
- **Backlink outreach sent.** Pitches emailed to GamingDebugged (ian@gamingdebugged.com) and Two Average Gamers (2avggamers@gmail.com); contact forms submitted on streamscheme.com and streamer.guide. Why: Seobility external-factors score depends on real links to takekash.com. Rule: only sites that publish a contact and take unpaid pitches; no paid links, no competitors.
- **Pitch email links cleaned.** Gmail had saved takekash.com links as google.com redirect URLs; replaced with plain https://takekash.com before sending.
- **Homepage SEO (PR #72, merged).** Meta description cut from 161 to 146 characters; all 27 inline `style` attributes moved into one stylesheet block. Why: both are Seobility on-page deductions.
- **Earlier today (PR #70, #71).** Homepage headings cut from 21 to 9, long meta descriptions shortened; embed snippet wording fixed.
- **YouTube @takekashgaming profile updated.** Old gaming-arena description replaced with current TakeKash brand text; links changed from paypal.me/Raquanthechef and instagram.com/raquan_the_chef to https://takekash.com and https://www.instagram.com/gtaxzombies.
- **Domain: wait and see.** takekash.com sits in an older DNSimple account (registry shows paid through 2026-12-14). Owner chose to rely on that account's auto-renew; no backup domain bought. A DNSimple support ticket asking to restore access was sent from takekashusa@gmail.com.
- **www.takekash.com redirect: blocked.** Needs DNS access in the older DNSimple account.

## 2026-12-07: Direct posting from takekash.com/post

- **Connected:** YouTube (Raquan Gaming channel), Instagram (@takekashgaming), Facebook Page (TakeKash), TikTok sandbox (@takekashgaming). Google Cloud project `takekash`, OAuth client `takekash-web`; Meta app 1583924846453251 with the Instagram and Pages use cases added.
- **TikTok runs on the sandbox app until approval.** Railway TIKTOK_CLIENT_KEY/SECRET hold the sandbox pair. After approval, swap both back to the production pair (key awmxxmojgt8r931f).
- **TikTok resubmission:** the app's Website URL moves to https://takekash.com/tiktok (the reviewer saw the old homepage as unfinished); the third-party podcast demo was removed. Pending: a new demo video of the sandbox flow using the owner's own gameplay clip, then submit.
- **PR #94 (merged):** pasted credential variables are trimmed at boot (a trailing newline in YOUTUBE_CLIENT_ID caused invalid_client). Connected accounts are saved to disk for every platform, the store is keyed on EDGE_SECRET instead of the rotating TikTok secret, and sessions last 30 days with each use renewing them.
- **X connected (@TakeKashStudios).** X developer console app 33718790, OAuth 2.0 web client, Read and write, callback takekash.com/oauth-callback. X bills from prepaid credits: Post: Create costs $0.015, but $0.200 when the post contains a URL, so X captions carry no links. Balance $0 until the owner adds credits; posts fail until then.
- **Blocked: LinkedIn.** LinkedIn won't let the account create a company Page yet ("not enough connections"), and the developer app must belong to a Page the owner runs. Retry once the account has more connections.

- **One posting page (PR #96).** TikTok now posts from takekash.com/post next to YouTube, Instagram, Facebook, X and LinkedIn; /tiktok redirects there and the TikTok login returns there. The TikTok-required controls (privacy with no default, Comment/Duet/Stitch, content disclosure, Music Usage / Branded Content declaration, max-length check) show when TikTok is ticked. The TikTok app's Website URL should be https://takekash.com/post.
- **TikTok sandbox limits found while recording the demo:** the sandbox can't use PULL_FROM_URL (domain verified only on the production app), so TIKTOK_PULL_FROM_URL=0 (file upload) until approval; and an unaudited app can only post to a private TikTok account (unaudited_client_can_only_post_to_private_accounts).

## Open items (owner)

- TikTok @takekashgaming website still points to the GtaxZombies YouTube channel. TikTok only lets you edit the website link in the mobile app.
- Instagram @gtaxzombies bio ("Mr.Motivate / Rise In Silence") reads differently from the gaming/clip brand. Owner's call.
- LinkedIn profile photo must be uploaded by hand.
- Seobility re-run due 2026-12-06 when free checks reset (scheduled).
- Growth plan: connect TikTok analytics and Instagram insights, name the Cam Capone News podcast host, create niche accounts, reply 'go' before any posting.

## 2026-12-09 — "Deployment crashed" emails on every deploy
- Cause: Railway stops the old container with SIGTERM on each deploy. server.mjs had no handler, so Node died by signal; railway-boot.mjs turned the missing exit code into exit(1), which Railway reports as a crash (emails Dec 8 19:46 and 21:22 UTC). The site itself stayed up (latest deploy SUCCESS, homepage verified).
- Fix: server closes and exits 0 on SIGTERM/SIGINT (forced after 8 s); the boot wrapper exits 0 when the stop was requested.
- Safeguard: tests/graceful-stop.test.mjs fails if the site ever exits by signal again; it runs in the daily test swarm.

## 2026-12-10: Professional funnel at takekash.com/pros
- **Why:** owner moved outreach to qualified, high-value buyers ("make rich people's jobs easier"). Fridays now email founders, financial advisors, real estate teams, attorneys, practice owners, coaches and speakers. The site spoke mostly to streamers, so these leads had nowhere credible to land.
- **Page:** /pros covers who it's for, how it works (send link, we pick moments, a person checks every clip, you approve), the $100/mo Clip Agent (existing Business Agent Starter Stripe link), a free 3-clip sample form and FAQ. It promises only what the system does: clips go to the client and their compliance reviewer before anything posts, setup within 72 hours, volume set during setup. No invented results.
- **Funnel wiring:** sample requests from /pros are tagged `seg: "pro"` and run in talk mode. The owner gets a "PRO LEAD" email on request and again on delivery (follow up in 2 days). Professionals get an approval-first delivery email with one next step (/pros#plan) and no creator upsells. The Clip Agent brief now asks who approves clips and offers LinkedIn, and the client plan states the approval step. Funnel counters: page_pros, pros_buy_click, pros_request, pros_delivered.
- **Links:** homepage card and footer, /agents, sitemap, chat assistant.
- **Safeguard:** tests/pros-funnel.test.mjs (20 checks) fails if any step comes unwired.
- **Outreach:** professional emails link to https://takekash.com/pros?utm_source=outreach so visits and orders count under "outreach".

## 2026-12-10: takekash.com organized into six sections
- **Why:** owner: "compile TakeKash into sections so it's not a maze." The homepage nav had 10 mixed links (SEO Studio, Upload Kit, events, partners, ebooks, Clip Studio, Done for you...), the shared bar only knew Shop/Gear/Watch/Guides, and business pages had no home.
- **Sections:** Creators, Business, Shop, Gear deals, Watch, Learn. eco.js holds the one list (key, hub, page pattern): the bar on top of every page highlights the current section, and the doors at the bottom open the others.
- **New hubs:** /creators (clips, post and grow, earn, learn) and /business (professionals, clips by what you record, AI agents and builds, advertise/press/contact). Shop, Gear deals, Watch and Learn keep their existing hubs.
- **Homepage:** nav is now Creators · Business · Shop · Watch · Learn · Pricing · Get my clips. "Pick your section" shows six section cards. The footer lists the sections.
- **Ad strip** shows only on Gear deals, Watch, Learn and /brands, as before; never on business pages.
- **Tracking:** eco_{section}_to_{section} now covers creators/business/learn; page_creators and page_business added.
- **Safeguard:** tests/sections.test.mjs fails if a sitemap page belongs to no section (or two), isn't linked from the homepage or a hub, or the homepage nav grows past 7 items. New pages must be added to a section to ship.

## 2026-12-10 — Permanent analytics archive
- Decision: keep every day of analytics forever for long-range research. New `lib/archive.cjs` + `archive-run` (daily 06:17 UTC) roll each finished day's site funnel counters and YouTube view totals into the `archive` store; past days are final and the archive never deletes. The first run backfills every day the funnel store already has.
- Off-machine copy: every Sunday the owner gets the not-yet-emailed days as CSV by email, so Gmail holds a full copy even if the Mac disk fails (the encrypted backups only keep about 30 days).
- Export: `GET /api/archive?format=csv` (owner sign-in) gives the whole history as a spreadsheet; `from`/`to` narrow it.
- Outreach, reply and funding stats live in the Drive outreach log; the daily reply-triage task adds a dated stats block there.

## 2026-12-10 — 5 posts a day, lead with the winner, year-over-year tracking
- Autopilot posts 5 times a day per account (was 3). Every topic has 5 default times (Central); times proven by real views replace defaults once a time has 3+ measured posts.
- Lead with the winner: the topic with the best average views gets the earliest open slots, and the weekly summary reports the single top post (topic, hook line, hour, hashtags) as the template to copy. Hooks already favor the proven best one, with 20% exploration so new hooks still get tested.
- Schedule horizon stays 6 days: clip links from storage expire after 7 days, so the queue refills continuously instead of booking months ahead. Booking months ahead needs permanent clip links (a Mac pipeline change) — next step when the Mac is linked.
- Analytics archive adds year over year: `/api/archive?compare=yoy` (default last 7 days vs the same dates last year), and the Sunday email includes the comparison. Real comparisons start once the archive is a year old (Dec 2027); until then it says so.

## 2026-12-17: Unattended posting
- Decision (owner): clips post on schedule with no per-post approval. 5 posts a day is the cap for now.
- Already true in code: lib/autopost.cjs schedules clips from the engine into 5 daily slots per account, and the social bridge posts them to TikTok and YouTube Shorts. The owner can still edit or cancel any post in Admin Hub, but nothing waits for a yes.
- Kept on purpose: clips whose title names someone's legal trouble are held for review (views-engine LEGAL_RE) and skipped, so the queue never stalls on them.
- Limits outside our control: TikTok posts stay private until the TikTok app passes audit; YouTube uploads stay private until the Google project passes audit.

## 2026-12-17: Own X scheduler (replaces Typefully for X)
- Cause of the 8 errored Typefully posts: the free plan allows 10 publishes a month and the quota hit 0 (API: used 10, remaining 0, resets 2027-01-01). Not a content problem.
- Decision: X posts go through our own queue (`lib/xqueue.cjs`, runs every 5 minutes, `content/x-queue.json` seeds it). No monthly cap, no per-post approval, 2 posts per check at most.
- Safeguards: every failure is stored with its reason and emailed to the owner once; a post is claimed before sending and never re-sent if the outcome is unknown; refresh tokens are saved before use; posts over 36 hours late are skipped; status at `/api/social/xqueue` (owner only).
- LinkedIn and Threads stay on Typefully (10 publishes a month) until their own posting is built.

## 2026-12-17: Agent Lab in the Admin Hub
- New owner-only tab: call brief writer (nothing is sent), AI agent registry, Prompt Lab, and a toolbox of the tools from the saved posts, each marked Built in / Ready to add / Limited use / Not added.
- Not added, on purpose: Camofox (hides automation from bot protection) and Magpie (pools plans to get around provider limits). Vibe-Trading is backtests only; BugHunter is for our own sites and invited programs only.
- Full AI call briefs need ANTHROPIC_API_KEY in Railway; without it the tab shows a template.

## 2026-12-17: Own hosting kit (Railway replacement, ready not switched)
- `selfhost/` runs the same container with automatic HTTPS, health-checked deploys with rollback, and nightly data backups, on a VPS or behind a Cloudflare Tunnel (home IP never exposed).
- Railway stays live until the new server has run a full day. Credits stay reserved for the takekash project.

## 2026-12-17: Own post scheduler replaces Typefully (X now; LinkedIn and Threads next)
- Admin Hub > Social now has an X queue card: add, cancel and restore posts, see failures and the real reason, connection status. No monthly cap, no per-post approval.
- LinkedIn and Threads are not built yet: LinkedIn needs a LinkedIn developer app (LINKEDIN_CLIENT_ID/SECRET), Threads needs the Meta Threads API enabled on the Meta app.

## 2026-12-17: Own scheduler now covers Facebook Page and Instagram
- Same queue as X (claim before send, no double posts, real failure reasons emailed once). Instagram needs a video link; Facebook takes text or video.
- Each platform keeps its own sealed login, saved when the owner connects at takekash.com/post. Meta logins last about 60 days; an expired one emails the owner and posts wait.
- TikTok stays on the Mac bridge: until TikTok's audit passes, API posts land as drafts, which no scheduler can change.

## 2026-12-17: Old interview clips go out through the site queue (Instagram and Facebook), 5 clips a day
- 97 clips, each posted once to Instagram and once to the Facebook Page from Dec 19 to Jan 7 (9:00, 12:00, 3:00, 6:00, 8:30 PM Central; Facebook 15 minutes after Instagram). Titles and tags come from the old Mac schedule unchanged.
- Videos are uploaded by the Mac about 28 hours ahead (the clip host holds about 420 MB). A post whose video is not up yet waits instead of failing.
- The 96 old Instagram entries on the Mac are marked moved so nothing posts twice. TikTok stays on the Mac until TikTok's audit passes (unaudited apps can only create drafts).

## 2026-12-18: Own hand-off system (Admin Hub > Hand-off)
- Every step of the business has one owner at a time: the site, the Mac, Claude, or the owner. The board shows only what needs the owner; everything else is handled and logged.
- A check runs every 15 minutes (login connections, failed posts, clips not uploaded in time, queue running low, missing Railway variables). Each problem becomes a task; when the problem clears by itself, the task closes by itself.
- A task that fails 3 times, or that a machine owner leaves 6 hours past its due time, moves to the owner with the real reason. The owner is emailed once per task, in one message.
- Any new Claude session starts from the generated brief (standing rules, who owns each step, open work): Hand-off tab > "Copy brief", or GET /api/handoff/brief. Workers claim, complete or fail tasks through POST /api/handoff.
- Safeguards: a claim holds a task for 30 minutes then returns it; tasks hold names of variables, never values; no new variable is required (HANDOFF_TOKEN is optional, only for an outside worker).
- Not automated on purpose: sign-ins, secrets, TikTok audit submission, and anything that sends, posts to new places, or contacts people without approval.

## 2026-12-18: Open work handed to the hand-off board
- content/handoff-standing.json holds what is still open (clip token, Netlify sign-in, TikTok audit, LinkedIn and Threads, own server, Stripe, first-clips check). Each shows on the board with its owner, and closes when its line is removed from the file.
- Netlify deletion is approved by the owner; it waits only on a Netlify sign-in in the browser.

## 2026-12-18: Old Netlify project deleted; clip upload token replaced
- The takekash Netlify project was deleted with the owner's approval. takekash.com was only an alias there (Netlify could not verify DNS), and the live site runs on Railway.
- CLIP_UPLOAD_TOKEN on the Railway site service was replaced. The Mac uploader reads it from a git-ignored file in autoclip-pipeline. A test upload was accepted with the new key and refused with a wrong one.

## 2026-12-18: Helper-agent lane on the hand-off board
- Decision: any local AI agent app can work for the business through the hand-off board. It takes research and drafting tasks, finishes them with a short note, and never publishes, sends or deletes. No third-party agent product is named or promoted on the site, in docs or in the brief.
- How: new owner "agent" on the board; API action "next" hands out the most urgent job in that lane; a worker token (HANDOFF_TOKEN, set by the owner in Railway) can only add, take, finish or fail tasks in the agent lane, never sees the shell command on any task, cannot read the brief or other lanes, and cannot reassign, snooze or sweep.
- Files: lib/handoff.cjs, netlify/functions/handoff.mjs, content/handoff-flows.json, tools/agent/handoff_worker.py, tools/agent/AGENT.md, tests/handoff.test.mjs.
- Still needed from the owner: a machine that can run an agent app (the work Mac on macOS 10.14 is too old for most; the 2016 MacBook Pro on Monterey is the candidate), HANDOFF_TOKEN added in Railway, and the token saved on that machine.

## 2026-12-18: Free tier is 30 minutes of video editing a month
- Free covers the first 30 minutes of video edited each month (resets on the 1st). After that, paid minute plans: Creator 300 minutes and Pro 1,200 minutes a month, on two Stripe prices that still have to be created (they do not exist in the live account yet). Billing works like other editing tools: a monthly plan with a minute allowance, cancel any time.
- The stream-tool membership tiers (Free, Member, Premium) stay as they are.
- Open: enforcing the 30-minute meter and plan allowances in the clip request flow, and checkout needs the Stripe secret key and webhook secret in Railway.

## 2026-12-18: Link watcher removed
- The Mac link watcher (link_inbox.sh) is deleted. A stale copy kept re-downloading the same 13 GB video every ~5 minutes. Source videos are now clipped by one direct run of clip_pipeline.sh on a finished download. A copy of the script is kept in patches/backups/ on the Mac.
- Fastest first-payment path: the live Stripe payment links on /clip-studio. Orders are fulfilled by hand from Stripe receipt emails until STRIPE_WEBHOOK_SECRET and STRIPE_SECRET_KEY are set in Railway.

## 2026-12-19: Own post queue now covers Threads and LinkedIn (Typefully no longer needed)
- Cause: Typefully's free plan (10 publishes a month) ran out again; the owner asked for our own version.
- Threads: own login on takekash.com/post (Threads app ID, threads.com login), 60-day token refreshed by itself in its last 7 days. Posts publish in two steps; the container id is saved, so a retry never makes a second post.
- LinkedIn: text posts through the Posts API, reserved characters escaped so posts are not cut short. LinkedIn logins last about 60 days with no refresh; an expired one emails the owner once and posts wait. API version moved from 202506 (retired) to 202611.
- Blog announcements now go to X, Threads and LinkedIn through the queue by themselves, only for networks that are connected. Facebook keeps the emailed caption.
- Still needed from the owner: THREADS_APP_ID and THREADS_APP_SECRET, LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in Railway, then connect each once at takekash.com/post (hand-off task st:linkedin-threads).

## 2026-12-20: KashTown showcase lives on takekash.com/kashtown/
- /kashtown/ is the KashTown showcase in the site's black and gold style: the realistic Rancho Cucamonga city (Blender renders from OpenStreetMap roads and footprints, Poly Haven CC0 materials, sky and props), the Kash Bot crew, the Time Vault with the ancients, and the Archive below it that tracks referral links for marketing directors. Easter eggs (tap the logo 3 times, the eye glyph, the vault picture, or type "maat") open real Ptahhotep sayings.
- The interactive 3D town moved to /kashtown/3d/ (noindex, it is an app). The live town stays at /town/.
- /kashtown is part of the Business section (eco.js), linked from the Business hub and from /town/welcome/, and is in the sitemap.
- Render fix: overlapping road and sidewalk ribbons now sit a few millimetres apart; coincident faces shadowed each other and rendered as a black strip.
- Still needed from the owner: allow files.makehumancommunity.org (realistic eyes, hair and clothes for MPFB humans) and a Google Maps Platform key with Map Tiles API (photoreal buildings).

## 2026-12-20: Command Center beacon and the Beacon's Seven Kash Bots
- In KashTown's Time Vault the Command Center is the energy beacon: a gold-banded obelisk fed by light running in along the sun-dial lines, with a pillar of light into the sky. Seven tablets orbit it, one per bot, and the seven bots stand around it. A new section on /kashtown/ (#command-center) has the beacon shot, the seven-bot lineup and one card per bot. Prices follow the agents offer: from $100 a month.
- The seven bots: Ringer (phone agent), Builder (websites), Herald (social desk), Oracle (company brain), Kash (crew boss), Runner (browser autopilot), Scout (lead machine). The kit is in tools/kashbots/ and installs on the 2016 MacBook Pro with one command (`curl -fsSL https://takekash.com/tools/kashbots/install.sh | bash`). Self-hosted open-source engines only, no cloud servers, no Railway credits.
- The site pages name no outside products. The engines and licenses are listed only in tools/kashbots/README.md.
- Still needed from the owner: a Claude API key in ~/kashbots/.env, and a phone number with a voice webhook for Ringer (the phone line is the only outside cost).

## 2026-12-20: Client plans are Free, Monthly and Annual only; Annual is the headline (price superseded below: All-Access $997)
- Every client service is offered three ways only: Free (the basics), Monthly and Annual. No setup fees.
- Free: Scout 25 business leads a month, Oracle with up to 10 documents, Herald 10 post drafts a month. No card.
- Monthly: $100 a month for one agent at full power (any agent or one of the Beacon's Seven), cancel anytime.
- Annual is the marketing price point: $1,200 a year for every agent and all seven Kash Bots with every feature and capability (Ringer with 500 call minutes a month, Builder, Herald for up to 5 brands, unlimited Oracle, Kash, Runner, Scout with 1,000 leads a month, Clip Agent, KashBridge, priority support). It is shown first and marked as the best value on /agents, /kashtown/, /business, /town/welcome/, /sermon-clips and /meeting-clips.
- KashBridge's setup fee and per-hour bulk clipping pricing are gone: both are included in Annual.
- Open: the Annual checkout link (the Annual button goes to the contact page until it exists); the one-time fixed prices on /build and the one-time Website Build Stripe product still need moving into this model.

## 2026-12-20: All services are Free, Monthly or All-Access Annual ($997/yr)
- Rule for every client service: three ways only, free basics, monthly, or annual. No one-time packs, bundles, deposits or setup fees. Annual is the marketing headline and gets every feature.
- All-Access Annual is $997 a year (about $83 a month), chosen by the owner: every service and every feature, including 40 done-for-you clips a month posted to 5 platforms, all seven Kash Bots and every agent (Ringer 500 call minutes a month, Herald up to 5 brands, Scout 1,000 leads a month), the website on the site plan, Overlay + Alerts and panels, Premium membership with unlimited SEO Studio, KashBridge and priority support. It replaces the $1,200 agents annual from earlier today.
- Why $997: under the $1,000 mark, and below what clips alone cost on the Grow annual plan ($1,432). The work runs on our own machines and the cheap Claude model, so the costs stay low.
- Site plan: $49 a month for a website built, hosted and updated, and included in All-Access. Other builds are monthly at the old starting price divided by 10, with annual at 10 times monthly: store $120/mo, web app $250/mo, mobile app $400/mo. Bots and AI tools ride on the $100 agent plan. lib/build-plan.cjs quotes these.
- Stripe (live): products "TakeKash All-Access Annual" (price_1UorKRETAghtnxCvFQkBcU0o, $997/yr) and "TakeKash Site Plan" (price_1UorKSETAghtnxCvRGWSwTnv, $49/mo), tax code txcd_10103001 (SaaS, business use, confirmed by the owner). Payment links plink_1UorKaETAghtnxCvMUZYZanT and plink_1UorKaETAghtnxCvLbKbJQ6j, with automatic tax on, both registered in lib/store-links.cjs. Stripe Tax is active but there is no Texas registration yet, so no tax is collected (a preview returned taxability_reason not_collecting). Add the Texas registration in Stripe once the sales tax permit is issued.
- Pages changed: new /plans (Shop section, sitemap), homepage plan cards, /agents, /clip-studio (one-time packs, add-ons and bundles removed, FAQ and its schema data updated), /services, /store (one-time checkout removed), /shop, /membership (one-time add-ons removed), /build (monthly plans, monthly budget options), /seo, /brands (monthly or annual partnerships), /business, /kashtown/, /town/welcome/, /sermon-clips, /meeting-clips.
- Still one-time under the hood: the old one-time payment links stay active in Stripe so past buyers still match in fulfillment, but no page sells them. The website ad engine (site-ads) still sells view packs; brand emails now offer monthly or annual and ask the brand to reply for checkout. Brand ad checkouts need their own tax category confirmed before links are made.

## 2026-12-20: Paid outside pieces replaced with our own, and sold as services
- Rule from the owner: anything that isn't free gets built ourselves and added as a service. We stop recommending things we can implement, and just implement them.
- Claude API bill -> a free local brain. llama.cpp server on the 2016 Mac runs Qwen 2.5 7B (port 8081) and Llama 3.2 3B (port 8082, voice). Every Kash Bot uses it by default (tools/kashbots/brain.py, KASHBOTS_BRAIN=local). Claude stays an opt-in switch.
- Phone number and per-minute bill -> Ringer's web voice line. A "Talk to us" button for any website, with audio over the Cloudflare tunnel websocket (never peer to peer, so the home IP stays hidden). Sold as "Website Voice Receptionist" on /agents. The phone line stays optional.
- Private AI Brain (Oracle on the local model) added as its own service card on /agents. Both new services are included in All-Access.
- Google Maps photoreal tiles bill money per use, so KashTown keeps our own city built from free OpenStreetMap data and free textures. The Maps key isn't used.
- Website ads now renew monthly: each paid renewal adds 5,000 views and puts a finished ad back live, once per invoice (lib/site-ads.cjs refill, invoice.paid in the Stripe webhook). The monthly checkout waits on the brand-ad tax category.
- The 3D town (/kashtown/3d/) now has the Command Center beacon: a light pillar from the HQ crown, gold feed lines, and the Beacon's Seven orbiting as tablets.

## 2026-12-20: Realistic Kash Bot people
- The free MakeHuman system asset pack (CC0: skins, eyes, hair, eyebrows, clothes, shoes) is installed into MPFB. kashtown/mh_real.py builds rigged, posed, realistic crew members with dark-brown irises and dyed hair, avoiding clothes that carry another brand's logo. The first realistic lineup (Kash, Oracle, Herald, Scout) is on /kashtown/ under "The crew, for real".
- Stripe now sends invoice.paid to the site webhook, so monthly website ads refill on renewal.

## 2026-12-20: Website ads are sold monthly or yearly
- Stripe product "Website ad: 5,000 views a month", tax code txcd_10701000 (Website Advertising, confirmed by the owner). Prices: $50 a month (price_1UosgHETAghtnxCvDMzHHfvU) and $500 a year, 12 months for the price of 10 (price_1UosgNETAghtnxCvLpObM8Ar). Payment links plink_1UosgYETAghtnxCvX9lPxd3d (monthly, 5,000 views) and plink_1UosgYETAghtnxCvpvbYQV7r (yearly, 60,000 views), with automatic tax on. The views ride on the link's metadata.
- Each paid renewal adds the plan's views again. /brands, the brand plan email and the ad renew link now point at these. The old one-time $50 link stays active only so past buyers still match.

## 2026-12-20: Learn tab: Meet the Kash Bots
- New Learn guide /guides/meet-the-agents, first card on the Learn hub. For each of the seven bots it covers what the bot does, how it works, the rule it never breaks and who it's for. It also covers the four other agents, how the crew works together around the Command Center, the plans (free, $100 a month, All-Access $997 a year) and an FAQ with schema data. It names no outside products.
- Linked from /agents, /kashtown/ and the sitemap.

## 2026-12-20: Kash Bots run in one Linux container (fix for the failed Mac install)
- Cause: the first run on the iMac failed at step 3. cryptography 51 (pulled in by crewAI through pyjwt) has no ready-made package for Intel Macs, so it tried to compile with Rust, and the Rust installer hit a permissions error in an old cache. Checking the full dependency trees for Intel macOS showed the same problem with crewAI's vector database (lancedb) and Ringer's audio stack. Patching one package at a time would keep breaking.
- Fix: every bot runs in one Linux image (tools/kashbots/Dockerfile). Linux x86_64 has ready-made packages for all three environments (checked by installing them clean). The local models run in the llama.cpp server container. The installer no longer installs Python, Node or llama.cpp on the Mac and removes the leftover ~/kashbots/venvs. Ports still bind to 127.0.0.1 only, and calls still come in through the Cloudflare tunnel.
- Safeguards: pinned versions in the image, `kashbots check` runs every bot's self-check inside the image at the end of the install, and the compose file was validated with docker compose config before release.

## 2026-12-20: Our own voice relay: takekash.com/talk reaches Ringer on the Mac
- Built in place of relying on a tunnel service for the main site. The Mac dials out to takekash.com and holds one control socket. Each caller on /talk gets a fresh leg socket from the Mac, and the site pipes the two together. No open port on the Mac and no home IP exposed.
- Pairing: the Mac makes its own secret, sends it once over HTTPS (/api/voice/register), and stays locked out until the owner taps the Approve link in the email (signed, 7 days). Every socket after that proves itself with an HMAC of a fresh challenge. A known device can't be overwritten, there's a cap of 5 devices and 3 calls at once, callers are checked by origin, and the leg wait times out after 15 seconds.
- Files: lib/voice-relay.cjs, server/voice-relay.mjs (attached to the site server and guarded, so the site still runs if the socket library were missing), netlify/functions/voice-relay.mjs (register, approve, status), tools/kashbots/relay.py (runs inside the Ringer container), and the public page /talk. The site image now installs ws on its own.
- Tested end to end locally: register, approve, online, a call carrying audio and text both ways, 3 calls at once, a wrong origin refused, a leg without proof refused, offline reported.

## 2026-12-21 Toolbox completion
- Kash Bots now ships MarkItDown (`kashbots read`) and HyperFrames (`kashbots video`) in the container; toolbox entries flipped to Built in for MarkItDown, HyperFrames, Firecrawl/Browser-use (Scout, Runner), Ollama (our own llama.cpp Brain) and OpenMausBot (our Kash crew). Still Ready to add (need a host or your decision): CLI-Anything, Open-Generative-AI, MiniMind, Mem0, n8n, skill lists. Limited use and Not added entries unchanged.
- /tools page links the stream overlay maker, the voice line and the bot guide; overlay added to the sitemap.

## 2026-12-21: One front door for social traffic (takekash.com/links)
- Every social bio points to takekash.com/links?utm_source=<platform>. Door order: 3 free clips (the promise in every clip post), Twitch follow, Growth Kit email signup, blog, Clip Club and Brands. Kept out of search (noindex).
- Each door click is counted (links_to_<door>), and the visit's source is passed on to the next page so orders and signups keep their source.
- Source counting now runs on every page that loads the site bar (blog, watch, guides, creators), not just the home page. Threads is its own source instead of "other".
- The Growth Kit email box now also shows on blog posts (blog readers are small streamers: the list's audience).

## 2026-12-21: One name: TakeKash Gaming (@takekashgaming)
- Owner's call: every page, email, blog byline, clip title and hashtag uses TakeKash Gaming / @takekashgaming. TikTok and YouTube links point to @takekashgaming; the duplicate @gtaxzombies entries were removed from /watch.
- Still on the old name because the account itself has not been renamed: Twitch (twitch.tv/gtaxzombies, also the player on /watch) and Instagram (@gtaxzombies). Swap those links once the owner renames them.
- Not changed on purpose: internal account ids ("gtaxzombies" in the post queues), the YouTube stats label for the @gtaxzombies channel, and the 97 interview clips already queued (their captions were seeded before; the queue never rewrites a seeded post).
- 2026-12-21 follow-up: X stays @TakeKashStudios (owner's call). Twitch and Instagram renames are on the hand-off board (st:rename-accounts).
- 2026-12-21: Owner renamed Twitch and Instagram to takekashgaming. Site links, the /watch player and schema links now use twitch.tv/takekashgaming and instagram.com/takekashgaming; hand-off task st:rename-accounts closed.

- 2026-12-22 n8n and Mem0 built into the Kash Bots kit (kashbots n8n, kashbots memory). Why: both ran in no host yet; running on the Mac costs nothing and keeps Railway credits for the takekash project. MiniMind (needs a rented GPU), Open-Generative-AI (model APIs cost money) and CLI-Anything (a Claude plugin) stay parked on purpose.

- 2026-12-22 Post Desk built as the first module of one in-house service (queue on takekash.com, publishing from the Mac kit). Why: owner wants one service with no outside limits; Metricool and Typefully stay until the 8 queued Price Trap reels finish on 29 Dec because their video files live on Metricool storage.

## 2026-12-22: post queue failures and account holds
- Since Dec 19 every queued post had failed: Facebook (user login used where the Page token is required, fixed),
  Instagram (the Meta login never granted instagram_content_publish, needs a reconnect), X (API credits used up).
- A broken account now puts only that network on hold: posts stay scheduled, one email, one retry every 6 hours,
  backlog re-spread in its original order when it works. Failed account-level posts are revived once.
- /api/clips-needed lists the videos due in 14 hours so the Mac uploader can send re-spread ones.


## 2026-12-22: auto-post everywhere with per-network, per-category SEO
- Every video in the queue or on the Social calendar now gets a post on every connected network (lib/autofeed.cjs), 5 times a day per network. YouTube joined the queue; TikTok stays a draft through the Mac bridge.
- Words are written per network and category at the moment of sending (lib/playbook.cjs); the owner edits the rules at takekash.com/post. Text the owner typed is never rewritten.
- YouTube uploads default to PRIVATE (owner reviews); changeable per category in the rules.
- Custom thumbnails (lib/thumb.cjs, ffmpeg now in the server image) for YouTube, Instagram and Facebook. X, Threads and TikTok accept none through their APIs.
- Clip host: disk reserve 150 MB -> 60 MB (interview2_window20 kept failing with "storage full"); the Mac uploads at most 5 files 9 hours ahead.

## 2026-12-22: TikTok drafts are sent by our own server
- Decision: every due TikTok post is uploaded to the owner's TikTok inbox as a draft by takekash.com (lib/ttdrafts.cjs), not by the Mac bridge (the Mac never had a TikTok login, so it could not post).
- Why drafts: TikTok requires the creator to choose and confirm each public post, and the production app is not approved yet (rejected 2026-12-21: the demo video did not show the site). The sandbox app allows user.info.basic, video.publish and video.upload for @takekashgaming.
- Limits: at most 4 automatic drafts in 24 hours (TikTok stops at 5 unfinished). TikTok takes no caption with a draft, so /post lists each caption with a copy button.
- One step for the owner: disconnect and connect TikTok once to grant the draft permission.

## 2026-12-23: TikTok posting on /post is open to any creator
- Why: TikTok's Content Sharing Guidelines refuse tools that only upload to your own or your team's accounts, and the app review guidelines refuse private-use apps. The old /post page was owner-only, so a new demo video alone would have been rejected again.
- Any creator logs in with TikTok, picks a video from their device (MP4/MOV, 95 MB), then Direct Posts it or sends it to their own drafts. The copy sits in the container temp folder (never the data volume or /clips/) and is deleted after sending, on disconnect, or after 1 hour.
- /post looks the same to everyone. The owner opens the desk (clips, other networks, auto-post, drafts list) once per browser with takekash.com/post/?desk=1.
- Owner-only stays owner-only: TakeKash's clips, the other six networks, auto-post, SEO rules, unattended drafts. (Before this change any logged-in TikTok account could post or preview a TakeKash clip by name; that is closed.)
- Login always shows TikTok's permission screen (disable_auto_auth=1); Disconnect revokes a creator's grant on TikTok's side.

## 2026-12-25 — One brand: TakeKash
Decision: every public name on the site, in captions and in posting accounts is TakeKash / TakeKash Gaming. Queued and stored captions are renamed on the way out (lib/brand.cjs); tests/brand.test.mjs blocks the old name from coming back.

## 2026-12-26: TakeKash rebrand sweep

- Brand is TakeKash / TakeKash Gaming everywhere. 11 MailerLite funnel emails (all switched off) renamed, links and footers updated. AdWhispr brand profile and the sign-up group renamed.
- Kept on purpose: the youtube.com/@gtaxzombies and kick.com/gtaxzombies addresses, because those handles have not been changed.
- Typefully errors: the free plan's 10 posts a month were used up (resets 2027-01-01). Nothing was re-queued.
- MailerLite cannot send as takekash.com until its 3 DNS records are added. DNS is in the older DNSimple account.
- takekash.com registry expiry is now 2027-12-14 (renewed).

## 2026-12-26: Fiverr drafts, Twitch prefix, EditFlow button

- Fiverr: the gaming, podcast and overlay gig drafts carry TakeKash media. No gig promises auto-posting (a posting plan is sold instead). Saved as drafts, not published.
- Twitch emote prefix changed from gtaxzo to takeka1 (permanent). The daily Twitch whisper task is off.
- Home page: the hidden EditFlow section's $19/mo button pointed at a Stripe link that is not in the connected TakeKash account (its checkout shows an old web address as the business name), so this account's webhook would never see the sale. It now opens /editflow-app. Old link: https://buy.stripe.com/6oU28r5C7eK5ajWgQnc3m01
- Open: paid plans on the site still promise clips "posted for you"; the Typefully queue holds more than 10 posts a month.

## 2026-12-26: Every paid checkout gets the right delivery

- The $249 + $29/mo local website checkout was missing from lib/store-links.cjs, so its buyer would have been handled as an EditFlow Pro sale and emailed EditFlow access. It now has its own welcome and brief.
- Guard: EditFlow Pro is only fulfilled for the link pinned in EDITFLOW_PAYMENT_LINK_ID. Any other unlisted checkout alerts the owner and sends the buyer nothing.
- Checked 2026-12-26: every buy button on the site points at an active link in the TakeKash Stripe account.
- Stripe: "(Monthly)" removed from the names of the Grow, Scale and Unlimited clip products, because their yearly checkouts showed it too.
- The YouTube stats feed is tried three times on a 5xx. Buyer email checked: the Gmail sender is collecting from the outbox. The local website checkout had no completed sales, so no buyer got the wrong email.
- Still open: Stripe product text and site pages promise auto-posting to clients' accounts.

## 2026-12-26 Posting plan instead of posting for the client
- Decision (approved by the owner): plans no longer promise that TakeKash posts to a client's accounts. They promise a posting plan: captions, hashtags and suggested times per platform, and the client posts.
- Why: no system posts to client accounts yet, so the old wording sold something that could not be delivered.
- Changed: clip studio, plans, services, shop, store, home, membership, agents, sermon, pros and creators pages, llms.txt, two trial/creator emails (saved copies are reworded on their next run). "Captions + Post Everywhere" is now "Captions + Posting Plan".
- Unchanged: the /post TikTok tool, where creators post their own clips.
- Guard: tests/posting-wording.test.mjs fails if a posting promise returns to those files.

## 2026-12-26 Queued posts spread to 10 a month
- Decision (approved by the owner): the queued Typefully posts go out at 10 a month, the free plan's limit, instead of bunching up in late December and early January.
- Done: 33 posts rescheduled with the same text. January 10, February 10, March 10, April 3 (last one April 8).
- Held: the year-end LinkedIn post (draft 12709230, "next year's content in January") is saved as a draft until the owner chooses what to do with it.
- Checked: the Stripe checkout page for the captions product shows the new "Posting Plan" name.
- Found: the trial emails quoted $9.99 and $500 plans that the site does not sell (fixed, next entry).

## 2026-12-26 Trial email prices and the year-end post
- Decision (approved by the owner): the two trial emails quote the prices the site sells: Creator $19 (50 clips), Pro $49 (unlimited), done-for-you from $179 (80 clips). Saved copies are reworded before the next scheduled send (the sender now refreshes them first; before that only a sign-up or an admin visit did).
- Guard: tests/email-prices.test.mjs fails if an email quotes a monthly price the site does not show.
- Decision (approved by the owner): the year-end LinkedIn post now says "this year" and "last year" for January and goes out January 3. The January 28 streamers post moved to April 11. Monthly counts stay at 10, 10, 10 and 4.
- Found: several emails said only clips scoring 90+ go out, while the paid plans on the site say 85+ (fixed, next entry).

## 2026-12-26 Clip score standard
- Decision (owner): 85+ is the standard; 90+ is for Premium (the $90 clip pack). The three emails that said 90 now say this, saved copies included.
- Guard: tests/email-prices.test.mjs fails if an email quotes another score, or 90 without naming Premium.
- Open: the $25 Basic pack still says 80+ (lib/store.cjs).

## 2026-12-27 Premium clip pack back on the Clip Studio page
- Decision (owner): promote Premium on the same page as the plans, with the website's numbers. $90 one time, up to 25 clips from 2.5 hours, 90+ only (existing Stripe product and link).
- This changes the Dec 20 "free, monthly, annual only" wording: Plans, Services and Clip Studio now name the one pack. Basic and Standard stay off the site.
- Emails that quote a price now link to a page that shows it. Guard: tests/email-prices.test.mjs checks each link, price and anchor.

## 2026-12-27 KashTown is live to the public
- Decision (owner: "public"): takekash.com/town shows the real Kash Bots to everyone, instead of a canned preview unless the owner signs in.
- How: GET /api/town/public sends status and timing only. Titles and wording come from a fixed list (lib/town-public.cjs); nothing a bot typed is passed through, and an unlisted bot shows as "Crew Member". The owner feed (/api/town) still needs a sign-in.
- Residents are walking pixel people instead of dots, and the map scrolls sideways on a phone so its labels are readable.
- If the live feed is down or empty, the page shows the sample town and says so. Guard: tests/town-public.test.mjs.

## 2026-12-27 Scheduled Claude tasks live in KashTown, and the town works as a normal web page
- Decision (owner): the scheduled tasks check in to KashTown. Residents: Operator, Connector Guard, Outreach Writer, Reply Triage, Blog Writer, Tool Scout, Business Review.
- How: each task updates crew/<id>.json on the "crew-status" branch when it starts and ends. The site reads those files every 5 minutes (lib/crew-checkin.cjs). No token in any prompt, no redeploys, and only status and time are read.
- A run that never signs off shows as stuck after 3 hours. A task that misses its schedule shows as offline.
- /town has site navigation, fits the window on a desktop, no longer has a scroll area inside a scroll area, and can be found by search engines.
- Guard: tests/crew-checkin.test.mjs.

## 2026-12-27 One roster for every Kash Bot, with alternate routes
- Decision (owner): every bot is listed and labelled, tied into one system, and has an alternate route.
- One list: lib/crew-roster.cjs (24 bots in 4 crews: Site, Cloud, Mac, the Beacon's Seven). KashTown, the public feed, the check-ins and the hand-off sweep all read it. The unnamed "Crew Members" were the Mac crew from the pipeline's roster: Clip Cutter, Dead Space Scout, Clip Reviewer, Clip Uploader, Keep Awake and Heartbeat.
- takekash.com/town shows the whole crew under the map: status, when it runs, who it hands work to, and who covers when it is down.
- Alternate routes that run by themselves: a quiet or stuck scheduled bot opens a hand-off task that closes itself, and a cloud task still open after about a day goes to the owner; check-ins have a second address; the Mac's hourly call stands in for on-demand Mac bots that do not report; the town page falls back to the last live copy, then the sample.
- Approved by the owner the same day: Connector Guard restarts a missed or stuck cloud run once, the next morning (at most 2 a morning, never a task the owner turned off, not when its next run is due within 12 hours). The daily Operator therefore catches up on its own next run.
- Corrected the same day: the live site IS backed up (encrypted, daily, to the bucket, by scripts/railway-boot.mjs). An earlier version of this entry said it was not, because only Railway's own volume backups were checked.
- Guard: tests/crew-roster.test.mjs.

## 2026-12-27 Every backup is proven to open, and a stopped backup is noticed
- Decision (owner: "do both"): prove and report the live site's backups. The daily encrypted copy already existed; nothing checked it, reported it or noticed if it stopped (its log lives in the container and is lost on each deploy).
- After each backup the stored copy is downloaded, decrypted and listed, and must hold at least 90% of the live files. A failed backup or check is tried again every 15 minutes.
- The result is kept on the data volume. Backup Keeper reports it in KashTown (now Site crew), and the health email tells the owner if a copy fails or none was made for 30 hours.
- By hand: `node scripts/backup-verify.mjs latest`. Guard: tests/backup-live.test.mjs.

## 2026-12-27 KashTown is a robot build site
- Decision (owner, from a reference picture): /town shows the crew as robots building at night, with drones and a glowing blueprint. Drawn from scratch in black and gold; the stock picture itself is not used.
- town/build.js draws it from the live crew list. Left tower = Cloud crew, right tower = Mac crew, ground = Site crew, drones = the Beacon's Seven. Working = welding or hammering, on call = standing by, stuck = red warning, finished = green check, offline = powered down.
- The blueprint lights one panel per step the bots finished in the last 24 hours (40 panels). The street map stays as a second view, and a visitor's choice is remembered.
- Guard: tests/town-build.test.mjs.

## 2026-12-27 A second copy of every site backup goes to Google Drive
- Decision (owner: "yes"): keep an encrypted copy outside Railway, so losing that account does not lose the backups too.
- Route: our own Google Apps Script in the owner's account (drive-backup/), like the Gmail sender. No Zapier tasks and no stored key: the site checks Google's signed identity for the owner's email, pinned to that one script, then gives a 30-minute link to the encrypted file.
- The script can see only files it made. Every 6 hours it copies a new backup, and the copy counts only if Google's SHA-256 matches the backup the site opened and checked. It keeps 30 copies, up to 3 GB.
- The health email tells the owner if no copy reaches Drive for 48 hours.
- To open one: `node scripts/backup-open.mjs <file.tkb> <new folder>` with BACKUP_PASSPHRASE set. That passphrase must also be kept outside Railway, or no copy can be opened.
- Guard: tests/backup-offsite.test.mjs.

## 2026-12-27 KashTown opens on the ancient town, a live 3D model
- Decision (owner: "update it to the ancient town and 3d live model and description"): /town opens on a 3D model of the Time Vault world. The build site and the street map stay as the other two views.
- town/ancient.js builds it in code with three.js (same version and host as /kashtown/3d/). Each of the 17 bots has its own ancient workplace, and the Beacon's Seven are the tablets around the obelisk. The fire over a roof is the bot's real status. The sun follows the clock in Rancho Cucamonga.
- Every place is described in text on the page, so it can be read, searched and used without 3D. If 3D cannot load, the page shows the build site.
- Guard: tests/town-ancient.test.mjs fails if a new bot has no building or no description.

- 2026-12-28 — AdSense turned on for content pages (/watch, /deals, /guides, /blog) with ad unit 8374457538. A paid sponsor still comes first; if Google serves nothing, our own "Your brand here" ad shows instead.

## 2026-12-28 One "tk" command finds files on the Mac, Downloads first
- Problem (owner: "that's been a big problem for us"): commands failed because Terminal was in the wrong folder, or a downloaded file had a changed name.
- Decision: scripts/tk.mjs, installed once with scripts/install-tk.sh. It works from any folder, always looks in Downloads first, then Desktop, Documents and the rest of the home folder. "(1)", " copy" and an added .txt never stop a match. It finds project folders by their GitHub address, so moving one does not break it.
- It reads, unzips, applies patches to the project they fit, and proves backups. A downloaded script or patch runs only after a "y". If the Mac blocks Terminal from Downloads, it says which setting to change.
- `tk backup` checks a backup in memory, so no unlocked copy is left on the disk.
- New commands for the owner should use tk, not paths that depend on the folder.
- Guard: tests/tk.test.mjs.

## 2026-12-30: funnel and navigation finished (PR #183)
- The $19 and $49 buttons were broken (unknown price IDs, placeholder key). They now use Stripe payment links.
- Creator delivers 50 clips a month plus SEO Studio; Pro delivers "unlimited" clips (granted as 1,000 a month) plus SEO Studio.
- Fixed the stream overlay tool, removed unreachable homepage pages, added the section bar to more pages.
- Health check now warns when sales cannot be delivered.
- Open: STRIPE_WEBHOOK_SECRET must be set on Railway by the owner; until then paid orders are not delivered automatically.
- Update (2026-12-30): the webhook signing secret is now set on the site service and the endpoint rejects bad signatures. First real sale will confirm delivery.
- Joined the Content Rewards campaign "SEGA - Stranger Than Heaven, Minami Story Trailer" (official footage only, no added music or AI voice, logo and exact caption required).

## 2026-12-30 Every buy button is tested daily, and the Hand-off board only holds real work
- Decision (owner: "yes"): lib/buy-check.cjs tests every way to buy, from button to delivery. Daily while all is well, hourly while something is broken. Problems go into the health email and onto the Hand-off board as priority 1, and clear by themselves.
- It checks each payment link is on the delivery list and switched on in Stripe, starts one real ebook checkout (nobody is charged), checks the ebook files are there, and sends the sale webhook a forged and a signed event.
- Found on the first pass: STRIPE_SECRET_KEY on Railway holds example text, so the ebook Buy buttons and Manage billing do not work. All 21 payment links on the site are active in Stripe (read through the Stripe connector on 2026-12-30).
- A new payment link goes in content/buy-links.json and lib/store-links.cjs. The tests fail if a page uses a link that is missing from either.
- Hand-off board: posts that failed for the same reason are one task instead of one each. A standing task that is ticked off stays off. Removed two finished ones: Stripe products and webhook, and the first clips of Dec 19.
- Guard: tests/buy-check.test.mjs (runs a paid order through every link on the site), tests/handoff.test.mjs.
- First live run (09:22 UTC) found SITE_URL still held the temporary Railway address from the move, so links emailed to buyers did not show takekash.com. lib/env-clean.cjs now swaps such an address for the real domain at boot, whatever the dashboard says. Guard: tests/env-clean.test.mjs.
- The check waits 3 minutes after a deploy and asks a slow or restarting site up to three times before calling it broken.

## 2026-12-30 "Your voice" narration added as a service
- Decision (owner: "let's make them all happen"): /your-voice sells clips narrated in the client's own voice. It is part of All-Access Annual, so there is no new price and the free/monthly/annual rule holds.
- Rules on the page and for delivery: only the client's own voice, with written OK, used on their clips only, deleted on request.
- The voice model is Pocket TTS by Kyutai (CC BY 4.0), which needs a credit and the speaker's consent. The credit is on the page.
- Delivery today is hands-on with the narrator kit (autoclip-pipeline/voice). It is not self-serve yet.

## Dec 30, 2026: free 3 clips offer launched
- Approved by owner: publish the offer today, find 20 small streamers, keep the clip campaign running, no paid Supermetrics, hold Eneba.
- Published: offer post with the takekash.com/#get-clips link on X (@TakeKashStudios), posted directly on X. Typefully refused (link policy on direct publish; free plan limit of 10 posts a month).
- Outreach: 20 streamers with public business emails listed (not stored here), none previously contacted. Not sent: the email footer needs a postal address that is safe to publish.
- Earlier outreach: 43 emails since Dec 5, no human reply found, 2 bounced.
- Engine check: customer-job polls the site and succeeds; no run in the last 100 lasted long enough to have made clips. A real free request is still unproven end to end. Scheduled runs are hours apart, not every 5 minutes.
- Facebook: 7 posts scheduled in Supermetrics are blocked (3 on hold) without a subscription. The signed-in Meta Business Suite does not have that Page, so they were not moved.

## Dec 30, 2026: one scheduler (ours) for everything planned
- Decision (owner): everything planned lives on our own poster on takekash.com, same dates, times and words. Copies in Typefully and Supermetrics are unscheduled after the deploy.
- Moved: 41 planned posts in content/planned-queue.json (16 X, 13 LinkedIn, 5 Threads, 7 Facebook). The three Facebook posts missed on Dec 25, 28 and 30 run Dec 31, Jan 1 and Jan 2 at 10 AM Central.
- Stays native: TikTok Studio and YouTube Studio schedules, because API uploads stay private until those platforms approve the app.
- Not live yet: X needs paid API credits (about $7 for what is queued), Instagram needs a reconnect, LinkedIn and Threads are not connected.
- Fixed: YouTube posts ending as "unknown". The 512 MB server restarted during posts with no deploy; the likely cause is memory. Thumbnails now use one thread, uploads stream from disk, and a restart before anything was sent is retried.

## 2026-12-30 Clip score standard: 85+, yearly 90+
- Decision (owner): every plan ships clips scoring 85+, except the yearly plan (All-Access Annual), which ships 90+ only.
- Changed: Plans, Services, Clip Studio (cards and questions), llms.txt, the emails and their saved copies, and the $25 Basic pack (80+ is now 85+, closing the Dec 26 open item).
- The $90 Premium pack stays 90+ only, as decided Dec 26 and 27.
- Guard: tests/score-standard.test.mjs fails if a page quotes the yearly plan at anything but 90+, or any other plan at anything but 85+.

## Dec 30, 2026: Schedule 1 shorts go through our own poster
- Decision (owner: "yes finish everything needed"): five vertical clips from episodes 1 and 2 post Dec 31 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, on every connected network.
- The videos and their hand-made covers live in shorts/ on this site, so no upload from the Mac is needed. A cover is the .jpg with the same name; it wins over the drawn thumbnail.
- One Facebook entry per clip in content/planned-queue.json; lib/autofeed.cjs adds the other networks. Do not also put these in the Mac YouTube queue, or they post twice.
- New category schedule1 in lib/playbook.cjs and lib/views-engine.cjs with its own search words, hashtags and questions.
- YouTube copies upload as private until the owner makes them public.
- Guard: tests/autofeed.test.mjs.
- Our own series goes first: a video in shorts/ keeps its planned day on every network (30 minutes later when the backlog holds that minute) and takes the 4 daily TikTok drafts before the older interview clips. Found because the backlog had pushed the five clips to Jan 8 on YouTube.
- Holds on this date: Instagram refuses posts until the owner reconnects it with every permission on (102 waiting); X has no API credits (138 waiting).

## Dec 31, 2026: business clip prices on /pros
- Decision (owner: "yes update them"): /pros sells a $150 starter pack (5 clips, one time) and $600 monthly clips (10 to 20 a month). The $100 Clip Agent is off that page. The contact email is takekashusa@gmail.com.
- Why: outreach to Texas podcasts and real estate channels quotes $150 for 5 clips, and the page has to match.
- Client samples: add YouTube ids to SAMPLES in pros/index.html, with the client's OK. The section is hidden while the list is empty.
- The free-clip delivery email and the site assistant quote the same two prices.
- The owner is named on /pros as Take Kash (owner's choice, Dec 31, 2026).
- Open: /agents and other pages still sell the $100 Clip Agent.
- Guard: tests/pros-funnel.test.mjs.

## Dec 31, 2026: Schedule 1 shorts, second five
- Five clips from episode 3 post Jan 1 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as the first five. All footage is from the owner's own game (second save).
- Instagram hold, real cause (checked with Meta): every permission is granted, but Meta lists no Instagram account linked to the TakeKash Page. The owner links it again in the Page's Linked accounts, then reconnects on /post. The hold message now says this. Earlier notes blaming permissions were wrong.

## Dec 31, 2026: business clips get checkout and one price everywhere
- Decision (owner: "make them all happen"): both /pros prices have Stripe payment links, with automatic tax on like the other plans: plink_1UsdzaETAghtnxCvf2G8VABj ($150 once) and plink_1UsdzaETAghtnxCvykRvFRAv ($600 a month).
- Buyers get the client page and a business brief (videos, platforms, captions, approver). Clips are cut by hand, so no clips are granted automatically.
- /sermon-clips, /meeting-clips, /agents, /business, /shop, llms.txt and the assistant now send clip buyers to the /pros prices. The $100 plan covers the other agents.
- Not changed: creator prices (Creator, Pro, Clip Club, Clip Studio) and All-Access at $997 a year, which includes 40 clips a month and so undercuts the $600 plan. Owner decision needed.
- No tax registrations are set in Stripe, so Stripe collects no sales tax yet.
- Client samples stay hidden until there are real client clips. No made-up clients or results.
- Guard: tests/pros-funnel.test.mjs, tests/clients.test.mjs, tests/buy-check.test.mjs.

## Dec 31, 2026: Schedule 1 shorts, third five
- Five clips from episode 4 post Jan 2 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as the first ten. All footage is from the owner's own game (second save), and every dollar figure was read off the screen.

## Dec 31, 2026: Schedule 1 shorts, fourth five
- Five clips from episode 5 post Jan 3 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as before. All footage is from the owner's own game (second save), and every dollar figure was read off the screen.

## Jan 1, 2027: one stream, several games
- ARC Raiders is its own category for titles, captions, hashtags and post times (it used to fall under plain Gaming). Schedule 1 was added to the clip autopilot's game list.
- The owner plays several games in one stream under one title, so a game named in the clip wins over the stream's title.
- Brawlhalla is its own category too (it turned up at the end of the Dec 26 stream).

## Jan 1, 2027: Schedule 1 shorts, fifth five
- Five clips from episode 6 post Jan 4 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as before. All footage is from the owner's own game (second save), and every dollar figure was read off the screen.

## Jan 1, 2027 (late): YouTube gameplay posts go public by themselves
- The owner asked why videos weren't just scheduled to go public. They can be: four videos from the Mac uploader (NBA 2K, Dec 31 and Jan 1) went public on time, so the older note that uploads stay private until the Google project passes its audit is wrong.
- Gameplay clips now post to YouTube as public at their planned time. Interview clips, and anything not recognised as our own gameplay, still upload as private and wait for the owner. Both can be changed per category in the rules on /post.
- The gameplay videos already sitting private on the channel, and the six Schedule 1 episodes, were given YouTube release times.
- The owner then set the rule: that YouTube channel is gaming only. Interviews and every other non-gaming category are off for YouTube by default (they still go to the other networks). Interview clips already on the channel were set to private, not deleted.

## Jan 2, 2027: Schedule 1 shorts, sixth five, and the first ARC Raiders five
- Five clips from episode 7 post Jan 5 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as before, every dollar figure read off the screen.
- Five ARC Raiders clips from the owner's own streams post Jan 6 at the same times. Real fights only (no loadout or lobby screens), live game sound, swearing muted, each with its own cover.
- The other 31 ARC Raiders clips go to YouTube through the Mac queue, so no clip is posted twice there.

## Jan 2, 2027: Modern Warfare 4, NBA 2K27 and Brawlhalla clips
- Fifteen clips from the owner's own streams, five a day at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central: Modern Warfare 4 on Jan 8, NBA 2K27 on Jan 9, Brawlhalla on Jan 10.
- Kills were read off the kill feed, and 2K plays off the player's own stat line, which the clips now show under the picture. No menus, loadouts or turnovers. Swearing muted.
- The other 45 go to YouTube through the Mac queue, so nothing is posted twice there.

## Jan 2, 2027: Schedule 1 shorts, seventh five
- Five clips from episode 8 post Jan 7 at 9 AM, noon, 3 PM, 6 PM and 8:30 PM Central, same setup as before, every dollar figure read off the screen.
- The owner asked for 200 uploads a day, rain and kids videos included. Not done: YouTube's spam policy bans high volumes of similar videos made with automated tools, and it can end a channel. Gaming clips go up as fast as real plays can be cut; rain and kids videos go up daily, each one different.
