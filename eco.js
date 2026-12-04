/* TakeKash engine: one switcher on top, three doors at the bottom of every page.
   Shop (our products) -> Gear (Steals & Deals affiliate picks) -> Watch (the content) -> back to Shop. */
(function () {
  if (window.__tkEco) return; window.__tkEco = 1;
  var P = [
    { k: "shop", href: "/shop", label: "Shop", t: "Shop TakeKash", d: "Clips, overlays, SEO tools, prompt packs and AI agents. Clips from $5 a month." },
    { k: "deals", href: "/deals", label: "Gear deals", t: "Steals & Deals", d: "The headsets, mics, chairs and webcams worth buying, at the best price today." },
    { k: "watch", href: "/watch", label: "Watch", t: "Watch GtaxZombies", d: "Live Warzone, Apex, 2K and MW4, plus the clips that made it to TikTok and YouTube." }
  ];
  var path = location.pathname.replace(/\/+$/, "") || "/";
  var here = path === "/deals" ? "deals" : path === "/watch" ? "watch" : path === "/brands" ? "watch" : "shop";
  var css = ".tkx{font:600 13px/1 Poppins,Inter,system-ui,sans-serif;background:#0E1114;border-bottom:1px solid #2A3137;display:flex;justify-content:center;gap:4px;padding:6px 8px;position:relative;z-index:5;flex-wrap:wrap}" +
    ".tkx a{color:#C9D0D4;text-decoration:none;padding:8px 12px;border-radius:999px}.tkx a:hover{color:#fff;background:#1d2328}.tkx a.on{background:#E8452F;color:#fff}" +
    ".tkd{max-width:1100px;margin:40px auto 0;padding:0 max(5vw,16px) 30px;font-family:Poppins,Inter,system-ui,sans-serif}" +
    ".tkd h4{margin:0 0 12px;font-size:13px;letter-spacing:.16em;color:#9AA3A9;text-transform:uppercase}" +
    ".tkd .g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:12px}" +
    ".tkd a{display:block;text-decoration:none;background:#171C20;border:1px solid #2A3137;border-radius:14px;padding:16px;color:#F4F5F2}" +
    ".tkd a:hover{border-color:#E8452F}.tkd b{font-size:16px}.tkd span{display:block;color:#AEB6BB;font-size:13px;margin-top:6px;line-height:1.45}.tkd i{font-style:normal;color:#E8452F;font-size:13px;font-weight:700;display:block;margin-top:8px}";
  function track(ev) { try { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: ev }), keepalive: true }); } catch (e) {} }
  function go() {
    var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
    var bar = document.createElement("nav"); bar.className = "tkx"; bar.setAttribute("aria-label", "TakeKash");
    bar.innerHTML = '<a href="/">TakeKash</a>' + P.map(function (p) { return '<a href="' + p.href + '"' + (p.k === here ? ' class="on" aria-current="page"' : "") + ">" + p.label + "</a>"; }).join("");
    document.body.insertBefore(bar, document.body.firstChild);
    var doors = P.filter(function (p) { return p.k !== here; });
    var box = document.createElement("section"); box.className = "tkd";
    box.innerHTML = "<h4>Keep going</h4><div class=\"g\">" + doors.map(function (p) { return '<a href="' + p.href + '" data-door="' + p.k + '"><b>' + p.t + "</b><span>" + p.d + "</span><i>Open →</i></a>"; }).join("") + "</div>";
    var foot = document.querySelector("footer"); (foot && foot.parentNode ? foot.parentNode.insertBefore(box, foot) : document.body.appendChild(box));
    document.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("[data-door],.tkx a"); if (a) track("eco_" + here + "_to_" + (a.getAttribute("data-door") || a.textContent.trim().toLowerCase().replace(/\s+/g, "_"))); });
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go) : go();
})();
