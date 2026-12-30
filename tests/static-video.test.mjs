// The demo videos ship with the site and answer byte ranges (iPhone Safari needs that to play them).
import { spawn, execFileSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import assert from "node:assert";
const root = path.resolve(new URL("..", import.meta.url).pathname), page = fs.readFileSync(path.join(root, "your-voice/index.html"), "utf8");
const vids = [...page.matchAll(/src="(\/your-voice\/[^"]+\.mp4)"/g)].map((m) => m[1]); assert(vids.length >= 1);
for (const v of vids) { assert(fs.existsSync(path.join(root, v)), v); let ignored = true; try { execFileSync("git", ["check-ignore", "-q", v.slice(1)], { cwd: root }); } catch { ignored = false; } assert(!ignored, `${v} would be left out of the commit`); }
const src = fs.readFileSync(path.join(root, "server/server.mjs"), "utf8");
assert(/"\.mp4": "video\/mp4"/.test(src) && /file\.endsWith\("\.mp4"\)[\s\S]{0,900}206/.test(src), "static mp4 answers ranges");
console.log("static video ok");
