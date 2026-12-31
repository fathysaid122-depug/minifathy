// app.js — على مزاجك PWA
// منطق خالص في الأول (بيتختبر في نود)، وبعده ربط الواجهة (بيشتغل في المتصفح بس).
// مفيش أي مكتبة خارجية. كل حاجة محلية، والطلب الوحيد الممكن للشبكة هو اللابتوب.

(function (root) {
  "use strict";

  // التوقيت: كل عرض وكتابة للوقت بتوقيت القاهرة عن طريق tz.js.
  var TZ = root.MF_TZ || null;

  // ───────────────────────── ثوابت ─────────────────────────

  var STORE_STATE = "mf.state.v1";
  var STORE_THEME = "mf.theme.v1";
  var STORE_POSES = "mf.poses.v1";

  var MAX_LINE = 60;
  var MAX_ASK = 300;
  var MAX_LABEL = 22;
  var DEFAULT_EXPIRES = 60;

  var STATUS_COLORS = {
    busy: "#34C759",
    needs_you: "#FF9F0A",
    done: "#0A84FF",
    idle: "#8E8E93",
  };
  var STATUS_WORDS = { busy: "شغال", needs_you: "محتاجك", done: "خلص", idle: "فاضي" };
  var DEFAULT_STATUS = "busy";
  var ANGLES = { front: "أمامي", quarter: "٣ أرباع", side: "جانبي", back: "ضهر" };
  var FALLBACK_BASES = ["fallback", "_fallback", "default", "_default", "none"];

  // ───────────────────────── منطق خالص ─────────────────────────

  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function truncate(text, max) {
    var s = String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
    var chars = Array.from(s);
    if (chars.length <= max) return s;
    return chars.slice(0, Math.max(0, max - 1)).join("").replace(/\s+$/, "") + "…";
  }

  function two(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function statusColor(status) {
    return STATUS_COLORS[status] || STATUS_COLORS[DEFAULT_STATUS];
  }

  function statusWord(status) {
    return STATUS_WORDS[status] || STATUS_WORDS[DEFAULT_STATUS];
  }

  function formatClock(date) {
    if (!(date instanceof Date) || !isFinite(date.getTime())) return "—";
    if (TZ) return TZ.clock(date.getTime());
    return two(date.getHours()) + ":" + two(date.getMinutes());
  }

  // نفس دالة التطبيق والودجت بالظبط: أرقام عربية + مفرد/مثنى/جمع.
  function ar(n) {
    var digits = "٠١٢٣٤٥٦٧٨٩";
    return String(n).replace(/[0-9]/g, function (d) {
      return digits.charAt(Number(d));
    });
  }

  function arabicCount(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return ar(n) + " " + few;
    return ar(n) + " " + many;
  }

  function formatAge(ms) {
    if (typeof ms !== "number" || !isFinite(ms) || ms < 0) return "وقت التحديث مش مظبوط";
    var m = Math.floor(ms / 60000);
    if (m < 1) return "دلوقتي";
    if (m < 60) return "من " + arabicCount(m, "دقيقة", "دقيقتين", "دقايق", "دقيقة");
    var h = Math.floor(m / 60);
    if (h < 24) return "من " + arabicCount(h, "ساعة", "ساعتين", "ساعات", "ساعة");
    return "من " + arabicCount(Math.floor(h / 24), "يوم", "يومين", "أيام", "يوم");
  }

  function parseIso(value) {
    if (typeof value !== "string") return null;
    var s = value.trim();
    if (!s) return null;
    var t = Date.parse(s);
    return isFinite(t) ? new Date(t) : null;
  }

  function isoLocal(date) {
    var d = date instanceof Date ? date : new Date();
    if (TZ) return TZ.isoLocal(d.getTime());
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? "+" : "-";
    var a = Math.abs(off);
    return (
      d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" +
      two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) +
      sign + two(Math.floor(a / 60)) + ":" + two(a % 60)
    );
  }

  function angleOf(file) {
    var m = /^(front|quarter|side|back)[-_]/i.exec(String(file || ""));
    return m ? ANGLES[m[1].toLowerCase()] || "" : "";
  }

  // بياخد poses.json الجاهز (اسم الملف + الليبل + اللون) ويطلّع ليستة نضيفة.
  function buildPoseList(raw) {
    var arr = Array.isArray(raw) ? raw : raw && Array.isArray(raw.poses) ? raw.poses : [];
    var out = [];
    var seen = {};
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i] || {};
      var file = String(p.file || "").trim();
      if (!file || !/\.(png|jpe?g|webp)$/i.test(file)) continue;
      if (seen[file]) continue;
      var base = String(p.key || file.replace(/\.\w+$/, "")).toLowerCase();
      if (FALLBACK_BASES.indexOf(base) !== -1) continue;
      seen[file] = true;
      var label = p.label ? truncate(p.label, MAX_LABEL) : truncate(String(p.key || file).replace(/\.\w+$/, ""), MAX_LABEL);
      out.push({
        file: file,
        key: String(p.key || file.replace(/\.\w+$/, "")),
        label: label,
        angle: p.angle === undefined ? angleOf(file) : String(p.angle || ""),
        status: STATUS_COLORS[p.status] ? p.status : DEFAULT_STATUS,
      });
    }
    return out;
  }

  // الحالة من نص JSON. كل حاجة ناقصة ليها كلام صادق، مفيش تخمين.
  function resolveView(raw, nowMs, poses, opts) {
    var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now();
    var list = Array.isArray(poses) ? poses : [];
    var o = opts || {};
    var base = {
      ok: false,
      kind: "empty",
      label: "مفيش حالة",
      line: "لسه مفيش حالة متكتوبة",
      stateKey: "",
      poseFile: "",
      poseMissing: false,
      status: DEFAULT_STATUS,
      color: STATUS_COLORS.idle,
      timeText: "—",
      note: "",
      stale: true,
      posesCount: list.length,
    };

    if (!list.length) {
      return assign({}, base, { kind: "no-poses", label: "مفيش حالات", line: "ملف poses.json فاضي أو مش موجود", note: "الحل: حط صور الحالات في مجلد poses" });
    }
    if (raw === null || raw === undefined || String(raw).trim() === "") {
      return assign({}, base, {
        kind: "missing",
        line: o.error ? "مش قادر أقرا الحالة: " + truncate(o.error, 60) : "لسه مفيش حالة محفوظة",
        note: o.error ? "خطأ قراءة" : "",
      });
    }

    var data = null;
    try {
      data = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      return assign({}, base, { kind: "bad-json", label: "الحالة مش مقروءة", line: "الملف المحفوظ فيه غلط في الصيغة", note: "JSON بايظ" });
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return assign({}, base, { kind: "bad-json", label: "الحالة مش مقروءة", line: "المحفوظ مش كائن JSON", note: "صيغة غلط" });
    }

    var key = String(data.state || "").trim();
    if (!key) {
      return assign({}, base, { kind: "no-state", label: "الحالة ناقصة", line: "مفيش اسم حالة محفوظ", note: "الحقل state فاضي" });
    }

    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) { hit = list[i]; break; }
    if (!hit) for (var j = 0; j < list.length; j++) if (list[j].key.toLowerCase() === key.toLowerCase()) { hit = list[j]; break; }

    var status = STATUS_COLORS[data.status] ? data.status : hit ? hit.status : DEFAULT_STATUS;
    var label = data.label ? truncate(data.label, MAX_LABEL) : hit ? hit.label : truncate(key, MAX_LABEL);
    var updated = parseIso(data.updated_at);
    var exp = Number(data.expires_in_minutes);
    var safeExp = isFinite(exp) && exp > 0 && exp <= 10080 ? exp : DEFAULT_EXPIRES;
    var rawAge = updated ? now - updated.getTime() : null;
    var future = rawAge !== null && rawAge < -5 * 60 * 1000;
    var ageMs = rawAge === null ? null : Math.max(0, rawAge);
    var stale = ageMs === null || future || ageMs > safeExp * 60000;
    var fb = o.fallbackFile || "fallback.png";

    return assign({}, base, {
      ok: true,
      kind: stale ? "stale" : "fresh",
      stateKey: key,
      label: stale ? "قديم · " + label : label,
      line: data.line ? truncate(data.line, MAX_LINE) : "مفيش سطر من الأيجنت",
      status: status,
      color: stale ? STATUS_COLORS.idle : statusColor(status),
      timeText: updated ? formatClock(updated) + " · " + (future ? "وقت في المستقبل" : formatAge(ageMs)) : "وقت مش معروف",
      poseFile: hit ? hit.file : fb,
      poseMissing: !hit,
      note: !hit ? "مفيش صورة للحالة دي — دي البديلة" : future ? "وقت التحديث مش مظبوط" : "",
      stale: stale,
      updatedAt: data.updated_at || "",
      posesCount: list.length,
    });
  }

  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }

  // فتحي داس على حالة.
  function buildStateForPose(poseKey, poses, prev, nowMs) {
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var list = Array.isArray(poses) ? poses : [];
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].key === poseKey) { hit = list[i]; break; }
    if (!hit) return { ok: false, error: "الحالة مش موجودة: " + truncate(poseKey, 40) };
    var p = prev && typeof prev === "object" ? prev : {};
    var exp = Number(p.expires_in_minutes);
    return {
      ok: true,
      state: {
        state: hit.key,
        label: hit.label,
        status: hit.status,
        line: truncate(p.line || "", MAX_LINE),
        updated_at: isoLocal(new Date(now)),
        expires_in_minutes: isFinite(exp) && exp > 0 ? Math.min(10080, exp) : DEFAULT_EXPIRES,
        priority: 2,
        agent: "فتحي",
        source: "التطبيق",
      },
    };
  }

  // فتحي كتب سطر الأيجنت بنفسه.
  function buildStateForLine(text, poses, prev, nowMs) {
    var clean = truncate(text, MAX_ASK);
    if (!clean) return { ok: false, error: "السطر فاضي" };
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var p = prev && typeof prev === "object" ? prev : {};
    var list = Array.isArray(poses) ? poses : [];
    var key = String(p.state || "").trim();
    var hit = null;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) { hit = list[i]; break; }
    if (!hit) for (var j = 0; j < list.length; j++) if (list[j].key === "ask") { hit = list[j]; break; }
    if (!hit && list.length) hit = list[0];
    var out = {
      state: hit ? hit.key : key || "ask",
      line: truncate(clean, MAX_LINE),
      updated_at: isoLocal(new Date(now)),
      expires_in_minutes: DEFAULT_EXPIRES,
      priority: 2,
      agent: "فتحي",
      source: "سطر مكتوب بإيده",
    };
    if (hit) {
      out.label = hit.label;
      out.status = hit.status;
    }
    return { ok: true, state: out, full: clean };
  }

  // ── اللابتوب ──

  function routerConfig(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    var host = String(raw.host || "").trim();
    var port = Number(raw.port);
    if (!host || !isFinite(port) || port <= 0 || port > 65535) return null;
    var path = String(raw.path || "/state").trim() || "/state";
    if (path.charAt(0) !== "/") path = "/" + path;
    var timeout = Number(raw.timeout_ms);
    return {
      host: host,
      port: port,
      path: path,
      timeout: isFinite(timeout) && timeout > 0 ? Math.min(10000, timeout) : 4000,
      base: "http://" + host + ":" + port,
      url: "http://" + host + ":" + port + path,
    };
  }

  // ليه اللابتوب مش هيتكلم؟ السبب الحقيقي، مش «مش متاح» وخلاص.
  function routerBlockedReason(config, protocol, online) {
    if (online === false) return "مفيش نت على الجهاز — الحالة المحلية شغالة عادي";
    if (!config) return "مفيش إعدادات لابتوب (config.json)";
    if (protocol === "https:" && config.base.indexOf("http://") === 0) {
      return "الصفحة HTTPS واللابتوب http — المتصفح بيمنع الاتصال ده (mixed content)";
    }
    return "";
  }

  // مين الأحدث: الحالة المحلية ولا اللي جاية من اللابتوب؟
  // نفس المحتوى ولا لأ — للمقارنة لما الوقت يبقى متساوي
  function sameState(a, b) {
    if (!a || !b) return false;
    var keys = ["state", "line", "label", "status", "priority", "expires_in_minutes"];
    for (var i = 0; i < keys.length; i++) {
      var va = a[keys[i]] === undefined || a[keys[i]] === null ? "" : String(a[keys[i]]);
      var vb = b[keys[i]] === undefined || b[keys[i]] === null ? "" : String(b[keys[i]]);
      if (va !== vb) return false;
    }
    return true;
  }

  function mergeRouter(local, remote) {
    var l = parseIso(local && local.updated_at);
    var r = parseIso(remote && remote.updated_at);
    if (!remote || typeof remote !== "object" || !String(remote.state || "").trim()) return { take: "local", reason: "المخزن مبعتلوش حالة" };
    if (!l) return { take: "remote", reason: "مفيش وقت محلي" };
    if (!r) return { take: "local", reason: "وقت المخزن مش مفهوم" };
    if (r.getTime() > l.getTime()) return { take: "remote", reason: "المخزن أحدث" };
    // نفس الثانية والمحتوى مختلف: المحلي هو اللي يكتب، عشان النسختين مايفضلوش مختلفين
    if (r.getTime() === l.getTime() && local && !sameState(local, remote)) {
      return { take: "local", push: true, reason: "نفس الوقت والمحتوى مختلف — المحلي يكتب" };
    }
    return { take: "local", reason: "المحلي أحدث أو نفس الوقت" };
  }

  function syncLabel(state) {
    if (!state) return "محلي";
    if (state.synced) return "متزامن";
    if (state.blocked) return "محلي بس";
    return "محلي";
  }

  // ───────────────────────── ربط الواجهة ─────────────────────────

  var MF = {
    STORE_STATE: STORE_STATE,
    STORE_THEME: STORE_THEME,
    STORE_POSES: STORE_POSES,
    esc: esc,
    truncate: truncate,
    statusColor: statusColor,
    statusWord: statusWord,
    formatClock: formatClock,
    formatAge: formatAge,
    parseIso: parseIso,
    isoLocal: isoLocal,
    angleOf: angleOf,
    buildPoseList: buildPoseList,
    resolveView: resolveView,
    buildStateForPose: buildStateForPose,
    buildStateForLine: buildStateForLine,
    routerConfig: routerConfig,
    routerBlockedReason: routerBlockedReason,
    mergeRouter: mergeRouter,
    syncLabel: syncLabel,
  };

  // ── الحالة العامة ──

  var S = {
    poses: [],
    state: null,
    view: null,
    config: null,
    sync: { synced: false, blocked: "", at: 0, detail: "" },
    theme: "auto",
    install: { event: null, standalone: false, ios: false },
  };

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

  function loadState() {
    var raw = readStore(STORE_STATE);
    if (!raw) return null;
    try {
      var d = JSON.parse(raw);
      return d && typeof d === "object" && !Array.isArray(d) ? d : null;
    } catch (e) {
      return { __broken: true };
    }
  }

  function saveState(obj) {
    return writeStore(STORE_STATE, JSON.stringify(obj));
  }

  function rawStateForView() {
    if (!S.state) return null;
    if (S.state.__broken) return "{";
    return JSON.stringify(S.state);
  }

  function $(id) {
    return document.getElementById(id);
  }

  function applyTheme(theme) {
    S.theme = theme;
    writeStore(STORE_THEME, theme);
    var rootEl = document.documentElement;
    if (theme === "auto") rootEl.removeAttribute("data-theme");
    else rootEl.setAttribute("data-theme", theme);
    var btn = $("themeBtn");
    if (btn) btn.textContent = theme === "dark" ? "☾" : theme === "light" ? "☀" : "◐";
  }

  function render() {
    S.view = resolveView(rawStateForView(), Date.now(), S.poses, {});
    var v = S.view;
    document.documentElement.style.setProperty("--c", v.color);

    var pose = $("pose");
    if (pose) {
      if (v.poseFile) {
        pose.src = "poses/" + v.poseFile;
        pose.hidden = false;
        pose.classList.remove("miss");
      } else {
        pose.hidden = true;
      }
    }
    var noPose = $("noPose");
    if (noPose) noPose.hidden = !!v.poseFile;

    var label = $("label");
    if (label) label.textContent = v.label;
    var line = $("line");
    if (line) line.textContent = v.line;
    var time = $("time");
    if (time) time.textContent = v.timeText;
    var note = $("note");
    if (note) {
      note.textContent = v.note;
      note.hidden = !v.note;
    }
    var dot = $("dot");
    if (dot) dot.style.background = v.color;

    var sync = $("sync");
    if (sync) {
      var txt = syncLabel(S.sync);
      sync.textContent = txt;
      sync.className = "sync" + (S.sync.synced ? " on" : S.sync.blocked ? " off" : "");
      sync.title = S.sync.blocked || S.sync.detail || txt;
    }
    var posesBtn = $("posesCount");
    if (posesBtn) posesBtn.textContent = ar(S.poses.length);
  }

  function renderGrid() {
    var grid = $("grid");
    if (!grid) return;
    if (!S.poses.length) {
      grid.innerHTML = '<p class="empty">مفيش حالات — ملف poses/poses.json مش موجود أو فاضي.</p>';
      return;
    }
    var html = "";
    for (var i = 0; i < S.poses.length; i++) {
      var p = S.poses[i];
      html +=
        '<button class="cell" data-key="' + esc(p.key) + '" data-label="' + esc(p.label) + '" type="button">' +
        '<span class="thumb"><img src="poses/' + esc(p.file) + '" alt="" loading="lazy" onerror="this.parentNode.classList.add(\'miss\')"></span>' +
        '<span class="cap">' + esc(p.label) + (p.angle ? '<small>' + esc(p.angle) + "</small>" : "") + "</span>" +
        "</button>";
    }
    grid.innerHTML = html;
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

  var toastTimer = null;
  function toast(text) {
    var el = $("toast");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
    }, 2400);
  }

  function pickPose(key) {
    var built = buildStateForPose(key, S.poses, S.state, Date.now());
    if (!built.ok) {
      toast(built.error);
      return;
    }
    S.state = built.state;
    var saved = saveState(S.state);
    if (!saved) toast("مش قادر أحفظ على الجهاز — الحالة هتضيع لو قفلت");
    closeSheet("poses");
    render();
    toast("بقيت " + (S.state.label || S.state.state));
    pushToRouter();
  }

  function saveLine() {
    var ta = $("lineText");
    if (!ta) return;
    var built = buildStateForLine(ta.value, S.poses, S.state, Date.now());
    if (!built.ok) {
      toast(built.error);
      return;
    }
    S.state = built.state;
    saveState(S.state);
    closeSheet("line");
    render();
    toast("السطر اتحفظ");
    pushToRouter();
  }

  // ── المخزن المشترك على GitHub (بديل اللابتوب) ──

  function cloudReady() {
    try {
      return !!(root.MFCloud && root.MFCloud.ready && root.MFCloud.ready());
    } catch (e) {
      return false;
    }
  }

  async function pullFromCloud() {
    var r;
    try {
      r = await root.MFCloud.get();
    } catch (e) {
      r = { ok: false, error: (e && e.message) || String(e) };
    }
    if (!r.ok) {
      S.sync = { synced: false, blocked: "", at: Date.now(), detail: r.error || "المخزن مش رادّ" };
      render();
      renderRouterPanel();
      return r;
    }
    var decision = { take: "local", reason: "مفيش ملف لسه" };
    if (r.doc) {
      decision = mergeRouter(S.state, r.doc);
      if (decision.take === "remote") {
        S.state = r.doc;
        saveState(r.doc);
        render();
      } else if (decision.push) {
        await pushToCloud();
      }
    }
    S.sync = { synced: true, blocked: "", at: Date.now(), detail: formatClock(new Date()) };
    render();
    renderRouterPanel();
    return { ok: true, decision: decision };
  }

  async function pushToCloud() {
    if (!S.state || S.state.__broken) return { ok: false, error: "مفيش حالة" };
    var w;
    try {
      w = await root.MFCloud.put(S.state);
      if (!w.ok && w.conflict) {
        var again = await root.MFCloud.get();
        if (again.ok) w = await root.MFCloud.put(S.state);
      }
    } catch (e) {
      w = { ok: false, error: (e && e.message) || String(e) };
    }
    S.sync = { synced: !!w.ok, blocked: "", at: Date.now(), detail: w.ok ? formatClock(new Date()) : (w.error || "") };
    render();
    renderRouterPanel();
    return w;
  }

  function cloudPanelText() {
    if (!root.MFCloud) return "ملف المخزن مش محمّل";
    var c = root.MFCloud.cfg();
    if (!c.token) return "لسه مفيش توكن";
    if (!c.repo) return "لسه مفيش ريبو";
    return "متظبط على " + c.repo;
  }

  function bindCloud() {
    var tok = $("cloudToken");
    var rep = $("cloudRepo");
    var save = $("cloudSave");
    var state = $("cloudState");
    if (state) state.textContent = cloudPanelText();
    if (root.MFCloud) {
      if (tok) tok.value = root.MFCloud.cfg().token;
      if (rep) rep.value = root.MFCloud.cfg().repo;
    }
    if (!save) return;
    save.addEventListener("click", async function () {
      if (!root.MFCloud) {
        toast("ملف المخزن مش محمّل");
        return;
      }
      root.MFCloud.save({ token: tok ? tok.value : "", repo: rep ? rep.value : "" });
      if (!root.MFCloud.ready()) {
        if (state) state.textContent = "ناقص التوكن أو الريبو";
        toast("ناقص التوكن أو الريبو");
        return;
      }
      if (state) state.textContent = "بنجرّب...";
      save.disabled = true;
      var t = await root.MFCloud.selftest();
      save.disabled = false;
      if (t.ok) {
        if (state) state.textContent = "الاختبار نجح — كتبنا وقرينا ومسحنا";
        toast("المخزن شغال");
        pullFromCloud();
      } else {
        if (state) state.textContent = "الاختبار فشل · " + (t.error || "مش عارف السبب");
        toast("الاختبار فشل");
      }
    });
  }

  function routerPanelText() {
    if (cloudReady()) {
      if (S.sync.synced) return "متزامن مع GitHub · " + (S.sync.detail || "آخر تزامن دلوقتي");
      if (S.sync.detail) return "المخزن مش رادّ · " + S.sync.detail;
      return "المخزن متظبط — لسه مجرّبناش";
    }
    var blocked = routerBlockedReason(S.config, location.protocol, navigator.onLine);
    if (blocked) return blocked;
    if (S.sync.synced) return "متزامن مع المخزن · " + (S.sync.detail || "آخر تزامن دلوقتي");
    if (S.sync.detail) return "المخزن مش متاح · " + S.sync.detail;
    return "لسه مجرّبناش";
  }

  function renderRouterPanel() {
    var el = $("routerState");
    if (el) el.textContent = routerPanelText();
  }

  async function pullFromRouter() {
    if (cloudReady()) return pullFromCloud();
    var blocked = routerBlockedReason(S.config, location.protocol, navigator.onLine);
    if (blocked) {
      S.sync = { synced: false, blocked: blocked, at: Date.now(), detail: "" };
      render();
      renderRouterPanel();
      return { ok: false, error: blocked };
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, S.config.timeout) : null;
    try {
      var res = await fetch(S.config.url, { method: "GET", cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error("رد " + res.status);
      var data = await res.json();
      var decision = mergeRouter(S.state, data);
      if (decision.take === "remote") {
        S.state = data;
        saveState(data);
        render();
      }
      S.sync = { synced: true, blocked: "", at: Date.now(), detail: formatClock(new Date()) };
      render();
      renderRouterPanel();
      return { ok: true, decision: decision };
    } catch (e) {
      var msg = e && e.name === "AbortError" ? "مفيش رد في الوقت المسموح" : (e && e.message) || String(e);
      S.sync = { synced: false, blocked: "", at: Date.now(), detail: msg };
      render();
      renderRouterPanel();
      return { ok: false, error: msg };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function pushToRouter() {
    if (cloudReady()) return pushToCloud();
    var blocked = routerBlockedReason(S.config, location.protocol, navigator.onLine);
    if (blocked || !S.state || S.state.__broken) return { ok: false, error: blocked || "مفيش حالة" };
    try {
      var res = await fetch(S.config.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(S.state),
      });
      if (!res.ok) throw new Error("رد " + res.status);
      S.sync = { synced: true, blocked: "", at: Date.now(), detail: formatClock(new Date()) };
      render();
      return { ok: true };
    } catch (e) {
      S.sync = { synced: false, blocked: "", at: Date.now(), detail: (e && e.message) || String(e) };
      render();
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }

  function isStandalone() {
    try {
      return (
        (root.matchMedia && root.matchMedia("(display-mode: standalone)").matches) ||
        (root.navigator && root.navigator.standalone === true)
      );
    } catch (e) {
      return false;
    }
  }

  function isIOS() {
    var ua = (root.navigator && root.navigator.userAgent) || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    // iPadOS 13+ بيقول Mac
    return /Macintosh/.test(ua) && !!(root.navigator && root.navigator.maxTouchPoints > 1);
  }

  function refreshInstallButton() {
    var btn = $("installBtn");
    if (!btn) return;
    if (S.install.standalone) {
      btn.hidden = true;
      return;
    }
    // Chrome/Edge: فيه حدث تثبيت حقيقي
    if (S.install.event) {
      btn.hidden = false;
      var l1 = $("installLbl");
      if (l1) l1.textContent = "ثبّت";
      btn.setAttribute("aria-label", "ثبّت التطبيق");
      return;
    }
    // iOS: مفيش حدث — بنوري الشرح
    if (S.install.ios) {
      btn.hidden = false;
      var l2 = $("installLbl");
      if (l2) l2.textContent = "على الشاشة";
      btn.setAttribute("aria-label", "ثبّت على الشاشة الرئيسية");
      return;
    }
    btn.hidden = true;
  }

  async function doInstall() {
    if (S.install.event) {
      try {
        S.install.event.prompt();
        var choice = await S.install.event.userChoice;
        S.install.event = null;
        refreshInstallButton();
        if (choice && choice.outcome === "accepted") toast("اتثبت — دوّر على الأيقونة");
        return;
      } catch (e) {
        S.install.event = null;
      }
    }
    openSheet("install");
  }

  function bind() {
    bindCloud();
    document.addEventListener("click", function (ev) {
      var t = ev.target;
      var cell = t && t.closest ? t.closest(".cell") : null;
      if (cell) {
        pickPose(cell.getAttribute("data-key"));
        return;
      }
      var closer = t && t.closest ? t.closest("[data-close]") : null;
      if (closer) closeSheet(closer.getAttribute("data-close"));
    });

    var b;
    if ((b = $("btnPoses"))) b.addEventListener("click", function () { openSheet("poses"); });
    if ((b = $("btnLine"))) b.addEventListener("click", function () { openSheet("line"); });
    if ((b = $("btnRouter"))) b.addEventListener("click", function () { openSheet("router"); renderRouterPanel(); pullFromRouter(); });
    if ((b = $("saveLine"))) b.addEventListener("click", saveLine);
    if ((b = $("retryRouter"))) b.addEventListener("click", function () { renderRouterPanel(); pullFromRouter(); });
    if ((b = $("installBtn"))) b.addEventListener("click", doInstall);
    window.addEventListener("beforeinstallprompt", function (ev) {
      ev.preventDefault();
      S.install.event = ev;
      refreshInstallButton();
    });
    window.addEventListener("appinstalled", function () {
      S.install.event = null;
      S.install.standalone = true;
      refreshInstallButton();
      toast("التطبيق اتثبت");
    });
    if ((b = $("themeBtn"))) {
      b.addEventListener("click", function () {
        applyTheme(S.theme === "auto" ? "dark" : S.theme === "dark" ? "light" : "auto");
      });
    }
    var ta = $("lineText");
    if (ta) {
      ta.addEventListener("input", function () {
        var c = $("lineCount");
        if (c) c.textContent = ta.value.length + " / " + MAX_ASK;
      });
    }
    window.addEventListener("online", function () { render(); });
    window.addEventListener("offline", function () { render(); });
  }

  async function loadPoses() {
    var cached = readStore(STORE_POSES);
    if (cached) {
      try {
        S.poses = buildPoseList(JSON.parse(cached));
      } catch (e) {
        S.poses = [];
      }
    }
    try {
      var res = await fetch("poses/poses.json", { cache: "no-cache" });
      if (res.ok) {
        var data = await res.json();
        S.poses = buildPoseList(data);
        writeStore(STORE_POSES, JSON.stringify(data));
      }
    } catch (e) {
      // مفيش نت؟ اللي في الكاش كفاية. مفيش كاش؟ الشبكة هتقول مفيش حالات.
    }
  }

  async function loadConfig() {
    try {
      var res = await fetch("config.json", { cache: "no-cache" });
      if (res.ok) S.config = routerConfig(await res.json());
    } catch (e) {
      S.config = null;
    }
  }

  async function boot() {
    S.theme = readStore(STORE_THEME) || "auto";
    applyTheme(S.theme);
    S.state = loadState();
    await loadConfig();
    await loadPoses();
    renderGrid();
    bind();
    render();
    renderRouterPanel();

    S.install.standalone = isStandalone();
    S.install.ios = isIOS();
    refreshInstallButton();

    var m = /[?&]sheet=(poses|line|router)/.exec(location.search || "");
    if (m) setTimeout(function () { openSheet(m[1]); }, 120);

    var splash = $("splash");
    if (splash) {
      splash.classList.add("gone");
      setTimeout(function () {
        splash.hidden = true;
      }, 420);
    }

    if ("serviceWorker" in navigator) {
      try {
        await navigator.serviceWorker.register("sw.js");
      } catch (e) {
        // SW مش شرط للتشغيل — بس من غيره مفيش offline بعد أول تحميل.
      }
    }
    pullFromRouter();
  }

  MF.boot = boot;
  MF.__state = S;
  MF.pickPose = pickPose;
  MF.saveLine = saveLine;
  MF.pullFromRouter = pullFromRouter;
  MF.pullFromCloud = pullFromCloud;
  MF.pushToCloud = pushToCloud;
  MF.pushToRouter = pushToRouter;
  MF.isStandalone = isStandalone;
  MF.isIOS = isIOS;

  root.MF = MF;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = MF;
  } else if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
})(typeof window !== "undefined" ? window : globalThis);
