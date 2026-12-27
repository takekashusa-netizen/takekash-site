// KashTown build site: the crew as robots raising two towers at night, in black and gold. Drawn from the live crew list, no images, no AI.
// Left tower = Cloud crew, right tower = Mac crew, ground = Site crew, drones overhead = the Beacon's Seven.
// The blueprint in the middle lights one panel for each job finished in the last 24 hours.
"use strict";
window.KashBuild = (() => {
  const W = 1200, H = 760, GROUND = 690, STILL = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const GOLD = "#f5a623", PALE = "#ffd98a", COL = { working: GOLD, idle: "#ffffff", blocked: "#ff4d4d", done: "#00ff88", offline: "#8a8178", none: "#8a8178" };
  const FLOORS = [280, 416, 552, GROUND], TOWER = [30, 830], TW = 340;
  let host, cv, g, back, scale = 1, crew = [], spots = new Map(), jobs = 0, onPick = () => {}, picked = null, raf = 0, last = 0;

  // ---- where everyone stands
  function place(list) {
    const m = new Map(), lane = (k) => list.filter((b) => b.lane === k);
    const tower = (bots, x0, flip) => bots.forEach((b, i) => { const row = Math.floor(i / 2), left = i % 2 === 0; m.set(b.id, { x: x0 + (left ? 85 : 255), y: FLOORS[row % 4] - 14, dir: (left ? 1 : -1) * (flip ? -1 : 1), kind: "bot", tool: i % 3 }); });
    tower(lane("cloud"), TOWER[0], false); tower(lane("mac"), TOWER[1], true);
    const s = lane("site"); s.forEach((b, i) => m.set(b.id, { x: 398 + i * (330 / Math.max(1, s.length - 1)), y: GROUND + 14, dir: i < s.length / 2 ? 1 : -1, kind: "bot", tool: i % 3, big: 1 }));
    const d = lane("beacon"); d.forEach((b, i) => m.set(b.id, { x: 90 + i * (1020 / Math.max(1, d.length - 1)), y: 48 + (i % 2) * 40, kind: "drone" }));
    return m;
  }
  // ---- still layers, drawn once per size
  const rnd = (n) => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
  function scenery(c) {
    let q = c.createLinearGradient(0, 0, 0, GROUND); q.addColorStop(0, "#040302"); q.addColorStop(.55, "#120c05"); q.addColorStop(.86, "#3d260b"); q.addColorStop(1, "#7a4b12"); c.fillStyle = q; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,236,200,${.15 + rnd(i) * .5})`; const s = rnd(i + 9) < .12 ? 2 : 1.1; c.fillRect(rnd(i + 200) * W, rnd(i + 400) * 330, s, s); }
    q = c.createRadialGradient(600, GROUND - 40, 20, 600, GROUND - 40, 430); q.addColorStop(0, "rgba(255,190,90,.55)"); q.addColorStop(1, "rgba(255,170,60,0)"); c.fillStyle = q; c.fillRect(0, 200, W, GROUND - 200);
    // mountains behind the city
    c.fillStyle = "#2a1a09"; c.beginPath(); c.moveTo(0, 520); [[90, 470], [190, 500], [330, 425], [430, 470], [560, 400], [650, 446], [780, 392], [900, 462], [1010, 430], [1120, 486], [1200, 455]].forEach(([x, y], i, a) => { const p = i ? a[i - 1] : [0, 520]; c.quadraticCurveTo((p[0] + x) / 2 + 8, Math.min(p[1], y) - 4, x, y); }); c.lineTo(W, GROUND); c.lineTo(0, GROUND); c.fill();
    c.fillStyle = "rgba(255,190,100,.10)"; c.beginPath(); c.moveTo(560, 400); c.lineTo(610, 470); c.lineTo(578, 520); c.lineTo(530, 455); c.fill(); c.beginPath(); c.moveTo(780, 392); c.lineTo(838, 470); c.lineTo(790, 512); c.lineTo(748, 440); c.fill();
    // skyline, two depths
    [["#1b1107", 34, 150, 60], ["#0f0a05", 46, 110, 40]].forEach(([col, w, max, min], d) => { for (let x = -10, i = 0; x < W; i++) { const bw = w * (.7 + rnd(i + d * 77) * .8), h = min + rnd(i * 3 + d * 31) * max; c.fillStyle = col; c.fillRect(x, GROUND - h, bw + 1, h); if (rnd(i + 5 + d) > .7) c.fillRect(x + bw / 2 - 1, GROUND - h - 22, 2, 22); c.fillStyle = "rgba(255,200,110,.5)"; for (let wy = GROUND - h + 10; wy < GROUND - 14; wy += 13) for (let wx = x + 6; wx < x + bw - 6; wx += 10) if (rnd(wx * 3 + wy) > .82) c.fillRect(wx, wy, 3, 4); x += bw + 3; } });
    [[392, 118], [812, 132], [446, 84], [764, 76]].forEach(([x, h]) => palm(c, x, GROUND, h));
    // ground
    c.fillStyle = "#0b0805"; c.fillRect(0, GROUND, W, H - GROUND); c.fillStyle = "#2c1d0b"; c.fillRect(0, GROUND, W, 3);
    c.strokeStyle = "rgba(245,166,35,.35)"; c.lineWidth = 1.5; for (let i = -7; i <= 7; i++) { c.beginPath(); c.moveTo(600 + i * 60, GROUND + 3); c.lineTo(600 + i * 170, H); c.stroke(); }
    c.strokeStyle = "rgba(245,166,35,.8)"; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 744); c.lineTo(W, 744); c.stroke();
    TOWER.forEach((x, i) => tower(c, x, i)); crates(c);
  }
  function palm(c, x, y, h) { c.strokeStyle = "#080502"; c.lineWidth = 5; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 7, y - h / 2, x + 3, y - h); c.stroke(); c.lineWidth = 3.4; for (let i = 0; i < 8; i++) { const a = -Math.PI + i * Math.PI / 7, r = 30; c.beginPath(); c.moveTo(x + 3, y - h); c.quadraticCurveTo(x + 3 + Math.cos(a) * r * .7, y - h + Math.sin(a) * r * .8 - 6, x + 3 + Math.cos(a) * r, y - h + Math.sin(a) * r * .45 + 13); c.stroke(); } }
  function tower(c, x, side) {
    const w = TW, top = FLOORS[0];
    for (let f = 0; f < 3; f++) {                                       // rooms
      const y0 = FLOORS[f], y1 = FLOORS[f + 1], q = c.createLinearGradient(x, y0, x, y1); q.addColorStop(0, "#1a1209"); q.addColorStop(1, "#33210d"); c.fillStyle = q; c.fillRect(x + 6, y0, w - 12, y1 - y0);
      for (let k = 0; k < 4; k++) { const px = x + 16 + k * (w - 32) / 4, done = rnd(k + f * 7 + side * 40) > .4; c.fillStyle = done ? "#241810" : "#0d0906"; c.fillRect(px, y0 + 16, (w - 32) / 4 - 6, y1 - y0 - 42); if (done) { c.fillStyle = "rgba(255,214,140,.10)"; c.fillRect(px, y0 + 16, 3, y1 - y0 - 42); } else { c.strokeStyle = "#4a3316"; c.lineWidth = 2; c.beginPath(); c.moveTo(px, y0 + 16); c.lineTo(px + (w - 32) / 4 - 6, y1 - 26); c.moveTo(px + (w - 32) / 4 - 6, y0 + 16); c.lineTo(px, y1 - 26); c.stroke(); } }
      const lx = x + w / 2; c.fillStyle = "#ffe2a6"; c.fillRect(lx - 16, y0 + 13, 32, 4); const lg = c.createLinearGradient(0, y0 + 16, 0, y1); lg.addColorStop(0, "rgba(255,205,120,.30)"); lg.addColorStop(1, "rgba(255,190,90,0)"); c.fillStyle = lg; c.beginPath(); c.moveTo(lx - 16, y0 + 17); c.lineTo(lx + 16, y0 + 17); c.lineTo(lx + 130, y1); c.lineTo(lx - 130, y1); c.fill();
    }
    c.strokeStyle = "#6b4a1c"; c.lineWidth = 3; for (let k = 0; k <= 6; k++) { const px = x + 8 + k * (w - 16) / 6; c.beginPath(); c.moveTo(px, top - 6); c.lineTo(px, top - 6 - 14 - rnd(k + side) * 22); c.stroke(); }   // bare rebar on the roof
    [x, x + w / 2 - 6, x + w - 12].forEach((px) => { c.fillStyle = "#150e07"; c.fillRect(px, top, 12, GROUND - top); c.fillStyle = "#8a5d1f"; c.fillRect(px, top, 3, GROUND - top); });
    FLOORS.slice(0, 3).forEach((y) => { c.fillStyle = "#1d1409"; c.fillRect(x - 10, y - 14, w + 20, 34); c.fillStyle = GOLD; c.fillRect(x - 10, y - 14, w + 20, 2.5); c.fillStyle = "#0a0704"; c.fillRect(x - 10, y + 17, w + 20, 3); });
  }
  function crates(c) {
    [[392, 26], [420, 20], [786, 30]].forEach(([x, s]) => { c.fillStyle = "#2b1c0b"; c.fillRect(x, GROUND - s, s, s); c.fillStyle = "#3d2810"; c.fillRect(x, GROUND - s, s, 4); c.strokeStyle = "#0d0804"; c.lineWidth = 2; c.strokeRect(x + 1, GROUND - s + 1, s - 2, s - 2); });
    c.fillStyle = "#1a1209"; c.fillRect(560, GROUND - 20, 80, 20); c.fillStyle = GOLD; c.fillRect(572, GROUND - 23, 56, 3);                       // projector under the blueprint
  }
  // ---- moving parts
  const T = (t) => (STILL ? 0 : t);
  function blueprint(t) {
    const x = 440, y = 214, w = 320, h = 330, on = Math.min(40, jobs), a = .9 + (STILL ? 0 : Math.sin(t / 700) * .06);
    const beam = g.createLinearGradient(0, GROUND - 22, 0, y); beam.addColorStop(0, "rgba(255,196,90,.34)"); beam.addColorStop(1, "rgba(255,196,90,.03)"); g.fillStyle = beam; g.beginPath(); g.moveTo(574, GROUND - 23); g.lineTo(626, GROUND - 23); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
    g.globalAlpha = a; g.fillStyle = "rgba(20,13,5,.72)"; g.fillRect(x, y, w, h); g.strokeStyle = GOLD; g.lineWidth = 2; g.strokeRect(x, y, w, h);
    g.strokeStyle = "rgba(245,166,35,.13)"; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 16; i++) { g.moveTo(x + i * 20, y); g.lineTo(x + i * 20, y + h); g.moveTo(x, y + i * 20.6); g.lineTo(x + w, y + i * 20.6); } g.stroke();
    const bx = x + 74, by = y + 292, cw = 27, ch = 27, dx = 38, dy = 20;   // 5 bays by 8 floors, with a side wall
    for (let r = 0; r < 8; r++) for (let k = 0; k < 5; k++) { const i = r * 5 + k, px = bx + k * cw, py = by - (r + 1) * ch; if (i < on) { g.fillStyle = i === on - 1 && !STILL ? `rgba(255,226,160,${.55 + .4 * Math.sin(t / 240)})` : "rgba(245,166,35,.62)"; g.fillRect(px + 2, py + 2, cw - 4, ch - 4); } }
    g.strokeStyle = PALE; g.lineWidth = 1.3; g.beginPath();
    for (let r = 0; r <= 8; r++) { const py = by - r * ch; g.moveTo(bx, py); g.lineTo(bx + 5 * cw, py); g.lineTo(bx + 5 * cw + dx, py - dy); }
    for (let k = 0; k <= 5; k++) { g.moveTo(bx + k * cw, by); g.lineTo(bx + k * cw, by - 8 * ch); }
    for (const e of [.5, 1]) { g.moveTo(bx + 5 * cw + dx * e, by - dy * e); g.lineTo(bx + 5 * cw + dx * e, by - 8 * ch - dy * e); }
    g.moveTo(bx, by - 8 * ch); g.lineTo(bx + dx, by - 8 * ch - dy); g.lineTo(bx + 5 * cw + dx, by - 8 * ch - dy); g.stroke();
    if (!STILL) { const s = y + (t / 14) % h; g.fillStyle = "rgba(255,226,160,.16)"; g.fillRect(x, s, w, 3); }
    g.globalAlpha = 1;
  }
  function crane(t) {
    const x = 800, top = 176, sw = Math.sin(T(t) / 2600), hook = 640 + sw * 70; g.strokeStyle = "#c98a22"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x - 7, GROUND); g.lineTo(x - 7, top); g.moveTo(x + 7, GROUND); g.lineTo(x + 7, top); g.stroke(); g.lineWidth = 1.6; g.beginPath(); for (let y = GROUND; y > top + 20; y -= 24) { g.moveTo(x - 7, y); g.lineTo(x + 7, y - 24); g.lineTo(x - 7, y - 24); } g.stroke();
    g.lineWidth = 3; g.beginPath(); g.moveTo(480, top); g.lineTo(900, top); g.moveTo(500, top - 12); g.lineTo(x, top - 12); g.stroke(); g.lineWidth = 1.4; g.beginPath(); for (let i = 500; i < x; i += 20) { g.moveTo(i, top); g.lineTo(i + 10, top - 12); g.lineTo(i + 20, top); } g.moveTo(x, top - 34); g.lineTo(520, top - 10); g.moveTo(x, top - 34); g.lineTo(896, top); g.stroke();
    g.fillStyle = "#1d1409"; g.fillRect(874, top, 26, 20); g.fillRect(x - 12, top - 8, 24, 24); g.fillStyle = PALE; g.fillRect(x - 8, top - 3, 9, 9);
    g.strokeStyle = "#8a8178"; g.lineWidth = 1.4; g.beginPath(); g.moveTo(hook, top); g.lineTo(hook, top + 16); g.lineTo(hook - 28, top + 26); g.moveTo(hook, top + 16); g.lineTo(hook + 28, top + 26); g.stroke(); g.fillStyle = "#8a5d1f"; g.fillRect(hook - 36, top + 26, 72, 7); g.fillStyle = GOLD; g.fillRect(hook - 36, top + 26, 72, 2);
  }
  function box(x, y, w, h, r, f) { g.fillStyle = f; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); }
  function limb(pts, w, f) { g.strokeStyle = f; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.lineCap = "butt"; }
  // One robot, feet at (0,0), about 78 tall. Pose and lights come from its real status.
  function robot(s, b, t, n) {
    const st = b.status, down = st === "offline" || st === "none", work = st === "working", c = COL[st] || "#fff", tt = T(t) + n * 900, z = s.big ? 1.12 : 1;
    const bob = down ? 0 : work ? Math.sin(tt / 170) * 1.2 : Math.sin(tt / 900) * 1.1, look = work || down ? 0 : Math.sin(tt / 2100) * 3;
    g.save(); g.translate(s.x, s.y); g.scale(s.dir * z, z);
    g.fillStyle = "rgba(0,0,0,.45)"; g.beginPath(); g.ellipse(0, 0, 22, 4, 0, 0, 7); g.fill();
    if (picked === b.id) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, 28, 7, 0, 0, 7); g.stroke(); }
    const steel = down ? "#3b352e" : "#b9b2a6", dark = down ? "#25211c" : "#6d675d", trim = down ? "#4a3d28" : GOLD, slump = down ? 7 : 0, by = bob + slump;
    limb([[-7, -30 + slump * .6], [-10, -15], [-9, -2]], 6.5, dark); limb([[7, -30 + slump * .6], [work ? 13 : 9, -16], [work ? 14 : 9, -2]], 6.5, steel); box(-16, -5, 13, 5, 2, dark); box(work ? 8 : 4, -5, 13, 5, 2, steel);
    let hx = 0, hy = 0;
    if (work) { const k = Math.sin(tt / 190); hx = 31 + k * 3; hy = -34 + k * 7; limb([[-13, -51 + by], [4, -38], [hx - 9, hy + 3]], 6, dark); }
    else if (st === "done") limb([[-13, -51 + by], [-23, -62], [-19, -76 + bob]], 6, dark);
    else limb([[-13, -51 + by], [-18, -39 + by], [-15, -27 + by]], 6, dark);
    box(-14, -58 + by, 28, 31, 6, dark); box(-14, -58 + by, 23, 31, 6, steel); box(-9, -52 + by, 15, 11, 2, "#17110a"); box(-14, -34 + by, 28, 3.5, 1, trim);
    g.fillStyle = down ? "#4d463d" : c; g.beginPath(); g.arc(-1.5, -46.5 + by, 3.2, 0, 7); g.fill();
    if (work) { limb([[12, -51 + by], [22, -42], [hx, hy]], 6.5, steel); tool(s.tool, hx, hy, tt); }
    else if (st === "done") limb([[12, -51 + by], [23, -62], [20, -77 + bob]], 6.5, steel);
    else if (st === "blocked") { const w = Math.sin(tt / 260) * 5; limb([[12, -51 + by], [24, -58], [22 + w, -76]], 6.5, steel); }
    else { limb([[12, -51 + by], [17, -39 + by], [14, -27 + by]], 6.5, steel); }
    g.save(); g.translate(look, -58 + by); if (down) g.rotate(.22); box(-3, -5, 6, 7, 1, dark); box(-13, -24, 26, 20, 6, steel); box(-13, -24, 7, 20, 5, dark); box(-6, -19, 21, 9, 4, "#0c0906");
    if (!down) { g.fillStyle = c; const blink = !STILL && Math.floor(tt / 130) % 29 === 0 ? 1 : 4.5; g.fillRect(0, -14.5 - blink / 2, 4.5, blink); g.fillRect(8, -14.5 - blink / 2, 4.5, blink); }
    g.fillStyle = trim; g.beginPath(); g.arc(1, -23, 13.5, Math.PI, 0); g.fill(); g.fillRect(-13, -24.5, 32, 3.5); g.restore();                       // hard hat
    g.restore();
    if (st === "blocked") { const p = STILL ? 1 : .5 + .5 * Math.sin(tt / 200), q = g.createRadialGradient(s.x, s.y - 98 * z, 1, s.x, s.y - 98 * z, 34); q.addColorStop(0, `rgba(255,70,60,${.75 * p + .1})`); q.addColorStop(1, "rgba(255,70,60,0)"); g.fillStyle = q; g.fillRect(s.x - 36, s.y - 98 * z - 36, 72, 72); g.fillStyle = "#ff4d4d"; g.beginPath(); g.moveTo(s.x, s.y - 107 * z); g.lineTo(s.x + 10, s.y - 90 * z); g.lineTo(s.x - 10, s.y - 90 * z); g.fill(); g.fillStyle = "#1a0403"; g.fillRect(s.x - 1.3, s.y - 101 * z, 2.6, 6); g.fillRect(s.x - 1.3, s.y - 93.5 * z, 2.6, 2.4); }
    if (st === "done") { g.strokeStyle = "#00ff88"; g.lineWidth = 3.5; g.beginPath(); g.moveTo(s.x - 8, s.y - 99 * z); g.lineTo(s.x - 2, s.y - 93 * z); g.lineTo(s.x + 9, s.y - 106 * z); g.stroke(); }
  }
  function tool(k, x, y, t) {
    if (k === 1) { g.save(); g.translate(x, y); g.rotate(-.5 + Math.sin(t / 190) * .5); box(-2, -20, 4, 24, 1, "#7a5320"); box(-9, -27, 18, 9, 2, "#cfc8bb"); g.restore(); return; }
    box(x - 2, y - 3, 14, 6, 2, "#7a5320"); const q = g.createRadialGradient(x + 14, y, 1, x + 14, y, 26); q.addColorStop(0, "rgba(255,240,200,.95)"); q.addColorStop(.3, "rgba(255,190,80,.5)"); q.addColorStop(1, "rgba(255,170,60,0)"); g.fillStyle = q; g.fillRect(x - 14, y - 28, 56, 56);
    g.strokeStyle = PALE; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i < 9; i++) { const life = STILL ? .5 : ((t / 420 + rnd(i + k)) % 1), a = -1.7 + rnd(i * 5 + k) * 2.6, r = 6 + life * 30, px = x + 14 + Math.cos(a) * r, py = y + Math.sin(a) * r + life * life * 26; g.moveTo(px, py); g.lineTo(px + Math.cos(a) * 4, py + Math.sin(a) * 4 + 2); } g.stroke();
  }
  function drone(s, b, t, n) {
    const up = !["none", "offline"].includes(b.status), c = COL[b.status] || "#fff", tt = T(t) + n * 700, y = s.y + (up ? Math.sin(tt / 800) * 5 : 0), x = s.x + (up ? Math.sin(tt / 1700) * 7 : 0), m = up ? "#b9b2a6" : "#51493f";
    if (picked === b.id) { g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y, 40, 19, 0, 0, 7); g.stroke(); }
    if (up) { const q = g.createLinearGradient(0, y, 0, y + 90); q.addColorStop(0, "rgba(255,200,100,.32)"); q.addColorStop(1, "rgba(255,200,100,0)"); g.fillStyle = q; g.beginPath(); g.moveTo(x - 7, y + 6); g.lineTo(x + 7, y + 6); g.lineTo(x + 34, y + 90); g.lineTo(x - 34, y + 90); g.fill(); }
    limb([[x - 24, y - 6], [x + 24, y - 6]], 3, m); for (const d of [-24, 24]) { g.fillStyle = m; g.fillRect(x + d - 1.5, y - 12, 3, 7); g.fillStyle = up ? "rgba(255,236,200,.35)" : "#5e554a"; const rw = up && !STILL ? 12 + 4 * Math.sin(tt / 28) : 14; g.beginPath(); g.ellipse(x + d, y - 13, rw, 2.2, 0, 0, 7); g.fill(); }
    box(x - 13, y - 9, 26, 14, 6, m); box(x - 13, y - 9, 26, 4, 2, up ? GOLD : "#4a3d28"); g.fillStyle = up ? c : "#6a6054"; g.beginPath(); g.arc(x, y + 1.5, 3.4, 0, 7); g.fill();
  }
  function foreman(t) {   // the owner, with the plans
    const x = 798, y = 740, b = STILL ? 0 : Math.sin(t / 1100) * .8; g.save(); g.translate(x, y); g.scale(-1.18, 1.18);
    g.fillStyle = "rgba(0,0,0,.5)"; g.beginPath(); g.ellipse(0, 0, 20, 4, 0, 0, 7); g.fill(); limb([[-5, -34], [-7, -4]], 9, "#15100a"); limb([[5, -34], [7, -4]], 9, "#1f170d"); box(-14, -5, 13, 5, 2, "#2f220f"); box(1, -5, 13, 5, 2, "#2f220f");
    box(-13, -66 + b, 26, 35, 7, "#241a0e"); g.fillStyle = GOLD; g.fillRect(-8, -65 + b, 4, 33); g.fillRect(5, -65 + b, 4, 33); g.fillRect(-13, -44 + b, 26, 4); limb([[-10, -60 + b], [-2, -45 + b], [17, -48 + b]], 7, "#1a1209"); limb([[10, -60 + b], [15, -47 + b], [22, -50 + b]], 7, "#2b1f10");
    g.save(); g.translate(26, -56 + b); g.rotate(.16); box(-3, -13, 6, 24, 1, "#0c0906"); g.fillStyle = "rgba(255,206,110,.9)"; g.fillRect(-5, -11, 2.4, 20); g.restore();
    box(-3.5, -72 + b, 7, 8, 2, "#5a3518"); box(-8, -88 + b, 17, 18, 7, "#6d411e"); g.fillStyle = GOLD; g.beginPath(); g.arc(0, -84 + b, 11.5, Math.PI, 0); g.fill(); g.fillRect(-11.5, -85 + b, 28, 3.4); g.restore();
  }
  function frame(t) {
    raf = requestAnimationFrame(frame); if (!g || host.hidden || (t - last < 32 && !frame.force)) return; if (STILL && !frame.force) return; last = t; frame.force = false;
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(back, 0, 0); const d = cv.width / W; g.setTransform(d, 0, 0, d, 0, 0);
    blueprint(t); crane(t); crew.forEach((b, i) => { const s = spots.get(b.id); if (s) (s.kind === "drone" ? drone : robot)(s, b, t, i); }); foreman(t);
  }
  // ---- size, name plates, data
  function fit() {
    const w = host.clientWidth, d = Math.min(2, devicePixelRatio || 1); if (!w) return; scale = Math.max(.82, Math.min(w / W, (innerHeight - 100) / H));
    cv.width = Math.round(W * scale * d); cv.height = Math.round(H * scale * d); const st = host.firstElementChild.style; st.width = W * scale + "px"; st.height = H * scale + "px";
    back = document.createElement("canvas"); back.width = cv.width; back.height = cv.height; const c = back.getContext("2d"); c.scale(cv.width / W, cv.height / H); scenery(c);
    if (W * scale > w + 2 && !fit.done) { host.scrollLeft = (W * scale - w) / 2; fit.done = true; } plates(); frame.force = true;
  }
  function plates() {
    const box = host.querySelector(".plates"), had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.bot : ""; box.textContent = "";
    for (const b of crew) {
      const s = spots.get(b.id); if (!s) continue; const e = document.createElement("button"), dot = document.createElement("i"), n = document.createElement("span"), dr = s.kind === "drone"; e.type = "button"; e.dataset.bot = b.id; e.setAttribute("aria-pressed", String(picked === b.id)); e.setAttribute("aria-label", `${b.title}, ${b.state}`);
      dot.style.background = COL[b.status] || "#fff"; n.textContent = b.title; n.prepend(dot); if (s.big) n.style.padding = "3px 4px"; e.append(n); const w = dr ? 100 : s.big ? 106 : 164, h = dr ? 74 : 124; e.style.cssText = `left:${(s.x - w / 2) * scale}px;top:${(s.y - (dr ? 28 : 96)) * scale}px;width:${w * scale}px;height:${h * scale}px`; e.onclick = () => pick(b.id); box.append(e); if (had === b.id) e.focus({ preventScroll: true });
    }
  }
  function pick(id, quiet) { picked = id; host.querySelectorAll("[data-bot]").forEach((e) => e.setAttribute("aria-pressed", String(e.dataset.bot === id))); frame.force = true; if (!quiet) onPick(id); }
  function update(s) { crew = s.crew || []; jobs = s.jobs24 || 0; spots = place(crew); if (cv && scale) plates(); frame.force = true; }
  function start(el, cb) { host = el; onPick = cb; cv = host.querySelector("canvas"); g = cv.getContext("2d"); new ResizeObserver(fit).observe(host); addEventListener("resize", fit); fit(); raf = requestAnimationFrame(frame); }
  return { start, update, fit, pick };
})();
