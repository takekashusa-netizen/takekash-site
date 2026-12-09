// A deploy stops the old container with SIGTERM. The site must exit 0 (not "crashed").
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stop-"));
const port = String(18000 + Math.floor(Math.random() * 1000));
const p = spawn(process.execPath, ["server/server.mjs"], { env: { ...process.env, PORT: port, HOST: "127.0.0.1", DATA_DIR: dir, SCHEDULER: "off" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ok, no) => { const t = setTimeout(() => no(new Error("no start")), 20000); p.stdout.on("data", (d) => { if (/listening/.test(d)) { clearTimeout(t); ok(); } }); });
p.kill("SIGTERM");
const [code, sig] = await new Promise((ok) => p.on("exit", (c, s) => ok([c, s])));
assert.equal(sig, null, "died by signal");
assert.equal(code, 0);
console.log("graceful stop: exit 0");
