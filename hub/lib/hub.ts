declare const Bun: any;
// TakeKash Hub — one self-hosted connector for Claude (MCP over Streamable HTTP).
// Runs on Vercel (api/hub.ts) or as a single-file Railway Function on Bun. No dependencies.
// It connects with long-lived keys and refresh tokens that we own, not sign-ins that expire,
// so the tools keep working without reconnecting.
//
// Variables (any that are missing just switch off their tools):
//   HUB_TOKEN              required. Long random secret. Claude connects to  <PUBLIC_URL>/mcp/<HUB_TOKEN>
//   PUBLIC_URL             the deployment URL (used for the Google sign-in return URL)
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   our own Google OAuth app (published "In production": refresh tokens don't expire after 7 days)
//   GOOGLE_REFRESH_TOKEN   created once by visiting /oauth/google/start?key=<HUB_TOKEN>
//   YT_API_KEY             optional. YouTube Data API key. If missing, YouTube calls use the Google sign-in.
//   GITHUB_TOKEN           fine-grained personal access token (contents + pull requests on our repos)
//   STRIPE_KEY             restricted, read-only Stripe key
//   VERCEL_TOKEN           Vercel access token
//   RAILWAY_API_TOKEN      Railway account token (read queries; also lets the Google callback save the refresh token by itself)

const env = (k: string) => (typeof Bun !== "undefined" ? Bun.env[k] : process.env[k]) || "";
const VERSION = "1.0.0";

// ---------- small helpers ----------
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(text: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("HUB_TOKEN")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

class ToolError extends Error {}
const need = (k: string, what: string) => {
  const v = env(k);
  if (!v) throw new ToolError(`${what} is not set up yet: add ${k} in the hub's variables.`);
  return v;
};

async function call(url: string, init: RequestInit = {}, label = "request") {
  const res = await fetch(url, init);
  const text = await res.text();
  let body: any = text;
  try { body = text ? JSON.parse(text) : {}; } catch { /* keep text */ }
  if (!res.ok) {
    const msg = typeof body === "object" ? body?.error?.message || body?.message || JSON.stringify(body).slice(0, 400) : String(body).slice(0, 400);
    throw new ToolError(`${label} failed (${res.status}): ${msg}`);
  }
  return body;
}

const daysAgo = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86400000);
const isoDaysBack = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const extractEmails = (s = "") => [...new Set(s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])];

// ---------- Google ----------
let gToken = { value: "", exp: 0 };
async function googleToken() {
  if (gToken.value && Date.now() < gToken.exp - 60000) return gToken.value;
  const body = new URLSearchParams({
    client_id: need("GOOGLE_CLIENT_ID", "Google"),
    client_secret: need("GOOGLE_CLIENT_SECRET", "Google"),
    refresh_token: need("GOOGLE_REFRESH_TOKEN", "Google sign-in"),
    grant_type: "refresh_token",
  });
  const r = await call("https://oauth2.googleapis.com/token", { method: "POST", body }, "Google token refresh");
  gToken = { value: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 };
  return gToken.value;
}
async function g(url: string, init: RequestInit = {}, label = "Google") {
  const t = await googleToken();
  return call(url, { ...init, headers: { authorization: `Bearer ${t}`, "content-type": "application/json", ...(init.headers || {}) } }, label);
}
const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/youtube.readonly",
];

// ---------- YouTube ----------
async function yt(path: string, params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const key = env("YT_API_KEY");
  if (key) {
    q.set("key", key);
    return call(`https://www.googleapis.com/youtube/v3/${path}?${q}`, {}, "YouTube");
  }
  return g(`https://www.googleapis.com/youtube/v3/${path}?${q}`, {}, "YouTube");
}
async function resolveChannel(a: any) {
  const p: any = { part: "snippet,statistics,contentDetails" };
  if (a.channel_id) p.id = a.channel_id;
  else if (a.handle) p.forHandle = String(a.handle).replace(/^@/, "");
  else throw new ToolError("Give channel_id or handle.");
  const r = await yt("channels", p);
  const c = r.items?.[0];
  if (!c) throw new ToolError("Channel not found.");
  return c;
}
async function playlistDates(channelId: string, prefix: "UULF" | "UUSH", max = 15) {
  const id = prefix + channelId.replace(/^UC/, "");
  try {
    const r = await yt("playlistItems", { part: "snippet,contentDetails", playlistId: id, maxResults: Math.min(max, 50) });
    return { exists: true, total: r.pageInfo?.totalResults ?? 0, items: (r.items || []).map((i: any) => ({ title: i.snippet?.title, video_id: i.contentDetails?.videoId, published: i.contentDetails?.videoPublishedAt })) };
  } catch (e: any) {
    if (String(e.message).includes("404")) return { exists: false, total: 0, items: [] as any[] };
    throw e;
  }
}

