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
    tasks: [], taskSha: null, agentsSha: null, oldTasks: false, rawDoc: null,
    filter: "all", q: "", editing: null, loading: true, error: "", view: { kind: "home", section: "all" }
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
  function toLocalInput(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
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
    if (!t || typeof t !== "object" || Array.isArray(t)) return null;
    var title = String(t.title == null ? "" : t.title).trim();
    if (!title) return null;
    var o = Object.assign({}, t);
    o.id = String(t.id || ("t" + Math.random().toString(36).slice(2, 9)));
    o.title = title;
    o.owner = String(t.owner == null ? "" : t.owner).trim();
    o.due = typeof t.due === "string" ? t.due : "";
    o.status = T_LABEL[t.status] ? t.status : "todo";
    o.note = String(t.note == null ? "" : t.note);
    o.updated_at = typeof t.updated_at === "string" ? t.updated_at : new Date().toISOString();
    return o;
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
      var doc = Object.assign({}, S.rawDoc || {});
      doc.tasks = S.tasks;
      doc.updated_at = new Date().toISOString();
      pushDoc(doc, message || "مهام: تحديث", 3);
    }, 700);
  }
  function pushDoc(doc, message, tries) {
    writeJson(TASKS, doc, S.taskSha, message).then(function (r) {
      if (r.ok) { S.taskSha = r.sha; S.rawDoc = doc; return; }
      if (r.status === 409 && tries > 1) {
        return readJson(TASKS).then(function (cur) {
          if (cur.ok && cur.sha) S.taskSha = cur.sha;
          return pushDoc(doc, message, tries - 1);
        });
      }
      toast("التعديل ما اتحفظش");
    });
  }

  /* ── الأقسام ── */
  var SECTIONS = [
    { key: "apps", name: "تطبيقات ومواقع" },
    { key: "rnd", name: "بحث وتطوير" },
    { key: "projects", name: "مشاريع شغال عليها" },
    { key: "bank", name: "بنك الأسئلة والدراسة" },
    { key: "videos", name: "فيديوهات" },
    { key: "personal", name: "شخصي" },
    { key: "other", name: "باقي المهام" }
  ];
  var SECT = {
    "todo-01MAYD21PWGVH92MPQRV5J7V3M": "projects",
    "todo-01M98CCDBSB93E0W9YMKBRRWRC": "projects",
    "todo-01M98D6P18BV5D1TCQHXBS309R": "projects",
    "todo-01MAWCK8J5CT9JM40Q1GA4VK1K": "projects",
    "todo-01M95SAA8J727KE8QPW5GFT4TP": "projects",
    "todo-01M8QM9YGZT4PQXPS3KA2YVN1J": "projects",
    "todo-01MB1JFGZQQYZKVC7KDWFW5VTB": "projects",
    "todo-01MAZ1FF5HT1FPK86NS9AETM3X": "videos",
    "todo-01MAWCBWJ58BT6N9J3RTRQZ70Q": "videos",
    "todo-01MB65AHR2JZSTWME3ZX16Q5SC": "videos",
    "todo-01MB6CT4CGH3HJE8TAB82BSWNM": "videos",
    "todo-01MB49EKXJS2D4MHMA6F54TA2H": "videos",
    "todo-01MB4Z0T6KGT29VNX8B0R16PK7": "videos",
    "todo-01MAQ802XESJR7TSAP3QF4792K": "bank",
    "todo-01M982C445QHXF7PKX5TBH31EY": "bank",
    "todo-01M986F3QGN4BYXF7X6A92Q2HB": "bank",
    "todo-01M98C3SNYX7JYGFRD48W0MN0Q": "bank",
    "todo-01M9KSVMCK5JCJDNCE206W2BF4": "bank",
    "todo-01MARP66J9P0QPR30TDC6202H0": "bank",
    "todo-01MAW8SZ5954GSKW64N042S6H1": "bank",
    "todo-01MB4RVG6RE4XM1T1CZH9277ST": "apps",
    "todo-01MB50D51V1TDX70AWTDCNE8MC": "apps",
    "todo-01MB513S1QZCAEG9PXBSEF2S0Y": "apps",
    "todo-01MB6J0Y32W4214HH5C1VMA30H": "apps",
    "todo-01MAYE155ZJSK26R10A3895KJ0": "apps",
    "todo-01MB6D1MHYG2KSGVDVWQZZEZWQ": "apps",
    "todo-01MB5499AWZ86TB8XBXKK9P6QQ": "apps",
    "todo-01MB6DTJ6DHXQSZE04BYP171W0": "apps",
    "todo-01M8RVVS8RRM5W6NF924HZKS09": "apps",
    "todo-01M9865DRG41129YEPH409ANCE": "apps",
    "todo-01MB3V7Q7MNSHFEYDP6VKVPFFN": "apps",
    "todo-01MB3YR2ERZ8Z6944BDE0YAX5Q": "apps",
    "todo-01M9E5WCZ1254H8T4NH8TPNFRX": "apps",
    "todo-01M858EJNKASVGSD6PPZDY1GXJ": "apps",
    "todo-01MB4DQAMPKF7DJD655J4BCCWP": "rnd",
    "todo-01M9BAF6BKP12HCNP7G79Q8J0Y": "rnd",
    "todo-01M85H0B069ENW5F01GJT19ZTZ": "rnd",
    "todo-01M8A19QCFAKZW379NFV3XC51Y": "rnd",
    "todo-01M94CMJ8WGH8RXVRNFWMCXBV7": "rnd",
    "todo-01M95RMHRQFC62GJMPW6514MDP": "rnd",
    "todo-01MAMH5JA1SQT52Q736EATBWEB": "rnd",
    "todo-01MB6G565E7G380B4F7GTSNMCT": "rnd",
    "todo-01MASPME877PBFVRSHMMD1HHP8": "personal",
    "todo-01MAW8K115B1KCMDERKXT4Q0MJ": "personal",
    "todo-01MB3PPKA7WP777WXB32ZHQZ1X": "personal",
    "todo-01MA9WV8GX40GM8F7HWT8CK3BS": "personal",
    "todo-01MAVNBE6BJY88EA27NSEPNS4G": "personal"
  };
  function sectionOf(t) { return SECT[t.id] || "other"; }
  function sectName(k) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].key === k) return SECTIONS[i].name;
    return k;
  }

  /* ── المشرف: قرار واحد ── */
  function bossBlock(now) {
    var late = S.tasks.filter(function (t) { return isLate(t, now); });
    if (late.length) {
      var t = sortTasks(late, now)[0];
      return { k: "أهم حاجة دلوقتي", t: t.title, why: (t.owner ? t.owner + " · " : "") + lateText(t.due, now) + (late.length > 1 ? " · وفيه " + (late.length - 1) + " كمان متأخر" : ""), task: t };
    }
    var soon = sortTasks(S.tasks.filter(function (t) { return t.status !== "done" && t.due; }), now)[0];
    if (soon) {
      var d = new Date(soon.due);
      var same = d.toDateString() === new Date(now).toDateString();
      return { k: "اللي جاي", t: soon.title, why: (soon.owner ? soon.owner + " · " : "") + (same ? "النهاردة " + clock(soon.due) : dayName(d) + " · " + clock(soon.due)), task: soon };
    }
    var mine = sortTasks(S.tasks.filter(function (t) { return t.status !== "done" && t.owner === "فتحي"; }), now)[0];
    if (mine) return { k: "أهم حاجة دلوقتي", t: mine.title, why: "مطلوب منك · " + sectName(sectionOf(mine)), task: mine };
    var todo = S.tasks.filter(function (t) { return t.status !== "done"; })[0];
    if (todo) return { k: "أهم حاجة دلوقتي", t: todo.title, why: (todo.owner || "") + " · " + sectName(sectionOf(todo)), task: todo };
    return null;
  }

  function gaugeHtml(now) {
    var mine = S.tasks.filter(function (t) { return t.owner === "فتحي"; });
    var mineDone = mine.filter(function (t) { return t.status === "done"; }).length;
    var total = mine.length;
    var pct = total ? mineDone / total : 0;
    var C = Math.PI * 64;
    var col = pct > 0 ? "var(--ok)" : "var(--line)";
    return '<div class="dgauge">' +
      '<svg viewBox="0 0 160 96" aria-hidden="true">' +
        '<path d="M16 80 A64 64 0 0 1 144 80" fill="none" stroke="var(--line)" stroke-width="11" stroke-linecap="round"/>' +
        '<path d="M16 80 A64 64 0 0 1 144 80" fill="none" stroke="' + col + '" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + (C * pct).toFixed(1) + " " + C.toFixed(1) + '"/>' +
      "</svg>" +
      '<div class="gnum"><b>' + Math.round(pct * 100) + "%</b></div>" +
      '<div class="glabel">خلصت ' + mineDone + " من " + total + " عليك</div></div>";
  }

  function renderBoss(now) {
    var box = $("boss");
    if (!box) return;
    var k = stateKind();
    if (k === "token" || k === "empty" || k === "old" || k === "error" || k === "repo") {
      var t = k === "token" ? "لسه مربوطش المخزن" : k === "repo" ? "اسم الريبو غلط" : k === "old" ? "ملف المهام بشكل قديم" : k === "empty" ? "لسه مفيش بيانات في المخزن" : "مش قادر أقرا البيانات";
      var w = k === "token" ? "اربطه مرة واحدة وهيفضل معاك على أي جهاز." : k === "repo" ? "لازم يبقى بالشكل: اسمك/اسم-الريبو" : k === "old" ? "مش هكتب فوقه — محتاج نظبطه الأول." : k === "empty" ? "المخزن فاضي، مفيش وكلاء ولا مهام." : "جرّب تحديث الصفحة.";
      box.innerHTML = '<div class="boss"><div class="dtext"><span class="k">البداية</span><p class="t">' + esc(t) + '</p><p class="why">' + esc(w) + "</p>" +
        '<div class="act"><button class="btn pri" id="bossConnect" type="button">اربط المخزن</button></div></div></div>';
      var c = $("bossConnect");
      if (c) c.addEventListener("click", function () { openSheet("syncSheet"); });
      return;
    }
    if (k !== "ok") { box.innerHTML = ""; return; }
    var b = bossBlock(now);
    if (!b) {
      box.innerHTML = '<div class="boss"><div class="dtext"><span class="k">دلوقتي</span><p class="t">مفيش مهام</p><p class="why">أول مهمة تضيفها هتبقى أهم حاجة.</p>' +
        '<div class="act"><button class="btn pri" id="bossAdd" type="button">+ مهمة</button></div></div></div>';
      var a = $("bossAdd");
      if (a) a.addEventListener("click", function () { openTask(null); });
      return;
    }
    box.innerHTML = '<div class="boss"><div class="dtext"><span class="k">' + esc(b.k) + '</span><p class="t">' + esc(b.t) + '</p>' +
      '<p class="why">' + esc(b.why) + "</p>" +
      (b.task && b.task.status !== "done" ? '<div class="act"><button class="btn pri" id="bossDone" type="button">علّم خلص</button></div>' : "") +
      "</div>" + gaugeHtml(now) + "</div>";
    var dd = $("bossDone");
    if (dd) dd.addEventListener("click", function () { setStatus(b.task.id, "done"); });
  }

  /* ── قوس الحالة ── */
  function renderCards(now) {
    var box = $("cardsGrid");
    if (!box) return;
    var open = S.tasks.filter(function (t) { return t.status !== "done"; });
    box.innerHTML = SECTIONS.map(function (s) {
      var list = open.filter(function (t) { return sectionOf(t) === s.key; });
      if (!list.length) return "";
      var late = list.filter(function (t) { return isLate(t, now); }).length;
      var doing = list.filter(function (t) { return t.status === "doing"; }).length;
      var todo = list.length - late - doing;
      var mine = list.filter(function (t) { return t.owner === "فتحي"; }).length;
      var w = function (n) { return Math.max(0, Math.round((n / list.length) * 100)); };
      return '<button class="card" type="button" data-s="' + s.key + '">' +
        '<span class="cn">' + esc(s.name) + "</span>" +
        '<span class="cc">' + list.length + "</span>" +
        '<span class="cs">' + (mine ? mine + " عليك" : "كله عند النظام") + (late ? " · " + late + " متأخر" : "") + "</span>" +
        '<span class="cbar"><i class="b-late" style="width:' + w(late) + '%"></i><i class="b-doing" style="width:' + w(doing) + '%"></i><i class="b-todo" style="width:' + w(todo) + '%"></i></span>' +
        "</button>";
    }).join("");
  }

  /* ── الوكلاء ── */
  function renderAgents() {
    var box = $("agentsList");
    if (!box) return;
    var list = (S.agents || []).filter(function (a) { return a && typeof a === "object"; });
    if (!list.length) { box.innerHTML = '<p class="empty">مفيش وكلاء في المخزن.</p>'; return; }
    function row(a) {
      var st = ST_LABEL[a.status] ? a.status : "unknown";
      var what = "";
      if (st === "working") what = String(a.doing || "").replace(/^شغال على:\s*/, "");
      else if (st === "unknown") what = String(a.role || "");
      else what = String(a.role || a.doing || "");
      return '<div class="agent"><span class="dotst ' + st + '"></span><span class="n">' + esc(a.name || a.id) + '</span><span class="w">' + esc(what) + "</span></div>";
    }
    var groups = [
      { k: "working", name: "شغال" },
      { k: "idle", name: "واقف" },
      { k: "blocked", name: "متوقف" },
      { k: "done", name: "خلص" },
      { k: "unknown", name: "مفيش بيانات" }
    ];
    box.innerHTML = groups.map(function (g) {
      var rows = list.filter(function (a) {
        return g.k === "unknown" ? !ST_LABEL[a.status] : a.status === g.k;
      });
      if (!rows.length) return "";
      return '<section class="sec"><h2>' + g.name + ' <span class="c">' + rows.length + "</span></h2>" + rows.map(row).join("") + "</section>";
    }).join("");
  }

  function renderRules() {
    var box = $("rulesList");
    if (!box) return;
    box.innerHTML = S.rules.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("");
    var sec = $("rulesSec");
    if (sec) sec.hidden = !S.rules.length;
  }

  /* ── قايمة المهام (شاشة قسم) ── */
  function viewTasks() {
    var v = S.view;
    var list = sortTasks(S.tasks, nowMs());
    if (v.section === "done") list = list.filter(function (t) { return t.status === "done"; });
    else if (v.section === "all") list = list.filter(function (t) { return t.status !== "done"; });
    else list = list.filter(function (t) { return t.status !== "done" && sectionOf(t) === v.section; });
    return list;
  }

  function taskRow(t, now) {
    var late = isLate(t, now);
    var meta = [];
    if (t.owner) meta.push(esc(t.owner));
    if (t.due) {
      var d = new Date(t.due);
      var same = d.toDateString() === new Date(now).toDateString();
      meta.push((same ? "النهاردة " : dayName(d) + " ") + clock(t.due));
    }
    if (late) meta.push('<span class="lt">' + lateText(t.due, now) + "</span>");
    return '<div class="task ' + (late ? "late " : "") + (t.status === "done" ? "done" : "") + '" data-id="' + esc(t.id) + '">' +
      '<button class="chk" type="button" aria-label="خلص" data-act="toggle">' + (t.status === "done" ? "✓" : "") + "</button>" +
      '<div class="mid" data-act="edit"><p class="ti">' + esc(t.title) + "</p>" +
      (meta.length ? '<p class="meta">' + meta.join(" · ") + "</p>" : "") + "</div>" +
      '<button class="x" type="button" aria-label="امسح" data-act="del">✕</button></div>';
  }

  function renderList(now) {
    var box = $("taskList");
    if (!box) return;
    var list = viewTasks();
    if (S.q) {
      var q = S.q.toLowerCase();
      list = list.filter(function (t) { return (t.title + " " + t.owner + " " + t.note).toLowerCase().indexOf(q) >= 0; });
    }
    var counts = { late: 0, doing: 0, todo: 0, done: 0 };
    list.forEach(function (t) {
      if (t.status === "done") counts.done++;
      else if (isLate(t, now)) counts.late++;
      else if (t.status === "doing") counts.doing++;
      else counts.todo++;
    });
    var fb = $("filters");
    if (fb) {
      var chips = [["all", "الكل", list.length], ["late", "متأخر", counts.late], ["doing", "شغال", counts.doing], ["todo", "لسه", counts.todo]];
      fb.innerHTML = chips.filter(function (c) { return c[2] > 0 || c[0] === "all"; }).map(function (c) {
        return '<button class="fchip" data-f="' + c[0] + '" aria-pressed="' + (S.filter === c[0]) + '">' + c[1] + " " + c[2] + "</button>";
      }).join("");
    }
    if (S.filter !== "all") {
      list = list.filter(function (t) {
        if (S.filter === "late") return isLate(t, now);
        if (S.filter === "doing") return t.status === "doing" && !isLate(t, now);
        if (S.filter === "todo") return t.status !== "done" && !isLate(t, now) && t.status !== "doing";
        return true;
      });
    }
    if (!list.length) {
      box.innerHTML = '<p class="empty">' + (S.q ? "مفيش مهمة بالبحث ده." : "مفيش مهام هنا.") + "</p>";
      return;
    }
    var groups = [
      { k: "late", name: "متأخر", rows: list.filter(function (t) { return t.status !== "done" && isLate(t, now); }) },
      { k: "doing", name: "شغال", rows: list.filter(function (t) { return t.status === "doing" && !isLate(t, now); }) },
      { k: "todo", name: "لسه", rows: list.filter(function (t) { return t.status !== "done" && !isLate(t, now) && t.status !== "doing"; }) },
      { k: "done", name: "خلص", rows: list.filter(function (t) { return t.status === "done"; }) }
    ];
    box.innerHTML = groups.filter(function (g) { return g.rows.length; }).map(function (g) {
      return '<div class="taskgrp"><h3>' + g.name + ' <span>' + g.rows.length + "</span></h3>" +
        g.rows.map(function (t) { return taskRow(t, now); }).join("") + "</div>";
    }).join("");
  }

  function stateKind() {
    var c = cfg();
    if (c && c.token && c.repo && !/[\w.-]+\/[\w.-]+$/.test(c.repo)) return "repo";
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
      box.innerHTML = '<div class="warnbar"><span>التوكن مرفوض — الصفحة مش بتقرا بياناتك.</span><button class="btn" id="fixToken" type="button">حدّث التوكن</button></div>';
    } else if (k === "net") {
      box.innerHTML = '<div class="warnbar"><span>مش قادر أوصل للمخزن.</span><button class="btn" id="retryNet" type="button">جرّب تاني</button></div>';
    } else {
      box.innerHTML = "";
    }
    var b1 = $("fixToken");
    if (b1) b1.addEventListener("click", function () { openSheet("syncSheet"); });
    var b2 = $("retryNet");
    if (b2) b2.addEventListener("click", function () { refresh(); });
  }

  /* ── الشاشات ── */
  function showScreen() {
    var k = stateKind();
    var home = $("homeView"), list = $("listView"), agents = $("agentsView");
    var v = S.view;
    var ok = k === "ok";
    if (home) home.hidden = !(ok && v.kind === "home");
    if (list) list.hidden = !(ok && v.kind === "tasks");
    if (agents) agents.hidden = !(ok && v.kind === "agents");
    if (v.kind === "tasks") {
      $("listTitle").textContent = v.section === "all" ? "كل المهام" : v.section === "done" ? "خلص مؤخرًا" : sectName(v.section);
      $("addBtn").hidden = false;
    }
  }

  function renderAll() {
    var now = nowMs();
    renderState();
    renderBoss(now);
    if (stateKind() === "ok") {
      renderCards(now);
      renderAgents();
      renderRules();
      renderList(now);
    }
    showScreen();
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
        S.tasks = (Array.isArray(td.tasks) ? td.tasks : []).map(normTask).filter(Boolean);
        S.rawDoc = td;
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
    $("tDue").value = t && t.due ? toLocalInput(t.due) : "";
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
    function goHome() { S.view = { kind: "home", section: "all" }; S.q = ""; S.filter = "all"; var qi = $("q"); if (qi) qi.value = ""; renderAll(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    ["backBtn", "backBtn2"].forEach(function (id) {
      var bb = $(id);
      if (bb) bb.addEventListener("click", goHome);
    });
    var grid = $("cardsGrid");
    if (grid) grid.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".card") : null;
      if (!b) return;
      var s2 = b.getAttribute("data-s");
      if (s2 === "agents") S.view = { kind: "agents", section: "all" };
      else S.view = { kind: "tasks", section: s2 };
      S.q = ""; S.filter = "all";
      renderAll();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    var navBtn = $("navBtn"), navSheet = $("navSheet"), navClose = $("navClose");
    if (navBtn) navBtn.addEventListener("click", function () { if (navSheet) navSheet.setAttribute("aria-hidden", "false"); });
    if (navClose) navClose.addEventListener("click", function () { navSheet.setAttribute("aria-hidden", "true"); });
    if (navSheet) {
      navSheet.addEventListener("click", function (e) { if (e.target === navSheet) navSheet.setAttribute("aria-hidden", "true"); });
      [].slice.call(navSheet.querySelectorAll("[data-nav]")).forEach(function (b) {
        b.addEventListener("click", function () {
          var v = b.getAttribute("data-nav");
          S.view = { kind: v === "agents" ? "agents" : "home", section: "all" };
          navSheet.setAttribute("aria-hidden", "true");
          renderAll();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      ["taskSheet", "syncSheet", "setSheet", "navSheet"].forEach(function (id) {
        var el = $(id);
        if (el) el.setAttribute("aria-hidden", "true");
      });
    });

    var hdr = document.querySelector("header");
    var lastY = window.scrollY;
    window.addEventListener("scroll", function () {
      var y = window.scrollY;
      if (!hdr) return;
      if (y > lastY + 6 && y > 60) hdr.classList.add("hide");
      else if (y < lastY - 6) hdr.classList.remove("hide");
      lastY = y;
    }, { passive: true });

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
