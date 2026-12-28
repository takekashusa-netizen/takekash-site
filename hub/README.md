# TakeKash Hub

One connector of our own for Claude. It replaces the third-party connectors that keep logging out
(vidIQ, the Zapier YouTube/GitHub calls, and the Google, Stripe, Vercel and Railway connectors) with
keys we own that don't expire.

- `lib/hub.ts`: the whole server (MCP over Streamable HTTP, no dependencies). It runs on Vercel (`api/hub.ts`) or as a Railway Function / Bun.
- `test.ts`: run `HUB_NO_LISTEN=1 bun test.ts`. All 12 checks should pass.
- 22 tools: `hub_health`, YouTube (`youtube_channel`, `youtube_uploads`, `youtube_gap_check`, `youtube_search`),
  Gmail (`gmail_search`, `gmail_create_draft`; drafts only, it never sends), Docs, Sheets, Drive, Calendar,
  GitHub (branch, commit, PR, status, and a merge that only runs when checks pass; it refuses commits to the default branch),
  and read-only Stripe, Vercel and Railway.

## Security
- Every MCP call needs `HUB_TOKEN`, either in the path (`/mcp/<HUB_TOKEN>`) or as `Authorization: Bearer`.
- Missing keys switch off only their own tools. `hub_health` shows what is UP, DOWN or NOT SET UP.
- Stripe, Vercel and Railway are read-only in code. Railway mutations are refused.
- It runs on cloud hosting, never on the home network.

## Setup (one time)
1. Deploy: a Vercel project `takekash-hub` from this folder (root directory `hub`, framework "Other"). Turn off Vercel Authentication for production so Claude can reach it.
2. Variables: `HUB_TOKEN` (a long random string), `PUBLIC_URL` (the deployment URL), then each key below.
3. Google (covers Gmail, Docs, Sheets, Drive, Calendar and YouTube):
   - console.cloud.google.com, project "TakeKash Hub". Enable the Gmail, Docs, Sheets, Drive, Calendar and YouTube Data APIs.
   - OAuth consent screen: External, add yourself as a user, then **Publish app → In production**. Testing mode kills logins every 7 days.
   - Credentials, then OAuth client ID (Web). Redirect URI: `<PUBLIC_URL>/oauth/google/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - Open `<PUBLIC_URL>/oauth/google/start?key=<HUB_TOKEN>`, sign in, and the hub saves the token into its own Vercel variables (set `VERCEL_TOKEN` and redeploy first; without it, the page shows the token to paste into `GOOGLE_REFRESH_TOKEN`). Redeploy after.
   - Optional: an API key restricted to the YouTube Data API, as `YT_API_KEY`.
4. GitHub: a fine-grained token for takekash-site and autoclip-pipeline with Contents and Pull requests read/write, Actions and Commit statuses read (fine-grained tokens have no Checks permission). Set it as `GITHUB_TOKEN`.
5. Stripe: a restricted key, read-only on everything, as `STRIPE_KEY`.
6. Vercel: an account token, as `VERCEL_TOKEN`. Railway: an account token, as `RAILWAY_API_TOKEN`.
7. Claude: Settings, Connectors, Add custom connector. URL: `<PUBLIC_URL>/mcp/<HUB_TOKEN>`.