// ---------- GitHub ----------
function gh(path: string, init: RequestInit = {}) {
  return call(`https://api.github.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${need("GITHUB_TOKEN", "GitHub")}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "takekash-hub", ...(init.headers || {}) },
  }, "GitHub");
}

// Test results for a commit. Fine-grained GitHub tokens can't call the Checks API, so read Actions runs and
// commit statuses instead. Either call failing throws, so a merge never runs on results it couldn't see.
async function checksFor(r: string, sha: string) {
  const [act, st] = await Promise.all([
    gh(`/repos/${r}/actions/runs?head_sha=${sha}&per_page=100`),
    gh(`/repos/${r}/commits/${sha}/status?per_page=100`),
  ]);
  return [
    ...(act.workflow_runs || []).map((c: any) => ({ name: c.name, status: c.status, conclusion: c.conclusion })),
    ...(st.statuses || []).map((c: any) => ({ name: c.context, status: c.state === "pending" ? "in_progress" : "completed", conclusion: c.state === "pending" ? null : c.state })),
  ];
}

const repoPath = (repo: string) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) throw new ToolError("repo must look like owner/name.");
  return repo;
};
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64").toString("utf8");

// ---------- tool definitions ----------
type Tool = { name: string; description: string; inputSchema: any; run: (a: any) => Promise<any>; readOnly?: boolean };
const S = (props: Record<string, any>, required: string[] = []) => ({ type: "object", properties: props, required });
const str = (d: string) => ({ type: "string", description: d });
const num = (d: string) => ({ type: "number", description: d });

const tools: Tool[] = [
  {
    name: "hub_health",
    description: "Check every service the hub connects to and report which are working, which are not set up, and which are failing.",
    inputSchema: S({}),
    readOnly: true,
    run: async () => {
      const checks: Record<string, () => Promise<any>> = {
        google: async () => { await googleToken(); return "ok"; },
        youtube: async () => { await yt("videos", { part: "id", chart: "mostPopular", maxResults: 1, regionCode: "US" }); return env("YT_API_KEY") ? "ok (API key)" : "ok (Google sign-in)"; },
        github: async () => (await gh("/user")).login,
        stripe: async () => { await call("https://api.stripe.com/v1/balance", { headers: { authorization: `Bearer ${need("STRIPE_KEY", "Stripe")}` } }, "Stripe"); return "ok"; },
        vercel: async () => (await call("https://api.vercel.com/v2/user", { headers: { authorization: `Bearer ${need("VERCEL_TOKEN", "Vercel")}` } }, "Vercel")).user?.username,
        railway: async () => (await railway("query { me { email } }")).me?.email ? "ok" : "ok",
      };
      const out: Record<string, string> = {};
      await Promise.all(Object.entries(checks).map(async ([k, fn]) => {
        try { out[k] = `UP: ${await fn()}`; } catch (e: any) { out[k] = String(e.message).includes("not set up") ? "NOT SET UP" : `DOWN: ${e.message}`; }
      }));
      return { version: VERSION, services: out };
    },
  },
  {
    name: "youtube_channel",
    description: "Look up a YouTube channel by @handle or channel ID: title, subscribers, video count, country, and any email addresses or websites in its description.",
    inputSchema: S({ handle: str("@handle, e.g. @movingtotexas"), channel_id: str("UC... channel ID") }),
    readOnly: true,
    run: async (a) => {
      const c = await resolveChannel(a);
      return {
        channel_id: c.id, title: c.snippet?.title, handle: c.snippet?.customUrl, country: c.snippet?.country,
        subscribers: Number(c.statistics?.subscriberCount ?? 0), videos: Number(c.statistics?.videoCount ?? 0),
        emails_in_description: extractEmails(c.snippet?.description),
        description: (c.snippet?.description || "").slice(0, 600),
      };
    },
  },
  {
    name: "youtube_uploads",
    description: "List a channel's recent full-length videos (kind=long) or Shorts (kind=shorts) with exact publish dates, plus the total count.",
    inputSchema: S({ channel_id: str("UC... channel ID"), kind: { type: "string", enum: ["long", "shorts"] }, max: num("How many to return (1-50, default 10)") }, ["channel_id", "kind"]),
    readOnly: true,
    run: async (a) => playlistDates(a.channel_id, a.kind === "shorts" ? "UUSH" : "UULF", a.max || 10),
  },
  {
    name: "youtube_gap_check",
    description: "Outreach gates 1-2 in one call. Counts full-length videos and Shorts in the last 30 days, gives the newest of each, and says whether the channel films regularly (2+ long videos in 30 days, newest within 21) and has a short-form gap (fewer than 4 Shorts in 30 days).",
    inputSchema: S({ channel_id: str("UC... channel ID"), handle: str("or @handle") }),
    readOnly: true,
    run: async (a) => {
      const c = await resolveChannel(a);
      const [long, shorts] = await Promise.all([playlistDates(c.id, "UULF", 25), playlistDates(c.id, "UUSH", 25)]);
      const in30 = (xs: any[]) => xs.filter((x) => x.published && daysAgo(x.published) <= 30);
      const long30 = in30(long.items), shorts30 = in30(shorts.items);
      const newestLong = long.items[0]?.published || null, newestShort = shorts.items[0]?.published || null;
      const filmsRegularly = long30.length >= 2 && !!newestLong && daysAgo(newestLong) <= 21;
      const gap = shorts30.length < 4;
      return {
        channel: c.snippet?.title, channel_id: c.id, subscribers: Number(c.statistics?.subscriberCount ?? 0),
        emails_in_description: extractEmails(c.snippet?.description),
        long_form: { last_30_days: long30.length, newest: newestLong, recent: long30.slice(0, 8) },
        shorts: { playlist_exists: shorts.exists, total: shorts.total, last_30_days: shorts30.length, newest: newestShort, stalled: shorts.total > 0 && shorts30.length === 0 },
        gate1_films_regularly: filmsRegularly,
        gate2_short_form_gap: gap,
        verdict: filmsRegularly && gap ? "passes gates 1-2" : !filmsRegularly ? "fails gate 1 (not filming regularly)" : "fails gate 2 (already strong on short-form)",
      };
    },
  },
  {
    name: "youtube_search",
    description: "Search YouTube videos. Returns channel ID, channel name, title and publish date for each result.",
    inputSchema: S({ q: str("Search words"), published_after_days: num("Only videos from the last N days (default 30)"), duration: { type: "string", enum: ["any", "short", "medium", "long"] }, max: num("1-50, default 25") }, ["q"]),
    readOnly: true,
    run: async (a) => {
      const r = await yt("search", { part: "snippet", type: "video", q: a.q, maxResults: Math.min(a.max || 25, 50), publishedAfter: isoDaysBack(a.published_after_days || 30), videoDuration: a.duration && a.duration !== "any" ? a.duration : undefined, regionCode: "US", relevanceLanguage: "en" });
      return (r.items || []).map((i: any) => ({ channel_id: i.snippet.channelId, channel: i.snippet.channelTitle, title: i.snippet.title, published: i.snippet.publishedAt, video_id: i.id?.videoId }));
    },
  },
  {
    name: "gmail_search",
    description: "Search Gmail with normal Gmail search syntax. Returns sender, recipient, subject, date and snippet for each message (no bodies).",
    inputSchema: S({ q: str("Gmail query, e.g. in:sent to:someone@example.com"), max: num("1-50, default 20") }, ["q"]),
    readOnly: true,
    run: async (a) => {
      const list = await g(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(a.q)}&maxResults=${Math.min(a.max || 20, 50)}`);
      const ids = (list.messages || []).map((m: any) => m.id);
      const msgs = await Promise.all(ids.map((id: string) => g(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`)));
      return msgs.map((m: any) => {
        const h = Object.fromEntries((m.payload?.headers || []).map((x: any) => [x.name.toLowerCase(), x.value]));
        return { id: m.id, thread_id: m.threadId, from: h.from, to: h.to, subject: h.subject, date: h.date, snippet: m.snippet, labels: m.labelIds };
      });
    },
  },
  {
    name: "gmail_create_draft",
    description: "Save a plain-text email as a Gmail DRAFT. It never sends anything.",
    inputSchema: S({ to: str("Recipient address"), subject: str("Subject"), body: str("Plain-text body") }, ["to", "subject", "body"]),
    run: async (a) => {
      if (/[\r\n]/.test(a.to + a.subject)) throw new ToolError("to and subject must be one line.");
      const subj = /^[\x20-\x7e]*$/.test(a.subject) ? a.subject : `=?UTF-8?B?${b64(a.subject)}?=`;
      const raw = [`To: ${a.to}`, `Subject: ${subj}`, "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64(a.body)].join("\r\n");
      const enc = Buffer.from(raw).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const r = await g("https://gmail.googleapis.com/gmail/v1/users/me/drafts", { method: "POST", body: JSON.stringify({ message: { raw: enc } }) });
      return { draft_id: r.id, message_id: r.message?.id };
    },
  },
  {
    name: "docs_read",
    description: "Read a Google Doc as plain text. Use start/length to page through long docs.",
    inputSchema: S({ document_id: str("Doc ID"), start: num("Character offset (default 0)"), length: num("Characters to return (default 20000)") }, ["document_id"]),
    readOnly: true,
    run: async (a) => {
      const d = await g(`https://docs.googleapis.com/v1/documents/${a.document_id}`);
      let text = "";
      for (const el of d.body?.content || []) for (const pe of el.paragraph?.elements || []) text += pe.textRun?.content || "";
      const start = a.start || 0, len = a.length || 20000;
      return { title: d.title, total_chars: text.length, start, text: text.slice(start, start + len), more: start + len < text.length };
    },
  },
  {
    name: "docs_append",
    description: "Add text to the end of a Google Doc.",
    inputSchema: S({ document_id: str("Doc ID"), text: str("Text to append") }, ["document_id", "text"]),
    run: async (a) => {
      await g(`https://docs.googleapis.com/v1/documents/${a.document_id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ insertText: { endOfSegmentLocation: {}, text: "\n" + a.text } }] }) });
      return { appended_chars: a.text.length };
    },
  },
  {
    name: "sheets_get",
    description: "Read a range from a Google Sheet, e.g. 'Sheet1!A1:H50'.",
    inputSchema: S({ spreadsheet_id: str("Sheet ID"), range: str("A1 range") }, ["spreadsheet_id", "range"]),
    readOnly: true,
    run: async (a) => (await g(`https://sheets.googleapis.com/v4/spreadsheets/${a.spreadsheet_id}/values/${encodeURIComponent(a.range)}`)).values || [],
  },
  {
    name: "sheets_append",
    description: "Append rows to a Google Sheet range (values: list of rows, each a list of cells).",
    inputSchema: S({ spreadsheet_id: str("Sheet ID"), range: str("Tab or range, e.g. 'Run Log'"), values: { type: "array", items: { type: "array", items: {} } } }, ["spreadsheet_id", "range", "values"]),
    run: async (a) => {
      const r = await g(`https://sheets.googleapis.com/v4/spreadsheets/${a.spreadsheet_id}/values/${encodeURIComponent(a.range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { method: "POST", body: JSON.stringify({ values: a.values }) });
      return { updated_range: r.updates?.updatedRange, rows: r.updates?.updatedRows };
    },
  },
  {
    name: "drive_search",
    description: "Find Google Drive files by name (contains match). Returns id, name, type and last-modified time.",
    inputSchema: S({ name: str("Part of the file name"), max: num("1-50, default 10") }, ["name"]),
    readOnly: true,
    run: async (a) => {
      const q = `name contains '${String(a.name).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' and trashed = false`;
      return (await g(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=${Math.min(a.max || 10, 50)}&fields=files(id,name,mimeType,modifiedTime)`)).files || [];
    },
  },
  {
    name: "calendar_events",
    description: "List events on the primary Google Calendar between two dates (default: the next 7 days).",
    inputSchema: S({ from: str("ISO date/time start"), to: str("ISO date/time end") }),
    readOnly: true,
    run: async (a) => {
      const from = a.from || new Date().toISOString(), to = a.to || new Date(Date.now() + 7 * 86400000).toISOString();
      const r = await g(`https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(new Date(from).toISOString())}&timeMax=${encodeURIComponent(new Date(to).toISOString())}`);
      return (r.items || []).map((e: any) => ({ id: e.id, summary: e.summary, start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date, location: e.location }));
    },
  },
  {
    name: "github_get_file",
    description: "Read a file from a GitHub repo.",
    inputSchema: S({ repo: str("owner/name"), path: str("File path"), ref: str("Branch or commit (default: repo default)") }, ["repo", "path"]),
    readOnly: true,
    run: async (a) => {
      const f = await gh(`/repos/${repoPath(a.repo)}/contents/${encodeURI(a.path)}${a.ref ? `?ref=${encodeURIComponent(a.ref)}` : ""}`);
      if (Array.isArray(f)) return f.map((x: any) => ({ name: x.name, type: x.type, path: x.path }));
      return { path: f.path, sha: f.sha, size: f.size, content: f.encoding === "base64" ? unb64(f.content) : f.content };
    },
  },
  {
    name: "github_create_branch",
    description: "Create a new branch from another branch (default: the repo's default branch).",
    inputSchema: S({ repo: str("owner/name"), branch: str("New branch name"), from: str("Source branch") }, ["repo", "branch"]),
    run: async (a) => {
      const r = repoPath(a.repo);
      const from = a.from || (await gh(`/repos/${r}`)).default_branch;
      const ref = await gh(`/repos/${r}/git/ref/heads/${encodeURIComponent(from)}`);
      await gh(`/repos/${r}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${a.branch}`, sha: ref.object.sha }) });
      return { branch: a.branch, from, sha: ref.object.sha };
    },
  },
  {
    name: "github_put_file",
    description: "Create or update one file on a branch with a commit. Refuses the repo's default branch: use a branch and a pull request.",
    inputSchema: S({ repo: str("owner/name"), branch: str("Branch (not the default branch)"), path: str("File path"), content: str("Full new file content"), message: str("Commit message") }, ["repo", "branch", "path", "content", "message"]),
    run: async (a) => {
      const r = repoPath(a.repo);
      const def = (await gh(`/repos/${r}`)).default_branch;
      if (a.branch === def) throw new ToolError(`Won't commit straight to ${def}. Create a branch and open a pull request.`);
      let sha: string | undefined;
      try { sha = (await gh(`/repos/${r}/contents/${encodeURI(a.path)}?ref=${encodeURIComponent(a.branch)}`)).sha; } catch { /* new file */ }
      const res = await gh(`/repos/${r}/contents/${encodeURI(a.path)}`, { method: "PUT", body: JSON.stringify({ message: a.message, content: b64(a.content), branch: a.branch, sha }) });
      return { commit: res.commit?.sha, path: a.path, branch: a.branch };
    },
  },
  {
    name: "github_open_pr",
    description: "Open a pull request.",
    inputSchema: S({ repo: str("owner/name"), head: str("Branch with the changes"), base: str("Target branch (default: repo default)"), title: str("Title"), body: str("Description") }, ["repo", "head", "title"]),
    run: async (a) => {
      const r = repoPath(a.repo);
      const base = a.base || (await gh(`/repos/${r}`)).default_branch;
      const pr = await gh(`/repos/${r}/pulls`, { method: "POST", body: JSON.stringify({ title: a.title, head: a.head, base, body: a.body || "" }) });
      return { number: pr.number, url: pr.html_url };
    },
  },
  {
    name: "github_pr_status",
    description: "Show a pull request's state and its test results (Actions runs and commit statuses).",
    inputSchema: S({ repo: str("owner/name"), number: num("PR number") }, ["repo", "number"]),
    readOnly: true,
    run: async (a) => {
      const r = repoPath(a.repo);
      const pr = await gh(`/repos/${r}/pulls/${a.number}`);
      return { state: pr.state, merged: pr.merged, mergeable: pr.mergeable, title: pr.title, checks: await checksFor(r, pr.head.sha) };
    },
  },
  {
    name: "github_merge_pr",
    description: "Squash-merge a pull request, but only when every test run and commit status has passed.",
    inputSchema: S({ repo: str("owner/name"), number: num("PR number") }, ["repo", "number"]),
    run: async (a) => {
      const r = repoPath(a.repo);
      const pr = await gh(`/repos/${r}/pulls/${a.number}`);
      const bad = (await checksFor(r, pr.head.sha)).filter((c: any) => c.status !== "completed" || !["success", "skipped", "neutral"].includes(c.conclusion));
      if (bad.length) throw new ToolError(`Not merging: checks not passed yet (${bad.map((c: any) => `${c.name}=${c.conclusion || c.status}`).join(", ")}).`);
      const m = await gh(`/repos/${r}/pulls/${a.number}/merge`, { method: "PUT", body: JSON.stringify({ merge_method: "squash", sha: pr.head.sha }) });
      return { merged: m.merged, sha: m.sha };
    },
  },
  {
    name: "stripe_get",
    description: "Read-only Stripe API GET, e.g. path '/v1/checkout/sessions' with params {limit: 10}. Nothing can be changed.",
    inputSchema: S({ path: str("API path starting with /v1/"), params: { type: "object", description: "Query parameters" } }, ["path"]),
    readOnly: true,
    run: async (a) => {
      if (!/^\/v1\/[\w/.-]+$/.test(a.path || "")) throw new ToolError("path must look like /v1/...");
      const q = new URLSearchParams(Object.entries(a.params || {}).map(([k, v]) => [k, String(v)]));
      return call(`https://api.stripe.com${a.path}${q.toString() ? "?" + q : ""}`, { headers: { authorization: `Bearer ${need("STRIPE_KEY", "Stripe")}` } }, "Stripe");
    },
  },
  {
    name: "vercel_get",
    description: "Read-only Vercel API GET, e.g. '/v9/projects' or '/v6/deployments?limit=5'.",
    inputSchema: S({ path: str("API path starting with /") }, ["path"]),
    readOnly: true,
    run: async (a) => {
      if (!/^\/v\d+\//.test(a.path || "")) throw new ToolError("path must look like /v9/...");
      return call(`https://api.vercel.com${a.path}`, { headers: { authorization: `Bearer ${need("VERCEL_TOKEN", "Vercel")}` } }, "Vercel");
    },
  },
  {
    name: "railway_query",
    description: "Read-only Railway GraphQL query (mutations are refused).",
    inputSchema: S({ query: str("GraphQL query"), variables: { type: "object" } }, ["query"]),
    readOnly: true,
    run: async (a) => {
      if (/\bmutation\b/i.test(a.query)) throw new ToolError("Mutations are not allowed through this tool.");
      return railway(a.query, a.variables);
    },
  },
];

