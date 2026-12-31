// A custom thumbnail for every posted video: a frame from the clip with its title on it, TakeKash gold on black.
// 1080x1920; the words sit in the middle band so Instagram's and YouTube's grid crops never cut them off.
const { execFile } = require("child_process");
const fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto");
const T = require("./tiktok.cjs");

const dir = () => path.join(process.env.DATA_DIR || "/data", "thumbs");
const FONT = process.env.THUMB_FONT || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,110}\.jpg$/;
const KEEP_MS = 30 * 864e5;
const GOLD = "0xF5A623";

const nameFor = (video, title, label) => `${path.basename(String(video)).replace(/\.mp4$/i, "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 60) || "clip"}-${crypto.createHash("sha1").update(`${title}|${label}`).digest("hex").slice(0, 10)}.jpg`;
const printable = (s) => String(s || "").replace(/[^\p{L}\p{N}\p{P}\p{Zs}$+=]/gu, "").replace(/\s+/g, " ").trim();

// Short lines that fit the frame; "Part 3" moves into its own badge.
function layout(title) {
  let t = printable(title).replace(/\s*[|]\s*.*$/, "").replace(/#\S+/g, "").trim();
  const part = t.match(/\bpart\s*(\d+)\b/i);
  if (part) t = t.replace(/[\s:([-]*\bpart\s*\d+\b\)?\]?/i, "").trim();
  const words = t.toUpperCase().split(" ").filter(Boolean).map((w) => (w.length > 15 ? w.slice(0, 14) + "…" : w));
  const lines = [];
  for (const w of words) { const last = lines[lines.length - 1]; if (last && (last + " " + w).length <= 15) lines[lines.length - 1] = last + " " + w; else lines.push(w); }
  if (lines.length > 4) { lines.length = 4; lines[3] = lines[3].slice(0, 14).replace(/\s+\S*$/, "") + "…"; }
  const longest = Math.max(8, ...lines.map((l) => l.length));
  return { lines, part: part ? Number(part[1]) : null, size: Math.min(112, Math.floor(940 / (longest * 0.74))) };
}

function filter(work, { lines, part, size }, label) {
  const esc = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:");
  const text = (value, name, opts) => { const file = path.join(work, name); fs.writeFileSync(file, value); return `drawtext=fontfile=${esc(FONT)}:textfile=${esc(file)}:expansion=none:${opts}`; };
  const step = Math.round(size * 1.22), bottom = 1560, top = bottom - step * lines.length;
  const shade = [];   // a soft dark fade behind the words, built from thin bands
  for (let i = 0; i < 24; i++) { const y = top - 300 + i * 20; shade.push(`drawbox=x=0:y=${y}:w=1080:h=${i === 23 ? 1920 - y : 20}:color=black@${(0.72 * (i + 1) / 24).toFixed(3)}:t=fill`); }
  const chain = [...shade];
  if (label) chain.push(text(printable(label).toUpperCase().slice(0, 28), "label.txt", `fontsize=40:fontcolor=black:box=1:boxcolor=${GOLD}:boxborderw=16:x=(w-text_w)/2:y=${top - 100}`));
  lines.forEach((l, i) => chain.push(text(l, `line${i}.txt`, `fontsize=${size}:fontcolor=${i % 2 ? GOLD : "white"}:borderw=7:bordercolor=black:shadowx=5:shadowy=5:shadowcolor=black@0.6:x=(w-text_w)/2:y=${top + i * step}`)));
  if (part) chain.push(text(`PART ${part}`, "part.txt", `fontsize=56:fontcolor=white:box=1:boxcolor=0xC8102E:boxborderw=18:x=(w-text_w)/2:y=${bottom + 36}`));
  chain.push(text("TAKEKASH", "brand.txt", `fontsize=38:fontcolor=${GOLD}:borderw=4:bordercolor=black:x=(w-text_w)/2:y=1700`));
  return "[0:v]split=2[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=28:2,eq=brightness=-0.1[bg];" +
    "[b]scale=1080:1920:force_original_aspect_ratio=decrease,eq=saturation=1.2:contrast=1.06[fg];" +
    `[bg][fg]overlay=(W-w)/2:(H-h)/2,${chain.join(",")}[out]`;
}

// One thread everywhere. ffmpeg otherwise starts one per host core: 450 MB at 32 threads vs 119 MB at 1 (measured). That is the
// likely reason the 512 MB server restarted in the middle of posts.
const LIGHT = ["-threads", "1", "-filter_threads", "1", "-filter_complex_threads", "1"];
const run = (args) => new Promise((resolve, reject) => execFile("ffmpeg", args, { timeout: 60e3 }, (e, _o, err) => (e ? reject(new Error(String(err || e.message).slice(-300))) : resolve())));

function prune() { try { for (const n of fs.readdirSync(dir())) { const f = path.join(dir(), n); if (Date.now() - fs.statSync(f).mtimeMs > KEEP_MS) fs.rmSync(f, { force: true }); } } catch {} }

// -> { file, name } or null. A thumbnail never blocks a post: any failure just means the network picks its own.
async function make(video, title, label = "") {
  if (!video || !fs.existsSync(video)) return null;
  const name = nameFor(video, title, label), file = path.join(dir(), name);
  if (fs.existsSync(file)) return { file, name };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "thumb-"));
  try {
    fs.mkdirSync(dir(), { recursive: true }); prune();
    const secs = T.mp4Duration(video) || 0, at = secs > 2 ? Math.min(secs * 0.3, secs - 0.5) : 0;
    const tmp = path.join(work, "out.jpg");
    await run(["-hide_banner", "-loglevel", "error", ...LIGHT, "-ss", at.toFixed(2), "-i", video, "-filter_complex", filter(work, layout(title), label), "-map", "[out]", "-frames:v", "1", "-q:v", "3", "-y", tmp]);
    fs.copyFileSync(tmp, file);
    return { file, name };
  } catch (e) { console.error("[thumb]", e.message); return null; }
  finally { fs.rmSync(work, { recursive: true, force: true }); }
}

// Videos kept in the site's own shorts/ folder. A hand-made cover sits beside the video under the same name (.jpg) and wins
// over a drawn one, and the video is read from disk instead of being downloaded from ourselves.
const SHORT_URL = /^https:\/\/(?:www\.)?takekash\.com\/shorts\/([A-Za-z0-9][A-Za-z0-9_-]{0,100})\.mp4$/;
const SHORTS = path.join(__dirname, "../shorts");
function short(url, dir = SHORTS) {
  const m = String(url || "").match(SHORT_URL); if (!m) return null;
  const at = (ext) => { const f = path.join(dir, m[1] + ext); return fs.existsSync(f) ? f : null; };
  const jpg = at(".jpg");
  return { video: at(".mp4"), cover: jpg && { file: jpg, url: `https://takekash.com/shorts/${m[1]}.jpg` } };
}

module.exports = { short, LIGHT, dir, make, layout, nameFor, NAME_RE };
