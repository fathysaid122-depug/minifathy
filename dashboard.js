/* على مزاجك — لوحة واحدة: الوكلاء · المهام · الأسبوع · القواعد
   كل البيانات من مخزن GitHub: agents.json و tasks.json. مفيش بيانات وهمية. */

(function (root) {
  "use strict";

  var AGENTS = "agents.json";
  var TASKS = "tasks.json";
  var STATE = "state.json";
  var NOTES = "notes.json";
  var RULES = "rules.json";
  var SEED_RULES = [
    "مفيش تسليم على مراحل — نتيجة واحدة لما تخلص.",
    "التحليل والخطة قبل التنفيذ.",
    "مفيش عنصر ملهوش وظيفة.",
    "مفيش كلام عن النسخ.",
    "مش تنفّذ المثال — تنفّذ الأعلى."
  ];
  var GATE = [["rules", "القواعد"], ["skills", "المهارات"], ["design", "الديزاين"], ["persona", "الشخصية"], ["library", "المكتبة"], ["plan", "الخطة"]];
  var ST_LABEL = { working: "شغال", idle: "واقف", blocked: "متوقف", done: "خلص" };
  var T_LABEL = { todo: "لسه", doing: "شغال", done: "خلص" };

  var ACTS = [
    { k: "study", label: "بذاكر", line: "قاعد على الكتب" },
    { k: "code", label: "بكتب كود", line: "في نص الكود" },
    { k: "football", label: "بلعب كورة", line: "على الملعب" },
    { k: "campus", label: "في الجامعة", line: "في الجامعة" },
    { k: "sleep", label: "نايم", line: "نايم" },
    { k: "idle", label: "فاضي", line: "فاضي" }
  ];
  var ACT_HOURS = 3;

  var S = {
    agents: null, state: null, stateSha: null, lastFetchAt: 0,
    notes: [], notesSha: null, rulesList: [], rulesSha: null, noteEdit: null, nq: "", rules: [], reminders: [], files: [],
    tasks: [], taskSha: null, agentsSha: null, oldTasks: false, rawDoc: null,
    filter: "all", q: "", editing: null, loading: true, error: "", weekOff: 0, view: { kind: "home", section: "all" }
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
    if (root.MF_TZ) return root.MF_TZ.clock(d);
    try { return d.toLocaleTimeString("ar-EG-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch (e) { return ""; }
  }
  function dayName(d) {
    if (root.MF_TZ) { try { return root.MF_TZ.formatDay(root.MF_TZ.dateKey(d)); } catch (e) {} }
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
  function dkey(iso) {
    if (!iso) return "";
    if (root.MF_TZ) {
      var k = root.MF_TZ.dateKey(iso);
      if (k) return k;
    }
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function todayKey() { return dkey(new Date().toISOString()); }
  function slotOf(iso) {
    var c = clock(iso);
    if (!c || c === "00:00") return "";
    if (c === "23:59") return "آخر اليوم";
    return c;
  }
  function weekKeys(now) {
    var base = dkey(new Date(now).toISOString());
    var out = [];
    for (var i = 0; i < 7; i++) out.push(root.MF_TZ ? root.MF_TZ.addDaysKey(base, (S.weekOff || 0) * 7 + i) : base);
    return out;
  }
  function weekTasks(now) {
    var keys = weekKeys(now);
    return S.tasks.filter(function (t) { return t.due && keys.indexOf(dkey(t.due)) >= 0; });
  }

  function sectionOf(t) { return SECT[t.id] || "other"; }
  function sectName(k) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].key === k) return SECTIONS[i].name;
    return k;
  }

  /* ── المشرف: قرار واحد ── */
  function skipped() { try { return JSON.parse(localStorage.getItem("mf.skip") || "[]") || []; } catch (e) { return []; } }
  function skipTask(id) {
    var s = skipped(); if (s.indexOf(id) < 0) s.push(id);
    try { localStorage.setItem("mf.skip", JSON.stringify(s.slice(-60))); } catch (e) {}
  }
  function unskipAll() { try { localStorage.removeItem("mf.skip"); } catch (e) {} }

  /* قاعدة القرار: متأخر ← ميعاده النهاردة ← وكيل موقّف ← الأقدم */
  function bossBlock(now) {
    var sk = skipped();
    var open = S.tasks.filter(function (t) { return t.status !== "done" && sk.indexOf(t.id) < 0; });
    var today = dkey(new Date(now).toISOString());
    var byDue = function (a, b) { return new Date(a.due || 8640000000000000) - new Date(b.due || 8640000000000000); };
    var owner = function (t) { return t.owner ? t.owner + " · " : ""; };
    var late = open.filter(function (t) { return isLate(t, now); }).sort(byDue);
    if (late.length) {
      return { k: "متأخر", t: late[0].title, task: late[0],
        why: owner(late[0]) + lateText(late[0].due, now) + (late.length > 1 ? " · وفيه " + (late.length - 1) + " كمان متأخر" : "") };
    }
    var within = open.filter(function (t) { return t.due && new Date(t.due).getTime() - now <= 24 * 3600 * 1000 && !isLate(t, now); }).sort(byDue);
    if (within.length) return { k: "ميعاده خلال ٢٤ ساعة", t: within[0].title, task: within[0], why: owner(within[0]) + clock(within[0].due) + " · تذكير" };
    var tod = open.filter(function (t) { return t.due && dkey(t.due) === today; }).sort(byDue);
    if (tod.length) return { k: "ميعاده النهاردة", t: tod[0].title, task: tod[0], why: owner(tod[0]) + "النهاردة " + clock(tod[0].due) };
    var bl = (S.agents || []).filter(function (a) { return a && a.status === "blocked"; }).map(function (a) { return a.name || a.id; });
    var stop = open.filter(function (t) { return bl.indexOf(t.owner) >= 0; });
    if (stop.length) return { k: "وكيل موقّف", t: stop[0].title, task: stop[0], why: "مستني " + (stop[0].owner || "وكيل") + " — موقّف" };
    var rest = open.slice().sort(byDue);
    if (rest.length) {
      var r = rest[0];
      return { k: "الأقدم", t: r.title, task: r,
        why: owner(r) + (r.due ? dayName(new Date(r.due)) + " · " + clock(r.due) : sectName(sectionOf(r))) };
    }
    return null;
  }

  function actLabel(k) {
    for (var i = 0; i < ACTS.length; i++) if (ACTS[i].k === k) return ACTS[i].label;
    return "";
  }
  function activityNow(now) {
    var st = S.state;
    if (!st || !st.activity || st.activity === "auto" || !st.set_at) return null;
    var t = Date.parse(st.set_at);
    if (!isFinite(t)) return null;
    if (now - t > ACT_HOURS * 3600 * 1000) return null;
    var mins = Math.max(0, Math.round((now - t) / 60000));
    return { k: st.activity, label: st.activity_label || actLabel(st.activity), mins: mins, ago: mins < 1 ? "دلوقتي" : "من " + (mins < 60 ? mins + " دقيقة" : Math.round(mins / 60) + " ساعة") };
  }
  function stateDoc() {
    var s = S.state && typeof S.state === "object" ? S.state : {};
    return { activity: s.activity || "auto", activity_label: s.activity_label || "تلقائي", set_at: s.set_at || "", timer: s.timer || null };
  }
  function saveState(msg) {
    var doc = stateDoc();
    S.state = doc;
    writeJson(STATE, doc, S.stateSha, msg).then(function (r) {
      if (r.ok) { if (r.sha) S.stateSha = r.sha; }
      else toast("ما اتحفظش — جرّب تاني");
      renderAll();
    });
    renderAll();
  }
  function setActivity(k) {
    var doc = stateDoc();
    doc.activity = k;
    doc.activity_label = k === "auto" ? "تلقائي" : actLabel(k);
    doc.set_at = new Date().toISOString();
    S.state = doc;
    saveState("حالة: " + doc.activity_label);
  }

  /* ── التايمر: محسوب من end_at مش بعدّاد ── */
  function timerGet() {
    var t = S.state && S.state.timer;
    return t && t.end_at ? t : null;
  }
  function timerLeft(t, now) {
    if (!t) return 0;
    if (t.paused) return Math.max(0, Number(t.remaining_ms) || 0);
    if (t.mode === "countup") return Math.max(0, now - Date.parse(t.start_at));
    return Math.max(0, Date.parse(t.end_at) - now);
  }
  function fmtDur(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? "0" + m : m) + ":" + (r < 10 ? "0" + r : r);
  }
  function timerStart(mins, label, taskId) {
    var now = Date.now();
    var doc = stateDoc();
    doc.timer = {
      label: label || "تايمر",
      start_at: new Date(now).toISOString(),
      end_at: new Date(now + mins * 60000).toISOString(),
      mode: "countdown",
      task_id: taskId || "",
      paused: false,
      remaining_ms: 0,
      notified: false
    };
    S.state = doc;
    saveState("تايمر: بدأ " + doc.timer.label);
    startTick();
  }
  function timerPatch(patch, msg) {
    var doc = stateDoc();
    if (!doc.timer) return;
    Object.keys(patch).forEach(function (k) { doc.timer[k] = patch[k]; });
    S.state = doc;
    saveState(msg || "تايمر: تعديل");
  }
  function timerPause() {
    var t = timerGet();
    if (!t) return;
    if (t.paused) {
      timerPatch({ paused: false, end_at: new Date(Date.now() + (Number(t.remaining_ms) || 0)).toISOString() }, "تايمر: كمّل");
      startTick();
    } else {
      timerPatch({ paused: true, remaining_ms: timerLeft(t, Date.now()) }, "تايمر: وقف");
      stopTick();
    }
  }
  function timerAdd(mins) {
    var t = timerGet();
    if (!t) return;
    if (t.paused) timerPatch({ remaining_ms: (Number(t.remaining_ms) || 0) + mins * 60000 }, "تايمر: +" + mins);
    else timerPatch({ end_at: new Date(Date.parse(t.end_at) + mins * 60000).toISOString() }, "تايمر: +" + mins);
  }
  function timerSpent(t, now) {
    var start = Date.parse(t.start_at);
    if (!isFinite(start)) return 0;
    return Math.max(0, Math.min(now, Date.parse(t.end_at) || now) - start);
  }
  function timerFinish(undoMs) {
    var t = timerGet();
    if (!t) return;
    var now = Date.now();
    var spent = timerSpent(t, now);
    var doc = stateDoc();
    doc.timer = null;
    S.state = doc;
    if (t.task_id) {
      var task = S.tasks.filter(function (x) { return x.id === t.task_id; })[0];
      if (task) {
        task.spent_ms = (Number(task.spent_ms) || 0) + spent;
        task.updated_at = new Date().toISOString();
        saveTasks("مهام: وقت " + Math.round(spent / 60000) + "د على " + task.title.slice(0, 30));
      }
    }
    saveState("تايمر: خلص " + t.label);
    S.lastTimer = { label: t.label, ms: spent, at: now };
    toast("خلص — " + fmtDur(spent));
    if (undoMs) {
      S.timerUndo = setTimeout(function () { S.lastTimer = null; renderAll(); }, undoMs);
    }
  }
  function timerAtZero() {
    var t = timerGet();
    if (!t || t.notified) return;
    if (timerLeft(t, Date.now()) > 0) return;
    timerPatch({ notified: true, paused: true, remaining_ms: 0 }, "تايمر: وصل للصفر");
    stopTick();
    if ("Notification" in root && Notification.permission === "granted") {
      try { new Notification("خلص وقت " + t.label, { body: fmtDur(timerSpent(t, Date.now())) + " — خد استراحة ٥ دقايق", tag: "mf-timer" }); } catch (e) {}
    }
    renderAll();
  }

  var tickHandle = null;
  function stopTick() { if (tickHandle) { clearInterval(tickHandle); tickHandle = null; } }
  function startTick() {
    stopTick();
    tickHandle = setInterval(function () {
      var t = timerGet();
      if (!t) { stopTick(); return; }
      paintTimer();
      timerAtZero();
    }, 1000);
  }
  function paintTimer() {
    var t = timerGet();
    var box = $("timerCard");
    if (!box || !t) return;
    var now = Date.now();
    var left = timerLeft(t, now);
    var total = Math.max(1, Date.parse(t.end_at) - Date.parse(t.start_at));
    var pct = t.mode === "countup" ? Math.min(100, (left / total) * 100) : Math.min(100, ((total - left) / total) * 100);
    var num = box.querySelector(".tnum");
    if (num) { num.textContent = fmtDur(left); num.className = "tnum" + (t.paused ? " paused" : ""); }
    var fill = box.querySelector(".tfill");
    if (fill) fill.style.width = pct.toFixed(1) + "%";
    var ch = box.querySelector(".tchar");
    if (ch) ch.style.insetInlineStart = "calc(" + pct.toFixed(1) + "% - 13px)";
  }
  function cairoHour(now) {
    if (root.MF_TZ) return root.MF_TZ.parts(now).h;
    return new Date(now).getHours();
  }

  function moodOf(now) {
    var open = S.tasks.filter(function (t) { return t.status !== "done"; });
    var late = open.filter(function (t) { return isLate(t, now); });
    var tk = todayKey();
    var todayTasks = open.filter(function (t) { return t.due && dkey(t.due) === tk; });
    var doneToday = S.tasks.filter(function (t) { return t.status === "done" && t.updated_at && dkey(t.updated_at) === tk; });
    var one = function (n) { return n === 1 ? "مهمة واحدة" : n + " مهام"; };
    var soon = open.filter(function (t) { return t.due && new Date(t.due).getTime() - now <= 24 * 3600 * 1000; });
    var h = cairoHour(now);
    if (late.length >= 3 || soon.length) return { k: "مضغوط", line: late.length >= 3 ? "فاضل " + one(late.length) + " متأخرة" : one(soon.length) + " ميعادها خلال ٢٤ ساعة", tone: "bad" };
    if (late.length) return { k: "مضغوط", line: "فاضل " + one(late.length) + " متأخرة", tone: "bad" };
    if (!open.length) return doneToday.length ? { k: "مرتاح", line: "خلصت " + one(doneToday.length) + " النهاردة", tone: "ok" } : { k: "فاضي", line: "مفيش حاجة عليك", tone: "" };
    if (h >= 0 && h < 6 && !todayTasks.length) return { k: "نايم", line: "مفيش ميعاد قبل الصبح", tone: "" };
    if (todayTasks.length) return { k: "شغال", line: "فاضل " + one(todayTasks.length) + " النهاردة", tone: "work" };
    if (open.length) return { k: "شغال", line: "فاضل " + one(open.length) + " من غير ميعاد", tone: "work" };
    return { k: "فاضي", line: "مفيش حاجة عليك", tone: "" };
  }

  function renderMood(now) {
    var box = $("moodBar");
    if (!box) return;
    if (stateKind() !== "ok") { box.innerHTML = ""; return; }
    var m = moodOf(now);
    box.className = "moodbar " + m.tone;
    box.innerHTML = '<span class="dot"></span><b>' + esc(m.k) + '</b><span>· ' + esc(m.line) + "</span>";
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

  function persona() {
    return '<svg class="who" viewBox="0 0 48 48" aria-hidden="true">' +
      '<circle cx="24" cy="15" r="7.6" fill="none" stroke="currentColor" stroke-width="2.6"/>' +
      '<path d="M9 41c0-8.4 6.9-13.4 15-13.4S39 32.6 39 41" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
  }
  function bigState(o) {
    return '<div class="bigstate">' + (o.spin ? '<div class="spin"></div>' : o.persona ? persona() : "") +
      '<p class="l1">' + esc(o.t) + "</p>" + (o.w ? '<p class="l2">' + esc(o.w) + "</p>" : "") +
      (o.btn ? '<div class="act"><button class="btn pri" id="' + o.btn.id + '" type="button">' + esc(o.btn.label) + "</button></div>" : "") +
      "</div>";
  }

  function statusNow(now) {
    var act = activityNow(now);
    if (act) return { k: act.label, line: act.ago, tone: "work", act: act };
    var m = moodOf(now);
    var b = bossBlock(now);
    var tone = m.k === "مضغوط" ? "bad" : m.k === "شغال" ? "work" : m.k === "مرتاح" ? "ok" : "dim";
    return { k: m.k, line: b ? b.t : "مفيش حاجة عليك", tone: tone, mood: m };
  }

  function renderTimer(now) {
    var box = $("timerCard");
    if (!box) return;
    if (stateKind() !== "ok") { box.innerHTML = ""; stopTick(); return; }
    var t = timerGet();
    if (!t) {
      stopTick();
      var lt = S.lastTimer;
      box.innerHTML = (lt
        ? '<div class="tm"><p class="tdone">خلص ' + esc(lt.label) + " — " + fmtDur(lt.ms) + "</p>" +
          '<div class="tmeta"><button class="tbtn pri" id="tmBreak" type="button">استراحة ٥ دقايق</button>' +
          '<button class="tbtn" id="tmNew2" type="button">تايمر جديد</button></div></div>'
        : '<div class="tm"><div class="tmeta" style="justify-content:space-between"><span>مفيش تايمر شغال</span>' +
          '<button class="tbtn pri" id="tmNew" type="button">ابدأ تايمر</button></div></div>');
      var n1 = $("tmNew") || $("tmNew2");
      if (n1) n1.addEventListener("click", function () { openTimerSheet(); });
      var bk = $("tmBreak");
      if (bk) bk.addEventListener("click", function () { timerStart(5, "استراحة", ""); });
      return;
    }
    var left = timerLeft(t, now);
    var total = Math.max(1, Date.parse(t.end_at) - Date.parse(t.start_at));
    var pct = t.mode === "countup" ? Math.min(100, (left / total) * 100) : Math.min(100, ((total - left) / total) * 100);
    var task = t.task_id ? S.tasks.filter(function (x) { return x.id === t.task_id; })[0] : null;
    box.innerHTML = '<div class="tm" id="tmBox">' +
      '<p class="tlab">' + esc(t.label) + (task ? " · " + esc(task.title) : "") + "</p>" +
      '<p class="tnum' + (t.paused ? " paused" : "") + '">' + fmtDur(left) + "</p>" +
      '<div class="track"><span class="tline"></span><span class="tfill" style="width:' + pct.toFixed(1) + '%"></span>' +
      '<img class="tchar" src="icons/icon-192.png" alt="" style="inset-inline-start:calc(' + pct.toFixed(1) + '% - 13px)"></div>' +
      '<div class="tmeta"><button class="tbtn" id="tmToggle" type="button">' + (t.paused ? "كمّل" : "وقف") + "</button>" +
      '<button class="tbtn" id="tmPlus" type="button">+٥ دقايق</button>' +
      '<button class="tbtn" id="tmEnd" type="button">خلّص</button></div>' +
      '<p class="thint">تاپ = وقف/كمّل · ضغط طويل = خلّص · سحب لفوق = +٥ دقايق</p></div>';
    var tg = $("tmToggle");
    if (tg) tg.addEventListener("click", timerPause);
    var pl = $("tmPlus");
    if (pl) pl.addEventListener("click", function () { timerAdd(5); });
    var en = $("tmEnd");
    if (en) en.addEventListener("click", function () { timerFinish(6000); });
    var tb = $("tmBox");
    if (tb && !tb._wired) {
      tb._wired = true;
      var pressTimer = null, startY = 0, longFired = false;
      tb.addEventListener("pointerdown", function (e) {
        if (e.target.closest("button")) return;
        longFired = false; startY = e.clientY;
        pressTimer = setTimeout(function () { longFired = true; timerFinish(6000); }, 700);
      });
      tb.addEventListener("pointerup", function (e) {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
        if (longFired || e.target.closest("button")) return;
        var dy = startY - e.clientY;
        if (dy > 50) { timerAdd(5); toast("+٥ دقايق"); return; }
        if (Math.abs(dy) < 20) timerPause();
      });
      tb.addEventListener("pointercancel", function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } });
    }
    if (!t.paused) startTick(); else stopTick();
  }

  function openTimerSheet() {
    var sel = $("tmTask");
    if (sel) {
      var open = S.tasks.filter(function (t) { return t.status !== "done"; }).slice(0, 60);
      sel.innerHTML = '<option value="">بدون مهمة</option>' + open.map(function (t) {
        return '<option value="' + esc(t.id) + '">' + esc(t.title.slice(0, 50)) + "</option>";
      }).join("");
    }
    var pr = $("tmPresets");
    if (pr && !pr._filled) {
      pr._filled = true;
      pr.innerHTML = [15, 25, 45, 60].map(function (m) { return '<button type="button" data-min="' + m + '">' + m + " دقيقة</button>"; }).join("");
      pr.addEventListener("click", function (e) {
        var b = e.target.closest("[data-min]");
        if (b) $("tmMins").value = b.getAttribute("data-min");
      });
    }
    $("tmMsg").textContent = "";
    openSheet("timerSheet");
  }

  function renderWidget(now) {
    var box = $("widgetCard");
    if (!box) return;
    if (stateKind() !== "ok") { box.innerHTML = ""; return; }
    var s = statusNow(now);
    var upd = S.lastFetchAt ? "آخر تحديث " + clock(S.lastFetchAt) : "";
    box.innerHTML = '<div class="wcard ' + s.tone + '">' +
      '<img class="wimg" src="icons/icon-192.png" alt="">' +
      '<div class="wbody"><p class="wstate">' + esc(s.k) + "</p>" +
      '<p class="wline">' + esc(s.line) + "</p>" +
      '<div class="wfoot">' + actChip(now) + (upd ? '<span class="wupd">' + esc(upd) + "</span>" : "") + "</div></div></div>";
    bindAct();
  }

  function actChip(now) {
    var a = activityNow(now);
    return '<button class="actchip" id="actOpen" type="button">أنا دلوقتي: <b>' + esc(a ? a.label : "تلقائي") + "</b></button>";
  }

  function renderBoss(now) {
    var box = $("boss");
    if (!box) return;
    var k = stateKind();
    if (k !== "ok") {
      var o;
      if (k === "loading") o = { spin: 1, t: "بجيب بياناتك", w: "لحظة واحدة…" };
      else if (k === "token") o = { persona: 1, t: "لسه مربوطش المخزن", w: "اربطه مرة واحدة وهيفضل معاك على أي جهاز.", btn: { id: "bossConnect", label: "اربط المخزن" } };
      else if (k === "auth") o = { persona: 1, t: "التوكن مرفوض", w: "الصفحة مش بتقرا بياناتك — التوكن مش شغال.", btn: { id: "bossConnect", label: "حدّث التوكن" } };
      else if (k === "repo") o = { persona: 1, t: "اسم الريبو غلط", w: "لازم يبقى بالشكل: اسمك/اسم-الريبو", btn: { id: "bossConnect", label: "عدّل الريبو" } };
      else if (k === "empty") o = { persona: 1, t: "المخزن فاضي", w: "مفيش وكلاء ولا مهام فيه لسه.", btn: { id: "bossConnect", label: "افتح الإعدادات" } };
      else if (k === "old") o = { persona: 1, t: "ملف المهام بشكل قديم", w: "مش هكتب فوقه — محتاج نظبطه الأول.", btn: { id: "bossConnect", label: "افتح الإعدادات" } };
      else o = { persona: 1, t: "مش قادر أقرا البيانات", w: k === "net" ? "النت أو المخزن مش بيرد." : "حصل خطأ في القراءة.", btn: { id: "bossRetry", label: "جرّب تاني" } };
      box.innerHTML = bigState(o);
      var c = $("bossConnect");
      if (c) c.addEventListener("click", function () { openSheet("syncSheet"); });
      var rb = $("bossRetry");
      if (rb) rb.addEventListener("click", function () { refresh(); });
      return;
    }
    var b = bossBlock(now);
    if (!b) {
      var anyOpen = S.tasks.filter(function (t) { return t.status !== "done"; }).length;
      box.innerHTML = '<div class="boss"><div class="dtext">' +
        '<p class="t">' + (anyOpen ? "كل حاجة مأجّلة" : "مفيش مهام") + "</p>" +
        '<p class="why">' + (anyOpen ? "أخّرت كل المهام — رجّعهم عشان القرار يشتغل." : "أول مهمة تضيفها هتبقى أهم حاجة.") + "</p>" +
        '<div class="act">' + (anyOpen
          ? '<button class="btn" id="bossUnskip" type="button">رجّعهم</button>'
          : '<button class="btn pri" id="bossAdd" type="button">+ مهمة</button>') + "</div>" +
        '<p class="rule">القرار: متأخر ← ميعاد خلال ٢٤ ساعة ← ميعاد النهاردة ← وكيل موقّف ← الأقدم</p>' +
        "</div>" + gaugeHtml(now) + "</div>";
      var a2 = $("bossAdd");
      if (a2) a2.addEventListener("click", function () { openTask(null); });
      var us = $("bossUnskip");
      if (us) us.addEventListener("click", function () { unskipAll(); renderAll(); });
      return;
    }
    var started = b.task && b.task.status === "doing";
    var late = b.task && isLate(b.task, now);
    var soon = b.task && b.task.due && (new Date(b.task.due).getTime() - now) <= 24 * 3600 * 1000;
    box.innerHTML = '<div class="boss"><div class="dtext">' +
      '<span class="k">' + esc(b.k) + '</span><p class="t">' + esc(b.t) + '</p>' +
      '<p class="why">' + esc(b.why) + (soon || late ? ' · <span class="remtag">تذكير</span>' : "") +
      (b.task && b.task.postpone ? ' · <span class="pp">اتأجلت ' + b.task.postpone + "×</span>" : "") + "</p>" +
      '<div class="act" id="bossAct">' +
        (started
          ? '<button class="btn pri" id="bossDone" type="button">خلص</button>'
          : '<button class="btn pri" id="bossStart" type="button">ابدأ</button><button class="btn" id="bossDone2" type="button">خلص</button>') +
        '<button class="btn" id="bossSkip" type="button">مش دلوقتي</button>' +
      "</div>" +
      '<p class="rule">القرار: متأخر ← ميعاد خلال ٢٤ ساعة ← ميعاد النهاردة ← وكيل موقّف ← الأقدم</p>' +
      "</div>" + gaugeHtml(now) + "</div>";
    var st1 = $("bossStart");
    if (st1) st1.addEventListener("click", function () { setStatus(b.task.id, "doing"); });
    var dn = $("bossDone") || $("bossDone2");
    if (dn) dn.addEventListener("click", function () { setStatus(b.task.id, "done"); });
    var sk = $("bossSkip");
    if (sk) sk.addEventListener("click", function () { showReasons(b.task.id); });
  }

  function showReasons(id) {
    var box = $("bossAct");
    if (!box) return;
    box.innerHTML = '<span class="rlab">ليه؟</span>' +
      ["مش مستعد", "محتاج حاجة", "مش النهاردة"].map(function (r, i) {
        return '<button class="btn rbtn" type="button" data-reason="' + i + '">' + r + "</button>";
      }).join("") + '<button class="btn" id="reasonCancel" type="button">إلغاء</button>';
    var t = S.tasks.filter(function (x) { return x.id === id; })[0];
    [].slice.call(box.querySelectorAll("[data-reason]")).forEach(function (b) {
      b.addEventListener("click", function () {
        var r = b.textContent;
        if (t) {
          t.postpone = (t.postpone || 0) + 1;
          t.last_reason = r;
          t.updated_at = new Date().toISOString();
          saveTasks("مهام: تأجيل " + t.title.slice(0, 30) + " — " + r);
        }
        skipTask(id);
        renderAll();
        toast("أخّرتها: " + r);
      });
    });
    var cc = $("reasonCancel");
    if (cc) cc.addEventListener("click", function () { renderAll(); });
  }

  function bindAct() {
    var b = $("actOpen");
    if (b) b.addEventListener("click", function () { openSheet("actSheet"); });
  }

  function fillActSheet(now) {
    var box = $("actOpts");
    if (!box) return;
    var cur = S.state && S.state.activity ? S.state.activity : "auto";
    var a = activityNow(now);
    box.innerHTML = ACTS.map(function (x) {
      return '<button class="navrow' + (cur === x.k ? " on" : "") + '" type="button" data-act="' + x.k + '">' + esc(x.label) + "</button>";
    }).join("") + '<button class="navrow' + (cur === "auto" ? " on" : "") + '" type="button" data-act="auto">تلقائي (يرجع للمهام)</button>';
    var note = $("actNote");
    if (note) note.textContent = a ? "محدد " + a.ago + " — بيرجع للمهام لوحده بعد ٣ ساعات." : "مفيش اختيار شغال دلوقتي — الموقع بيعرض المهام.";
    [].slice.call(box.querySelectorAll("[data-act]")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        setActivity(btn.getAttribute("data-act"));
        closeSheet("actSheet");
      });
    });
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
      var mineTxt = mine ? "<b>" + mine + " عليك</b>" : "كله عند النظام";
      var sysTxt = (mine && list.length - mine) ? " · " + (list.length - mine) + " عند النظام" : "";
      var lateTxt = late ? ' · <i>' + late + " متأخر</i>" : "";
      return '<button class="card" type="button" data-s="' + s.key + '">' +
        '<span class="cn">' + esc(s.name) + "</span>" +
        '<span class="cc">' + list.length + "</span>" +
        '<span class="cs">' + mineTxt + sysTxt + lateTxt + "</span>" +
        "</button>";
    }).join("");
  }

  /* ── الوكلاء ── */
  function renderWeek(now) {
    var box = $("weekList");
    if (!box) return;
    var keys = weekKeys(now);
    var range = $("wkRange");
    if (range) {
      var f = function (k) { return root.MF_TZ ? root.MF_TZ.formatDay(k) : k; };
      range.textContent = f(keys[0]) + " — " + f(keys[6]);
    }
    var all = S.tasks.filter(function (t) { return t.due && dkey(t.due); });
    var total = 0;
    var html = keys.map(function (k) {
      var list = all.filter(function (t) { return dkey(t.due) === k; });
      if (!list.length) return "";
      total += list.length;
      var timed = list.filter(function (t) { return slotOf(t.due) && slotOf(t.due) !== "آخر اليوم"; })
        .sort(function (a, b) { return new Date(a.due) - new Date(b.due); });
      var last = list.filter(function (t) { return slotOf(t.due) === "آخر اليوم"; });
      var none = list.filter(function (t) { return !slotOf(t.due); });
      var row = function (t) {
        var late = isLate(t, now);
        return '<button class="wev ' + (late ? "late " : "") + (t.status === "done" ? "done" : "") + '" type="button" data-wid="' + esc(t.id) + '">' +
          '<span class="h">' + esc(slotOf(t.due) || "من غير وقت") + "</span>" +
          '<span class="ti">' + esc(t.title) + "</span></button>";
      };
      var body = timed.map(row).join("") + last.map(row).join("");
      if (none.length) body += '<h4 class="wsub">من غير وقت</h4>' + none.map(row).join("");
      return '<div class="wday"><h3><span class="t">' + esc(root.MF_TZ ? root.MF_TZ.formatDay(k) : k) + "</span> · " + list.length + "</h3>" + body + "</div>";
    }).join("");
    if (!total) {
      var anyDated = S.tasks.some(function (t) { return t.due; });
      box.innerHTML = '<div class="bigstate"><p class="l1">الأسبوع فاضي</p><p class="l2">' +
        (anyDated ? "مفيش مهام بميعاد في الأسبوع ده — جرّب الأسبوع اللي بعده." : "مفيش مهام ليها ميعاد — حدد ميعاد لأي مهمة وهتظهر هنا.") + "</p>" +
        '<div class="act">' + (anyDated ? "" : '<button class="btn pri" id="wkGoTasks" type="button">المهام</button>') +
        '<button class="btn' + (anyDated ? " pri" : "") + '" id="wkAdd" type="button">+ مهمة</button></div></div>';
      var a = $("wkAdd");
      if (a) a.addEventListener("click", function () { openTask(null); });
      var g = $("wkGoTasks");
      if (g) g.addEventListener("click", function () { S.view = { kind: "tasks", section: "all" }; S.filter = "all"; renderAll(); window.scrollTo({ top: 0, behavior: "smooth" }); });
      return;
    }
    box.innerHTML = html;
  }

  /* آخر دقيقة في يوم القاهرة، متخزنة بعته على UTC صح مهما كان توقيت الجهاز */
  function cairoEndOfToday() {
    var t = root.MF_TZ;
    if (!t || !t.isoLocal) { var d0 = new Date(); d0.setHours(23, 59, 0, 0); return d0.toISOString(); }
    var nowMs2 = Date.now();
    var nextKey = t.addDaysKey(t.dateKey(nowMs2), 1);
    var off = t.offsetText(nowMs2);
    var ms = Date.parse(nextKey + "T00:00:00" + off) - 60000;
    var out = t.isoLocal(ms);
    return out || new Date(ms).toISOString();
  }

  function lsGet(k, def) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v === null ? def : v; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* تذكير = مهمة ميعادها في الـ٢٤ ساعة الجاية أو فات. مرة واحدة لكل مهمة، وبيتشال لو خلصت أو اتأجلت. */
  function reminderList(now) {
    var soon = now + 24 * 3600 * 1000;
    var muted = lsGet("mf.muted", {});
    return S.tasks.filter(function (t) {
      if (t.status === "done" || !t.due) return false;
      var due = new Date(t.due).getTime();
      if (!isFinite(due) || due > soon) return false;
      return muted[t.id] !== t.due;
    }).sort(function (a, b) { return new Date(a.due) - new Date(b.due); });
  }

  function renderReminders(now) {
    var box = $("remSec");
    if (!box) return;
    if (stateKind() !== "ok") { box.innerHTML = ""; return; }
    var list = reminderList(now);
    var ask = ("Notification" in root) && Notification.permission === "default";
    if (!list.length && !ask) { box.innerHTML = ""; return; }
    var rows = list.map(function (t) {
      var late = isLate(t, now);
      return '<div class="rem"><span class="rt">' + esc(t.title) + '</span>' +
        '<span class="rw">' + (late ? lateText(t.due, now) : clock(t.due)) + "</span>" +
        '<button type="button" data-rem="done" data-id="' + esc(t.id) + '">خلص</button>' +
        '<button type="button" data-rem="mute" data-id="' + esc(t.id) + '">بعدين</button></div>';
    }).join("");
    box.innerHTML = '<section class="sec"><h2>تذكيرات <span class="c">' + list.length + "</span></h2>" + rows +
      (ask ? '<button class="btn" id="askNotify" type="button">فعّل إشعارات المتصفح</button>' : "") + "</section>";
    var an = $("askNotify");
    if (an) an.addEventListener("click", function () {
      try {
        Notification.requestPermission().then(function () { renderAll(); }).catch(function () {});
      } catch (e) {}
    });
  }

  function notifyDue(now) {
    if (!("Notification" in root) || Notification.permission !== "granted") return;
    var seen = lsGet("mf.notified", {});
    var changed = false;
    reminderList(now).forEach(function (t) {
      if (seen[t.id] === t.due) return;
      try {
        new Notification("تذكير: " + t.title, { body: clock(t.due) + " · " + sectName(sectionOf(t)), tag: t.id });
      } catch (e) {}
      seen[t.id] = t.due; changed = true;
    });
    if (changed) lsSet("mf.notified", seen);
  }

  function renderWeekEntry(now) {
    var box = $("weekEntry");
    if (!box) return;
    if (stateKind() !== "ok") { box.innerHTML = ""; return; }
    var n = weekTasks(now).filter(function (t) { return t.status !== "done"; }).length;
    box.innerHTML = '<button class="weekbar" id="weekOpen" type="button"><span class="k">الأسبوع</span>' +
      '<span class="n">' + (n ? n + " مهمة الأسبوع ده" : "الأسبوع فاضي") + '</span><span class="a">افتح ›</span></button>';
    var b = $("weekOpen");
    if (b) b.addEventListener("click", function () { S.view = { kind: "week", section: "all" }; S.weekOff = 0; renderAll(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  }

  function saveNotes(msg) {
    var doc = { updated_at: new Date().toISOString(), notes: S.notes };
    writeJson(NOTES, doc, S.notesSha, msg).then(function (r) {
      if (r.ok) { if (r.sha) S.notesSha = r.sha; toast("اتحفظ"); }
      else toast("ما اتحفظش — جرّب تاني");
    });
  }
  function saveRules(msg) {
    var doc = { updated_at: new Date().toISOString(), rules: S.rulesList };
    writeJson(RULES, doc, S.rulesSha, msg).then(function (r) {
      if (r.ok) { if (r.sha) S.rulesSha = r.sha; toast("اتحفظ"); }
      else toast("ما اتحفظش — جرّب تاني");
    });
  }

  function renderNotes(now) {
    var box = $("notesList");
    if (!box) return;
    var list = S.notes.slice().sort(function (a, b) {
      return new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0);
    });
    if (S.nq) {
      var q = S.nq.toLowerCase();
      list = list.filter(function (n) { return ((n.title || "") + " " + (n.text || "") + " " + (n.subject || "")).toLowerCase().indexOf(q) >= 0; });
    }
    if (!list.length) {
      box.innerHTML = '<p class="empty">' + (S.nq ? "مفيش نوت بالبحث ده." : "لسه مفيش نوتس — اكتب نوت في السطر فوق.") + "</p>";
      return;
    }
    box.innerHTML = list.map(function (n) {
      var meta = [];
      if (n.subject) meta.push(esc(n.subject));
      var when = n.updated_at || n.created_at;
      if (when) meta.push(esc(dayName(new Date(when))));
      return '<div class="note2" data-note="' + esc(n.id) + '"><p class="nt">' + esc(n.title || "(بدون عنوان)") + "</p>" +
        (n.text ? '<p class="nx">' + esc(n.text) + "</p>" : "") +
        (meta.length ? '<p class="nm">' + meta.join(" · ") + "</p>" : "") + "</div>";
    }).join("");
  }

  function openNote(n) {
    S.noteEdit = n || null;
    $("noteTitleLabel").textContent = n ? "تعديل نوت" : "نوت جديدة";
    $("nTitle").value = n ? (n.title || "") : "";
    $("nText").value = n ? (n.text || "") : "";
    $("nSubject").value = n ? (n.subject || "") : "";
    $("noteDel").hidden = !n;
    $("noteMsg").textContent = "";
    openSheet("noteSheet");
    setTimeout(function () { $("nTitle").focus(); }, 100);
  }

  function saveNoteForm() {
    var title = $("nTitle").value.trim();
    var text = $("nText").value.trim();
    var subj = $("nSubject").value.trim();
    if (!title && !text) { $("noteMsg").textContent = "اكتب عنوان أو نص."; $("noteMsg").className = "note bad"; return; }
    var nowIso = new Date().toISOString();
    if (S.noteEdit) {
      var n = S.notes.filter(function (x) { return x.id === S.noteEdit.id; })[0];
      if (n) { n.title = title || (text.slice(0, 40)); n.text = text; n.subject = subj; n.updated_at = nowIso; }
    } else {
      S.notes.push({ id: "n" + Date.now().toString(36), title: title || text.slice(0, 40), text: text, subject: subj, created_at: nowIso, updated_at: nowIso });
    }
    saveNotes("نوتس: " + (S.noteEdit ? "تعديل " : "إضافة ") + (title || text).slice(0, 40));
    closeSheet("noteSheet");
    S.noteEdit = null;
    renderAll();
  }

  function renderRules2() {
    var box = $("rulesList2");
    if (!box) return;
    if (!S.rulesList.length) {
      box.innerHTML = '<p class="empty">لسه مفيش قواعد محفوظة. الخمس قواعد اللي اتعلمتها من تصحيحك:</p>' +
        SEED_RULES.map(function (r) { return '<div class="rule2"><p class="rtx">' + esc(r) + '</p><p class="rmeta">مقترحة — لسه مش محفوظة</p></div>'; }).join("") +
        '<button class="btn pri" id="seedRules" type="button">احفظهم في المخزن</button>';
      var s = $("seedRules");
      if (s) s.addEventListener("click", function () {
        var today = dkey(new Date().toISOString());
        S.rulesList = SEED_RULES.map(function (r, i) {
          return { id: "r" + (Date.now() + i).toString(36), text: r, source: "تصحيح من فتحي", from: "مراجعات الموقع", date: today };
        });
        saveRules("قواعد: الخمس قواعد الأولى");
        renderAll();
      });
      return;
    }
    box.innerHTML = S.rulesList.map(function (r, i) {
      var meta = [r.source || "", r.date || "", r.from ? "اتعلمتها من " + r.from : ""].filter(Boolean).map(esc).join(" · ");
      return '<div class="rule2" data-rule="' + i + '"><p class="rtx">' + esc(r.text) + "</p>" +
        (meta ? '<p class="rmeta">' + meta + "</p>" : "") +
        '<div class="ract"><button type="button" data-redit="' + i + '">تعديل</button><button type="button" data-rdel="' + i + '">مسح</button></div></div>';
    }).join("");
  }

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
    if (t.due) {
      var d2 = new Date(t.due);
      var same = d2.toDateString() === new Date(now).toDateString();
      meta.push('<span class="' + (late ? "lt" : "") + '">' + (same ? "النهاردة " : dayName(d2) + " ") + clock(t.due) + (late ? " · " + lateText(t.due, now) : "") + "</span>");
    }
    meta.push("<span>" + esc(sectName(sectionOf(t))) + "</span>");
    if (t.postpone) meta.push("<span>اتأجلت " + t.postpone + "×</span>");
    if (t.spent_ms) meta.push("<span>" + Math.round(t.spent_ms / 60000) + " دقيقة وقت</span>");
    return '<div class="task ' + (late ? "late " : "") + (t.status === "done" ? "done" : "") + '" data-id="' + esc(t.id) + '">' +
      '<button class="chk" type="button" aria-label="خلص" data-act="toggle">' + (t.status === "done" ? "✓" : "") + "</button>" +
      '<div class="mid" data-act="edit"><p class="ti">' + esc(t.title) + "</p>" +
      '<p class="meta">' + meta.join(" · ") + "</p></div>" +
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
    if (box) box.innerHTML = "";
  }

  /* ── الشاشات ── */
  function showScreen() {
    var k = stateKind();
    var home = $("homeView"), list = $("listView"), agents = $("agentsView");
    var v = S.view;
    var ok = k === "ok";
    if (home) home.hidden = v.kind !== "home";
    if (list) list.hidden = !(ok && v.kind === "tasks");
    if (agents) agents.hidden = !(ok && v.kind === "agents");
    var wk = $("weekView");
    if (wk) wk.hidden = !(ok && v.kind === "week");
    var nv = $("notesView");
    if (nv) nv.hidden = !(ok && v.kind === "notes");
    var rv = $("rulesView");
    if (rv) rv.hidden = !(ok && v.kind === "rules");
    if (v.kind === "tasks") {
      $("listTitle").textContent = v.section === "all" ? "كل المهام" : v.section === "done" ? "خلص مؤخرًا" : sectName(v.section);
      $("addBtn").hidden = false;
    }
  }

  function renderAll() {
    var now = nowMs();
    renderState();
    renderBoss(now);
    renderWidget(now);
    renderTimer(now);
    if (stateKind() === "ok") {
      renderCards(now);
      renderWeekEntry(now);
      renderWeek(now);
      renderNotes(now);
      renderRules2();
      fillActSheet(now);
      notifyDue(now);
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
    return Promise.all([readJson(AGENTS), readJson(TASKS), readJson(STATE), readJson(NOTES), readJson(RULES)]).then(function (res) {
      var a = res[0], t = res[1], st = res[2], nt = res[3], rl = res[4];
      if (nt.ok) { S.notes = (nt.doc && Array.isArray(nt.doc.notes)) ? nt.doc.notes : []; S.notesSha = nt.sha; }
      if (rl.ok) { S.rulesList = (rl.doc && Array.isArray(rl.doc.rules)) ? rl.doc.rules : []; S.rulesSha = rl.sha; }
      S.loading = false;
      S.error = a.ok && t.ok ? "" : (!a.ok ? a.error : t.error);
      if (st.ok) { S.state = st.doc && typeof st.doc === "object" ? st.doc : null; S.stateSha = st.sha; }
      if (t.ok) S.lastFetchAt = Date.now();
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

  var lockY = 0;
  function lockScroll() {
    if (document.body.classList.contains("locked")) return;
    lockY = window.scrollY || 0;
    document.body.style.top = -lockY + "px";
    document.body.classList.add("locked");
  }
  function unlockScroll() {
    if (!document.body.classList.contains("locked")) return;
    document.body.classList.remove("locked");
    document.body.style.top = "";
    window.scrollTo(0, lockY);
  }
  function openSheet(id) {
    var s = $(id);
    if (!s) return;
    lockScroll();
    s.setAttribute("aria-hidden", "false");
  }
  function closeSheet(id) {
    var s = $(id);
    if (s) s.setAttribute("aria-hidden", "true");
    var any = [].slice.call(document.querySelectorAll('.sheet[aria-hidden="false"]')).length;
    if (!any) unlockScroll();
  }
  function watchViewport() {
    var vv = root.visualViewport;
    if (!vv) return;
    var set = function () { document.documentElement.style.setProperty("--vvh", vv.height + "px"); };
    set();
    vv.addEventListener("resize", set);
    vv.addEventListener("scroll", set);
  }
  function installInfo() {
    var ua = navigator.userAgent || "";
    var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios
      ? "على الآيفون: افتح الصفحة في سفاري، دوس زرار المشاركة تحت، وبعدين «إضافة إلى الشاشة الرئيسية»."
      : "من قائمة المتصفح (⋮) اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».";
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
    ["backBtn", "backBtn2", "backBtn3", "backBtn4", "backBtn5"].forEach(function (id) {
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
    // التايمر
    var tc = $("tmClose");
    if (tc) tc.addEventListener("click", function () { closeSheet("timerSheet"); });
    var ts = $("timerSheet");
    if (ts) ts.addEventListener("click", function (e) { if (e.target === ts) closeSheet("timerSheet"); });
    var tst = $("tmStart");
    if (tst) tst.addEventListener("click", function () {
      var m = Number($("tmMins").value);
      if (!m || m < 1 || m > 240) { $("tmMsg").textContent = "المدة من ١ لـ٢٤٠ دقيقة."; $("tmMsg").className = "note bad"; return; }
      timerStart(m, $("tmLabel").value.trim() || "تايمر", $("tmTask").value);
      closeSheet("timerSheet");
    });

    // النوتس
    var nq = $("nq");
    if (nq) nq.addEventListener("input", function (e) { S.nq = e.target.value.trim(); renderNotes(nowMs()); });
    var na = $("noteAdd");
    if (na) na.addEventListener("click", function () { openNote(null); });
    var qn = $("quickNote");
    if (qn) qn.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var v = qn.value.trim();
      if (!v) return;
      var nowIso = new Date().toISOString();
      S.notes.push({ id: "n" + Date.now().toString(36), title: v.slice(0, 60), text: "", subject: "", created_at: nowIso, updated_at: nowIso });
      qn.value = "";
      saveNotes("نوتس: إضافة " + v.slice(0, 40));
      renderAll();
    });
    var nl = $("notesList");
    if (nl) nl.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-note]") : null;
      if (!b) return;
      var n = S.notes.filter(function (x) { return x.id === b.getAttribute("data-note"); })[0];
      if (n) openNote(n);
    });
    var ncl = $("noteClose");
    if (ncl) ncl.addEventListener("click", function () { closeSheet("noteSheet"); });
    var nsh = $("noteSheet");
    if (nsh) nsh.addEventListener("click", function (e) { if (e.target === nsh) closeSheet("noteSheet"); });
    var nsv = $("noteSave");
    if (nsv) nsv.addEventListener("click", saveNoteForm);
    var ndl = $("noteDel");
    if (ndl) ndl.addEventListener("click", function () {
      if (!S.noteEdit) return;
      var id = S.noteEdit.id;
      S.notes = S.notes.filter(function (x) { return x.id !== id; });
      saveNotes("نوتس: مسح");
      closeSheet("noteSheet");
      S.noteEdit = null;
      renderAll();
    });

    // القواعد
    var qr = $("quickRule");
    if (qr) qr.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var v = qr.value.trim();
      if (!v) return;
      S.rulesList.push({ id: "r" + Date.now().toString(36), text: v, source: "من فتحي", from: "", date: dkey(new Date().toISOString()) });
      qr.value = "";
      saveRules("قواعد: إضافة");
      renderAll();
    });
    var rl2 = $("rulesList2");
    if (rl2) rl2.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var ed = t.closest("[data-redit]"), dl = t.closest("[data-rdel]"), sv = t.closest("[data-rsave]");
      var card = t.closest("[data-rule]");
      var i = card ? Number(card.getAttribute("data-rule")) : -1;
      if (ed) {
        var r = S.rulesList[i];
        if (!r) return;
        card.innerHTML = '<textarea rows="3" id="rEditBox">' + esc(r.text) + "</textarea>" +
          '<div class="ract"><button type="button" data-rsave="' + i + '">حفظ</button><button type="button" data-rdel="' + i + '">مسح</button></div>';
        var tb = $("rEditBox");
        if (tb) tb.focus();
        return;
      }
      if (sv) {
        var box2 = $("rEditBox");
        var txt = box2 ? box2.value.trim() : "";
        if (txt && S.rulesList[i]) {
          S.rulesList[i].text = txt;
          S.rulesList[i].date = dkey(new Date().toISOString());
          saveRules("قواعد: تعديل");
        }
        renderAll();
        return;
      }
      if (dl) {
        S.rulesList = S.rulesList.filter(function (x, j) { return j !== i; });
        saveRules("قواعد: مسح");
        renderAll();
      }
    });

    var ac = $("actClose");
    if (ac) ac.addEventListener("click", function () { closeSheet("actSheet"); });
    var ash = $("actSheet");
    if (ash) ash.addEventListener("click", function (e) { if (e.target === ash) closeSheet("actSheet"); });
    var ib = $("installBtn"), ic = $("installClose");
    if (ib) ib.addEventListener("click", function () {
      var st = $("installSteps");
      if (st) st.textContent = installInfo();
      if (navSheet) navSheet.setAttribute("aria-hidden", "true");
      openSheet("installSheet");
    });
    if (ic) ic.addEventListener("click", function () { closeSheet("installSheet"); });
    var ish = $("installSheet");
    if (ish) ish.addEventListener("click", function (e) { if (e.target === ish) closeSheet("installSheet"); });
    var navBtn = $("navBtn"), navSheet = $("navSheet"), navClose = $("navClose");
    if (navBtn) navBtn.addEventListener("click", function () { if (navSheet) navSheet.setAttribute("aria-hidden", "false"); });
    if (navClose) navClose.addEventListener("click", function () { navSheet.setAttribute("aria-hidden", "true"); });
    if (navSheet) {
      navSheet.addEventListener("click", function (e) { if (e.target === navSheet) navSheet.setAttribute("aria-hidden", "true"); });
      [].slice.call(navSheet.querySelectorAll("[data-nav]")).forEach(function (b) {
        b.addEventListener("click", function () {
          var v = b.getAttribute("data-nav");
          S.view = { kind: (v === "agents" || v === "week" || v === "notes" || v === "rules") ? v : "home", section: "all" };
          if (v === "week") S.weekOff = 0;
          closeSheet("navSheet");
          renderAll();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      ["taskSheet", "syncSheet", "setSheet", "navSheet", "installSheet", "actSheet", "timerSheet"].forEach(function (id) {
        if ($(id)) closeSheet(id);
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
        $("cloudState").textContent = (c.token && c.repo ? "متظبط على " + c.repo : "لسه مفيش توكن") +
          (S.lastFetchAt ? " · آخر قراءة للبيانات " + clock(S.lastFetchAt) : "");
        $("cloudState").className = "note";
      }
      openSheet("syncSheet");
    });
    $("addBtn").addEventListener("click", function () { openTask(null); });
    var wp = $("wkPrev"), wn = $("wkNext");
    if (wp) wp.addEventListener("click", function () { S.weekOff = (S.weekOff || 0) - 1; renderAll(); });
    if (wn) wn.addEventListener("click", function () { S.weekOff = (S.weekOff || 0) + 1; renderAll(); });
    var rs = $("remSec");
    if (rs) rs.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-rem]") : null;
      if (!b) return;
      var id = b.getAttribute("data-id");
      var t = S.tasks.filter(function (x) { return x.id === id; })[0];
      if (!t) return;
      if (b.getAttribute("data-rem") === "done") { setStatus(id, "done"); return; }
      var muted = lsGet("mf.muted", {});
      muted[id] = t.due;
      lsSet("mf.muted", muted);
      renderAll();
    });
    var wl = $("weekList");
    if (wl) wl.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-wid]") : null;
      if (!b) return;
      var t = S.tasks.filter(function (x) { return x.id === b.getAttribute("data-wid"); })[0];
      if (t) openTask(t);
    });
    ["quickAdd", "quickAddHome"].forEach(function (qid) {
    var qa = $(qid);
    if (qa) qa.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var title = qa.value.trim();
      if (!title) return;
      var end = cairoEndOfToday();
      var nt = { id: "t" + Date.now().toString(36), title: title, owner: "فتحي", due: end.toISOString(), status: "todo", note: "", updated_at: new Date().toISOString() };
      S.tasks.push(nt);
      if (S.view.kind === "tasks" && S.view.section !== "all" && S.view.section !== "done") SECT[nt.id] = S.view.section;
      qa.value = "";
      saveTasks("مهام: إضافة " + title.slice(0, 40));
      renderAll();
      toast("اتضافت");
    });
    });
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
    watchViewport();
    if (root.MFTheme && root.MFTheme.pull) root.MFTheme.pull();
    refresh();
    document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
  }

  root.MFDash = { refresh: refresh };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof window !== "undefined" ? window : globalThis);
