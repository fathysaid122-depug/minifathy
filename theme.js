/* الشكل: باليتات + لون مخصص + وضع + حجم خط. بيتطبق قبل الرسم، وبيتحفظ محليًا وفي settings.json */
(function (root) {
  "use strict";

  var PAL = {
    clay: {
      name: "كريمي طيني",
      light: { bg: "#f6f1e7", panel: "#fffdf8", panel2: "#efe7d8", line: "#ded3c0", ink: "#1c1a17", dim: "#6b6255", soft: "#423d34", accent: "#a94e28", warn: "#8a5a12", danger: "#a3342c" , ok: "#2f6b32" , info: "#2f6fa8" },
      dark:  { bg: "#17140f", panel: "#1f1b15", panel2: "#14110c", line: "#3a3226", ink: "#f2ece0", dim: "#a89e8c", soft: "#d8cfbe", accent: "#e08a55", warn: "#e0a94a", danger: "#ef7b6b" , ok: "#7fbf6a" , info: "#8ab4e8" }
    },
    slate: {
      name: "أزرق حجري",
      light: { bg: "#eef1f4", panel: "#ffffff", panel2: "#e3e8ee", line: "#cfd7e0", ink: "#161a1f", dim: "#5a636f", soft: "#333b45", accent: "#96562a", warn: "#7d5310", danger: "#a03028" , ok: "#2c6b4f" , info: "#2f6fa8" },
      dark:  { bg: "#10151a", panel: "#161d24", panel2: "#0c1116", line: "#2b3742", ink: "#eef2f6", dim: "#9aa6b3", soft: "#ccd5de", accent: "#d99a63", warn: "#dcaa52", danger: "#f07d6e" , ok: "#6fc79b" , info: "#8ab4e8" }
    },
    charcoal: {
      name: "فحمي",
      light: { bg: "#f4f4f2", panel: "#ffffff", panel2: "#e9e9e6", line: "#d5d5d0", ink: "#14140f", dim: "#5c5c55", soft: "#35352f", accent: "#7d5f27", warn: "#6f4b0c", danger: "#9c2f27" , ok: "#3b6b2b" , info: "#2f6fa8" },
      dark:  { bg: "#0d0d0c", panel: "#161615", panel2: "#0a0a09", line: "#2f2f2b", ink: "#f3f2ec", dim: "#a3a29a", soft: "#d6d5cc", accent: "#c9a95e", warn: "#d3a94f", danger: "#ee7a6a" , ok: "#8fc46a" , info: "#8ab4e8" }
    },
    olive: {
      name: "أخضر زيتي",
      light: { bg: "#f1f3ea", panel: "#fbfdf6", panel2: "#e6ead9", line: "#d2d8c2", ink: "#171a12", dim: "#59614b", soft: "#333a28", accent: "#4f6b31", warn: "#6f5410", danger: "#9c3129" , ok: "#2f7a3a" , info: "#2f6fa8" },
      dark:  { bg: "#12150f", panel: "#191d16", panel2: "#0e110c", line: "#2f3728", ink: "#eef1e6", dim: "#9aa48c", soft: "#cfd6c2", accent: "#a6c470", warn: "#d5ab55", danger: "#ef7d6d" , ok: "#79d18d" , info: "#8ab4e8" }
    }
  };

  var FS = { s: 0.92, m: 1, l: 1.14 };
  var FSNAME = { s: "صغير", m: "عادي", l: "كبير" };
  var MODE = { light: "فاتح", dark: "غامق", auto: "تلقائي" };
  var KEY = "mf.settings";
  var FILE = "settings.json";

  var settings = { palette: "clay", mode: "auto", accent: "", fscale: "m" };

  /* ── ألوان ── */
  function rgb(hex) {
    var h = String(hex || "").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  }
  function hex(c) {
    return "#" + c.map(function (v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length === 1 ? "0" + s : s;
    }).join("");
  }
  function lum(hexv) {
    var c = rgb(hexv).map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    var hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function mix(a, b, t) {
    var x = rgb(a), y = rgb(b);
    return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  // لون التمييز لازم يبان على الخلفية: لو التباين أقل من 4.5 بنقرّبه من الأسود أو الأبيض
  function safeAccent(acc, bg) {
    var c = acc, i = 0;
    var target = lum(bg) > 0.5 ? "#000000" : "#ffffff";
    while (contrast(c, bg) < 4.5 && i < 24) { c = mix(c, target, 0.1); i++; }
    return c;
  }
  function onAccent(acc) {
    return contrast("#ffffff", acc) >= contrast("#111111", acc) ? "#ffffff" : "#111111";
  }

  /* ── تطبيق ── */
  var mq = root.matchMedia ? root.matchMedia("(prefers-color-scheme: dark)") : null;

  function modeNow() {
    if (settings.mode === "auto") return mq && mq.matches ? "dark" : "light";
    return settings.mode;
  }
  function vars() {
    var m = modeNow();
    var p = (PAL[settings.palette] || PAL.clay)[m];
    var accent = settings.accent ? safeAccent(settings.accent, p.bg) : p.accent;
    return {
      mode: m,
      palette: PAL[settings.palette] ? settings.palette : "clay",
      set: {
        "--bg": p.bg, "--panel": p.panel, "--panel2": p.panel2, "--line": p.line,
        "--ink": p.ink, "--dim": p.dim, "--soft": p.soft,
        "--accent": accent, "--on-accent": onAccent(accent),
        "--warn": p.warn, "--danger": p.danger, "--ok": p.ok, "--info": p.info,
        "--bg-live": p.bg,
        "--amber": p.warn, "--red": p.danger, "--ok": p.ok
      }
    };
  }
  function apply() {
    var v = vars();
    var el = document.documentElement;
    Object.keys(v.set).forEach(function (k) { el.style.setProperty(k, v.set[k]); });
    el.style.setProperty("--fscale", String(FS[settings.fscale] || 1));
    el.style.colorScheme = v.mode;
    el.setAttribute("data-mode", v.mode);
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute("content", v.set["--bg"]);
    el.setAttribute("data-palette", v.palette);
    paintUI();
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
    syncSoon();
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === "object") {
          if (PAL[o.palette]) settings.palette = o.palette;
          if (MODE[o.mode]) settings.mode = o.mode;
          if (typeof o.accent === "string" && /^#[0-9a-f]{6}$/i.test(o.accent)) settings.accent = o.accent;
          if (FS[o.fscale]) settings.fscale = o.fscale;
        }
      }
    } catch (e) {}
  }

  /* ── المزامنة مع الريبو ── */
  var syncTimer = null, sha = null;
  function cloudReady() {
    try { return !!(root.MFCloud && root.MFCloud.ready()); } catch (e) { return false; }
  }
  function api(file) {
    var c = root.MFCloud.cfg();
    return "https://api.github.com/repos/" + c.repo + "/contents/" + file;
  }
  function hdrs() {
    var c = root.MFCloud.cfg();
    return { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + c.token };
  }
  function pull() {
    if (!cloudReady()) return Promise.resolve(false);
    var c = root.MFCloud.cfg();
    return fetch(api(FILE) + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now(), { headers: hdrs(), cache: "no-store" })
      .then(function (r) { return r.status === 200 ? r.json() : null; })
      .then(function (j) {
        if (!j) return false;
        sha = j.sha;
        var doc = {};
        try { doc = JSON.parse(root.MFCloud.b64dec(j.content)); } catch (e) { return false; }
        var s = doc.settings || doc;
        if (!s || typeof s !== "object") return false;
        if (PAL[s.palette]) settings.palette = s.palette;
        if (MODE[s.mode]) settings.mode = s.mode;
        if (typeof s.accent === "string" && /^#[0-9a-f]{6}$/i.test(s.accent)) settings.accent = s.accent;
        if (FS[s.fscale]) settings.fscale = s.fscale;
        try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
        apply();
        return true;
      }).catch(function () { return false; });
  }
  function push() {
    if (!cloudReady()) return;
    var c = root.MFCloud.cfg();
    var body = {
      message: "settings: " + settings.palette + " · " + settings.mode + (settings.accent ? " · " + settings.accent : ""),
      content: root.MFCloud.b64enc(JSON.stringify({ settings: settings, updated_at: new Date().toISOString() })),
      branch: c.branch
    };
    if (sha) body.sha = sha;
    fetch(api(FILE), { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdrs()), body: JSON.stringify(body) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.content) sha = j.content.sha; })
      .catch(function () {});
  }
  function syncSoon() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(push, 900);
  }

  /* ── الواجهة ── */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function buildUI() {
    var host = $("palList");
    if (!host) return;
    host.innerHTML = Object.keys(PAL).map(function (k) {
      var p = PAL[k][modeNow()];
      return '<button class="pal" type="button" data-p="' + k + '">' +
        '<span class="sw"><i style="background:' + p.bg + '"></i><i style="background:' + p.panel + '"></i><i style="background:' + p.ink + '"></i><i style="background:' + p.accent + '"></i></span>' +
        '<span class="pn">' + esc(PAL[k].name) + "</span>" +
        '<span class="pk">✓</span></button>';
    }).join("");
    var ms = $("modeSeg");
    if (ms) ms.innerHTML = Object.keys(MODE).map(function (k) {
      return '<button class="segbtn" type="button" data-m="' + k + '">' + MODE[k] + "</button>";
    }).join("");
    var fs = $("fsSeg");
    if (fs) fs.innerHTML = Object.keys(FS).map(function (k) {
      return '<button class="segbtn" type="button" data-f="' + k + '">' + FSNAME[k] + "</button>";
    }).join("");
  }

  function paintUI() {
    var m = modeNow();
    var list = $("palList");
    if (list) {
      [].slice.call(list.children).forEach(function (b) {
        var k = b.getAttribute("data-p");
        var on = k === settings.palette;
        b.setAttribute("aria-pressed", on ? "true" : "false");
        var p = PAL[k][m];
        var sw = b.querySelectorAll(".sw i");
        if (sw.length === 4) {
          sw[0].style.background = p.bg; sw[1].style.background = p.panel;
          sw[2].style.background = p.ink; sw[3].style.background = settings.accent || p.accent;
        }
      });
    }
    var ms = $("modeSeg");
    if (ms) [].slice.call(ms.children).forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-m") === settings.mode ? "true" : "false");
    });
    var fs = $("fsSeg");
    if (fs) [].slice.call(fs.children).forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-f") === settings.fscale ? "true" : "false");
    });
    var pick = $("accentPick");
    if (pick) {
      var p2 = PAL[settings.palette][m];
      pick.value = settings.accent || p2.accent;
    }
    var note = $("contrastNote");
    if (note) {
      var p3 = PAL[settings.palette][m];
      var acc = settings.accent ? safeAccent(settings.accent, p3.bg) : p3.accent;
      var cInk = contrast(p3.ink, p3.bg).toFixed(1);
      var cDim = contrast(p3.dim, p3.bg).toFixed(1);
      var cAcc = contrast(acc, p3.bg).toFixed(1);
      var cBtn = contrast(onAccent(acc), acc).toFixed(1);
      if (note) { note.textContent = ""; note.className = "note"; }
    }
  }

  function bind() {
    buildUI();
    var list = $("palList");
    if (list) list.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".pal") : null;
      if (!b) return;
      settings.palette = b.getAttribute("data-p");
      settings.accent = "";
      apply(); save();
    });
    var ms = $("modeSeg");
    if (ms) ms.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".segbtn") : null;
      if (!b) return;
      settings.mode = b.getAttribute("data-m");
      apply(); save();
    });
    var fs = $("fsSeg");
    if (fs) fs.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".segbtn") : null;
      if (!b) return;
      settings.fscale = b.getAttribute("data-f");
      apply(); save();
    });
    var pick = $("accentPick");
    if (pick) pick.addEventListener("input", function (e) {
      settings.accent = e.target.value;
      apply();
    });
    if (pick) pick.addEventListener("change", function () { save(); });
    var reset = $("accentReset");
    if (reset) reset.addEventListener("click", function () {
      settings.accent = "";
      apply(); save();
    });
    var btn = $("setBtn");
    if (btn) btn.addEventListener("click", function () { openSheet("setSheet"); });
    var close = $("setClose");
    if (close) close.addEventListener("click", function () { closeSheet("setSheet"); });
    var sheet = $("setSheet");
    if (sheet) sheet.addEventListener("click", function (e) { if (e.target === sheet) closeSheet("setSheet"); });
    if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (settings.mode === "auto") apply(); });
    paintUI();
  }

  function openSheet(id) {
    var s = $(id);
    if (s) s.setAttribute("aria-hidden", "false");
  }
  function closeSheet(id) {
    var s = $(id);
    if (s) s.setAttribute("aria-hidden", "true");
  }

  load();
  apply();

  root.MFTheme = {
    settings: function () { return settings; },
    apply: apply,
    pull: pull,
    push: push,
    set: function (o) {
      if (o && PAL[o.palette]) settings.palette = o.palette;
      if (o && MODE[o.mode]) settings.mode = o.mode;
      if (o && typeof o.accent === "string") settings.accent = o.accent;
      if (o && FS[o.fscale]) settings.fscale = o.fscale;
      apply(); save();
    },
    contrast: contrast
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof window !== "undefined" ? window : globalThis);
