// End-to-end: visitor -> edge (EdgeRelay, same code the Worker runs) -> WebSocket -> Mac agent -> local server.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { EdgeRelay, MacAgent } from "../edge/protocol.mjs";

function listen(server) { return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port))); }

test("tunnel carries methods, headers, big bodies both ways, redirects, errors", async (t) => {
  const BIG = Buffer.alloc(3 * 1024 * 1024 + 123, 7);
  const site = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (req.url === "/echo") { res.writeHead(200, { "content-type": "application/octet-stream", "x-ip": req.headers["x-forwarded-for"] || "" }); return res.end(body); }
    if (req.url === "/big") { res.writeHead(200, { "content-type": "application/octet-stream" }); return res.end(BIG); }
    if (req.url === "/moved") { res.writeHead(301, { location: "/there" }); return res.end(); }
    if (req.url === "/empty") { res.writeHead(204); return res.end(); }
    res.writeHead(404, { "content-type": "text/plain" }); res.end("nope " + req.method);
  });
  const sitePort = await listen(site);

  const relay = new EdgeRelay();
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((r) => wss.on("listening", r));
  wss.on("connection", (sock) => {
    relay.attach((m) => sock.send(m));
    sock.on("message", (d, bin) => relay.onMessage(bin ? new Uint8Array(d) : d.toString()));
    sock.on("close", () => relay.detach());
  });
  const visit = (path, init = {}) => relay.handle(new Request("https://takekash.com" + path, init), "203.0.113.9");

  assert.equal(await visit("/"), null, "no Mac connected -> null (Worker shows the maintenance page)");

  const ws = new WebSocket(`ws://127.0.0.1:${wss.address().port}`);
  const agent = new MacAgent(`http://127.0.0.1:${sitePort}`, (m) => ws.send(m));
  ws.on("message", (d, bin) => agent.onMessage(bin ? new Uint8Array(d) : d.toString()));
  await new Promise((r) => ws.on("open", r));
  await new Promise((r) => setTimeout(r, 50));
  t.after(() => { ws.close(); wss.close(); site.close(); });

  const up = Buffer.alloc(5 * 1024 * 1024, 3);
  const r1 = await visit("/echo", { method: "POST", body: up, duplex: "half" });
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("x-ip"), "203.0.113.9");
  assert.ok(Buffer.from(await r1.arrayBuffer()).equals(up), "5 MB upload echoed intact");

  const r2 = await visit("/big");
  assert.ok(Buffer.from(await r2.arrayBuffer()).equals(BIG), "3 MB download intact");

  const r3 = await visit("/moved");
  assert.equal(r3.status, 301); assert.equal(r3.headers.get("location"), "/there");

  const r4 = await visit("/empty"); assert.equal(r4.status, 204);

  const r5 = await visit("/missing", { method: "DELETE" });
  assert.equal(r5.status, 404); assert.equal(await r5.text(), "nope DELETE");

  const many = await Promise.all(Array.from({ length: 20 }, (_, i) => visit("/echo", { method: "POST", body: "n" + i, duplex: "half" }).then((r) => r.text())));
  assert.deepEqual(many, Array.from({ length: 20 }, (_, i) => "n" + i), "parallel requests do not mix");

  const tooBig = await visit("/echo", { method: "POST", body: Buffer.alloc(33 * 1024 * 1024), duplex: "half" });
  assert.equal(tooBig.status, 413);
});
