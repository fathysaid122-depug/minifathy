/* على مزاجك — لوحة الوكلاء (الاتجاه ١: غرفة التحكم)
   بتقرا agents.json من المخزن المشترك على GitHub وترسم الحالة الحقيقية.
   مفيش بيانات وهمية: أي حاجة مش موجودة في الملف بتتكتب «مفيش بيانات». */

(function (root) {
  "use strict";

  var FILE = "agents.json";

  // الملفات اللي البوابة بتقيسها — الترتيب هو اللي يظهر في الكارت
  var GATE = [
    ["rules", "القواعد"],
    ["skills", "المهارات"],
    ["design", "الديزاين"],
    ["persona", "الشخصية"],
    ["library", "المكتبة"],
    ["plan", "الخطة"]
  ];

  var STATE_LABEL = { working: "شغال", idle: "واقف", blocked: "متوقف", done: "خلص" };
  var STATE_CLASS = { working: "s-working", idle: "s-idle", blocked: "s-needs", done: "s-done" };
  var STATE_ITEM = { working: "working", idle: "idle", blocked: "needs", done: "done" };
  var ORDER = { blocked: 0, idle: 1, working: 2, done: 3, unknown: 4 };

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function cfg() { try { return root.MFCloud ? root.MFCloud.cfg() : null; } catch (e) { return null; } }
  function ready() { try { return !!(root.MFCloud && root.MFCloud.ready()); } catch (e) { return false; } }

  function clock(ts) {
    if (!ts) return "—";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "—";
    try { if (root.MF_TZ && root.MF_TZ.clock) return root.MF_TZ.clock(d.getTime()); } catch (e) {}
    try { return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch (e) { return "—"; }
  }

  function rel(ts, now) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    var mins = Math.round(Math.abs(d.getTime() - now) / 60000);
    var txt = mins < 1 ? "دلوقتي" : mins < 60 ? mins + " دقيقة" : mins < 1440 ? Math.round(mins / 60) + " ساعة" : Math.round(mins / 1440) + " يوم";
    return d.getTime() <= now ? "قديم " + txt : "بعد " + txt;
  }

  function readAgents() {
    var c = cfg();
    if (!c) return Promise.resolve({ ok: false, state: "no-module" });
    if (!ready()) return Promise.resolve({ ok: false, state: "no-config" });
    var url = "https://api.github.com/repos/" + c.repo + "/contents/" + FILE +
              "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now();
    return fetch(url, {
      headers: { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + c.token },
      cache: "no-store"
    }).then(function (res) {
      if (res.status === 404) return { ok: false, state: "empty" };
      if (res.status === 401 || res.status === 403) return { ok: false, state: "auth", error: "التوكن مرفوض (" + res.status + ")" };
      if (!res.ok) return { ok: false, state: "http", error: "رد " + res.status };
      return res.json().then(function (j) {
        try {
          return { ok: true, doc: JSON.parse(root.MFCloud.b64dec(j.content)) };
        } catch (e) {
          return { ok: false, state: "bad", error: "الملف مش JSON سليم" };
        }
      });
    }).catch(function (e) {
      return { ok: false, state: "net", error: (e && e.message) || String(e) };
    });
  }

  function setState(html, isError) {
    var box = el("dashState");
    if (!box) return;
    box.innerHTML = html || "";
    box.hidden = !html;
    box.style.display = html ? "" : "none";
  }

  function showMain(on) {
    ["bento", "qhead"].forEach(function (id) { var n = el(id); if (n) n.hidden = !on; });
    ["secTasks", "secReminders", "secRules"].forEach(function (id) { var n = el(id); if (n) n.style.display = on ? "" : "none"; });
    var q = el("queue"); if (q) q.style.display = on ? "" : "none";
  }

  function gateOf(agent, files) {
    var byPath = {};
    (files || []).forEach(function (f) { if (f && f.path) byPath[f.path] = f.hash || ""; });
    var permits = {};
    (agent && agent.permits || []).forEach(function (p) { if (p && p.path) permits[p.path] = p.hash || ""; });
    var has = Object.keys(permits).length > 0;
    var cells = GATE.map(function (g) {
      var path = g[0], label = g[1];
      if (!has) return null;
      var need = permits[path];
      var cur = byPath[path];
      if (need === undefined) return { label: label, ok: false, why: "مش مسموح" };
      if (cur === undefined) return { label: label, ok: false, why: "مفيش بصمة للملف" };
      if (need === cur) return { label: label, ok: true, why: "مقروء" };
      return { label: label, ok: false, why: "الملف اتغير بعد التصريح" };
    });
    var okCount = cells.filter(function (c) { return c && c.ok; }).length;
    return { has: has, cells: cells, ok: okCount, total: has ? GATE.length : 0 };
  }

  function rowHTML(a, rank, files, now) {
    var st = a.status && STATE_LABEL[a.status] ? a.status : "unknown";
    var label = STATE_LABEL[st] || "مش معروف";
    var cls = STATE_CLASS[st] || "s-unknown";
    var item = STATE_ITEM[st] || "unknown";
    var gate = gateOf(a, files);

    var gateHTML = "";
    if (!gate.has) {
      gateHTML = '<p class="gate">مفيش تصاريح مسجّلة للوكيل ده في agents.json.</p>';
    } else {
      gateHTML = '<p class="gate">البوابة: ' + gate.ok + " من " + gate.total + " ملف مقروء</p>" +
        '<div class="files">' + gate.cells.map(function (c) {
          return '<span class="f ' + (c.ok ? "yes" : "no") + '" title="' + esc(c.why) + '"><b>' + esc(c.label) + "</b><i>" + (c.ok ? "✓" : "✗") + "</i></span>";
        }).join("") + "</div>";
    }

    var rep = a.last_report
      ? '<div class="rep"><b>آخر تقرير · ' + esc(clock(a.last_report_at)) + "</b>" + esc(a.last_report) + "</div>"
      : '<div class="rep"><b>آخر تقرير</b>مفيش تقرير مسجّل.</div>';

    var acts = "";
    if (a.report_url) acts += '<a class="btn" href="' + esc(a.report_url) + '" target="_blank" rel="noopener">افتح التقرير</a>';
    if (acts) acts = '<div class="acts">' + acts + "</div>";

    return '<li class="item ' + item + '" data-state="' + st + '">' +
      '<button class="line" type="button" aria-expanded="false">' +
        '<span class="rank">' + rank + "</span>" +
        '<span class="who"><b>' + esc(a.name || a.id || "وكيل") + "</b><span>" + esc(a.role || "") + "</span></span>" +
        '<span class="what">' + esc(a.doing || "مفيش تحديث للسطر اللي بيعمله") + "</span>" +
        '<span class="state ' + cls + '">' + label + "</span>" +
        '<span class="when">' + esc(a.last_report_at ? clock(a.last_report_at) : "—") + "</span>" +
        '<span class="caret">▾</span>' +
      "</button>" +
      '<div class="detail">' + rep + gateHTML + acts + "</div>" +
    "</li>";
  }

  var current = null;
  var filter = "all";

  function renderQueue() {
    var q = el("queue");
    if (!q || !current) return;
    var list = (current.agents || []).filter(function (a) { return a && typeof a === "object"; });
    list.forEach(function (a) { if (!a.status || !STATE_LABEL[a.status]) a.__st = "unknown"; else a.__st = a.status; });
    function ord(v) { var o = ORDER[v]; return o === undefined ? 4 : o; }
    list.sort(function (x, y) { return ord(x.__st) - ord(y.__st); });
    if (filter !== "all") list = list.filter(function (a) { return a.__st === filter; });
    q.innerHTML = list.map(function (a, i) { return rowHTML(a, i + 1, current.files, Date.now()); }).join("");
    q.querySelectorAll(".line").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var li = btn.closest(".item");
        var open = li.hasAttribute("open");
        li.toggleAttribute("open", !open);
        btn.setAttribute("aria-expanded", String(!open));
      });
    });
    if (!list.length) {
      q.innerHTML = '<li class="item"><div class="line"><span class="what">مفيش وكلاء بالحالة دي.</span></div></li>';
    }
  }

  function renderBento(doc, now) {
    var agents = (doc.agents || []).filter(function (a) { return a && typeof a === "object"; });
    var count = { working: 0, idle: 0, blocked: 0, done: 0, unknown: 0 };
    agents.forEach(function (a) { var s = a.status && count[a.status] !== undefined ? a.status : "unknown"; count[s]++; });
    if (el("kWorking")) el("kWorking").textContent = count.working;
    if (el("kIdle")) el("kIdle").textContent = count.idle;
    if (el("kBlocked")) el("kBlocked").textContent = count.blocked;
    var passed = 0, total = 0;
    agents.forEach(function (a) {
      var g = gateOf(a, doc.files);
      if (!g.has) return;
      total += g.total;
      passed += g.ok;
    });
    if (el("kGate")) el("kGate").innerHTML = passed + " <small>من " + total + "</small>";
  }

  function renderReminders(doc, now) {
    var box = el("remindersList");
    if (!box) return;
    var list = (doc.reminders || []).filter(function (r) { return r && r.text; });
    if (!list.length) {
      box.innerHTML = '<div class="r"><span class="x">مفيش تذكيرات في agents.json.</span></div>';
      return;
    }
    list.sort(function (a, b) {
      var ta = a.at ? new Date(a.at).getTime() : 0, tb = b.at ? new Date(b.at).getTime() : 0;
      return (isNaN(ta) ? 0 : ta) - (isNaN(tb) ? 0 : tb);
    });
    box.innerHTML = list.map(function (r) {
      var late = r.at && new Date(r.at).getTime() < now && !r.done;
      return '<div class="r' + (late ? " late" : "") + (r.done ? " done" : "") + '">' +
        '<span class="t">' + esc(r.at ? clock(r.at) : "—") + "</span>" +
        '<span class="x">' + esc(r.text) + "</span>" +
        (r.at ? '<span class="rel">' + esc(rel(r.at, now)) + "</span>" : "") +
        "</div>";
    }).join("");
  }

  function renderRules(doc) {
    var box = el("rulesList");
    if (!box) return;
    var list = (doc.rules || []).map(function (r) { return typeof r === "string" ? r : (r && r.text) || ""; }).filter(Boolean);
    box.innerHTML = list.length
      ? list.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("")
      : '<li style="color:var(--dim)">مفيش قواعد مكتوبة في agents.json.</li>';
  }

  function renderHeader(doc, now) {
    if (el("stamp")) {
      el("stamp").innerHTML = doc.updated_at
        ? "آخر تحديث <b>" + esc(clock(doc.updated_at)) + "</b>"
        : "آخر تحديث <b>—</b>";
    }
    if (el("liveText")) {
      var mins = doc.updated_at ? (now - new Date(doc.updated_at).getTime()) / 60000 : null;
      el("liveText").textContent = mins === null ? "مفيش وقت" : mins > 30 ? "قديم" : "محدّث";
      var live = el("live");
      if (live) live.style.color = mins !== null && mins > 30 ? "var(--amber)" : "var(--lime)";
    }
  }

  function refresh() {
    var c = cfg();
    if (!c || !ready()) {
      showMain(false);
      setState('<b>المخزن مش متظبط.</b> لوحة الوكلاء بتقرا agents.json من ريبو البيانات، ومحتاجة التوكن واسم الريبو.' +
        '<button class="go" id="dashOpenSync" type="button">افتح المزامنة</button>');
      var b = el("dashOpenSync");
      if (b) b.addEventListener("click", function () { var t = el("btnRouter"); if (t) t.click(); });
      return Promise.resolve();
    }
    setState("بقرا agents.json…");
    return readAgents().then(function (r) {
      if (!r.ok) {
        showMain(false);
        if (r.state === "empty") {
          setState('<b>لسه مفيش بيانات.</b> ملف agents.json مش موجود في الريبو — أول ما يتكتب هتظهر حالة الوكلاء هنا.');
        } else if (r.state === "auth") {
          setState('<b>التوكن مرفوض.</b> حدّثه من «المزامنة».<span class="sub">' + esc(r.error || "") + "</span>");
        } else if (r.state === "net") {
          setState('<b>مش قادر أوصل للمخزن.</b> اتأكد من النت.<span class="sub">' + esc(r.error || "") + "</span>");
        } else {
          setState("<b>مش قادر أقرا الملف.</b><span class=\"sub\">" + esc(r.error || "") + "</span>");
        }
        return;
      }
      var doc = r.doc || {};
      current = doc;
      var now = Date.now();
      var agents = (doc.agents || []).filter(function (a) { return a && typeof a === "object"; });
      if (!agents.length) {
        showMain(false);
        setState('<b>لسه مفيش بيانات.</b> الملف موجود بس فيه صفر وكلاء — أول ما وكيل يكتب حالته هتظهر هنا.');
        renderReminders(doc, now);
        renderRules(doc);
        renderHeader(doc, now);
        return;
      }
      setState("");
      showMain(true);
      renderBento(doc, now);
      renderQueue();
      renderReminders(doc, now);
      renderRules(doc);
      renderHeader(doc, now);
    });
  }

  function bindChips() {
    var chips = el("chips");
    if (!chips) return;
    chips.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest(".chip") : null;
      if (!b) return;
      filter = b.getAttribute("data-f") || "all";
      chips.querySelectorAll(".chip").forEach(function (c) {
        c.setAttribute("aria-pressed", String(c === b));
      });
      renderQueue();
    });
  }

  function syncTaskCount() {
    var a = el("taskCount"), b = el("taskCount2");
    var src = el("taskCount");
    if (b && src) b.textContent = src.textContent;
  }

  root.MFDash = { refresh: refresh, readAgents: readAgents };

  function boot() {
    bindChips();
    refresh();
    var go = el("goTasks");
    if (go) go.addEventListener("click", function () { var t = el("btnTasks"); if (t) t.click(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
    setInterval(function () { if (!document.hidden) refresh(); }, 120000);
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
