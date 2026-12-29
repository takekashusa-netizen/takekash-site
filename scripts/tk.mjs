// tk: one command that finds the file you mean, whatever folder Terminal is in. Looks in Downloads first, always. Installed by scripts/install-tk.sh.
//   tk                    the newest files in Downloads, and what tk would do with each
//   tk backup             proves the newest site backup opens with your passphrase (writes nothing)
//   tk restore            opens the newest site backup into a new folder in Downloads
//   tk <part of a name>   finds the file and uses it: reads text, unzips, applies a patch to the right project, runs a script after you say y
//   tk where <name>       only shows where it is
//   tk site <command>     runs a command inside the takekash-site folder; tk clips <command> does the same for autoclip-pipeline
import fs from "fs"; import os from "os"; import path from "path"; import { fileURLToPath } from "url"; import { spawnSync, execFileSync } from "child_process";
import { decrypt } from "./mac-host/backup.mjs"; import { open as openBackup, count } from "./backup-open.mjs";
export const PROJECTS = { site: "takekash-site", clips: "autoclip-pipeline" };
const PARTIAL = /\.(crdownload|download|part|partial)$/i, TEXT = /\.(txt|md|csv|json|log|ya?ml|html?|css|srt|vtt)$/i, SCRIPT = { ".sh": "bash", ".command": "bash", ".zsh": "zsh", ".py": "python3", ".mjs": "node", ".js": "node", ".cjs": "node" };
const tilde = (p, home) => (p.startsWith(home + path.sep) ? "~" + p.slice(home.length) : p);
// Downloads is always first. The other folders are only searched when Downloads has no match.
export const folders = (home) => [path.join(home, "Downloads"), path.join(home, "Library/Mobile Documents/com~apple~CloudDocs/Downloads"), path.join(home, "Desktop"), path.join(home, "Documents")];
export class Blocked extends Error {}
export function list(dir) {
  let names; try { names = fs.readdirSync(dir); } catch (e) { if (e.code === "EPERM" || e.code === "EACCES") throw new Blocked(dir); return []; }
  return names.filter((n) => !n.startsWith(".")).map((name) => { const file = path.join(dir, name); try { const s = fs.statSync(file); return { name, file, at: s.mtimeMs, made: Math.max(s.mtimeMs, s.birthtimeMs || 0), size: s.size, dir: s.isDirectory() }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.made - a.made);
}
// "(1)", " copy" and an added .txt are what browsers and the Mac do to names, so they never stop a match.
export const plain = (n) => n.toLowerCase().replace(/ ?\(\d+\)(?=\.|$)/, "").replace(/ copy( \d+)?(?=\.|$)/, "").replace(/\.(tkb|patch|diff|sh|py|mjs|command)\.txt$/, ".$1");
export const kind = (n) => path.extname(plain(n));
export function match(files, words) {
  const w = words.join(" ").toLowerCase().trim(), base = plain(path.basename(w)), parts = base.split(/[\s_-]+/).filter(Boolean), score = (f) => { const n = plain(f.name); return n === base ? 3 : n.includes(base) ? 2 : parts.length && parts.every((p) => n.includes(p)) ? 1 : 0; };
  return files.map((f) => ({ f, s: score(f) })).filter((x) => x.s).sort((a, b) => b.s - a.s || b.f.made - a.f.made).map((x) => x.f);
}
export function find(words, home, { spotlight = process.platform === "darwin" } = {}) {
  const typed = words.join(" ").replace(/^~(?=\/)/, home); if (/[\\/]/.test(typed) && fs.existsSync(typed)) { const s = fs.statSync(typed); return [{ name: path.basename(typed), file: path.resolve(typed), made: s.mtimeMs, size: s.size, dir: s.isDirectory() }]; }
  let blocked = null; for (const d of folders(home)) { let l = []; try { l = list(d); } catch (e) { if (!(e instanceof Blocked)) throw e; blocked ||= e; continue; } const m = match(l, words); if (m.length) return m; }
  if (spotlight) { const r = spawnSync("mdfind", ["-onlyin", home, "-name", path.basename(typed)], { encoding: "utf8" }), l = (r.stdout || "").split("\n").filter((f) => f && !/\/(Library|node_modules|\.Trash)\//.test(f)).slice(0, 200).flatMap((f) => { try { const s = fs.statSync(f); return [{ name: path.basename(f), file: f, made: s.mtimeMs, size: s.size, dir: s.isDirectory() }]; } catch { return []; } }); const m = match(l, words); if (m.length) return m; }
  if (blocked) throw blocked; return [];
}
// The user's own project folders, found by their GitHub address, so a renamed or moved folder is still found.
export function project(key, home, depth = 4) {
  const repo = PROJECTS[key], hits = [], walk = (dir, d) => { let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (es.some((e) => e.name === ".git")) { try { if (new RegExp(`[/:]${repo}(\\.git)?\\s*$`, "m").test(fs.readFileSync(path.join(dir, ".git/config"), "utf8"))) hits.push({ dir, at: fs.statSync(path.join(dir, ".git")).mtimeMs }); } catch {} return; }
    if (d) for (const e of es) if (e.isDirectory() && !e.name.startsWith(".") && !["Library", "node_modules", "Applications", "Movies", "Music", "Pictures"].includes(e.name)) walk(path.join(dir, e.name), d - 1); };
  walk(home, depth); return hits.sort((a, b) => b.at - a.at)[0]?.dir || null;
}
export const isBackup = (f) => kind(f.name) === ".tkb" && !PARTIAL.test(f.name);
export function newestBackup(home) {
  let blocked = null; for (const d of folders(home)) { try { const b = list(d).filter(isBackup).sort((a, c) => plain(c.name).localeCompare(plain(a.name)) || c.made - a.made); if (b.length) return b[0]; } catch (e) { if (!(e instanceof Blocked)) throw e; blocked ||= e; } }
  if (blocked) throw blocked; return null;
}
// Opens the backup in memory and lists it. Nothing unlocked is written to the disk.
export function check(file, pass) { const out = execFileSync("tar", ["-tzf", "-"], { input: decrypt(fs.readFileSync(file), pass), encoding: "utf8", maxBuffer: 1 << 28 }); const n = out.split("\n").filter((l) => l && !l.endsWith("/")).length; if (!n) throw new Error("it holds no files"); return n; }

// ---- talking to the person
const say = (...a) => console.log(...a), fail = (m) => { console.error(m); process.exitCode = 1; };
function tty(prompt, hidden) {
  return new Promise((done, stop) => {
    let inp; try { inp = process.stdin.isTTY ? process.stdin : null; } catch {} if (!inp) return stop(new Error("run this in a Terminal window"));
    process.stdout.write(prompt); let s = ""; if (hidden) inp.setRawMode(true); inp.setEncoding("utf8"); inp.resume();
    const end = (v) => { if (hidden) { inp.setRawMode(false); process.stdout.write("\n"); } inp.pause(); inp.removeListener("data", on); done(v); };
    const on = (d) => { d = d.replace(/\x1b\[20[01]~/g, ""); for (const c of d) { if (c === "\r" || c === "\n") return end(s.trim()); if (c === "\x03") { inp.setRawMode && inp.setRawMode(false); process.stdout.write("\n"); process.exit(130); } if (c === "\x7f" || c === "\b") s = s.slice(0, -1); else if (c >= " ") s += c; } }; inp.on("data", on);
  });
}
const yes = async (q) => /^y(es)?$/i.test(await tty(`${q} (y/n) `, false));
async function backup(home, restore) {
  const f = newestBackup(home); if (!f) { const part = list(folders(home)[0]).find((x) => PARTIAL.test(x.name) && /tkb/.test(x.name)); return fail(part ? "The backup is still downloading. Run this again when it finishes." : 'No backup in Downloads yet. In Google Drive open "TakeKash site backups", download the newest .tkb file, then run this again.'); }
  say(`Found ${tilde(f.file, home)} (${(f.size / 1048576).toFixed(1)} MB)`);
  for (let i = 0; i < 3; i++) {
    const pass = await tty("Paste your passphrase and press Return (it stays hidden): ", true); if (!pass) { say("Nothing was pasted."); continue; }
    try {
      if (!restore) { say(`PASS: this backup opens with your passphrase and holds ${check(f.file, pass)} files.`); return; }
      const dir = path.join(home, "Downloads", `takekash-restore-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`); openBackup(f.file, dir, pass); say(`PASS: ${count(dir)} files are now in ${tilde(dir, home)}. They are not locked, so delete that folder when you are done.`); return;
    } catch (e) { if (!/authenticate|passphrase/i.test(e.message)) return fail(`FAIL: ${e.message}`); say("That passphrase does not open this file."); }
  }
  fail("FAIL: not opened. Copy BACKUP_PASSPHRASE again from Railway: site, then Variables.");
}
export const plan = (f) => { if (f.dir) return "open folder"; if (PARTIAL.test(f.name)) return "still downloading"; const k = kind(f.name); return k === ".tkb" ? "check backup" : k === ".patch" || k === ".diff" ? "apply to project" : k === ".zip" ? "unzip" : SCRIPT[k] ? "run, after you say y" : TEXT.test(plain(f.name)) ? "read" : "open"; };
async function use(f, home, args) {
  const p = plan(f), k = kind(f.name), run = (c, a, o = {}) => { const r = spawnSync(c, a, { stdio: "inherit", ...o }); if (r.status !== 0) process.exitCode = r.status || 1; return r.status === 0; };
  say(`Found ${tilde(f.file, home)}`);
  if (p === "still downloading") return fail("It is still downloading. Run this again when it finishes.");
  if (p === "check backup") return backup(home, false);
  if (p === "read") return say(fs.readFileSync(f.file, "utf8").slice(0, 200000));
  if (p === "unzip") { let to = f.file.replace(/\.zip$/i, ""), i = 2; while (fs.existsSync(to)) to = `${f.file.replace(/\.zip$/i, "")} ${i++}`; if (run("unzip", ["-q", f.file, "-d", to])) say(`Unzipped into ${tilde(to, home)}`); return; }
  if (p === "apply to project") {
    for (const key of Object.keys(PROJECTS)) { const dir = project(key, home), git = (...a) => spawnSync("git", ["-C", dir, "apply", ...a, f.file], { encoding: "utf8" }).status === 0; if (!dir) continue; if (git("--reverse", "--check")) return say(`Already applied in ${tilde(dir, home)}.`); if (!git("--check")) continue; if (await yes(`It fits ${tilde(dir, home)}. Apply it?`)) { if (git()) say("Applied."); else fail("It did not apply."); } return; }
    return fail("This patch does not fit any project folder on this Mac.");
  }
  if (p.startsWith("run")) { say(`Downloaded ${new Date(f.made).toLocaleString()}. It starts with:\n${fs.readFileSync(f.file, "utf8").split("\n").slice(0, 12).map((l) => "  | " + l.slice(0, 160)).join("\n")}`); if (await yes("Run it?")) run(SCRIPT[k], [f.file, ...args], { cwd: path.dirname(f.file) }); return; }
  run("open", [f.file]);
}
export async function main(argv, home = os.homedir()) {
  try {
    const [cmd, ...rest] = argv;
    if (!cmd) { const l = list(folders(home)[0]).slice(0, 12); say(l.length ? "Newest in Downloads:" : "Downloads is empty."); l.forEach((f, i) => say(`  ${String(i + 1).padStart(2)}  ${f.name}  [${plan(f)}]`)); if (l.length) say("Use one with: tk 1, or tk and part of its name."); return; }
    if (cmd === "help" || cmd === "--help" || cmd === "-h") return say(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 8).map((l) => l.replace(/^\/\/ {0,3}/, "")).join("\n"));
    if (cmd === "backup" || cmd === "restore") return await backup(home, cmd === "restore");
    if (PROJECTS[cmd]) { const dir = project(cmd, home); if (!dir) return fail(`There is no ${PROJECTS[cmd]} folder on this Mac.`); if (!rest.length) return say(dir); const r = spawnSync(rest[0], rest.slice(1), { cwd: dir, stdio: "inherit" }); if (r.error) return fail(`Could not run ${rest[0]}: ${r.error.message}`); process.exitCode = r.status ?? 1; return; }
    if (cmd === "where") { const l = find(rest, home); if (!l.length) return fail(`Nothing called "${rest.join(" ")}" on this Mac.`); return l.slice(0, 10).forEach((f) => say(f.file)); }
    if (/^\d{1,2}$/.test(cmd)) { const f = list(folders(home)[0])[Number(cmd) - 1]; if (f) return await use(f, home, rest); }
    const l = find(argv, home); if (!l.length) return fail(`Nothing called "${argv.join(" ")}" in Downloads, Desktop, Documents or your home folder. Type tk to see the newest downloads.`);
    return await use(l[0], home, []);
  } catch (e) { if (e instanceof Blocked) return fail(`Your Mac is blocking Terminal from ${tilde(e.message, home)}. Open System Settings, Privacy & Security, Files and Folders, Terminal, and turn on that folder. Then run this again.`); fail(e.message); }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await main(process.argv.slice(2));
