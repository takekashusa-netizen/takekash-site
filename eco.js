/* TakeKash engine: one section bar on top and section doors at the bottom of every page.
   Sections: Creators, Business, Shop, Gear deals, Watch, Learn. Each section has a hub page that lists everything in it. */
(function () {
  if (window.__tkEco) return; window.__tkEco = 1;
  /* The site's sections. Every page belongs to one; the bar on top and the doors at the bottom come from this list.
     Keep in sync with tests/sections.test.mjs (it fails if a page in the sitemap isn't reachable from a section). */
  var P = [
    { k: "creators", href: "/creators", label: "Creators", t: "For creators & streamers", d: "Clip Club from $5 a month, free stream clips, SEO Studio, the Upload Kit and free tools.",
      m: /^\/(creators|clip-studio|stream-clips|your-voice|tools|seo|kit|growth-kit|post|partners|editflow-app|membership|services)(\/|$)/ },
    { k: "business", href: "/business", label: "Business", t: "For businesses & professionals", d: "Clips for professionals, churches, public meetings, webinars and events, plus AI agents from $100 a month.",
      m: /^\/(business|pros|agents|kashtown|town|talk|keynote-clips|webinar-clips|podcast-clips|conference-clips|course-clips|meeting-clips|sermon-clips|events|build|brands|press|contact)(\/|$)/ },
    { k: "shop", href: "/shop", label: "Shop", t: "Shop TakeKash", d: "Clips, overlays, SEO tools, prompt packs and AI agents, all in one place.", m: /^\/(shop|store|ebooks|deals|plans)(\/|$)/ },
    { k: "watch", href: "/watch", label: "Watch", t: "Watch TakeKash Gaming", d: "Live Warzone, Apex, 2K and MW4, plus the clips that made it to TikTok and YouTube.", m: /^\/watch(\/|$)/ },
    { k: "guides", href: "/guides", label: "Learn", t: "Guides & blog", d: "Gear guides, growth playbooks and title ideas to grow your stream from zero.", m: /^\/(guides|blog)(\/|$)/ }
  ];
  var path = location.pathname.replace(/\/+$/, "") || "/";
  var here = (P.filter(function (p) { return p.m.test(path); })[0] || {}).k || "";
  var pill = here;
  var css = ".tkx{font:600 13px/1 Poppins,Inter,system-ui,sans-serif;background:#0E1114;border-bottom:1px solid #2A3137;display:flex;justify-content:center;gap:4px;padding:6px 8px;position:relative;z-index:5;flex-wrap:wrap}" +
    ".tkx a{color:#C9D0D4;text-decoration:none;padding:8px 12px;border-radius:999px}.tkx a:hover{color:#fff;background:#1d2328}.tkx a.on{background:#E8452F;color:#fff}" +
    ".tkd{max-width:1100px;margin:40px auto 0;padding:0 max(5vw,16px) 30px;font-family:Poppins,Inter,system-ui,sans-serif}" +
    ".tkd h4{margin:0 0 12px;font-size:13px;letter-spacing:.16em;color:#9AA3A9;text-transform:uppercase}" +
    ".tkd .g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:12px}" +
    ".tkd a{display:block;text-decoration:none;background:#171C20;border:1px solid #2A3137;border-radius:14px;padding:16px;color:#F4F5F2}" +
    ".tkd a:hover{border-color:#E8452F}.tkd b{font-size:16px}.tkd span{display:block;color:#AEB6BB;font-size:13px;margin-top:6px;line-height:1.45}.tkd i{font-style:normal;color:#E8452F;font-size:13px;font-weight:700;display:block;margin-top:8px}";
  function track(ev) { try { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: ev }), keepalive: true }); } catch (e) {} }

  /* ---- Website ad slots: direct sponsor > AdSense (content pages only) > house ad ---- */
  var CFG = window.TK_CONFIG || {};
  var today = new Date().toISOString().slice(0, 10);
  var seen = {};
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (e) { return null; } }
  var adCss = ".tka{display:block;text-decoration:none;border:1px dashed #3a4249;border-radius:14px;padding:14px 16px;margin:18px 0;background:#12161a;color:#F4F5F2;font-family:Poppins,Inter,system-ui,sans-serif;position:relative}" +
    ".tka small{position:absolute;top:8px;right:12px;font-size:10px;letter-spacing:.14em;color:#7d868c}.tka b{font-size:16px;display:block;margin-right:70px}.tka span{display:block;color:#AEB6BB;font-size:13px;margin-top:4px}" +
    ".tka img{max-width:100%;border-radius:10px;margin-top:8px;display:block}.tka.house{border-color:#2A3137}.tka.house b{color:#E8452F}";
  function adsenseOk() { return CFG.adsenseClient && CFG.adsenseSlot && (CFG.adsensePages || []).some(function (p) { return path.indexOf(p) === 0; }); }
  function renderSlot(el, slot, sponsor) {
    if (sponsor) {
      var url = safeUrl(sponsor.url); if (!url) return renderSlot(el, slot, null);
      var img = safeUrl(sponsor.image || "");
      el.innerHTML = '<a class="tka" href="' + esc(url) + '" rel="sponsored noopener" target="_blank" data-ad="' + slot + '"' + (sponsor.id ? ' data-ad-id="' + esc(sponsor.id) + '"' : "") + '><small>SPONSORED</small><b>' + esc(sponsor.title) + "</b><span>" + esc(sponsor.text) + "</span>" + (img ? '<img alt="" loading="lazy" src="' + esc(img) + '">' : "") + "</a>";
      view("ad_view_" + slot); if (sponsor.id) adEvent(sponsor.id, "view"); return;
    }
    if (adsenseOk()) {
      el.innerHTML = '<ins class="adsbygoogle" style="display:block;margin:18px 0" data-ad-client="' + esc(CFG.adsenseClient) + '" data-ad-slot="' + esc(CFG.adsenseSlot) + '" data-ad-format="auto" data-full-width-responsive="true"></ins>';
      if (!window.__tkAds) { window.__tkAds = 1; var s = document.createElement("script"); s.async = true; s.crossOrigin = "anonymous"; s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(CFG.adsenseClient); document.head.appendChild(s); }
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
      // No Google ad after 6s (site still in review, or nothing to fill): show our own ad instead of an empty gap.
      setTimeout(function () { var i = el.querySelector("ins.adsbygoogle"); if (i && i.getAttribute("data-ad-status") !== "filled") house(el, slot); }, 6000);
      view("adsense_view_" + slot); return;
    }
    house(el, slot);
  }
  function house(el, slot) {
    el.innerHTML = '<a class="tka house" href="/brands#site-ads" data-ad="' + slot + '"><small>AD SPACE</small><b>Your brand here</b><span>Put your product in front of gamers and streamers on this page. $10 per 1,000 views.</span></a>';
  }
  function adEvent(id, type) { try { fetch("/api/site-ads/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id, type: type }), keepalive: true }); } catch (e) {} }
  function view(ev) { if (seen[ev]) return; seen[ev] = 1; track(ev); }
  function slots(boxSlot) {
    var els = [].slice.call(document.querySelectorAll("[data-ad-slot]"));
    if (!els.length) return;
    function get(u) { return fetch(u, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : { active: [] }; }).catch(function () { return { active: [] }; }); }
    Promise.all([get("/api/site-ads/active"), get("/sponsors.json")]).then(function (res) {
      var paid = (res[0].active || []).filter(function (a) { return a && a.slot && a.id; });
      var manual = (res[1].active || []).filter(function (a) { return a && a.slot && a.start <= today && today <= a.end; });
      var live = paid.concat(manual);
      els.forEach(function (el) { var s = el.getAttribute("data-ad-slot"); var m = live.filter(function (a) { return a.slot === s; }); renderSlot(el, s, m.length ? m[Math.floor(Math.random() * m.length)] : null); });
    });
  }
  /* ---- Where this visitor came from (?utm_source= / ?ref=, or a search engine): first touch kept 30 days, counted once per visit.
     Same keys as the home page, so a visitor is never counted twice. Lets the Admin Hub funnel see blog, watch and guide traffic too. ---- */
  function srcTrack() {
    if (typeof window.TK_SRC !== "undefined") return;   // the home page already did this
    try {
      var q = new URLSearchParams(location.search), r = (q.get("ref") || q.get("utm_source") || "").toLowerCase().slice(0, 40);
      var m = { yt: "youtube", youtube: "youtube", shorts: "youtube", tt: "tiktok", tiktok: "tiktok", ig: "instagram", instagram: "instagram", fb: "facebook", facebook: "facebook", x: "x", twitter: "x", threads: "threads", th: "threads", email: "email", newsletter: "email", twitch: "twitch", li: "linkedin", linkedin: "linkedin", abm: "abm" };
      var ref = ""; try { ref = new URL(document.referrer).hostname; } catch (e) {}
      var s = r ? (m[r] || "other") : (/(^|\.)(google|bing|duckduckgo|yahoo|ecosia)\./.test(ref) ? "search" : null);
      var saved = JSON.parse(localStorage.getItem("tk_src") || "null");
      if (s && !(saved && saved.t > Date.now() - 30 * 864e5)) localStorage.setItem("tk_src", JSON.stringify({ s: s, t: Date.now() }));
      if (s && !sessionStorage.getItem("tk_src_sent")) { sessionStorage.setItem("tk_src_sent", "1"); track("src_" + s); }
    } catch (e) {}
  }
  /* ---- Free Streamer Growth Kit opt-in (tools, guides, blog, deals, watch, clips pages) ---- */
  function kitBox() {
    if (!/^\/(tools|guides|deals|watch|stream-clips|blog)/.test(path) || /growth-kit/.test(path)) return;
    try { if (localStorage.getItem("tk_kit")) return; } catch (e) {}
    var b = document.createElement("div"); b.className = "tkkit";
    b.innerHTML = '<b>Free Streamer Growth Kit</b><span>The hooks, post times and hashtag mix behind clips that get found.</span><form><input type="email" name="email" required placeholder="you@email.com" aria-label="Email"><button>Send it</button></form><small></small>';
    var st = document.createElement("style");
    st.textContent = ".tkkit{max-width:1100px;margin:28px auto;padding:16px 18px;border:1px solid rgba(232,69,47,.5);border-radius:14px;background:#171C20;color:#F4F5F2;font:15px/1.5 Poppins,system-ui,sans-serif;display:grid;gap:6px}.tkkit span{color:#9AA3A9;font-size:14px}.tkkit form{display:flex;gap:8px;flex-wrap:wrap}.tkkit input{flex:1;min-width:200px;padding:10px 12px;border-radius:10px;border:1px solid #2A3137;background:#0E1114;color:#F4F5F2;font:16px Poppins,sans-serif}.tkkit button{background:#E8452F;color:#fff;border:0;border-radius:10px;padding:10px 16px;font:700 15px Poppins,sans-serif;cursor:pointer}.tkkit small{color:#2fe07c}";
    document.head.appendChild(st);
    var host = document.querySelector(".tkd") || document.querySelector("footer") || document.body.lastElementChild;
    host.parentNode.insertBefore(b, host);
    view("kit_box_view");
    b.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault(); var em = b.querySelector("input").value.trim(), msg = b.querySelector("small");
      fetch("/api/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: em, list: "creator-kit", source: "kitbox:" + path.slice(0, 40) }) })
        .then(function (r) { return r.json(); }).then(function (j) { msg.textContent = j.message || "Check your inbox to confirm."; try { localStorage.setItem("tk_kit", "1"); } catch (x) {} track("kit_box_click"); })
        .catch(function () { msg.textContent = "Try again in a minute."; });
    });
  }
  function go() {
    var s = document.createElement("style"); s.textContent = css + adCss; document.head.appendChild(s);
    var bar = document.createElement("nav"); bar.className = "tkx"; bar.setAttribute("aria-label", "TakeKash");
    bar.innerHTML = '<a href="/">TakeKash</a>' + P.map(function (p) { return '<a href="' + p.href + '"' + (p.k === pill ? ' class="on" aria-current="page"' : "") + ">" + p.label + "</a>"; }).join("");
    document.body.insertBefore(bar, document.body.firstChild);
    var doors = P.filter(function (p) { return p.k !== pill; });
    var box = document.createElement("section"); box.className = "tkd";
    box.innerHTML = "<h4>Keep going</h4><div class=\"g\">" + doors.map(function (p) { return '<a href="' + p.href + '" data-door="' + p.k + '"><b>' + p.t + "</b><span>" + p.d + "</span><i>Open →</i></a>"; }).join("") + "</div>" + (["deals", "watch", "guides"].indexOf(here) >= 0 || path === "/brands" ? '<div data-ad-slot="strip"></div>' : "");
    var foot = document.querySelector("footer"); (foot && foot.parentNode ? foot.parentNode.insertBefore(box, foot) : document.body.appendChild(box));
    document.addEventListener("click", function (e) {
      if (!e.target.closest) return;
      var ad = e.target.closest("[data-ad]"); if (ad && ad.getAttribute("data-ad-id")) adEvent(ad.getAttribute("data-ad-id"), "click"); if (ad) { track(ad.classList.contains("house") ? "site_ad_request" : "ad_click_" + ad.getAttribute("data-ad")); return; }
      var aff = e.target.closest('a[rel~="sponsored"]'); if (aff && /amazon\./.test(aff.href)) { track(here === "guides" ? "aff_click_guides" : "aff_click_deals"); return; }
      var a = e.target.closest("[data-door],.tkx a"); if (a && here) track("eco_" + here + "_to_" + (a.getAttribute("data-door") || a.textContent.trim().toLowerCase().replace(/\s+/g, "_")));
    });
    if (["shop", "deals", "watch", "guides"].indexOf(here) >= 0 && (path === "/" + here || here === "guides")) track("page_" + here);
    if (path === "/brands") track("page_brands");
    if (path === "/creators" || path === "/business") track("page_" + path.slice(1));
    srcTrack();
    slots();
    kitBox();
    // the TakeKash assistant on every page that runs the engine
    if (!window.__tkChat && !document.querySelector('script[src="/chat-widget.js"]')) { var cw = document.createElement("script"); cw.src = "/chat-widget.js"; cw.defer = true; document.body.appendChild(cw); }
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go) : go();
})();
