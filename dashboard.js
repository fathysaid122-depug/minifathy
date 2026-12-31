/* على مزاجك — لوحة الوكلاء
   بتقرا agents.json من المخزن المشترك على GitHub. مفيش بيانات وهمية:
   أي حاجة مش في الملف بتتكتب «مفيش بيانات»، وأي وكيل مش عارفين حالته بيتكتب «مش معروف». */

(function (root) {
  "use strict";

  var FILE = "agents.json";
  var GATE = [
    ["rules", "القواعد"], ["skills", "المهارات"], ["design", "الديزاين"],
    ["persona", "الشخصية"], ["library", "المكتبة"], ["plan", "الخطة"]
  ];
  var LABEL = { working: "شغال", idle: "واقف", blocked: "متوقف", done: "خلص" };
  var SCLASS = { working: "s-working", idle: "s-idle", blocked: "s-needs", done: "s-done" };
  var ICLASS = { working: "working", idle: "idle", blocked: "needs", done: "done" };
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
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    try { if (root.MF_TZ && root.MF_TZ.clock) return root.MF_TZ.clock(d.getTime()); } catch (e) {}
    try { return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch (e) { return ""; }
  }
  function rel(ts, now) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    var m = Math.round(Math.abs(d.getTime() - now) / 60000);
    var t = m < 1 ? "دلوقتي" : m < 60 ? m + " دقيقة" : m < 1440 ? Math.round(m / 60) + " ساعة" : Math.round(m / 1440) + " يوم";
    return d.getTime() <= now ? "فات " + t : "بعد " + t;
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
        try { return { ok: true, doc: JSON.parse(root.MFCloud.b64dec(j.content)) }; }
        catch (e) { return { ok: false, state: "bad", error: "الملف مش JSON سليم" }; }
      });
    }).catch(function (e) {
      return { ok: false, state: "net", error: (e && e.message) || String(e) };
    });
  }

  function summary(html) {
    var box = el("dashState");
    if (box) box.innerHTML = html || "";
  }
  function showBody(on) {
    ["chips", "queue", "secTasks", "secReminders", "secRules"].forEach(function (id) {
      var n = el(id);
      if (n) n.style.display = on ? "" : "none";
    });
  }

  function gateLine(agent, files) {
    var permits = {};
    (agent.permits || []).forEach(function (p) { if (p && p.path) permits[p.path] = p.hash || ""; });
    if (!Object.keys(permits).length) return null;
    var byPath = {};
    (files || []).forEach(function (f) { if (f && f.path) byPath[f.path] = f.hash || ""; });
    var ok = 0, missing = [];
    GATE.forEach(function (g) {
      var need = permits[g[0]];
      if (need === undefined) { missing.push(g[1]); return; }
      if (byPath[g[0]] !== undefined && byPath[g[0]] === need) ok++;
      else missing.push(g[1]);
    });
    return { ok: ok, total: GATE.length, missing: missing };
  }

  function rowHTML(a, files) {
    var st = a.status && LABEL[a.status] ? a.status : "unknown";
    var g = gateLine(a, files);
    var gate = g
      ? '<p class="gate' + (g.ok < g.total ? " bad" : "") + '">البوابة ' + g.ok + " من " + g.total +
        (g.missing.length ? " · ناقصه " + esc(g.missing.join("، ")) : "") + "</p>"
      : "";
    var rep = a.last_report
      ? "آخر تقرير" + (a.last_report_at ? " · " + esc(clock(a.last_report_at)) : "") + ": " + esc(a.last_report)
      : "آخر تقرير: لسه";
    return '<li class="item ' + (ICLASS[st] || "unknown") + '" data-state="' + st + '">' +
      '<div class="row2">' +
        '<span class="who"><b>' + esc(a.name || a.id || "وكيل") + "</b>" +
          (a.role ? "<span>" + esc(a.role) + "</span>" : "") + "</span>" +
        '<span class="state ' + (SCLASS[st] || "s-unknown") + '">' + (LABEL[st] || "مش معروف") + "</span>" +
      "</div>" +
      '<div class="body">' +
        (a.doing ? '<p class="doing">' + esc(a.doing) + "</p>" : "") +
        '<p class="rep2">' + rep + "</p>" +
        gate +
      "</div></li>";
  }

  var current = null;
  var filter = "all";

  function renderChips(agents) {
    var box = el("chips");
    if (!box) return;
    var present = {};
    agents.forEach(function (a) { present[a.__st] = true; });
    var order = ["blocked", "idle", "working", "done", "unknown"];
    if (Object.keys(present).length < 2) { box.innerHTML = ""; return; }
    var html = '<button class="chip" data-f="all" aria-pressed="' + (filter === "all") + '">الكل</button>';
    order.forEach(function (k) {
      if (!present[k]) return;
      html += '<button class="chip" data-f="' + k + '" aria-pressed="' + (filter === k) + '">' + (LABEL[k] || "مش معروف") + "</button>";
    });
    box.innerHTML = html;
  }

  function renderQueue() {
    var q = el("queue");
    if (!q || !current) return;
    var agents = (current.agents || []).filter(function (a) { return a && typeof a === "object"; });
    agents.forEach(function (a) { a.__st = a.status && LABEL[a.status] ? a.status : "unknown"; });
    function ord(v) { var o = ORDER[v]; return o === undefined ? 4 : o; }
    agents.sort(function (x, y) { return ord(x.__st) - ord(y.__st); });
    renderChips(agents);
    var list = filter === "all" ? agents : agents.filter(function (a) { return a.__st === filter; });
    q.innerHTML = list.map(function (a) { return rowHTML(a, current.files); }).join("");
  }

  function renderSummary(agents) {
    var c = { working: 0, idle: 0, blocked: 0, done: 0, unknown: 0 };
    agents.forEach(function (a) { c[a.__st]++; });
    var parts = [];
    if (c.working) parts.push("<b>" + c.working + "</b> شغال");
    if (c.blocked) parts.push("<b>" + c.blocked + "</b> متوقف");
    if (c.idle) parts.push("<b>" + c.idle + "</b> واقف");
    if (c.done) parts.push("<b>" + c.done + "</b> خلص");
    if (c.unknown) parts.push("<b>" + c.unknown + "</b> مش معروف");
    summary(parts.length ? parts.join(" · ") : "");
  }

  function renderReminders(doc, now) {
    var box = el("remindersList");
    if (!box) return;
    var list = (doc.reminders || []).filter(function (r) { return r && r.text; });
    if (!list.length) { box.innerHTML = '<div class="r"><span class="x">مفيش تذكيرات.</span></div>'; return; }
    list.sort(function (a, b) {
      var ta = a.at ? new Date(a.at).getTime() : 0, tb = b.at ? new Date(b.at).getTime() : 0;
      return (isNaN(ta) ? 0 : ta) - (isNaN(tb) ? 0 : tb);
    });
    box.innerHTML = list.map(function (r) {
      var late = r.at && new Date(r.at).getTime() < now && !r.done;
      return '<div class="r' + (late ? " late" : "") + '">' +
        (r.at ? '<span class="t">' + esc(clock(r.at)) + "</span>" : "") +
        '<span class="x">' + esc(r.text) + "</span>" +
        (r.at ? '<span class="t">' + esc(rel(r.at, now)) + "</span>" : "") + "</div>";
    }).join("");
  }

  function renderRules(doc) {
    var box = el("rulesList");
    if (!box) return;
    var list = (doc.rules || []).map(function (r) { return typeof r === "string" ? r : (r && r.text) || ""; }).filter(Boolean);
    box.innerHTML = list.length
      ? list.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("")
      : '<li style="color:var(--dim)">مفيش قواعد مكتوبة.</li>';
  }

  function refresh() {
    var c = cfg();
    if (!c || !ready()) {
      showBody(false);
      summary('محتاج توكن المخزن عشان يقرا الحالة. <button class="go" id="dashOpenSync" type="button">المزامنة</button>');
      var b = el("dashOpenSync");
      if (b) b.addEventListener("click", function () { var t = el("btnRouter"); if (t) t.click(); });
      return Promise.resolve();
    }
    summary("بقرا…");
    return readAgents().then(function (r) {
      if (!r.ok) {
        showBody(false);
        if (r.state === "empty") summary("لسه مفيش بيانات. أول ما الوكلاء يكتبوا حالتهم هتظهر هنا.");
        else if (r.state === "auth") summary("التوكن مرفوض — حدّثه من المزامنة.");
        else if (r.state === "net") summary("مش قادر أوصل للمخزن. اتأكد من النت.");
        else summary("مش قادر أقرا الملف.");
        return;
      }
      var doc = r.doc || {};
      current = doc;
      var now = Date.now();
      var agents = (doc.agents || []).filter(function (a) { return a && typeof a === "object"; });
      if (!agents.length) {
        showBody(false);
        summary("لسه مفيش بيانات. الملف موجود بس فيه صفر وكلاء.");
        renderReminders(doc, now);
        renderRules(doc);
        return;
      }
      showBody(true);
      renderQueue();
      var list = (doc.agents || []).filter(function (a) { return a && typeof a === "object"; });
      list.forEach(function (a) { a.__st = a.status && LABEL[a.status] ? a.status : "unknown"; });
      renderSummary(list);
      renderReminders(doc, now);
      renderRules(doc);
    });
  }

  function syncTasks() {
    var src = el("taskCount"), dst = el("taskCountView");
    if (src && dst) dst.textContent = src.textContent || "0";
  }

  root.MFDash = { refresh: refresh, readAgents: readAgents };

  function boot() {
    var chips = el("chips");
    if (chips) chips.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest(".chip") : null;
      if (!b) return;
      filter = b.getAttribute("data-f") || "all";
      renderQueue();
    });
    var go = el("goTasks");
    if (go) go.addEventListener("click", function () { var t = el("btnTasks"); if (t) t.click(); });
    refresh();
    syncTasks();
    setInterval(syncTasks, 1500);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { refresh(); syncTasks(); } });
    setInterval(function () { if (!document.hidden) refresh(); }, 120000);
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