async function railway(query: string, variables: any = {}) {
  const r = await call("https://backboard.railway.com/graphql/v2", { method: "POST", headers: { authorization: `Bearer ${need("RAILWAY_API_TOKEN", "Railway")}`, "content-type": "application/json" }, body: JSON.stringify({ query, variables }) }, "Railway");
  if (r.errors?.length) throw new ToolError(`Railway: ${r.errors[0].message}`);
  return r.data;
}

// ---------- MCP JSON-RPC ----------
async function handleRpc(msg: any) {
  const { id, method, params } = msg || {};
  const reply = (result: any) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (id === undefined || id === null) return null; // notification
  switch (method) {
    case "initialize":
      return reply({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "takekash-hub", version: VERSION }, instructions: "TakeKash Hub: YouTube, Gmail (drafts only), Docs, Sheets, Drive, Calendar, GitHub, and read-only Stripe, Vercel and Railway, all through keys the owner controls. Run hub_health to see what is set up." });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: !!t.readOnly } })) });
    case "tools/call": {
      const t = tools.find((x) => x.name === params?.name);
      if (!t) return fail(-32602, `Unknown tool: ${params?.name}`);
      try {
        const out = await t.run(params?.arguments || {});
        return reply({ content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] });
      } catch (e: any) {
        return reply({ content: [{ type: "text", text: e instanceof ToolError ? e.message : `Error: ${e?.message || e}` }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${method}`);
  }
}

// ---------- Google one-time sign-in (creates the refresh token) ----------
async function googleStart(url: URL) {
  if (!safeEqual(url.searchParams.get("key") || "", env("HUB_TOKEN"))) return new Response("Not found", { status: 404 });
  const ts = String(Date.now());
  const state = `${ts}.${await hmac(ts)}`;
  const q = new URLSearchParams({
    client_id: need("GOOGLE_CLIENT_ID", "Google"), redirect_uri: `${env("PUBLIC_URL")}/oauth/google/callback`,
    response_type: "code", scope: GOOGLE_SCOPES.join(" "), access_type: "offline", prompt: "consent", state,
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, 302);
}
async function googleCallback(url: URL) {
  const [ts, sig] = (url.searchParams.get("state") || "").split(".");
  if (!ts || !safeEqual(sig || "", await hmac(ts)) || Date.now() - Number(ts) > 15 * 60000) return new Response("Sign-in link expired. Start again.", { status: 400 });
  const code = url.searchParams.get("code");
  if (!code) return new Response(`Google said: ${url.searchParams.get("error") || "no code"}`, { status: 400 });
  const tok = await call("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ code, client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), redirect_uri: `${env("PUBLIC_URL")}/oauth/google/callback`, grant_type: "authorization_code" }) }, "Google sign-in");
  if (!tok.refresh_token) return new Response("Google didn't return a refresh token. Remove the app's access at myaccount.google.com/permissions and sign in again.", { status: 400 });
  // Save it automatically when a Railway token is available; otherwise show it once to paste into the hub's variables.
  if (env("RAILWAY_API_TOKEN") && env("RAILWAY_PROJECT_ID") && env("RAILWAY_ENVIRONMENT_ID") && env("RAILWAY_SERVICE_ID")) {
    await railway(`mutation($i: VariableUpsertInput!) { variableUpsert(input: $i) }`, { i: { projectId: env("RAILWAY_PROJECT_ID"), environmentId: env("RAILWAY_ENVIRONMENT_ID"), serviceId: env("RAILWAY_SERVICE_ID"), name: "GOOGLE_REFRESH_TOKEN", value: tok.refresh_token } });
    return new Response("<h2>Google connected.</h2><p>Saved to the hub. It restarts in about a minute. You can close this tab.</p>", { headers: { "content-type": "text/html" } });
  }
  // On Vercel, save it into this project's own variables so nobody has to copy it. Any failure falls back to showing it.
  if (env("VERCEL_TOKEN")) {
    try {
      await call(`https://api.vercel.com/v10/projects/${env("VERCEL_PROJECT_ID") || "takekash-hub"}/env?upsert=true&slug=${env("VERCEL_TEAM_SLUG") || "take-kash"}`, {
        method: "POST", headers: { authorization: `Bearer ${env("VERCEL_TOKEN")}`, "content-type": "application/json" },
        body: JSON.stringify({ key: "GOOGLE_REFRESH_TOKEN", value: tok.refresh_token, type: "encrypted", target: ["production"] }),
      }, "Vercel");
      return new Response("<h2>Google connected.</h2><p>Saved to the hub. It goes live with the next deployment. You can close this tab.</p>", { headers: { "content-type": "text/html" } });
    } catch { /* show it instead */ }
  }
  return new Response(`<h2>Google connected.</h2><p>Copy this into the hub's variable <b>GOOGLE_REFRESH_TOKEN</b>:</p><textarea rows=4 cols=80 readonly>${tok.refresh_token.replace(/[<>&"]/g, "")}</textarea>`, { headers: { "content-type": "text/html" } });
}

// ---------- HTTP ----------
export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname === "/" || url.pathname === "/health") return json({ ok: true, name: "takekash-hub", version: VERSION });
  if (url.pathname === "/oauth/google/start") return googleStart(url);
  if (url.pathname === "/oauth/google/callback") return googleCallback(url);

  const m = url.pathname.match(/^\/mcp(?:\/([^/]+))?\/?$/);
  if (!m) return new Response("Not found", { status: 404 });
  const hub = env("HUB_TOKEN");
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!hub || !(safeEqual(m[1] || "", hub) || safeEqual(bearer, hub))) return json({ error: "unauthorized" }, 401);

  if (req.method === "GET") return new Response("Use POST", { status: 405, headers: { allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let body: any;
  try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handleRpc))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const out = await handleRpc(body);
  return out ? json(out) : new Response(null, { status: 202 });
}

if (typeof Bun !== "undefined" && !env("HUB_NO_LISTEN")) {
  Bun.serve({ port: Number(env("PORT") || 3000), fetch: handle });
  console.log(`takekash-hub ${VERSION} listening`);
}
