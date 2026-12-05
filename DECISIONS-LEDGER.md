# TakeKash decisions ledger

Final decisions only, newest first. One line each: date, decision, why.

## 2026-12-05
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

## Open items (owner)

- TikTok @takekashgaming website still points to the GtaxZombies YouTube channel. TikTok only lets you edit the website link in the mobile app.
- Instagram @gtaxzombies bio ("Mr.Motivate / Rise In Silence") reads differently from the gaming/clip brand. Owner's call.
- LinkedIn profile photo must be uploaded by hand.
- Seobility re-run due 2026-12-06 when free checks reset (scheduled).
- Growth plan: connect TikTok analytics and Instagram insights, name the Cam Capone News podcast host, create niche accounts, reply 'go' before any posting.
