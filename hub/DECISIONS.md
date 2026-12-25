# TakeKash Hub decision ledger

- 2026-12-25: Build our own connector hub instead of relying on third-party connectors that log out. Keys that don't expire (published Google OAuth app, fine-grained GitHub token, restricted Stripe key, Vercel and Railway tokens).
- 2026-12-25: The first cut replaces vidIQ (YouTube Data API), the Zapier YouTube/GitHub calls, and the Google Workspace, Stripe, Vercel and Railway reads. Canva stays. Mailchimp, Microsoft 365, Slack, Supabase and Unsplash are dropped as unused.
- 2026-12-25: Hosting goes to Vercel (team TakeKash). A Railway Function was refused because the free plan's resource limit is reached.
- 2026-12-25: Safety in code: Gmail is drafts only, Stripe, Vercel and Railway are read-only, and there are no commits to the default branch. A merge runs only when every check has passed.
