// Mac side of TakeKash Edge: dials OUT to the Worker and serves visitor requests from the local site.
// Needs: EDGE_URL (wss://takekash.com/__edge/connect), EDGE_SECRET, LOCAL_ORIGIN (http://127.0.0.1:8787).
// Reconnects forever with backoff; pings every 25 s so dead links are noticed fast.
import WebSocket from "ws";
import { MacAgent } from "../../edge/protocol.mjs";

const { EDGE_URL, EDGE_SECRET } = process.env;
const LOCAL = process.env.LOCAL_ORIGIN || "http://127.0.0.1:8787";
if (!EDGE_URL || !EDGE_SECRET) { console.error("need EDGE_URL and EDGE_SECRET"); process.exit(2); }

let backoff = 1000;
function connect() {
  const ws = new WebSocket(EDGE_URL, { headers: { Authorization: "Bearer " + EDGE_SECRET }, maxPayload: 2 * 1024 * 1024 });
  const send = (m) => ws.send(m);
  const agent = new MacAgent(LOCAL, send);
  let ping, alive = true;
  ws.on("open", () => {
    backoff = 1000; console.log(new Date().toISOString(), "edge connected");
    ping = setInterval(() => {
      if (!alive) { console.log("edge silent, reconnecting"); return ws.terminate(); }
      alive = false; try { ws.send(JSON.stringify({ t: "ping" })); } catch {}
    }, 25000);
  });
  ws.on("message", (data, isBinary) => {
    alive = true;
    const msg = isBinary ? new Uint8Array(data) : data.toString();
    if (msg === '{"t":"pong"}') return;
    try { agent.onMessage(msg); } catch (e) { console.error("frame error", e.message); }
  });
  const retry = (why) => {
    clearInterval(ping);
    console.log(new Date().toISOString(), `edge down (${why}), retry in ${backoff / 1000}s`);
    setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 60000);
  };
  ws.on("close", (c) => retry("close " + c));
  ws.on("error", (e) => { console.error("edge error:", e.message); });
}
connect();
