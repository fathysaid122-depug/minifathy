// tasks.js — على مزاجك · الكالندر والمهام
// ١) منطق خالص (بيتختبر في نود) ٢) تخزين محلي ٣) مزامنة اختيارية مع اللابتوب ٤) شاشة المهام.
// مفيش أي مكتبة خارجية. الشاشة دي عربي RTL وموبايل أولًا، وبتشتغل من غير نت.
// كل تاريخ ووقت هنا بتوقيت القاهرة عن طريق tz.js — مش توقيت الجهاز.

(function (root) {
  "use strict";

  // ───────────────────────── التوقيت ─────────────────────────
  // tz.js بيتحمّل قبل الملف ده. لو مش موجود لأي سبب، بنكمل بتوقيت الجهاز
  // وبنعلّم degraded عشان الواجهة تقول إن الوقت مش مظبوط على القاهرة.

  var TZ = root.MF_TZ;
  if (!TZ && typeof require === "function") {
    try {
      TZ = require("./tz.js");
    } catch (e) {
      TZ = null;
    }
  }
  if (!TZ) {
    TZ = (function () {
      function p(v) {
        var d = v instanceof Date ? v : new Date(typeof v === "number" ? v : Date.now());
        return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() };
      }
      function two(n) { return n < 10 ? "0" + n : String(n); }
      function key(v) { var q = p(v); return q.y + "-" + two(q.mo) + "-" + two(q.d); }
      return {
        degraded: true,
        name: "local",
        two: two,
        dateKey: key,
        clock: function (v) { var q = p(v); return two(q.h) + ":" + two(q.mi); },
        isoLocal: function (v) {
          var q = p(v);
          var off = -(v instanceof Date ? v : new Date(v)).getTimezoneOffset();
          var sign = off >= 0 ? "+" : "-";
          var a = Math.abs(off);
          return key(v) + "T" + two(q.h) + ":" + two(q.mi) + ":" + two(q.s) + sign + two(Math.floor(a / 60)) + ":" + two(a % 60);
        },
        validKey: function (k) { return /^\d{4}-\d{2}-\d{2}$/.test(String(k || "")); },
        keyDay: function (k) { return new Date(k + "T00:00:00Z").getUTCDay(); },
        addDaysKey: function (k, n) {
          var d = new Date(k + "T00:00:00Z");
          d.setUTCDate(d.getUTCDate() + Number(n || 0));
          return d.getUTCFullYear() + "-" + two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate());
        },
        formatDay: function (k) { return k; }
      };
    })();
  }

  // ───────────────────────── ثوابت ─────────────────────────

  var STORE = "mf.tasks.v1";
  var MAX_TITLE = 80;
  var MAX_NOTE = 500;
  var MAX_TASKS = 500;
  var RETRY_MS = 45000;
  var TOMB_DAYS = 30;
  var WEEK_LEN = 7;
  var MODES = { today: "النهاردة", week: "الأسبوع", all: "الكل" };

  // ───────────────────────── أدوات ─────────────────────────

  function two(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // نص نضيف: مسافات متكررة بتتحول لمسافة واحدة، وبيتقص عند الحد.
  function trimText(value, max) {
    var s = String(value === null || value === undefined ? "" : value).replace(/\s+/g, " ").trim();
    if (!max || s.length <= max) return s;
    return s.slice(0, Math.max(0, max - 1)).replace(/\s+$/, "") + "…";
  }

  // ISO بتوقيت القاهرة (+02:00 شتاءً، +03:00 في التوقيت الصيفي).
  function isoLocal(value) {
    return TZ.isoLocal(value);
  }

  function parseIso(value) {
    if (typeof value !== "string") return null;
    var s = value.trim();
    if (!s) return null;
    var t = Date.parse(s);
    return isFinite(t) ? new Date(t) : null;
  }

  // "2026-12-31" — يوم القاهرة، مش يوم الجهاز.
  function dateKey(value) {
    return TZ.dateKey(value);
  }

  // تاريخ المفتاح كـDate في UTC (للتحقق بس — العرض كله من TZ).
  function parseDateKey(key) {
    if (!TZ.validKey(key)) return null;
    var k = String(key);
    return new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))));
  }

  function addDaysKey(key, n) {
    return TZ.addDaysKey(key, n);
  }

  function validTime(s) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ""));
  }

  // الساعة دلوقتي بتوقيت القاهرة "18:30"
  function nowClock(ms) {
    return TZ.clock(ms);
  }

  function newId(nowMs) {
    return "t" + Number(nowMs).toString(36) + Math.random().toString(36).slice(2, 6);
  }

  // ───────────────────────── منطق خالص ─────────────────────────

  // مهمة واحدة مضمونة الشكل. أي مهمة مش مفهومة بترجع null (مش بتتخزن).
  function normalizeTask(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var id = String(raw.id || "").trim();
    if (!id || id.length > 64) return null;
    var title = trimText(raw.title, MAX_TITLE);
    if (!title) return null;
    var date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || "")) ? String(raw.date) : "";
    var time = validTime(raw.time) ? String(raw.time) : "";
    var updated = String(raw.updated_at || "").trim();
    if (!parseIso(updated)) updated = isoLocal(new Date());
    var done = raw.done === true;
    return {
      id: id,
      title: title,
      date: date,
      time: time,
      note: trimText(raw.note, MAX_NOTE),
      done: done,
      done_at: done ? (parseIso(raw.done_at) ? String(raw.done_at) : updated) : "",
      created_at: parseIso(raw.created_at) ? String(raw.created_at) : updated,
      updated_at: updated,
      deleted: raw.deleted === true
    };
  }

  // ليستة كاملة: بتتنضف، وبتتشال التكرارات (الأحدث بيفوز)، وبتترتب.
  function normalizeList(raw) {
    var arr = Array.isArray(raw) ? raw : [];
    var byId = {};
    for (var i = 0; i < arr.length; i++) {
      var t = normalizeTask(arr[i]);
      if (!t) continue;
      var cur = byId[t.id];
      if (!cur) {
        byId[t.id] = t;
        continue;
      }
      var a = parseIso(cur.updated_at);
      var b = parseIso(t.updated_at);
      if (!a || (b && b.getTime() >= a.getTime())) byId[t.id] = t;
    }
    return sortTasks(Object.keys(byId).map(function (k) { return byId[k]; }));
  }

  function compareTasks(a, b) {
    var da = a.date || "9999-99-99";
    var db = b.date || "9999-99-99";
    if (da !== db) return da < db ? -1 : 1;
    // المخلص آخر حاجة في اليوم
    if (a.done !== b.done) return a.done ? 1 : -1;
    // اللي من غير وقت الأول (زي أحداث اليوم الكامل في الكالندر)
    var ta = a.time || "";
    var tb = b.time || "";
    if (ta !== tb) {
      if (!ta) return -1;
      if (!tb) return 1;
      return ta < tb ? -1 : 1;
    }
    var ca = String(a.created_at || "");
    var cb = String(b.created_at || "");
    if (ca !== cb) return ca < cb ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  function sortTasks(list) {
    return (Array.isArray(list) ? list.slice() : []).sort(compareTasks);
  }

  // المهام الحقيقية (من غير اللي اتمسحت).
  function liveTasks(list) {
    return sortTasks((Array.isArray(list) ? list : []).filter(function (t) { return t && !t.deleted; }));
  }

  function findTask(list, id) {
    var arr = Array.isArray(list) ? list : [];
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    return null;
  }

  // ── إضافة / تعديل / حذف / تعليم ──

  function createTask(list, input, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var title = trimText(input && input.title, MAX_TITLE);
    if (!title) return { ok: false, error: "العنوان فاضي" };
    var date = String((input && input.date) || "").trim() || dateKey(new Date(now));
    if (!parseDateKey(date)) return { ok: false, error: "التاريخ مش مفهوم" };
    var time = String((input && input.time) || "").trim();
    if (time && !validTime(time)) return { ok: false, error: "الوقت لازم يكون زي 18:30" };
    var live = liveTasks(list);
    if (live.length >= MAX_TASKS) return { ok: false, error: "وصلت لحد " + MAX_TASKS + " مهمة" };
    var stamp = isoLocal(new Date(now));
    var task = {
      id: newId(now),
      title: title,
      date: date,
      time: time,
      note: trimText(input && input.note, MAX_NOTE),
      done: false,
      done_at: "",
      created_at: stamp,
      updated_at: stamp,
      deleted: false
    };
    return { ok: true, task: task, list: (Array.isArray(list) ? list : []).concat([task]) };
  }

  function editTask(list, id, patch, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var arr = Array.isArray(list) ? list : [];
    var old = findTask(arr, id);
    if (!old || old.deleted) return { ok: false, error: "المهمة مش موجودة" };
    var p = patch || {};
    var next = {
      id: old.id,
      title: old.title,
      date: old.date,
      time: old.time,
      note: old.note,
      done: old.done,
      done_at: old.done_at,
      created_at: old.created_at,
      updated_at: isoLocal(new Date(now)),
      deleted: false
    };
    if (p.title !== undefined) {
      var title = trimText(p.title, MAX_TITLE);
      if (!title) return { ok: false, error: "العنوان فاضي" };
      next.title = title;
    }
    if (p.date !== undefined) {
      var date = String(p.date || "").trim();
      if (date && !parseDateKey(date)) return { ok: false, error: "التاريخ مش مفهوم" };
      next.date = date;
    }
    if (p.time !== undefined) {
      var time = String(p.time || "").trim();
      if (time && !validTime(time)) return { ok: false, error: "الوقت لازم يكون زي 18:30" };
      next.time = time;
    }
    if (p.note !== undefined) next.note = trimText(p.note, MAX_NOTE);
    return {
      ok: true,
      task: next,
      list: arr.map(function (t) { return t && t.id === id ? next : t; })
    };
  }

  function toggleTask(list, id, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var arr = Array.isArray(list) ? list : [];
    var old = findTask(arr, id);
    if (!old || old.deleted) return { ok: false, error: "المهمة مش موجودة" };
    var stamp = isoLocal(new Date(now));
    var next = {
      id: old.id,
      title: old.title,
      date: old.date,
      time: old.time,
      note: old.note,
      done: !old.done,
      done_at: old.done ? "" : stamp,
      created_at: old.created_at,
      updated_at: stamp,
      deleted: false
    };
    return {
      ok: true,
      task: next,
      list: arr.map(function (t) { return t && t.id === id ? next : t; })
    };
  }

  // الحذف علامة (tombstone) مش شيل من الملف — عشان المزامنة مترجّعش المهمة تاني.
  function removeTask(list, id, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var arr = Array.isArray(list) ? list : [];
    var old = findTask(arr, id);
    if (!old) return { ok: false, error: "المهمة مش موجودة" };
    var next = {
      id: old.id,
      title: old.title,
      date: old.date,
      time: old.time,
      note: old.note,
      done: old.done,
      done_at: old.done_at,
      created_at: old.created_at,
      updated_at: isoLocal(new Date(now)),
      deleted: true
    };
    return {
      ok: true,
      task: next,
      list: arr.map(function (t) { return t && t.id === id ? next : t; })
    };
  }

  // علامات الحذف القديمة بتتشال بعد ٣٠ يوم — بعد ما المزامنة تكون شافتها.
  function pruneTombstones(list, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var arr = Array.isArray(list) ? list : [];
    return arr.filter(function (t) {
      if (!t || !t.deleted) return !!t;
      var at = parseIso(t.updated_at);
      if (!at) return false;
      return now - at.getTime() < TOMB_DAYS * 86400000;
    });
  }

  // ── الدمج (ده اللي بيحدد إيه اللي بيحصل لو حصل تعارض) ──
  // لكل مهمة (بنفس الـid): الأحدث updated_at بيفوز. لو الوقتين متساويين،
  // اللي فيها deleted:true بتفوز. مفيش دمج على مستوى الحقل.
  // مهمتين مختلفتين بنفس العنوان = مهمتين، مش تعارض.
  function mergeLists(local, remote) {
    var byId = {};
    function take(t) {
      if (!t || !t.id) return;
      var cur = byId[t.id];
      if (!cur) {
        byId[t.id] = t;
        return;
      }
      var a = parseIso(cur.updated_at);
      var b = parseIso(t.updated_at);
      if (!a) {
        byId[t.id] = t;
        return;
      }
      if (!b) return;
      if (b.getTime() > a.getTime()) {
        byId[t.id] = t;
        return;
      }
      if (b.getTime() === a.getTime() && t.deleted && !cur.deleted) byId[t.id] = t;
    }
    (Array.isArray(local) ? local : []).forEach(take);
    (Array.isArray(remote) ? remote : []).forEach(take);
    return sortTasks(Object.keys(byId).map(function (k) { return byId[k]; }));
  }

  // بصمة بسيطة: هل الليستتين نفس الحاجة بالظبط؟ (بنستخدمها قبل أي كتابة على اللابتوب)
  function signature(list) {
    return sortTasks(Array.isArray(list) ? list : [])
      .map(function (t) {
        return [t.id, t.title, t.date, t.time, t.note, t.done ? 1 : 0, t.deleted ? 1 : 0, t.updated_at].join("|");
      })
      .join("\n");
  }

  function sameList(a, b) {
    return signature(a) === signature(b);
  }

  // ── التجميع للعرض ──

  // "مهمة واحدة" · "مهمتين" · "٥ مهام" · "١٢ مهمة"
  function countWord(n) {
    var c = Number(n) || 0;
    if (c === 1) return "مهمة واحدة";
    if (c === 2) return "مهمتين";
    if (c >= 3 && c <= 10) return c + " مهام";
    return c + " مهمة";
  }

  function dayLabel(key, nowMs) {
    var today = dateKey(typeof nowMs === "number" ? nowMs : Date.now());
    if (!TZ.validKey(key)) return "";
    var rel = "";
    if (key === today) rel = "النهاردة";
    else if (key === addDaysKey(today, 1)) rel = "بكرة";
    else if (key === addDaysKey(today, -1)) rel = "امبارح";
    var full = TZ.formatDay(key);
    return rel ? rel + " · " + full : full;
  }

  function groupTasks(list, mode, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var today = dateKey(now);
    var live = liveTasks(list);
    var m = MODES[mode] ? mode : "today";
    var sections = [];
    var counts = { pending: 0, done: 0 };

    function push(key, label, extra, items, late) {
      if (!items.length) return;
      sections.push({ key: key, label: label, sub: extra, late: !!late, tasks: items });
      items.forEach(function (t) {
        if (t.done) counts.done++;
        else counts.pending++;
      });
    }

    if (m === "today") {
      var late = live.filter(function (t) { return !t.done && t.date && t.date < today; });
      var todayItems = live.filter(function (t) { return t.date === today; });
      push("late", "متأخر", countWord(late.length), late, true);
      push(today, dayLabel(today, now), "", todayItems, false);
      return { mode: m, sections: sections, counts: counts, empty: !sections.length, title: "النهاردة" };
    }

    if (m === "week") {
      for (var i = 0; i < WEEK_LEN; i++) {
        var key = addDaysKey(today, i);
        var items = live.filter(function (t) { return t.date === key; });
        if (i === 0 || items.length) push(key, dayLabel(key, now), "", items, false);
      }
      return { mode: m, sections: sections, counts: counts, empty: !sections.length, title: "الأسبوع" };
    }

    // الكل: من أول مهمة لآخر مهمة، مقسّمة بالأيام. المتأخر فوق.
    var keys = [];
    var seen = {};
    live.forEach(function (t) {
      if (!t.date) return;
      if (seen[t.date]) return;
      seen[t.date] = true;
      keys.push(t.date);
    });
    var noDate = live.filter(function (t) { return !t.date; });
    keys.sort();
    keys.forEach(function (key) {
      var items = live.filter(function (t) { return t.date === key; });
      var isLate = key < today;
      push(key, dayLabel(key, now), isLate ? "متأخر" : "", items, isLate);
    });
    if (noDate.length) push("nodate", "من غير تاريخ", "", noDate, false);
    return { mode: m, sections: sections, counts: counts, empty: !sections.length, title: "الكل" };
  }

  // أقرب مهمة لسه مخلصتش — للشاشة الرئيسية وللودجت بعدين.
  function nextTask(list, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var today = dateKey(new Date(now));
    var clock = nowClock(now);
    var pending = liveTasks(list).filter(function (t) { return !t.done && t.date; });
    if (!pending.length) return null;
    var late = pending.filter(function (t) { return t.date < today; });
    if (late.length) return sortTasks(late)[0];
    var todayPending = pending.filter(function (t) { return t.date === today; });
    var ahead = todayPending.filter(function (t) { return t.time && t.time >= clock; });
    if (ahead.length) return sortTasks(ahead)[0];
    var untimed = todayPending.filter(function (t) { return !t.time; });
    if (untimed.length) return sortTasks(untimed)[0];
    if (todayPending.length) return sortTasks(todayPending)[0];
    var future = pending.filter(function (t) { return t.date > today; });
    return future.length ? sortTasks(future)[0] : null;
  }

  function dayCounts(list, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var today = dateKey(new Date(now));
    var live = liveTasks(list);
    var out = { today: 0, todayDone: 0, todayPending: 0, late: 0, pending: 0, done: 0 };
    live.forEach(function (t) {
      if (t.done) out.done++;
      else out.pending++;
      if (t.date === today) {
        out.today++;
        if (t.done) out.todayDone++;
        else out.todayPending++;
      }
      if (!t.done && t.date && t.date < today) out.late++;
    });
    return out;
  }

  function homeLine(list, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var c = dayCounts(list, now);
    var next = nextTask(list, now);
    var n = c.todayPending + c.late;
    if (!n) {
      if (c.todayDone) return "كل مهام النهاردة خلصت ✓";
      return "مفيش مهام النهاردة — دوس تضيف";
    }
    var head = n === 1 ? "مهمة واحدة" : n === 2 ? "مهمتين" : n + " مهام";
    var txt = "النهاردة: " + head;
    if (c.late) txt += " · " + c.late + " متأخرة";
    if (next) txt += " · أقربها " + trimText(next.title, 24) + (next.time ? " " + next.time : "");
    return txt;
  }

  // ───────────────────────── التخزين ─────────────────────────

  function store() {
    try {
      return root.localStorage;
    } catch (e) {
      return null;
    }
  }

  function readStore(key) {
    var s = store();
    if (!s) return null;
    try {
      return s.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function writeStore(key, value) {
    var s = store();
    if (!s) return false;
    try {
      s.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  }

  function loadLocal() {
    var raw = readStore(STORE);
    if (!raw) return [];
    try {
      var data = JSON.parse(raw);
      var arr = data && Array.isArray(data.tasks) ? data.tasks : Array.isArray(data) ? data : [];
      return pruneTombstones(normalizeList(arr));
    } catch (e) {
      return [];
    }
  }

  // ───────────────────────── المزامنة مع اللابتوب ─────────────────────────
  // اللابتوب هو backend/server.py. لو مش موجود، كل حاجة بتشتغل على الجهاز بس
  // وبنسجّل السبب الحقيقي بدل ما نقول «مش متاح» وخلاص.

  var S = {
    tasks: [],
    mode: "today",
    editing: null,
    base: null,
    dirty: false,
    pushing: false,
    pushing_timer: null,
    sync: { state: "local", detail: "", at: 0 },
    ready: false
  };

  function $(id) {
    return typeof document !== "undefined" ? document.getElementById(id) : null;
  }

  function hasBase() {
    return S.base !== null && S.base !== undefined;
  }

  function setSync(state, detail) {
    S.sync = { state: state, detail: detail || "", at: Date.now() };
    renderSync();
  }

  function saveLocal() {
    return writeStore(STORE, JSON.stringify({ v: 1, saved_at: isoLocal(new Date()), tasks: S.tasks }));
  }

  function commit(nextList, message) {
    S.tasks = pruneTombstones(normalizeList(nextList));
    var saved = saveLocal();
    render();
    if (!saved) toast("مش قادر أحفظ على الجهاز — التغيير هيتوه لو قفلت");
    if (message) toast(message);
    if (hasBase()) {
      clearTimeout(S.pushing_timer);
      S.pushing_timer = setTimeout(function () { push(); }, 350);
    }
  }

  async function resolveBase() {
    S.base = null;
    if (typeof location === "undefined") return;
    if (location.protocol !== "http:") {
      setSync("local", "الصفحة https واللابتوب http — المتصفح بيمنع الاتصال ده");
      return;
    }
    var cfg = null;
    try {
      var r = await fetch("config.json", { cache: "no-cache" });
      if (r.ok) cfg = await r.json();
    } catch (e) {
      cfg = null;
    }
    var base = "";
    if (cfg && String(cfg.host || "").trim()) {
      var port = Number(cfg.port);
      base = "http://" + String(cfg.host).trim() + ":" + (isFinite(port) && port > 0 ? port : 8787);
    }
    try {
      var h = await fetch(base + "/health", { cache: "no-store" });
      if (h.ok) {
        var j = await h.json();
        if (j && j.ok) {
          S.base = base;
          setSync("local", "");
          return;
        }
      }
      setSync("local", "مفيش لابتوب على العنوان ده");
    } catch (e) {
      setSync("local", "اللابتوب مش بيرد");
    }
  }

  // ── المخزن المشترك على GitHub للمهام ──

  var TASKS_FILE = "tasks.json";

  function cloudCfgTasks() {
    try {
      if (!root.MFCloud || !root.MFCloud.ready || !root.MFCloud.ready()) return null;
      return root.MFCloud.cfg();
    } catch (e) {
      return null;
    }
  }

  function cloudTasksUrl(c) {
    return "https://api.github.com/repos/" + c.repo + "/contents/" + TASKS_FILE;
  }

  function cloudHeadersTasks(c) {
    return { "Accept": "application/vnd.github+json", "Authorization": "Bearer " + c.token };
  }

  async function cloudPullTasks() {
    var c = cloudCfgTasks();
    if (!c) return { ok: false, error: "مفيش مخزن متظبط" };
    var res;
    try {
      res = await fetch(cloudTasksUrl(c) + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now(), {
        headers: cloudHeadersTasks(c),
        cache: "no-store"
      });
    } catch (e) {
      return { ok: false, error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (res.status === 404) return { ok: true, doc: null, sha: null };
    if (!res.ok) return { ok: false, error: "رد " + res.status };
    var j = await res.json();
    var doc = null;
    try {
      doc = JSON.parse(root.MFCloud.b64dec(j.content));
    } catch (e) {
      return { ok: false, error: "ملف المهام مش JSON سليم" };
    }
    return { ok: true, doc: doc, sha: j.sha };
  }

  async function cloudPushTasks(doc) {
    var c = cloudCfgTasks();
    if (!c) return { ok: false, error: "مفيش مخزن متظبط" };
    var cur = await cloudPullTasks();
    if (!cur.ok) return cur;
    var body = {
      message: "على مزاجك: تحديث المهام " + new Date().toISOString(),
      content: root.MFCloud.b64enc(JSON.stringify(doc)),
      branch: c.branch
    };
    if (cur.sha) body.sha = cur.sha;
    var res;
    try {
      res = await fetch(cloudTasksUrl(c), {
        method: "PUT",
        headers: Object.assign({ "Content-Type": "application/json" }, cloudHeadersTasks(c)),
        body: JSON.stringify(body)
      });
    } catch (e) {
      return { ok: false, error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (!res.ok) return { ok: false, error: "رد " + res.status };
    return { ok: true };
  }

  async function pullCloud() {
    try {
      var r = await cloudPullTasks();
      if (!r.ok) {
        setSync("local", r.error || "");
        return { ok: false, error: r.error };
      }
      var remote = normalizeList(r.doc && r.doc.tasks);
      var merged = mergeLists(S.tasks, remote);
      if (!sameList(S.tasks, merged)) {
        S.tasks = pruneTombstones(merged);
        saveLocal();
        render();
      }
      if (!sameList(S.tasks, remote)) {
        S.dirty = true;
        await pushCloud();
      } else {
        S.dirty = false;
        setSync("synced", "");
      }
      return { ok: true };
    } catch (e) {
      var msg = (e && e.message) || String(e);
      setSync("local", msg);
      return { ok: false, error: msg };
    }
  }

  async function pushCloud() {
    if (S.pushing) return { ok: false, error: "بيكتب دلوقتي" };
    S.pushing = true;
    try {
      var w = await cloudPushTasks({ tasks: S.tasks });
      if (!w.ok) throw new Error(w.error || "فشل");
      S.dirty = false;
      setSync("synced", "");
      return { ok: true };
    } catch (e) {
      var msg = (e && e.message) || String(e);
      S.dirty = true;
      setSync("local", msg);
      return { ok: false, error: msg };
    } finally {
      S.pushing = false;
    }
  }

  async function pull() {
    if (cloudCfgTasks()) return pullCloud();
    if (!hasBase()) return { ok: false, error: "مفيش لابتوب" };
    try {
      var res = await fetch(S.base + "/tasks", { cache: "no-store" });
      if (res.status === 404) {
        setSync("old", "نسخة اللابتوب قديمة — نزّل server.py الجديد عشان المزامنة تشتغل");
        return { ok: false, error: "اللابتوب مش فيه /tasks" };
      }
      if (!res.ok) throw new Error("رد " + res.status);
      var data = await res.json();
      var remote = normalizeList(data && data.tasks);
      var merged = mergeLists(S.tasks, remote);
      if (!sameList(S.tasks, merged)) {
        S.tasks = pruneTombstones(merged);
        saveLocal();
        render();
      }
      if (!sameList(S.tasks, remote)) {
        S.dirty = true;
        await push();
      } else {
        S.dirty = false;
        setSync("synced", "");
      }
      return { ok: true };
    } catch (e) {
      var msg = (e && e.message) || String(e);
      setSync("local", msg);
      return { ok: false, error: msg };
    }
  }

  async function push() {
    if (cloudCfgTasks()) return pushCloud();
    if (!hasBase() || S.pushing) return { ok: false, error: "مفيش لابتوب" };
    S.pushing = true;
    try {
      var res = await fetch(S.base + "/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks: S.tasks })
      });
      if (res.status === 404) {
        setSync("old", "نسخة اللابتوب قديمة — نزّل server.py الجديد عشان المزامنة تشتغل");
        return { ok: false, error: "اللابتوب مش فيه /tasks" };
      }
      if (!res.ok) throw new Error("رد " + res.status);
      S.dirty = false;
      setSync("synced", "");
      return { ok: true };
    } catch (e) {
      var msg = (e && e.message) || String(e);
      S.dirty = true;
      setSync("local", msg);
      return { ok: false, error: msg };
    } finally {
      S.pushing = false;
    }
  }

  // ───────────────────────── الواجهة ─────────────────────────

  var toastTimer = null;
  function toast(text) {
    var el = $("toast");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
  }

  function openSheet(name) {
    var el = $("sheet-" + name);
    if (!el) return;
    el.classList.add("open");
    el.setAttribute("aria-hidden", "false");
    document.body.classList.add("locked");
  }

  function closeSheet(name) {
    var el = $("sheet-" + name);
    if (!el) return;
    el.classList.remove("open");
    el.setAttribute("aria-hidden", "true");
    if (!document.querySelector(".sheet.open")) document.body.classList.remove("locked");
  }

  function rowHtml(t) {
    var meta = [];
    if (t.time) meta.push(t.time);
    if (t.note) meta.push(t.note);
    return (
      '<div class="task' + (t.done ? " done" : "") + '" data-id="' + esc(t.id) + '">' +
      '<button class="chk" type="button" data-act="toggle" aria-label="' +
      (t.done ? "رجّعها" : "علّمها خلصت") + '" aria-pressed="' + (t.done ? "true" : "false") + '">' +
      (t.done ? "✓" : "") + "</button>" +
      '<button class="tbody" type="button" data-act="edit">' +
      '<span class="tt">' + esc(t.title) + "</span>" +
      (meta.length ? '<span class="tmeta">' + esc(meta.join(" · ")) + "</span>" : "") +
      "</button></div>"
    );
  }

  var EMPTY = {
    today: ["مفيش مهام النهاردة", "دوس + فوق وتضيف أول مهمة"],
    week: ["مفيش مهام الأسبوع ده", "اللي تضيفه هيتجمع هنا بالأيام"],
    all: ["لسه مفيش مهام", "أول مهمة بتضيفها هتظهر هنا"]
  };

  function listHtml(list, mode, nowMs) {
    var g = groupTasks(list, mode, nowMs);
    if (g.empty) {
      var e = EMPTY[mode] || EMPTY.today;
      return '<div class="taskempty"><b>' + esc(e[0]) + "</b>" + esc(e[1]) + "</div>";
    }
    var html = "";
    for (var i = 0; i < g.sections.length; i++) {
      var s = g.sections[i];
      html +=
        '<div class="dayhead' + (s.late ? " late" : "") + '"><span>' + esc(s.label) + "</span>" +
        (s.sub ? "<small>" + esc(s.sub) + "</small>" : "") + "</div>";
      for (var j = 0; j < s.tasks.length; j++) html += rowHtml(s.tasks[j]);
    }
    return html;
  }

  function renderSync() {
    var el = $("taskSync");
    if (!el) return;
    var map = { synced: ["متزامن", "on"], local: ["محلي", ""], old: ["حدّث السيرفر", "warn"] };
    var m = map[S.sync.state] || map.local;
    el.textContent = m[0];
    el.className = "tasksync " + m[1];
    el.title = S.sync.detail || (hasBase() ? (S.base || "نفس العنوان") : "البيانات محفوظة على الجهاز");
  }

  function render() {
    var listEl = $("taskList");
    if (listEl) listEl.innerHTML = listHtml(S.tasks, S.mode, Date.now());
    var segs = document.querySelectorAll("#sheet-tasks .segbtn");
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle("on", segs[i].getAttribute("data-mode") === S.mode);
    }
    var home = $("nextTask");
    if (home) home.textContent = homeLine(S.tasks, Date.now());
    var count = $("taskCount");
    if (count) {
      var c = dayCounts(S.tasks, Date.now());
      count.textContent = String(c.todayPending + c.late);
    }
    renderSync();
  }

  function openEditor(id) {
    S.editing = id || null;
    var t = id ? findTask(S.tasks, id) : null;
    var title = $("taskTitle");
    var date = $("taskDate");
    var time = $("taskTime");
    var note = $("taskNote");
    if (title) title.value = t ? t.title : "";
    if (date) date.value = t && t.date ? t.date : dateKey(new Date());
    if (time) time.value = t && t.time ? t.time : "";
    if (note) note.value = t && t.note ? t.note : "";
    var del = $("taskDelete");
    if (del) del.hidden = !t;
    var head = $("taskEditTitle");
    if (head) head.textContent = t ? "تعديل المهمة" : "مهمة جديدة";
    openSheet("taskedit");
    setTimeout(function () {
      if (title) {
        try { title.focus(); } catch (e) {}
      }
    }, 220);
  }

  function saveEditor() {
    var input = {
      title: ($("taskTitle") || {}).value || "",
      date: ($("taskDate") || {}).value || "",
      time: ($("taskTime") || {}).value || "",
      note: ($("taskNote") || {}).value || ""
    };
    var res = S.editing ? editTask(S.tasks, S.editing, input, Date.now()) : createTask(S.tasks, input, Date.now());
    if (!res.ok) {
      toast(res.error);
      return;
    }
    var wasEditing = !!S.editing;
    S.editing = null;
    closeSheet("taskedit");
    commit(res.list, wasEditing ? "اتعدلت" : "اتضافت");
  }

  function deleteEditing() {
    var t = S.editing ? findTask(S.tasks, S.editing) : null;
    if (!t) return;
    if (typeof root.confirm === "function" && !root.confirm("تمسح «" + t.title + "»؟")) return;
    var res = removeTask(S.tasks, t.id, Date.now());
    if (!res.ok) {
      toast(res.error);
      return;
    }
    S.editing = null;
    closeSheet("taskedit");
    commit(res.list, "اتمسحت");
  }

  function bind() {
    var b;
    if ((b = $("btnTasks"))) b.addEventListener("click", function () { openSheet("tasks"); render(); });
    if ((b = $("nextTask"))) b.addEventListener("click", function () { openSheet("tasks"); render(); });
    if ((b = $("taskAdd"))) b.addEventListener("click", function () { openEditor(null); });
    if ((b = $("taskSave"))) b.addEventListener("click", saveEditor);
    if ((b = $("taskDelete"))) b.addEventListener("click", deleteEditing);

    var segs = document.querySelectorAll("#sheet-tasks .segbtn");
    for (var i = 0; i < segs.length; i++) {
      segs[i].addEventListener("click", function (ev) {
        var m = ev.currentTarget.getAttribute("data-mode");
        if (!MODES[m]) return;
        S.mode = m;
        render();
      });
    }

    var listEl = $("taskList");
    if (listEl) {
      listEl.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
        if (!btn) return;
        var row = btn.closest(".task");
        var id = row ? row.getAttribute("data-id") : "";
        if (!id) return;
        var act = btn.getAttribute("data-act");
        if (act === "toggle") {
          var res = toggleTask(S.tasks, id, Date.now());
          if (!res.ok) {
            toast(res.error);
            return;
          }
          commit(res.list, res.task.done ? "خلصت ✓" : "رجعت للمهام");
        } else if (act === "edit") {
          openEditor(id);
        }
      });
    }

    if (typeof window !== "undefined") {
      window.addEventListener("online", function () { if (hasBase()) pull(); });
      window.addEventListener("focus", function () { if (hasBase()) pull(); });
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden && hasBase()) pull();
      });
      setInterval(function () {
        if (S.dirty && hasBase() && !S.pushing) push();
      }, RETRY_MS);
    }

    var m = /[?&]sheet=([a-z]+)/.exec((typeof location !== "undefined" && location.search) || "");
    if (m && m[1] === "tasks") setTimeout(function () { openSheet("tasks"); render(); }, 150);
  }

  async function boot() {
    S.tasks = loadLocal();
    bind();
    render();
    S.ready = true;
    await resolveBase();
    if (hasBase()) pull();
  }

  // ───────────────────────── التصدير ─────────────────────────

  var T = {
    STORE: STORE,
    MAX_TITLE: MAX_TITLE,
    MAX_NOTE: MAX_NOTE,
    MAX_TASKS: MAX_TASKS,
    MODES: MODES,
    two: two,
    esc: esc,
    trimText: trimText,
    isoLocal: isoLocal,
    parseIso: parseIso,
    dateKey: dateKey,
    parseDateKey: parseDateKey,
    addDaysKey: addDaysKey,
    validTime: validTime,
    normalizeTask: normalizeTask,
    normalizeList: normalizeList,
    sortTasks: sortTasks,
    liveTasks: liveTasks,
    findTask: findTask,
    createTask: createTask,
    editTask: editTask,
    toggleTask: toggleTask,
    removeTask: removeTask,
    pruneTombstones: pruneTombstones,
    mergeLists: mergeLists,
    signature: signature,
    sameList: sameList,
    TZ: TZ,
    countWord: countWord,
    dayLabel: dayLabel,
    groupTasks: groupTasks,
    nextTask: nextTask,
    dayCounts: dayCounts,
    homeLine: homeLine,
    listHtml: listHtml,
    __state: S,
    boot: boot,
    hasBase: hasBase,
    pull: pull,
    push: push,
    openEditor: openEditor,
    saveEditor: saveEditor
  };

  root.MF_TASKS = T;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = T;
  } else if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
