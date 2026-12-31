// designs.js — منطق مشترك لاتجاهات التصميم (v1 · v2 · v3)
// بيقرا نفس ملف الوضعيات ونفس الحالة اللي التطبيق الأصلي بيستخدمها،
// وبيحبّط البيانات في أي عنصر عليه data-bind. كل اتجاه عنده HTML وCSS لوحده.

(function () {
  "use strict";

  var POSES_URL = "../poses/poses.json";
  var FALLBACK = "../poses/fallback.png";
  var KEY = "mf.state.v1";
  var COLORS = { busy: "#34C759", needs_you: "#FF9F0A", done: "#0A84FF", idle: "#8E8E93" };

  var state = { poses: [], current: null };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function bind(name) { return $$('[data-bind="' + name + '"]'); }

  function readState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && typeof d === "object" && !Array.isArray(d) ? d : null;
    } catch (e) {
      return null;
    }
  }

  function saveState(obj) {
    try { localStorage.setItem(KEY, JSON.stringify(obj)); return true; }
    catch (e) { return false; }
  }

  function two(n) { return n < 10 ? "0" + n : String(n); }

  function clock(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    // توقيت القاهرة من tz.js لو متحمّل، وإلا توقيت الجهاز.
    if (window.MF_TZ) return window.MF_TZ.clock(d.getTime());
    return two(d.getHours()) + ":" + two(d.getMinutes());
  }

  function age(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var m = Math.floor((Date.now() - d.getTime()) / 60000);
    if (m < 1) return "دلوقتي";
    if (m < 60) return "من " + m + " دقيقة";
    var h = Math.floor(m / 60);
    if (h < 24) return "من " + h + " ساعة";
    return "من " + Math.floor(h / 24) + " يوم";
  }

  function poseFor(key) {
    if (!key) return { file: FALLBACK, label: "", missing: true };
    for (var i = 0; i < state.poses.length; i++) {
      if (state.poses[i].key === key) return { file: "../poses/" + state.poses[i].file, label: state.poses[i].label, missing: false };
    }
    return { file: FALLBACK, label: key, missing: true };
  }

  function view() {
    var s = readState();
    var v = {
      has: !!(s && s.state),
      label: "مفيش حالة",
      line: "لسه مفيش حالة متكتوبة",
      time: "—",
      status: "idle",
      color: COLORS.idle,
      pose: FALLBACK,
      missing: false,
      stale: false,
    };
    if (!v.has) return v;
    var p = poseFor(s.state);
    v.label = s.label || p.label || s.state;
    v.line = s.line || "مفيش سطر من الوكيل";
    v.status = COLORS[s.status] ? s.status : "busy";
    v.color = COLORS[v.status];
    v.pose = p.file;
    v.missing = p.missing;
    v.time = clock(s.updated_at) + " · " + age(s.updated_at);
    var exp = Number(s.expires_in_minutes) || 60;
    var t = new Date(s.updated_at).getTime();
    v.stale = !isFinite(t) || Date.now() - t > exp * 60000;
    if (v.stale) {
      v.color = COLORS.idle;
      v.label = "قديم · " + v.label;
    }
    return v;
  }

  function render() {
    var v = view();
    state.current = v;
    document.documentElement.style.setProperty("--status", v.color);
    bind("label").forEach(function (el) { el.textContent = v.label; });
    bind("line").forEach(function (el) { el.textContent = v.line; });
    bind("time").forEach(function (el) { el.textContent = v.time; });
    bind("statusWord").forEach(function (el) { el.textContent = { busy: "شغال", needs_you: "محتاجك", done: "خلص", idle: "فاضي" }[v.status]; });
    bind("pose").forEach(function (el) {
      el.src = v.pose;
      el.classList.toggle("is-missing", v.missing);
    });
    bind("note").forEach(function (el) {
      el.textContent = v.missing ? "مفيش صورة للوضعية دي — دي البديلة" : "";
      el.hidden = !v.missing;
    });
  }

  function buildPickers() {
    $$("[data-picker-list]").forEach(function (list) {
      var mode = list.getAttribute("data-mode") || "list";
      var html = "";
      state.poses.forEach(function (p) {
        var img = "../poses/" + p.file;
        if (mode === "tiles") {
          html += '<button class="pick-tile" data-key="' + p.key + '" type="button">' +
            '<span class="pick-tile-img"><img src="' + img + '" alt="" loading="lazy"></span>' +
            '<span class="pick-tile-name">' + p.label + (p.angle ? '<small>' + p.angle + "</small>" : "") + "</span></button>";
        } else {
          html += '<button class="pick-row" data-key="' + p.key + '" type="button">' +
            '<span class="pick-row-img"><img src="' + img + '" alt="" loading="lazy"></span>' +
            '<span class="pick-row-name">' + p.label + (p.angle ? '<small>' + p.angle + "</small>" : "") + "</span>" +
            '<span class="pick-row-check">✓</span></button>';
        }
      });
      list.innerHTML = html || '<p class="pick-empty">مفيش وضعيات</p>';
    });
  }

  function pick(key) {
    var prev = readState() || {};
    var hit = null;
    for (var i = 0; i < state.poses.length; i++) if (state.poses[i].key === key) hit = state.poses[i];
    if (!hit) return;
    var next = {
      state: hit.key,
      label: hit.label,
      status: hit.status,
      line: prev.line || "",
      updated_at: new Date().toISOString(),
      expires_in_minutes: prev.expires_in_minutes || 60,
      priority: 2,
      agent: "فتحي",
      source: "التصميم",
    };
    saveState(next);
    render();
    closeAll();
    toast("بقيت " + hit.label);
  }

  function saveLine(text) {
    var t = String(text || "").trim();
    if (!t) return toast("اكتب حاجة الأول");
    var prev = readState() || {};
    var hit = null;
    for (var i = 0; i < state.poses.length; i++) if (state.poses[i].key === prev.state) hit = state.poses[i];
    var next = {
      state: prev.state || (hit ? hit.key : "ask"),
      label: prev.label || (hit ? hit.label : ""),
      status: prev.status || "busy",
      line: t.slice(0, 60),
      updated_at: new Date().toISOString(),
      expires_in_minutes: 60,
      priority: 2,
      agent: "فتحي",
      source: "التصميم",
    };
    saveState(next);
    render();
    closeAll();
    toast("السطر اتحفظ");
  }

  var toastTimer = null;
  function toast(msg) {
    $$("[data-toast]").forEach(function (el) {
      el.textContent = msg;
      el.classList.add("show");
    });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      $$("[data-toast]").forEach(function (el) { el.classList.remove("show"); });
    }, 2200);
  }

  function openPanel(name) {
    var el = $('[data-panel="' + name + '"]');
    if (el) { el.classList.add("open"); document.body.classList.add("locked"); }
  }
  function closeAll() {
    $$("[data-panel]").forEach(function (el) { el.classList.remove("open"); });
    document.body.classList.remove("locked");
  }

  function wire() {
    document.addEventListener("click", function (e) {
      var t = e.target;
      var opener = t.closest("[data-open]");
      if (opener) { openPanel(opener.getAttribute("data-open")); return; }
      var closer = t.closest("[data-close]");
      if (closer) { closeAll(); return; }
      var row = t.closest("[data-key]");
      if (row) { pick(row.getAttribute("data-key")); return; }
      if (t.closest("[data-save-line]")) {
        var input = $("[data-line-input]");
        saveLine(input ? input.value : "");
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeAll();
    });
  }

  // توقيت القاهرة: الصفحة دي بتجيب tz.js من مجلد الموقع لو مش محمّل،
  // وبعدها بنرسم — عشان الساعة تظهر بتوقيت القاهرة مش بتوقيت الجهاز.
  function loadTZ() {
    return new Promise(function (resolve) {
      if (window.MF_TZ) return resolve();
      var s = document.createElement("script");
      s.src = "../tz.js";
      s.onload = function () { resolve(); };
      s.onerror = function () { resolve(); };
      document.head.appendChild(s);
    });
  }

  async function boot() {
    await loadTZ();
    try {
      var res = await fetch(POSES_URL, { cache: "no-cache" });
      var data = await res.json();
      state.poses = (data.poses || []).filter(function (p) { return p.file; });
    } catch (e) {
      state.poses = [];
    }
    buildPickers();
    wire();
    render();
    document.body.classList.add("ready");
  }

  window.MFD = { state: state, render: render, pick: pick, saveLine: saveLine, boot: boot };
  boot();
})();
