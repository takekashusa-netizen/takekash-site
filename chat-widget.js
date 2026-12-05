/* TakeKash chat widget — add <script src="/chat-widget.js" defer></script> to any page. No outside vendor. */
(() => {
  if (window.__tkChat) return; window.__tkChat = 1;
  const S = "tk_chat", P = new URLSearchParams(location.search);
  let conv = null; try { conv = JSON.parse(localStorage.getItem(S) || "null"); } catch {}
  if (P.get("c") && P.get("k")) { conv = { id: P.get("c"), key: P.get("k") }; try { localStorage.setItem(S, JSON.stringify(conv)); } catch {} }
  const css = `#tkc-b{position:fixed;right:16px;bottom:16px;z-index:2147483000;background:#2fe07c;color:#04210f;border:0;border-radius:99px;padding:12px 18px;font:700 15px 'Space Grotesk',Inter,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);cursor:pointer}
#tkc-p{position:fixed;right:16px;bottom:76px;z-index:2147483000;width:min(360px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 100px));display:flex;flex-direction:column;background:#131715;color:#eef3ef;border:1px solid #26302b;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.5);font:14px/1.45 Inter,system-ui,sans-serif;overflow:hidden}
#tkc-p[hidden]{display:none}#tkc-p header{padding:12px 14px;border-bottom:1px solid #26302b;display:flex;justify-content:space-between;align-items:center}#tkc-p header b{font-family:'Space Grotesk',sans-serif}
#tkc-p .m{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}#tkc-p .q{max-width:85%;padding:8px 11px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word}
#tkc-p .q.v{align-self:flex-end;background:#2fe07c;color:#04210f}#tkc-p .q.o{align-self:flex-start;background:#1a1f1c;border:1px solid #26302b}
#tkc-p form{padding:10px;border-top:1px solid #26302b;display:grid;gap:7px}#tkc-p input,#tkc-p textarea{width:100%;box-sizing:border-box;background:#1a1f1c;color:#eef3ef;border:1px solid #26302b;border-radius:10px;padding:9px;font:inherit;font-size:16px}
#tkc-p textarea{min-height:64px;resize:vertical}#tkc-p button.s{background:#2fe07c;color:#04210f;border:0;border-radius:10px;padding:10px;font:700 14px 'Space Grotesk',sans-serif;cursor:pointer}
#tkc-p .h{background:none;border:1px solid #26302b;color:#cfe;border-radius:10px;padding:8px;font:600 13px Inter,sans-serif;cursor:pointer}#tkc-p .q a{color:#2fe07c}#tkc-p form[hidden]{display:none}#tkc-p .x{background:none;border:0;color:#93a39a;font-size:20px;cursor:pointer}#tkc-p .n{color:#93a39a;font-size:12px}#tkc-p .hp{position:absolute;left:-9999px}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const b = document.createElement("button"); b.id = "tkc-b"; b.type = "button"; b.textContent = "💬 Ask TakeKash"; b.setAttribute("aria-label", "Open chat");
  const p = document.createElement("div"); p.id = "tkc-p"; p.hidden = true; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "TakeKash chat");
  p.innerHTML = `<header><b>TakeKash</b><button class="x" type="button" aria-label="Close">×</button></header><div class="m"><div class="q o">Hey 👋 I'm the TakeKash assistant. Ask me about clips, Clip Club, custom builds or streaming gear.</div></div>
  <form class="ai"><textarea name="q" placeholder="Ask a question" required></textarea><button class="s">Ask</button><button type="button" class="h">Talk to a person instead</button></form>
  <form class="hu" hidden><input class="hp" name="website" tabindex="-1" autocomplete="off"><input name="name" placeholder="Your name" autocomplete="name"><input name="email" type="email" placeholder="Your email" autocomplete="email" required><textarea name="message" placeholder="Your message" required></textarea><button class="s">Send</button><div class="n"></div></form>`;
  document.body.append(b, p);
  const $m = p.querySelector(".m"), f = p.querySelector("form.hu"), fa = p.querySelector("form.ai"), note = p.querySelector(".n");
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  let timer = null, seen = 0;
  const draw = (c) => {
    if (!c || !c.messages) return; seen = c.messages.length;
    $m.innerHTML = c.messages.map((x) => `<div class="q ${x.from === "visitor" ? "v" : "o"}">${esc(x.text)}</div>`).join("");
    $m.scrollTop = $m.scrollHeight;
    f.name.hidden = f.email.hidden = true; f.email.required = false; fa.hidden = true; f.hidden = false;
  };
  // AI mode: answers from the site; "Talk to a person" switches to the human inbox below.
  const hist = [];
  const linkify = (t) => esc(t).replace(/(^|[\s(])(\/[a-z0-9\-\/#?=&]*)/gi, (m, a, u) => `${a}<a href="${u}">${u}</a>`);
  const say = (cls, html) => { const d = document.createElement("div"); d.className = "q " + cls; d.innerHTML = html; $m.appendChild(d); $m.scrollTop = $m.scrollHeight; return d; };
  const human = () => { fa.hidden = true; f.hidden = false; say("o", "Leave your email and message and GtaxZombies will reply here and by email."); f.message.focus(); };
  fa.querySelector(".h").onclick = human;
  fa.q.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); fa.requestSubmit ? fa.requestSubmit() : fa.querySelector(".s").click(); } });
  fa.onsubmit = async (e) => {
    e.preventDefault(); const q = fa.q.value.trim(); if (!q) return; fa.q.value = "";
    say("v", esc(q)); const w = say("o", "…");
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
      const r = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: q, history: hist.slice(-6) }), signal: ctl.signal });
      clearTimeout(tm);
      const d = await r.json().catch(() => ({}));
      const reply = r.ok ? d.reply : (d.error || "Something went wrong. Try again.");
      w.innerHTML = linkify(reply) + (d.human ? `<br><br><button type="button" class="h">Talk to a person</button>` : "");
      const hb = w.querySelector(".h"); if (hb) hb.onclick = human;
      hist.push({ role: "user", content: q }, { role: "assistant", content: reply });
      if (window.gtag) gtag("event", "assistant_question");
    } catch { w.textContent = "That took too long. Try again, or tap \"Talk to a person\"."; }
    $m.scrollTop = $m.scrollHeight;
  };
  const poll = async () => {
    if (!conv) return;
    const r = await fetch(`/api/chat?id=${encodeURIComponent(conv.id)}&key=${encodeURIComponent(conv.key)}`);
    if (r.status === 404) { conv = null; try { localStorage.removeItem(S); } catch {} f.name.hidden = f.email.hidden = false; f.email.required = true; return; }
    const c = await r.json(); if (c.messages && c.messages.length !== seen) draw(c);
  };
  const open = (on) => { p.hidden = !on; if (on) { if (conv) poll(); else fa.q.focus(); timer = setInterval(() => !document.hidden && poll(), 8000); } else clearInterval(timer); };
  b.onclick = () => open(p.hidden); p.querySelector(".x").onclick = () => open(false);
  f.onsubmit = async (e) => {
    e.preventDefault(); note.textContent = "Sending…";
    const body = conv ? { id: conv.id, key: conv.key, message: f.message.value } : { name: f.name.value, email: f.email.value, message: f.message.value, website: f.website.value };
    const r = await fetch(conv ? "/api/chat/send" : "/api/chat/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const c = await r.json().catch(() => ({}));
    if (!r.ok) { note.textContent = c.error || "Couldn't send. Try again."; return; }
    if (c.key) { conv = { id: c.id, key: c.key }; try { localStorage.setItem(S, JSON.stringify(conv)); } catch {} }
    f.message.value = ""; note.textContent = "Sent. We reply here and by email."; draw(c);
  };
  if (P.get("c") || location.hash === "#chat") open(true);
})();
