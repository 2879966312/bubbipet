/* 咕噜桌宠3D 官网埋点：官网 index.html 末尾加 <script src="/analytics-beacon.js" defer></script>
   隐私口径：不采集 IP/照片/便签内容；referrer 只报域名；sid 本地随机、按日轮换。
   渠道链接示例：/?utm_source=douyin&utm_medium=video&utm_campaign=first_post
                 /?utm_source=xiaohongshu&utm_medium=note&utm_campaign=first_post */
(function () {
  try {
    var qp = new URLSearchParams(location.search);
    var day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    var sid = "";
    try {
      sid = localStorage.getItem("gulu_sid_" + day) || "";
      if (!sid) { sid = Math.random().toString(36).slice(2, 12); localStorage.setItem("gulu_sid_" + day, sid); }
      // 首次触达渠道在本会话内保留：用户逛一圈再下载，仍归因到抖音/小红书
      ["utm_source", "utm_medium", "utm_campaign"].forEach(function (k) {
        if (qp.get(k)) sessionStorage.setItem("gulu_" + k, qp.get(k).slice(0, 64));
      });
    } catch (_) { sid = sid || "anon"; }
    var get = function (k) { try { return qp.get(k) || sessionStorage.getItem("gulu_" + k) || ""; } catch (_) { return qp.get(k) || ""; } };
    var refHost = "";
    try { refHost = document.referrer ? new URL(document.referrer).hostname : ""; } catch (_) {}
    var utm = get("utm_source") || qp.get("from") || refHost || "direct";
    window.guluTrack = function (event, extra) {
      try {
        var payload = JSON.stringify(Object.assign({
          event: event, label: "", path: location.pathname, sid: sid, ref: refHost,
          utm_source: utm, utm_medium: get("utm_medium"), utm_campaign: get("utm_campaign"),
        }, extra || {}));
        if (navigator.sendBeacon) navigator.sendBeacon("/api/track", new Blob([payload], { type: "application/json" }));
        else fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(function () {});
      } catch (_) {}
    };
    window.bubbiTrack = function (event, label) { window.guluTrack(event, { label: String(label || "") }); }; // 兼容旧调用
    window.guluTrack("page_view", { label: location.hash || "/" });

    // 下载按钮建议改走 /api/download?platform=windows&placement=hero（服务端记 download_start）；
    // 未改的直链按钮由下面自动识别记 download_click（含新名 GuluDesk 与 macOS GitHub）。
    document.addEventListener("click", function (e) {
      var tagged = e.target.closest("[data-track-event]");
      if (tagged) {
        window.guluTrack(tagged.getAttribute("data-track-event"), {
          label: tagged.getAttribute("data-track-label") || tagged.textContent.trim().slice(0, 40),
          platform: tagged.getAttribute("data-track-platform") || "",
          placement: tagged.getAttribute("data-track-placement") || "",
          version: tagged.getAttribute("data-track-version") || "",
        });
        return;
      }
      var a = e.target.closest("a[href]");
      if (!a) return;
      var href = a.getAttribute("href") || "";
      var text = a.textContent.trim().slice(0, 40);
      if (/\/api\/download/.test(href)) {
        var u = new URL(href, location.origin);
        if (!u.searchParams.get("sid")) { u.searchParams.set("sid", sid); u.searchParams.set("utm_source", utm); if(get("utm_medium"))u.searchParams.set("utm_medium",get("utm_medium")); if(get("utm_campaign"))u.searchParams.set("utm_campaign",get("utm_campaign")); a.href = u.toString(); }
        window.guluTrack("download_click", { label: text, platform: u.searchParams.get("platform") || "", placement: u.searchParams.get("placement") || "" });
      } else if (/GuluDesk-Windows|BubbiPet-Windows|\.exe(\?|$)|\.zip(\?|$)/i.test(href)) {
        window.guluTrack("download_click", { label: a.getAttribute("download") || text, platform: "windows", placement: a.closest("section")?.id || "" });
      } else if (/github\.com\/2879966312\/guludesk/i.test(href)) {
        var isMac = /mac/i.test(text + href);
        window.guluTrack(isMac ? "download_click" : "github_click", { label: text, platform: isMac ? "mac" : "", placement: a.closest("section")?.id || "" });
      } else if (/^https?:\/\//i.test(href) && new URL(href).host !== location.host) {
        window.guluTrack("outbound_click", { label: new URL(href).hostname });
      }
    }, true);

    // 区块曝光：给区块加 data-track-section="download|pets|features|faq" 即可，每会话每区块记一次
    if ("IntersectionObserver" in window) {
      var seen = {};
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          var name = en.target.getAttribute("data-track-section") || en.target.id || "";
          if (!name || seen[name]) return; seen[name] = 1;
          window.guluTrack(name === "download" ? "download_section_view" : "section_view", { label: "section:" + name, path: location.pathname + "#" + name });
          io.unobserve(en.target);
        });
      }, { threshold: 0.35 });
      document.querySelectorAll("[data-track-section]").forEach(function (el) { io.observe(el); });
    }
  } catch (_) {}
})();
