// TakeKash Edge: our own tunnel. Shared by the Cloudflare Worker (edge/worker.mjs) and the Mac agent
// (scripts/mac-host/edge-agent.mjs). The Mac dials OUT over one WebSocket; the edge sends visitor
// requests down it and streams responses back. Nothing on the Mac is reachable from the internet.
//
// Frames: text JSON headers + binary body chunks. Every binary frame = 4-byte stream id (BE) + bytes.
//   {t:"req", id, method, url, headers}   edge -> mac   (body chunks follow, then {t:"end", id})
//   {t:"res", id, status, headers}        mac -> edge   (body chunks follow, then {t:"end", id})
//   {t:"err", id, msg}                     either way: abort that stream
//   {t:"ping"} / {t:"pong"}                keepalive
export const CHUNK = 256 * 1024;            // well under the 1 MiB WebSocket message limit on Workers
export const MAX_REQ_BODY = 32 * 1024 * 1024;
// hop-by-hop headers never cross the tunnel
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "content-length", "host"]);

export function cleanHeaders(h) {
  const out = [];
  for (const [k, v] of (h instanceof Headers ? h : new Headers(h))) if (!HOP.has(k.toLowerCase())) out.push([k, v]);
  return out;
}

export function packChunk(id, bytes) {
  const b = new Uint8Array(4 + bytes.byteLength);
  new DataView(b.buffer).setUint32(0, id);
  b.set(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), 4);
  return b;
}
export function unpackChunk(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return { id: new DataView(u.buffer, u.byteOffset, u.byteLength).getUint32(0), bytes: u.subarray(4) };
}

// Send a body (ReadableStream | Uint8Array | null) as chunk frames then an end frame.
export async function sendBody(send, id, body, limit = Infinity) {
  let total = 0;
  const emit = (u) => {
    for (let i = 0; i < u.byteLength; i += CHUNK) {
      const part = u.subarray(i, Math.min(i + CHUNK, u.byteLength));
      total += part.byteLength;
      if (total > limit) throw new Error("body too large");
      send(packChunk(id, part));
    }
  };
  if (body instanceof Uint8Array) emit(body);
  else if (body) { const r = body.getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; emit(value); } }
  send(JSON.stringify({ t: "end", id }));
}

// A stream that frames get pushed into.
export function inbox() {
  let ctrl; const stream = new ReadableStream({ start(c) { ctrl = c; } });
  return { stream, push: (b) => ctrl.enqueue(b), end: () => ctrl.close(), fail: (e) => ctrl.error(e) };
}

// Edge side: turns visitor Requests into frames and frames into Responses. `send` writes to the Mac socket.
export class EdgeRelay {
  constructor() { this.send = null; this.next = 1; this.pending = new Map(); }
  get connected() { return !!this.send; }
  attach(send) { this.detach("replaced"); this.send = send; }
  detach(reason = "mac disconnected") {
    this.send = null;
    for (const p of this.pending.values()) { p.reject?.(new Error(reason)); p.body?.fail(new Error(reason)); }
    this.pending.clear();
  }
  async handle(request, clientIp, { timeoutMs = 120000 } = {}) {
    if (!this.send) return null;
    const id = this.next++ >>> 0 || (this.next = 2, 1);
    const url = new URL(request.url);
    const headers = cleanHeaders(request.headers);
    headers.push(["x-forwarded-for", clientIp || ""], ["x-forwarded-proto", "https"], ["x-forwarded-host", url.host]);
    const res = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    res.catch(() => {});   // failures are answered below; never leave a rejection unhandled
    const timer = setTimeout(() => this.fail(id, "timeout"), timeoutMs);
    try {
      this.send(JSON.stringify({ t: "req", id, method: request.method, url: url.pathname + url.search, headers }));
      const hasBody = !["GET", "HEAD"].includes(request.method);
      await sendBody(this.send, id, hasBody ? request.body : null, MAX_REQ_BODY);
      return await res;
    } catch (e) {
      this.fail(id, e.message);
      return new Response(e.message === "body too large" ? "Request too large" : "Site is briefly unavailable", { status: e.message === "body too large" ? 413 : 502 });
    } finally { clearTimeout(timer); }
  }
  fail(id, msg) {
    const p = this.pending.get(id); if (!p) return;
    this.pending.delete(id); p.reject?.(new Error(msg)); p.body?.fail(new Error(msg));
    try { this.send?.(JSON.stringify({ t: "err", id, msg })); } catch {}
  }
  onMessage(data) {
    if (typeof data === "string") {
      const m = JSON.parse(data), p = this.pending.get(m.id);
      if (m.t === "ping") return this.send?.(JSON.stringify({ t: "pong" }));
      if (!p) return;
      if (m.t === "res") {
        const body = inbox(); p.body = body; p.reject = null;
        const nullBody = [101, 204, 205, 304].includes(m.status);
        p.resolve(new Response(nullBody ? null : body.stream, { status: m.status, headers: m.headers }));
        if (nullBody) { this.pending.delete(m.id); }
      } else if (m.t === "end") { p.body?.end(); this.pending.delete(m.id); }
      else if (m.t === "err") { this.pending.delete(m.id); p.reject?.(new Error(m.msg)); p.body?.fail(new Error(m.msg)); }
      return;
    }
    const { id, bytes } = unpackChunk(data); const p = this.pending.get(id);
    if (p?.body) p.body.push(bytes.slice());
  }
}

// Mac side: frames from the edge -> fetch() against the local server -> frames back.
export class MacAgent {
  constructor(origin, send) { this.origin = origin; this.send = send; this.streams = new Map(); }
  onMessage(data) {
    if (typeof data === "string") {
      const m = JSON.parse(data);
      if (m.t === "req") {
        const body = ["GET", "HEAD"].includes(m.method) ? null : inbox();
        this.streams.set(m.id, body);
        this.forward(m, body).catch((e) => { try { this.send(JSON.stringify({ t: "err", id: m.id, msg: String(e.message || e) })); } catch {} });
      } else if (m.t === "end") { const b = this.streams.get(m.id); b?.end(); this.streams.delete(m.id); }
      else if (m.t === "err") { const b = this.streams.get(m.id); b?.fail(new Error(m.msg)); this.streams.delete(m.id); }
      return;
    }
    const { id, bytes } = unpackChunk(data); this.streams.get(id)?.push(bytes.slice());
  }
  async forward(m, body) {
    const r = await fetch(this.origin + m.url, { method: m.method, headers: m.headers, body: body?.stream, duplex: "half", redirect: "manual" });
    this.send(JSON.stringify({ t: "res", id: m.id, status: r.status, headers: cleanHeaders(r.headers) }));
    await sendBody(this.send, m.id, r.body);
  }
}
