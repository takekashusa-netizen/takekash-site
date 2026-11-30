// TakeKash Edge (Cloudflare Worker, free plan). Public front door for takekash.com.
// Visitors -> this Worker -> one Durable Object ("hub") -> WebSocket the Mac opened -> local site.
// The Mac's address is never known to visitors or DNS. Secret: EDGE_SECRET (Mac agent proves itself).
import { EdgeRelay } from "./protocol.mjs";

const CONNECT_PATH = "/__edge/connect";
const DOWN_HTML = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>TakeKash</title><body style="font-family:system-ui;background:#0b0f0c;color:#e8f5ec;display:grid;place-items:center;min-height:90vh;text-align:center">
<div><h1 style="color:#22c55e">TakeKash</h1><p>We're doing a quick update. Please try again in a minute.</p></div>`;

const equal = (a, b) => {   // constant-time compare
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname.startsWith("www.")) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
    const hub = env.HUB.get(env.HUB.idFromName("main"));
    return hub.fetch(request);
  },
};

export class Hub {
  constructor(state, env) { this.state = state; this.env = env; this.relay = new EdgeRelay(); this.sock = null; this.lastSeen = 0; }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === CONNECT_PATH) return this.connect(request);
    if (url.pathname === "/__edge/status") {
      return Response.json({ mac: this.relay.connected, lastSeen: this.lastSeen ? new Date(this.lastSeen).toISOString() : null }, { headers: { "cache-control": "no-store" } });
    }
    const ip = request.headers.get("cf-connecting-ip") || "";
    const res = await this.relay.handle(request, ip);
    if (res) return res;
    return new Response(DOWN_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "retry-after": "60", "cache-control": "no-store" } });
  }

  connect(request) {
    if (request.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const auth = request.headers.get("authorization") || "";
    if (!this.env.EDGE_SECRET || !equal(auth, "Bearer " + this.env.EDGE_SECRET)) return new Response("forbidden", { status: 403 });
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    if (this.sock) { try { this.sock.close(1012, "replaced"); } catch {} }
    this.sock = server; this.lastSeen = Date.now();
    this.relay.attach((m) => server.send(m));
    server.addEventListener("message", (e) => { this.lastSeen = Date.now(); try { this.relay.onMessage(e.data); } catch (err) { console.log("bad frame", err.message); } });
    const gone = () => { if (this.sock === server) { this.sock = null; this.relay.detach(); } };
    server.addEventListener("close", gone); server.addEventListener("error", gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}
