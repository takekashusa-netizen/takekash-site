// Email sequences carried over from MailerLite (automations "2 Ways to Win – Entrant Funnel" and
// "TakeKash trial to paid"), same words and links, in TakeKash's own email template.
// MailerLite branched on clicks; TakeKash Lists sends every step in order (noted per step).
const btn = (href, label) => `<p style="margin:18px 0"><a href="${href}" style="background:#2fe07c;color:#04210f;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;display:inline-block">${label}</a></p>`;
const wrap = (h, ...body) => `<div style="font-family:Inter,Arial,sans-serif;font-size:16px;line-height:1.55;color:#1d2420;max-width:600px">` +
  `<h2 style="font-size:22px;line-height:1.25;margin:0 0 12px;color:#0b0d0c">${h}</h2>${body.join("")}</div>`;
const p = (t) => `<p style="margin:0 0 12px">${t}</p>`;

const SEQUENCES = [
  { id: "giveaway-entrant", name: "2 Ways to Win – Entrant Funnel", steps: [
    { delayHours: 0, subject: "You're in. Here's how to double your shot 🧟", html: wrap("You're officially entered.",
      p("Welcome to the TakeKash Gaming squad. The 2 Ways to Win giveaway runs on two milestones: one drops when TikTok hits 10K, the other when YouTube hits 1,100 subscribers. Every follow pushes us closer to the drop."),
      p("Way #1: Follow on TikTok and turn on notifications so you catch the winner announcement live."), btn("https://www.tiktok.com/@takekashgaming", "Follow on TikTok"),
      p("Way #2: Subscribe on YouTube for your second shot."), btn("https://www.youtube.com/@takekashgaming", "Subscribe on YouTube")) },
    { delayHours: 48, subject: "Want the drop to come faster?", html: wrap("The faster we hit the milestone, the faster someone wins.",
      p("Send this to one friend who plays Warzone, Apex or 2K. When they join, the counter moves and the prize drop gets closer for everyone, including you."),
      p("Catch the live grind on Twitch, where winners get shouted out on stream."), btn("https://www.twitch.tv/takekashgaming", "Watch live on Twitch")) },
    { delayHours: 72, subject: "Last call: you've only used 1 of 2 ways to win", html: wrap("Don't leave an entry on the table.",
      p("You signed up, but your second way to win is still open. Follow on TikTok and subscribe on YouTube so you're covered when the milestone prizes drop."),
      btn("https://www.youtube.com/@takekashgaming", "Lock in entry #2")) },
    { delayHours: 24, subject: "Do you stream too? Read this.", html: wrap("Your best moments are dying in your VODs.",
      p("TakeKash Gaming Clip Studio turns your streams into ready-to-post TikTok, Shorts and Reels clips. Only clips that score 85 or better make the cut, the same standard used on the TakeKash Gaming channels. The <a href=\"https://takekash.com/clip-studio#premium\">Premium pack</a> goes further: 90+ only, up to 25 clips for $90. All-Access Annual clips are 90+ too."),
      p("Reply to this email with your Twitch or YouTube link and you'll get a free sample clip from your own stream."),
      btn("https://www.tiktok.com/@takekashgaming", "See the clips")) },
  ] },
  { id: "trial-to-paid", name: "TakeKash trial to paid", steps: [
    { delayHours: 0, subject: "Your first 3 clips are waiting", html: wrap("Welcome to TakeKash",
      p("I built TakeKash because I was tired of losing my best Warzone and Apex moments in 6-hour VODs. Now it does the digging for me, and it'll do it for you."),
      p("Your trial includes 3 clips. Here's the fastest way to use them: paste a link to your most recent stream or upload the file. TakeKash finds the moments with the biggest reactions, crops them vertical, adds captions, and ranks them."),
      btn("https://takekash.com", "Clip my last stream"), p("Reply to this email if anything breaks. It comes straight to me. TakeKash Gaming")) },
    { delayHours: 48, subject: "Why I only post clips that score 85+", html: wrap("Post fewer clips. Post better ones.",
      p("Every clip TakeKash makes gets a score for its hook, its payoff and whether it makes sense on its own. On my own channels, nothing under 85 gets posted."),
      p("Three average clips teach the algorithm your content is average. One great clip teaches it the opposite. Check your scores, post your top clip today, and let the rest go."),
      btn("https://takekash.com/portal", "See my clip scores"), p("TakeKash Gaming")) },
    { delayHours: 72, subject: "Keep clipping from $19 a month", html: wrap("Your trial clips are used up. Your stream backlog isn't.",
      p("Creator is $19 a month for 50 clips. Pro is $49 a month for unlimited clips, with 1080p and 4K export and priority processing."),
      p("That's less than one hour of editing would cost you, every month."), btn("https://takekash.com", "See the plans"), p("Cancel any time. TakeKash Gaming")) },
    { delayHours: 96, subject: "Want me to just do it for you?", html: wrap("No time to clip? That's what Clip Studio is for.",
      p("Some creators don't want another app. They want the clips handled. Clip Studio does exactly that: we pull your best moments, every clip is checked by a person before delivery, and only clips scoring 85+ go out (90+ only in the <a href=\"https://takekash.com/clip-studio#premium\">$90 Premium pack</a> and All-Access Annual)."),
      p("Done-for-you plans start at $179 a month for 80 clips. Before you pay anything, I'll send you 3 free clips from your latest stream or episode so you can judge for yourself."),
      btn("https://takekash.com/clip-studio#free", "Get my 3 free clips"), p("TakeKash Gaming")) },
  ] },
  // B2B (bureaus, organizers, sponsors). Tone: agree with their goal, show the work, no hard sell. Facts only.
  { id: "events-speakers", name: "Events & speakers", steps: [
    { delayHours: 0, subject: "Your 3 sample clips: how to send the talk", html: wrap("Send one talk. Judge the clips yourself.",
      p("Thanks for looking at TakeKash. You already know the recording is worth more than one room's attention; the short version is how it travels."),
      p("Send a link to one recorded keynote or session (YouTube, Drive or Dropbox) and we'll return 3 captioned vertical clips, free. No call needed."),
      btn("https://takekash.com/events?ref=email", "Send a talk")) },
    { delayHours: 72, subject: "What bureaus ask speakers for now", html: wrap("Short clips are part of the speaker kit.",
      p("Bureaus increasingly ask speakers for a handful of short vertical clips each year: 15–45 seconds, one idea each, ready for LinkedIn, Shorts, Reels and TikTok."),
      p("That's exactly the format we deliver: one standalone idea per clip, captioned word by word, never cut mid-sentence."),
      btn("https://takekash.com/keynote-clips?ref=email", "See how keynote clips work")) },
    { delayHours: 96, subject: "After the event is when the views happen", html: wrap("The session library, working for months.",
      p("Most views of event content come after the live date. Clips from each session give speakers something to share, give sponsors proof of reach, and give next year's event its first promotion."),
      p("If one sample would help your team decide, the offer stands: one recording in, 3 clips out, free."),
      btn("https://takekash.com/conference-clips?ref=email", "Clips for your sessions")) },
  ] },
  { id: "creator-kit", name: "Streamer Growth Kit funnel", steps: [
    { delayHours: 0, subject: "Your Streamer Growth Kit is inside 🎮", html: wrap("Here's your kit.",
      p("This is the exact playbook we use to turn long streams into short clips that get found: the hooks, the post times, the hashtag mix and the OBS settings."),
      btn("https://takekash.com/growth-kit/guide", "Open the Growth Kit"),
      p("Start with step 1 today: pick ONE moment from your last stream and post it with a hook as the first line. One great clip beats five average ones."),
      p("TakeKash Gaming")) },
    { delayHours: 24, subject: "The 3-second rule (why most clips die)", html: wrap("You have 3 seconds.",
      p("Most viewers decide in the first 3 seconds. So your clip must start at the action, not the build-up, and the first line of the caption must tell them why to stay: \"Wait for the end\", \"Nobody expected this\", \"Rate this 1–10\"."),
      p("Our free tools write titles, captions and hashtags for 20 games in one click."), btn("https://takekash.com/tools", "Use the free tools"), p("TakeKash Gaming")) },
    { delayHours: 48, subject: "Want me to cut your first 3 clips free?", html: wrap("Let us do the cutting.",
      p("Clipping takes hours. Our clip engine scans your VOD, finds the moments chat reacted to, crops them vertical and captions them. A person checks every clip before you get it."),
      p("Send your channel and we'll cut 3 from your latest stream, free. After that, Clip Club starts at $5 a month."), btn("https://takekash.com/clip-studio?utm_source=kit_email#free", "Get 3 free clips"), p("TakeKash Gaming")) },
    { delayHours: 72, subject: "The $100 setup that looks like $1,000", html: wrap("Better gear, without overspending.",
      p("Viewers stay longer when the audio is clean and the cam is sharp. Our Steals & Deals page tracks today's best prices on headsets, mics, webcams, lights and chairs, sorted by reviews."),
      btn("https://takekash.com/deals?utm_source=kit_email", "See today's gear deals"), p("Free panels for your Twitch page too:"), btn("https://takekash.com/tools/twitch-panels", "Make free Twitch panels"), p("TakeKash Gaming")) },
    { delayHours: 96, subject: "Need a site, a bot or an overlay?", html: wrap("We build the stuff creators need.",
      p("A link-in-bio site that sells, a Discord bot that posts your clips, a custom overlay, an AI chatbot for your community. Fixed price, you own it."),
      btn("https://takekash.com/build?utm_source=kit_email", "Get a price in 30 seconds"), p("Or keep it simple and let us run your clips every week:"), btn("https://takekash.com/clip-studio#club", "Join the Clip Club from $5/mo"), p("TakeKash Gaming")) },
  ] },
];

module.exports = { SEQUENCES, btn };
