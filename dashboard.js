/* على مزاجك — لوحة واحدة: الوكلاء · المهام · الأسبوع · القواعد
   كل البيانات من مخزن GitHub: agents.json و tasks.json. مفيش بيانات وهمية. */

(function (root) {
  "use strict";

  var AGENTS = "agents.json";
  var TASKS = "tasks.json";
  var GATE = [["rules", "القواعد"], ["skills", "المهارات"], ["design", "الديزاين"], ["persona", "الشخصية"], ["library", "المكتبة"], ["plan", "الخطة"]];
  var ST_LABEL = { working: "شغال", idle: "واقف", blocked: "متوقف", done: "خلص" };
  var T_LABEL = { todo: "لسه", doing: "شغال", done: "خلص" };

  var S = {
    agents: null, rules: [], reminders: [], files: [],
    tasks: [], taskSha: null, agentsSha: null, oldTasks: false,
    filter: "all", q: "", editing: null, loading: true, error: ""
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function cfg() { try { return root.MFCloud ? root.MFCloud.cfg() : null; } catch (e) { return null; } }
  function ready() { try { return !!(root.MFCloud && root.MFCloud.ready()); } catch (e) { return false; } }

  function nowMs() { return Date.now(); }
  function clock(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    try { return d.toLocaleTimeString("ar-EG-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch (e) { return ""; }
  }
  function dayName(d) {
    try { return d.toLocaleDateString("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "short" }); } catch (e) { return d.toDateString(); }
  }
  function lateText(due, now) {
    var m = Math.round((now - new Date(due).getTime()) / 60000);
    if (m < 60) return "فات " + m + " دقيقة";
    if (m < 1440) return "فات " + Math.round(m / 60) + " ساعة";
    return "فات " + Math.round(m / 1440) + " يوم";
  }

  function apiUrl(file) {
    var c = cfg();
    return "https://api.github.com/repos/" + c.repo + "/contents/" + file;
  }
  function headers() {
    var c = cfg();
    return { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + c.token };
  }
  function readJson(file) {
    var c = cfg();
    var url = apiUrl(file) + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now();
    return fetch(url, { headers: headers(), cache: "no-store" }).then(function (res) {
      if (res.status === 404) return { ok: true, doc: null, sha: null };
      if (res.status === 401 || res.status === 403) return { ok: false, error: "auth" };
      if (!res.ok) return { ok: false, error: "http " + res.status };
      return res.json().then(function (j) {
        try { return { ok: true, doc: JSON.parse(root.MFCloud.b64dec(j.content)), sha: j.sha }; }
        catch (e) { return { ok: false, error: "bad" }; }
      });
    }).catch(function () { return { ok: false, error: "net" }; });
  }
  function writeJson(file, doc, sha, message) {
    var c = cfg();
    var body = { message: message, content: root.MFCloud.b64enc(JSON.stringify(doc)), branch: c.branch };
    if (sha) body.sha = sha;
    return fetch(apiUrl(file), {
      method: "PUT",
      headers: Object.assign({ "Content-Type": "application/json" }, headers()),
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) return { ok: false, status: res.status };
      return res.json().then(function (j) { return { ok: true, sha: (j.content || {}).sha || null }; });
    }).catch(function () { return { ok: false, status: 0 }; });
  }

  function toast(msg) {
    var t = $("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("on"); }, 1800);
  }

  /* ── المهام ── */
  function normTask(t) {
    return {
      id: t.id || ("t" + Math.random().toString(36).slice(2, 9)),
      title: String(t.title || "").trim(),
      owner: String(t.owner || "").trim(),
      due: t.due || "",
      status: T_LABEL[t.status] ? t.status : "todo",
      note: String(t.note || ""),
      updated_at: t.updated_at || new Date().toISOString()
    };
  }
  function isLate(t, now) { return t.due && t.status !== "done" && new Date(t.due).getTime() < now; }
  function sortTasks(list, now) {
    var rank = function (t) { return isLate(t, now) ? 0 : t.status === "doing" ? 1 : t.status === "todo" ? 2 : 3; };
    return list.slice().sort(function (a, b) {
      var r = rank(a) - rank(b);
      if (r) return r;
      var da = a.due ? new Date(a.due).getTime() : 9e15;
      var db = b.due ? new Date(b.due).getTime() : 9e15;
      return da - db;
    });
  }

  var saveTimer = null;
  function saveTasks(message) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!ready()) return;
      if (S.oldTasks) { toast("ملف المهام القديم بشكل تاني — مش هكتب فوقه"); return; }
      var doc = { tasks: S.tasks, updated_at: new Date().toISOString() };
      writeJson(TASKS, doc, S.taskSha, message || "مهام: تحديث").then(function (r) {
        if (r.ok) { S.taskSha = r.sha; }
        else if (r.status === 409) { toast("حد كتب قبلك — بنعيد"); refresh(); }
        else { toast("المزامنة فشلت"); }
      });
    }, 700);
  }

  /* ── المشرف: قرار واحد ── */
  function bossBlock(now) {
    var late = S.tasks.filter(function (t) { return isLate(t, now); });
    if (late.length) {
      var t = sortTasks(late, now)[0];
      return {
        k: "أهم حاجة دلوقتي",
        t: t.title,
        why: (t.owner ? t.owner + " · " : "") + lateText(t.due, now) + (late.length > 1 ? " · وفيه " + (late.length - 1) + " كمان متأخر" : ""),
        task: t
      };
    }
    var soon = sortTasks(S.tasks.filter(function (t) { return t.status !== "done" && t.due; }), now)[0];
    if (soon) {
      var d = new Date(soon.due);
      var same = d.toDateString() === new Date(now).toDateString();
      return {
        k: "اللي جاي",
        t: soon.title,
        why: (soon.owner ? soon.owner + " · " : "") + (same ? "النهاردة " + clock(soon.due) : dayName(d) + " · " + clock(soon.due)),
        task: soon
      };
    }
    var todo = S.tasks.filter(function (t) { return t.status === "todo"; })[0];
    if (todo) return { k: "مفيش ميعاد محدد", t: todo.title, why: todo.owner || "مهمة مفتوحة من غير ميعاد", task: todo };
    var blocked = (S.agents || []).filter(function (a) { return a && a.status === "blocked"; })[0];
    if (blocked) return { k: "وكيل واقف", t: blocked.name || blocked.id, why: blocked.doing || "محتاج قرار", task: null };
    return null;
  }

  function renderBoss(now) {
    var box = $("boss");
    if (!box) return;
    var k = stateKind();

    if (k === "token" || k === "empty" || k === "old" || k === "error") {
      var t = k === "token" ? "لسه مربوطش المخزن" : k === "old" ? "ملف المهام بشكل قديم" : k === "empty" ? "لسه مفيش بيانات في المخزن" : "مش قادر أقرا البيانات";
      var w = k === "token" ? "اربطه مرة واحدة وهيفضل معاك على أي جهاز." : k === "old" ? "مش هكتب فوقه — محتاج نظبطه الأول." : k === "empty" ? "المخزن فاضي، مفيش وكلاء ولا مهام." : "جرّب تحديث الصفحة.";
      box.innerHTML = '<div class="boss"><span class="k">البداية</span><p class="t">' + esc(t) + "</p>" +
        '<p class="why">' + esc(w) + "</p>" +
        '<div class="act"><button class="btn pri" id="bossConnect" type="button">اربط المخزن</button></div></div>';
      var c = $("bossConnect");
      if (c) c.addEventListener("click", function () { openSheet("syncSheet"); });
      return;
    }
    if (k !== "ok") { box.innerHTML = ""; return; }

    var b = bossBlock(now);
    if (!b) {
      box.innerHTML = '<div class="boss"><span class="k">دلوقتي</span><p class="t">مفيش مهام</p>' +
        '<p class="why">أول مهمة تضيفها هتبقى أهم حاجة.</p>' +
        '<div class="act"><button class="btn pri" id="bossAdd" type="button">+ مهمة</button></div></div>';
      var a = $("bossAdd");
      if (a) a.addEventListener("click", function () { openTask(null); });
      return;
    }
    box.innerHTML = '<div class="boss"><span class="k">' + esc(b.k) + '</span><p class="t">' + esc(b.t) + "</p>" +
      '<p class="why">' + esc(b.why) + "</p>" +
      (b.task && b.task.status !== "done" ? '<div class="act"><button class="btn pri" id="bossDone" type="button">علّم خلص</button></div>' : "") +
      "</div>";
    var d = $("bossDone");
    if (d) d.addEventListener("click", function () { setStatus(b.task.id, "done"); });
  }

  /* ── الوكلاء ── */
  function renderAgents() {
    var sec = $("agentsSec"), box = $("agentsList");
    if (!sec || !box) return;
    var list = (S.agents || []).filter(function (a) { return a && typeof a === "object"; });
    if (!list.length || stateKind() !== "ok") { sec.hidden = true; return; }
    sec.hidden = false;
    var order = { blocked: 0, idle: 1, working: 2, done: 3 };
    list.sort(function (x, y) {
      var ox = order[x.status] === undefined ? 4 : order[x.status];
      var oy = order[y.status] === undefined ? 4 : order[y.status];
      return ox - oy;
    });
    $("agentsCount").textContent = list.length + " وكيل";
    function row(a) {
      var st = ST_LABEL[a.status] ? a.status : "unknown";
      var what = "";
      if (st === "working") what = String(a.doing || "").replace(/^شغال على:\s*/, "");
      else if (st === "unknown") what = String(a.role || "");
      else what = String(a.role || a.doing || "");
      return '<div class="agent"><span class="dotst ' + st + '"></span>' +
        '<span class="n">' + esc(a.name || a.id) + "</span>" +
        '<span class="w">' + esc(what) + "</span></div>";
    }
    var known = list.filter(function (a) { return ST_LABEL[a.status]; });
    var unknown = list.filter(function (a) { return !ST_LABEL[a.status]; });
    var html = known.map(row).join("");
    if (unknown.length) {
      html += '<details class="grp"><summary>' + unknown.length + ' وكيل مفيش بيانات نشاط عنهم</summary>' +
        unknown.map(row).join("") + "</details>";
    }
    box.innerHTML = html;
  }

  /* ── المهام ── */
  function renderTasks(now) {
    var sec = $("tasksSec"), box = $("taskList");
    if (!sec || !box) return;
    sec.hidden = !S.tasks.length || stateKind() !== "ok";
    var ex = $("exportBtn");
    if (ex) { ex.disabled = !S.tasks.length; ex.style.opacity = S.tasks.length ? "" : ".45"; }
    if (sec.hidden) return;
    var open = S.tasks.filter(function (t) { return t.status !== "done"; }).length;
    $("tasksCount").textContent = open ? open + " مفتوحة" : "مفيش مفتوح";

    var counts = { all: S.tasks.length, todo: 0, doing: 0, done: 0, late: 0 };
    S.tasks.forEach(function (t) {
      counts[t.status] = (counts[t.status] || 0) + 1;
      if (isLate(t, now)) counts.late++;
    });
    var chips = [["all", "الكل"], ["late", "متأخر"], ["todo", "لسه"], ["doing", "شغال"], ["done", "خلص"]]
      .filter(function (c) { return counts[c[0]] > 0 || c[0] === "all"; });
    if (chips.length > 2) {
      $("filters").innerHTML = chips.map(function (c) {
        return '<button class="fchip" data-f="' + c[0] + '" aria-pressed="' + (S.filter === c[0]) + '">' + c[1] + " " + counts[c[0]] + "</button>";
      }).join("");
    } else {
      $("filters").innerHTML = "";
    }

    var list = sortTasks(S.tasks, now);
    if (S.filter === "late") list = list.filter(function (t) { return isLate(t, now); });
    else if (S.filter !== "all") list = list.filter(function (t) { return t.status === S.filter; });
    if (S.q) {
      var q = S.q.toLowerCase();
      list = list.filter(function (t) {
        return (t.title + " " + t.owner + " " + t.note).toLowerCase().indexOf(q) >= 0;
      });
    }

    if (!S.tasks.length) {
      box.innerHTML = '<p class="empty">مفيش مهام لسه. دوس «+ مهمة».</p>';
      return;
    }
    if (!list.length) {
      box.innerHTML = '<p class="empty">' + (S.q ? "مفيش مهمة بالبحث ده." : "مفيش مهام في الفلتر ده.") + "</p>";
      return;
    }
    box.innerHTML = list.map(function (t) {
      var late = isLate(t, now);
      var meta = [];
      if (t.owner) meta.push(esc(t.owner));
      if (t.due) {
        var d = new Date(t.due);
        var same = d.toDateString() === new Date(now).toDateString();
        meta.push((same ? "النهاردة " : dayName(d) + " ") + clock(t.due));
      }
      if (late) meta.push('<span class="lt">' + lateText(t.due, now) + "</span>");
      if (t.status === "doing") meta.push("شغال");
      return '<div class="task ' + (late ? "late " : "") + (t.status === "done" ? "done" : "") + '" data-id="' + esc(t.id) + '">' +
        '<button class="chk" type="button" aria-label="خلص" data-act="toggle">' + (t.status === "done" ? "✓" : "") + "</button>" +
        '<div class="mid" data-act="edit"><p class="ti">' + esc(t.title) + "</p>" +
        (meta.length ? '<p class="meta">' + meta.join(" · ") + "</p>" : "") + "</div>" +
        '<button class="x" type="button" aria-label="امسح" data-act="del">✕</button></div>';
    }).join("");
  }

  /* ── الأسبوع ── */
  function renderCalendar(now) {
    var sec = $("calSec"), box = $("calList");
    if (!sec || !box) return;
    var start = new Date(now);
    start.setHours(0, 0, 0, 0);
    var end = start.getTime() + 7 * 864e5;
    var days = {};
    S.tasks.forEach(function (t) {
      if (!t.due || t.status === "done") return;
      var d = new Date(t.due).getTime();
      if (isNaN(d) || d < start.getTime() || d >= end) return;
      var key = new Date(t.due).toDateString();
      (days[key] = days[key] || []).push(t);
    });
    var keys = Object.keys(days);
    if (!keys.length || stateKind() !== "ok") { sec.hidden = true; return; }
    sec.hidden = false;
    $("calCount").textContent = keys.length + " يوم فيه حاجة";
    keys.sort(function (a, b) { return new Date(a) - new Date(b); });
    box.innerHTML = keys.map(function (k) {
      var items = days[k].sort(function (a, b) { return new Date(a.due) - new Date(b.due); });
      return '<div class="day"><div class="d">' + esc(dayName(new Date(k))) + "</div>" +
        items.map(function (t) {
          return '<div class="ev"><span class="h">' + esc(clock(t.due)) + "</span><span>" + esc(t.title) + "</span></div>";
        }).join("") + "</div>";
    }).join("");
  }

  function renderRules() {
    var sec = $("rulesSec"), box = $("rulesList");
    if (!sec || !box) return;
    if (!S.rules.length || stateKind() !== "ok") { sec.hidden = true; return; }
    sec.hidden = false;
    box.innerHTML = S.rules.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("");
  }

  function stateKind() {
    if (!ready()) return "token";
    if (S.loading) return "loading";
    if (S.error === "auth") return "auth";
    if (S.error === "net") return "net";
    if (S.error) return "error";
    if (S.oldTasks) return "old";
    if (!S.agents && !S.tasks.length) return "empty";
    return "ok";
  }

  function renderState() {
    var box = $("stateBox");
    if (!box) return;
    var k = stateKind();
    if (k === "auth") {
      box.innerHTML = '<div class="warnbar"><span>التوكن مرفوض — الصفحة مش بتقرا بياناتك.</span>' +
        '<button class="btn" id="fixToken" type="button">حدّث التوكن</button></div>';
    } else if (k === "net") {
      box.innerHTML = '<div class="warnbar"><span>مش قادر أوصل للمخزن.</span>' +
        '<button class="btn" id="retryNet" type="button">جرّب تاني</button></div>';
    } else {
      box.innerHTML = "";
    }
    var cols = document.querySelector(".cols");
    if (cols) cols.classList.toggle("solo", k !== "ok");
    var b1 = $("fixToken");
    if (b1) b1.addEventListener("click", function () { openSheet("syncSheet"); });
    var b2 = $("retryNet");
    if (b2) b2.addEventListener("click", function () { refresh(); });
  }

  function renderAll() {
    var now = nowMs();
    renderState();
    renderBoss(now);
    renderAgents();
    renderTasks(now);
    renderCalendar(now);
    renderRules();
  }

  /* ── تحميل ── */
  function refresh() {
    if (!ready()) { S.loading = false; renderAll(); return Promise.resolve(); }
    S.loading = true; renderAll();
    return Promise.all([readJson(AGENTS), readJson(TASKS)]).then(function (res) {
      var a = res[0], t = res[1];
      S.loading = false;
      S.error = a.ok && t.ok ? "" : (!a.ok ? a.error : t.error);
      if (a.ok) {
        var d = a.doc || {};
        S.agents = Array.isArray(d.agents) ? d.agents : [];
        S.rules = (d.rules || []).map(function (r) { return typeof r === "string" ? r : (r && r.text) || ""; }).filter(Boolean);
        S.files = d.files || [];
        S.agentsSha = a.sha;
      }
      if (t.ok) {
        var td = t.doc || {};
        S.oldTasks = !!(t.doc && !Array.isArray(td.tasks));
        S.tasks = (Array.isArray(td.tasks) ? td.tasks : []).map(normTask);
        S.taskSha = S.oldTasks ? null : t.sha;
      }
      renderAll();
    });
  }

  /* ── تعديل ── */
  function setStatus(id, status) {
    var t = S.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    t.status = status;
    t.updated_at = new Date().toISOString();
    saveTasks("مهام: " + (status === "done" ? "خلص " : "تحديث ") + t.title.slice(0, 40));
    renderAll();
  }
  function removeTask(id) {
    var t = S.tasks.filter(function (x) { return x.id === id; })[0];
    S.tasks = S.tasks.filter(function (x) { return x.id !== id; });
    saveTasks("مهام: مسح " + ((t && t.title) || "").slice(0, 40));
    renderAll();
    toast("اتمسحت");
  }

  function openSheet(id) {
    var s = $(id);
    if (!s) return;
    s.setAttribute("aria-hidden", "false");
  }
  function closeSheet(id) {
    var s = $(id);
    if (s) s.setAttribute("aria-hidden", "true");
  }

  function openTask(t) {
    S.editing = t || null;
    $("taskTitleLabel").textContent = t ? "تعديل مهمة" : "مهمة جديدة";
    $("tTitle").value = t ? t.title : "";
    $("tOwner").value = t ? t.owner : "";
    $("tDue").value = t && t.due ? t.due.slice(0, 16) : "";
    $("tStatus").value = t ? t.status : "todo";
    $("tNote").value = t ? t.note : "";
    $("taskDel").hidden = !t;
    $("taskNote2").textContent = "";
    openSheet("taskSheet");
    setTimeout(function () { $("tTitle").focus(); }, 100);
  }

  function saveTaskForm() {
    var title = $("tTitle").value.trim();
    if (!title) { $("taskNote2").textContent = "العنوان مطلوب."; $("taskNote2").className = "note bad"; return; }
    var due = $("tDue").value ? new Date($("tDue").value).toISOString() : "";
    var base = {
      title: title,
      owner: $("tOwner").value.trim(),
      due: due,
      status: $("tStatus").value,
      note: $("tNote").value.trim(),
      updated_at: new Date().toISOString()
    };
    if (S.editing) {
      var t = S.tasks.filter(function (x) { return x.id === S.editing.id; })[0];
      if (t) Object.assign(t, base);
    } else {
      base.id = "t" + Date.now().toString(36);
      S.tasks.push(base);
    }
    saveTasks("مهام: " + (S.editing ? "تعديل " : "إضافة ") + title.slice(0, 40));
    closeSheet("taskSheet");
    renderAll();
    toast(S.editing ? "اتعدلت" : "اتضافت");
    S.editing = null;
  }

  function exportTasks() {
    var payload = { exported_at: new Date().toISOString(), tasks: S.tasks };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "tasks-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("اتصدّرت");
  }

  function bind() {
    var st = $("taskSheet"), ss = $("syncSheet");
    if (st) st.addEventListener("click", function (e) { if (e.target === st) closeSheet("taskSheet"); });
    if (ss) ss.addEventListener("click", function (e) { if (e.target === ss) closeSheet("syncSheet"); });
    $("taskClose").addEventListener("click", function () { closeSheet("taskSheet"); });
    $("syncClose").addEventListener("click", function () { closeSheet("syncSheet"); });
    $("syncBtn").addEventListener("click", function () {
      if (root.MFCloud) {
        var c = root.MFCloud.cfg();
        $("cloudToken").value = c.token || "";
        $("cloudRepo").value = c.repo || "";
        $("cloudState").textContent = c.token && c.repo ? "متظبط على " + c.repo : "لسه مفيش توكن";
        $("cloudState").className = "note";
      }
      openSheet("syncSheet");
    });
    $("addBtn").addEventListener("click", function () { openTask(null); });
    $("taskSave").addEventListener("click", saveTaskForm);
    $("taskDel").addEventListener("click", function () {
      if (!S.editing) return;
      var id = S.editing.id;
      closeSheet("taskSheet");
      S.editing = null;
      removeTask(id);
    });
    $("exportBtn").addEventListener("click", exportTasks);
    $("q").addEventListener("input", function (e) { S.q = e.target.value.trim(); renderAll(); });
    $("filters").addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".fchip") : null;
      if (!b) return;
      S.filter = b.getAttribute("data-f");
      renderAll();
    });
    $("taskList").addEventListener("click", function (e) {
      var act = e.target.closest ? e.target.closest("[data-act]") : null;
      if (!act) return;
      var row = act.closest(".task");
      var id = row && row.getAttribute("data-id");
      if (!id) return;
      var t = S.tasks.filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      var a = act.getAttribute("data-act");
      if (a === "toggle") setStatus(id, t.status === "done" ? "todo" : "done");
      else if (a === "del") removeTask(id);
      else if (a === "edit") openTask(t);
    });
    var save = $("cloudSave");
    if (save) save.addEventListener("click", function () {
      if (!root.MFCloud) return;
      root.MFCloud.save({ token: $("cloudToken").value, repo: $("cloudRepo").value });
      if (!root.MFCloud.ready()) {
        $("cloudState").textContent = "ناقص التوكن أو الريبو";
        $("cloudState").className = "note bad";
        return;
      }
      $("cloudState").textContent = "بنجرّب…";
      $("cloudState").className = "note";
      save.disabled = true;
      root.MFCloud.selftest().then(function (r) {
        save.disabled = false;
        if (r.ok) {
          $("cloudState").textContent = "شغال — كتبنا وقرينا ومسحنا";
          $("cloudState").className = "note";
          closeSheet("syncSheet");
          refresh();
        } else {
          $("cloudState").textContent = "فشل · " + (r.error || "مش عارف السبب");
          $("cloudState").className = "note bad";
        }
      });
    });
  }

  /* ── تحديث الصفحة: نسخة جديدة تاخد مكانها فورًا، وشريط بضغطة واحدة ── */
  function watchUpdate() {
    if (!("serviceWorker" in navigator)) return;
    var bar = $("updBar"), reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
    if (bar) bar.addEventListener("click", function () {
      var reg = watchUpdate._reg;
      if (reg && reg.waiting) { reg.waiting.postMessage("skip-waiting"); reloading = true; location.reload(); }
      else location.reload();
    });
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      watchUpdate._reg = reg;
      function check() {
        if (reg.waiting && navigator.serviceWorker.controller) { if (bar) bar.hidden = false; }
        if (reg.installing) {
          reg.installing.addEventListener("statechange", function () {
            if (reg.waiting && navigator.serviceWorker.controller && bar) bar.hidden = false;
          });
        }
      }
      check();
      reg.addEventListener("updatefound", check);
      setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
    }).catch(function () {});
  }

  function boot() {
    bind();
    watchUpdate();
    if (root.MFTheme && root.MFTheme.pull) root.MFTheme.pull();
    refresh();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
  }

  root.MFDash = { refresh: refresh };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
