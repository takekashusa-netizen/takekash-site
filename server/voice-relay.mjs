// WebSocket side of Ringer's web voice line. See lib/voice-relay.cjs for the design.
//   /api/voice/agent?agent=ID            the Mac's control socket (challenge -> HMAC proof)
//   /api/voice/leg?agent=ID&id=CALL&h=…   one socket per call, opened by the Mac
//   /voice/ws                            a caller on takekash.com/talk
import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const V = require("../lib/voice-relay.cjs");

export async function attachVoiceRelay(httpServer, getStore, { origins = ["https://takekash.com"] } = {}) {
  // Loaded lazily and guarded: if the socket library is missing the site still runs, only the voice line is off.
  let WebSocketServer;
  try { ({ WebSocketServer } = await import("ws")); } catch (e) { console.warn("voice relay off: ws not installed"); globalThis.__voiceRelay = { online: () => false, calls: () => 0 }; return; }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  let agent = null;                  // { ws, id, secret }
  const calls = new Map();           // id -> { browser, queue, timer }
  globalThis.__voiceRelay = { online: () => !!agent, calls: () => calls.size };
  const secretOf = async (id) => { const r = V.validId(id) && (await getStore("voice-relay").get(`agent:${id}`, { type: "json" })); return r && r.status === "approved" ? r.secret : null; };
  const end = (ws, code, why) => { try { ws.close(code, why); } catch {} };

  httpServer.on("upgrade", async (req, socket, head) => {
    let url; try { url = new URL(req.url, "http://x"); } catch { return socket.destroy(); }
    const p = url.pathname;
    if (!["/api/voice/agent", "/api/voice/leg", "/voice/ws"].includes(p)) return;   // not ours
    wss.handleUpgrade(req, socket, head, async (ws) => {
      if (p === "/voice/ws") {
        if (!origins.includes(req.headers.origin)) return end(ws, 4003, "origin");
        if (!agent) return end(ws, 4001, "offline");
        if (calls.size >= V.MAX_CALLS) return end(ws, 4002, "busy");
        const id = crypto.randomBytes(12).toString("hex"), c = { browser: ws, queue: [], leg: null };
        c.timer = setTimeout(() => { calls.delete(id); end(ws, 4004, "no answer"); }, V.LEG_WAIT_MS);
        calls.set(id, c);
        ws.on("message", (d, bin) => { if (c.leg) c.leg.send(d, { binary: bin }); else if (c.queue.length < V.QUEUE_CAP) c.queue.push([d, bin]); });
        ws.on("close", () => { clearTimeout(c.timer); calls.delete(id); if (c.leg) end(c.leg, 1000, "caller left"); });
        try { agent.ws.send(JSON.stringify({ t: "call", id })); } catch { end(ws, 4001, "offline"); }
        return;
      }
      const id = url.searchParams.get("agent"), secret = await secretOf(id);
      if (!secret) return end(ws, 4003, "not approved");
      if (p === "/api/voice/leg") {
        const call = url.searchParams.get("id"), c = calls.get(call);
        if (!c || c.leg || !V.same(url.searchParams.get("h") || "", V.hmac(secret, "leg:" + call))) return end(ws, 4003, "bad leg");
        c.leg = ws; clearTimeout(c.timer);
        for (const [d, bin] of c.queue.splice(0)) ws.send(d, { binary: bin });
        ws.on("message", (d, bin) => { try { c.browser.send(d, { binary: bin }); } catch {} });
        ws.on("close", () => end(c.browser, 1000, "call ended"));
        return;
      }
      // control socket
      const nonce = crypto.randomBytes(16).toString("hex");
      let ok = false;
      const t = setTimeout(() => { if (!ok) end(ws, 4003, "no proof"); }, 10000);
      ws.send(JSON.stringify({ t: "challenge", n: nonce }));
      ws.on("message", (d) => {
        let m; try { m = JSON.parse(String(d)); } catch { return; }
        if (!ok && m.t === "proof" && V.same(m.h || "", V.hmac(secret, "ctl:" + nonce))) {
          ok = true; clearTimeout(t);
          if (agent) end(agent.ws, 4000, "replaced");
          agent = { ws, id }; ws.send(JSON.stringify({ t: "ready" }));
        }
      });
      const ping = setInterval(() => { try { ws.ping(); } catch {} }, 25000);
      ws.on("close", () => { clearInterval(ping); clearTimeout(t); if (agent && agent.ws === ws) agent = null; });
    });
  });
}
