# TakeKash blog: how posts get published

Each post is one JSON file here: `content/blog/<slug>.json`

```json
{ "slug": "lowercase-with-dashes", "title": "...", "description": "70-170 chars",
  "date": "YYYY-MM-DD", "tags": ["growth","twitch"], "body": "<html>" }
```

Body rules (the builder refuses posts that break them):
- At least 400 words, `<h2>` sections, plain HTML only (p, h2, h3, ul, li, b, a, code). No scripts.
- Tokens: `{{AD}}` after the intro paragraph, `{{CLUB}}` near the end, `{{GEAR}}` for gear topics.
- Amazon products: `<a class="buy" href="/deals" data-q="search words">Label →</a>`; the Amazon tag is added automatically.
- Link 2+ related guides or posts on takekash.com. Plain links only, never google.com/url.
- No made-up stats, prices, quotes or results. Facts that change (requirements, settings, prices) must be checked on the official source the same day.
- Voice: TakeKash Gaming, a working streamer. Short sentences, practical, no hype.

Publish: `python3 scripts/blog-og.py` (share image, optional: needs Pillow), then `node scripts/build-blog.cjs`, then run the tests. That renders the post, related posts, `/blog`, `/blog/feed.xml` and the sitemap.
After deploy, the IndexNow GitHub workflow pings search engines, and the daily blog-announce job queues an X + Facebook post in TakeKash Social.

Topic queue: `_topics.json`. Drafts: add `"draft": true` to keep a post out of the build.
