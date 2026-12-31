// MiniFathyApp.js — تطبيق ميني فتحي جوه Scriptable
//
// بيفتح WebView ملء الشاشة: الصورة + الحالة + سطر الوكيل + وقت آخر تحديث،
// وتحتهم ٣ أزرار: «غيّر حالتي»، «اسأل الأيجنت»، «الراوتر».
//
// إزاي الصفحة بتكلم Scriptable: WebView مبيسمحش للصفحة تنادي كود Scriptable
// مباشرة. الطريقة الوحيدة الشغالة هي إن الصفحة تعمل navigate لمخطّط مخصص
// (mfathy://...) وScriptable يمسكه في shouldAllowRequest ويرجّع false،
// فالصفحة تفضل زي ما هي والكود بتاعنا يكون اشتغل.
// والعكس (Scriptable → الصفحة) بـ evaluateJavaScript.
//
// القواعد:
// - كل حاجة محلية. مفيش أي طلب شبكة غير للراوتر على الشبكة المحلية.
// - مفيش تخمين: مفيش حالة، JSON بايظ، صورة ناقصة، صفر وضعيات، راوتر مش موجود —
//   كل واحدة ليها كلام صادق مكتوب، مش حالة مزيفة.
// - «اسأل الأيجنت» مش شات لحظي: السطر بيروح لملف الحالة، والأيجنت بيقراه بعدين.

const APP = (function () {
  const FOLDER = "MiniFathy";
  const STATE_FILE = "state.json";
  const POSES_DIR = "poses";
  const INDEX_FILE = "index.json";
  const INBOX_FILE = "inbox.json";
  const ROUTER_FILE = "router.json";
  const SCHEME = "mfathy://";
  const APP_VERSION = "1.2.0";
  const SITE_BASE = "https://fathysaid122-depug.github.io/minifathy";
  const REMOTE_POSES = SITE_BASE + "/poses/poses.json";
  const CACHE_FILE = ".poses-cache.json";

  const MAX_LINE = 60;
  const MAX_ASK = 300;
  const MAX_LABEL = 22;

  const STATUS_COLORS = {
    busy: "#34C759",
    needs_you: "#FF9F0A",
    done: "#0A84FF",
    idle: "#8E8E93",
  };
  const STATUS_WORDS = {
    busy: "شغال",
    needs_you: "محتاجك",
    done: "خلص",
    idle: "فاضي",
  };
  const DEFAULT_STATUS = "busy";
  const FALLBACK_BASES = ["fallback", "_fallback", "default", "_default", "none"];

  // ───────────────────────── منطق خالص (بيتختبر في نود) ─────────────────────────

  // أي نص جاي من ملف أو من فتحي بيتحط في HTML لازم يتهرّب الأول.
  function esc(value) {
    const s = String(value === null || value === undefined ? "" : value);
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");
  }

  function truncate(text, max) {
    const s = String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
    const chars = Array.from(s);
    if (chars.length <= max) return s;
    return chars.slice(0, Math.max(0, max - 1)).join("").replace(/\s+$/, "") + "…";
  }

  function statusColor(status) {
    return STATUS_COLORS[status] || STATUS_COLORS[DEFAULT_STATUS];
  }

  function statusWord(status) {
    return STATUS_WORDS[status] || STATUS_WORDS[DEFAULT_STATUS];
  }

  function two(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatClock(date) {
    if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return "—";
    return two(date.getHours()) + ":" + two(date.getMinutes());
  }

  // عمر الحالة بالكلام المصري. الأرقام عربية-هندية زي باقي التطبيق.
  function formatAge(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "وقت غريب";
    const m = Math.floor(ms / 60000);
    if (m < 1) return "دلوقتي";
    if (m < 60) return "من " + m + " دقيقة";
    const h = Math.floor(m / 60);
    if (h < 24) return "من " + h + " ساعة";
    const d = Math.floor(h / 24);
    return "من " + d + " يوم";
  }

  function parseIso(value) {
    if (typeof value !== "string") return null;
    const s = value.trim();
    if (!s) return null;
    const t = Date.parse(s);
    return Number.isFinite(t) ? new Date(t) : null;
  }

  function prettifyName(name) {
    let s = String(name || "").trim();
    s = s.replace(/^(front|quarter|side|back)[-_ ]+/i, "");
    s = s.replace(/[-_]+/g, " ").trim();
    return s || "حالة";
  }

  // ليستة الوضعيات من index.json + أسماء الملفات. مفيش ليستة ثابتة في الكود.
  function isFallbackKey(key) {
    const k = String(key || "").trim().toLowerCase();
    return FALLBACK_BASES.indexOf(k) !== -1;
  }

  // صورة البديلة مش بتظهر في الشبكة — بتستخدم بس لما الوضعية تبقى ناقصة.
  function findFallback(names) {
    const arr = Array.isArray(names) ? names : [];
    for (let i = 0; i < arr.length; i++) {
      const raw = String(arr[i] || "");
      if (!/\.(png|jpe?g|webp)$/i.test(raw)) continue;
      const key = raw.replace(/\.(png|jpe?g|webp)$/i, "");
      if (isFallbackKey(key)) return raw;
    }
    return null;
  }

  function buildPoseList(names, meta) {
    const list = [];
    const seen = {};
    const arr = Array.isArray(names) ? names : [];
    for (let i = 0; i < arr.length; i++) {
      // بتقبل أسماء ملفات (من الجهاز) أو كائنات جاهزة (من poses.json على الموقع).
      const item = arr[i];
      const isObj = item && typeof item === "object";
      const raw = isObj ? String(item.file || "") : String(item || "");
      if (!/\.(png|jpe?g|webp)$/i.test(raw)) continue;
      const key = isObj && item.key ? String(item.key) : raw.replace(/\.(png|jpe?g|webp)$/i, "");
      if (!key || key.charAt(0) === "." || seen[key]) continue;
      if (isFallbackKey(key)) continue;
      seen[key] = true;
      const m = isObj ? item : pickMeta(meta, key);
      const label = m.label ? truncate(m.label, MAX_LABEL) : truncate(prettifyName(key), MAX_LABEL);
      const status = STATUS_COLORS[m.status] ? m.status : DEFAULT_STATUS;
      list.push({ key: key, file: raw, label: label, status: status });
    }

    // لو أكتر من وضعية بنفس الليبل (نفس التعبير بزوايا مختلفة)، الزاوية بتتكتب
    // جنبه عشان الشبكة تبقى واضحة ومحدش يدوس على الغلط.
    const counts = {};
    for (let i = 0; i < list.length; i++) counts[list[i].label] = (counts[list[i].label] || 0) + 1;
    for (let i = 0; i < list.length; i++) {
      list[i].angle = counts[list[i].label] > 1 ? angleWord(list[i].key) : "";
    }
    return list;
  }

  function angleWord(key) {
    const m = /^(front|quarter|side|back)[-_]/i.exec(String(key || ""));
    if (!m) return "";
    const a = m[1].toLowerCase();
    if (a === "front") return "أمامي";
    if (a === "quarter") return "٣ أرباع";
    if (a === "side") return "جانبي";
    return "ضهر";
  }

  // الليبل والألوان: بالاسم الكامل، وبعدين من غير الزاوية، وبعدين من أي مدخل
  // في index.json بيشاور على نفس الصورة (زي «بيلعب كورة» ← front-football).
  function pickMeta(meta, key) {
    const m = meta && typeof meta === "object" ? meta : {};
    if (m[key] && typeof m[key] === "object") return m[key];
    const bare = String(key || "").replace(/^(front|quarter|side|back)[-_]/i, "");
    if (bare && m[bare] && typeof m[bare] === "object") return m[bare];
    let found = null;
    const keys = Object.keys(m);
    for (let i = 0; i < keys.length; i++) {
      const v = m[keys[i]];
      if (!v || typeof v !== "object") continue;
      if (String(v.image || "") !== key) continue;
      if (found === null) found = v;
      if (/[\u0600-\u06FF]/.test(keys[i])) return v;
    }
    return found || {};
  }

  // بيحوّل ملف الحالة لعرض جاهز. كل حاجة ناقصة ليها كلام صادق.
  function resolveView(raw, nowMs, poses, opts) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = Array.isArray(poses) ? poses : [];
    const o = opts || {};
    const fbFile = o.fallbackFile || "fallback.png";
    const imageBase = typeof o.imageBase === "string" ? o.imageBase : POSES_DIR + "/";
    const base = {
      ok: false,
      kind: "empty",
      stateKey: "",
      label: "مفيش حالة",
      line: "لسه مفيش حالة متكتوبة",
      status: DEFAULT_STATUS,
      color: STATUS_COLORS.idle,
      dot: STATUS_COLORS.idle,
      timeText: "—",
      ageText: "",
      poseFile: "",
      poseMissing: false,
      note: "",
      stale: false,
      posesCount: list.length,
    };

    if (list.length === 0) {
      return Object.assign({}, base, {
        kind: "no-poses",
        label: "مفيش وضعيات",
        line: "مجلد poses فاضي — حط الصور جواه",
        note: "مفيش ولا صورة في poses/",
        poseFile: fbFile,
        poseSrc: imageBase + fbFile,
      });
    }
    if (raw === null || raw === undefined || String(raw).trim() === "") {
      // مفيش حالة ≠ مفيش شخصية. البديلة بتظهر دايماً، والناقص هو الحالة.
      return Object.assign({}, base, {
        kind: "missing",
        poseFile: fbFile,
        poseSrc: imageBase + fbFile,
        line: o.error ? "مش قادر أقرا الملف: " + truncate(o.error, 60) : "لسه مفيش state.json",
        note: o.error ? "خطأ قراءة" : "الملف مش موجود",
      });
    }

    let data = null;
    try {
      data = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (e) {
      return Object.assign({}, base, {
        kind: "bad-json",
        label: "الحالة مش مقروءة",
        line: "state.json فيه غلط في الصيغة",
        note: "JSON بايظ",
      });
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return Object.assign({}, base, {
        kind: "bad-json",
        label: "الحالة مش مقروءة",
        line: "state.json مش كائن JSON",
        note: "صيغة غلط",
      });
    }

    const stateKey = String(data.state || data.pose || data.mood || "").trim();
    if (!stateKey) {
      return Object.assign({}, base, {
        kind: "no-state",
        label: "الحالة ناقصة",
        line: "مفيش اسم حالة في state.json",
        note: "الحقل state فاضي",
      });
    }

    const hit = list.filter(function (p) {
      return p.key === stateKey;
    })[0];
    const byName = hit
      ? hit
      : list.filter(function (p) {
          return p.key.toLowerCase() === stateKey.toLowerCase();
        })[0];

    const metaStatus = data.status && STATUS_COLORS[data.status] ? data.status : byName ? byName.status : DEFAULT_STATUS;
    const label = data.label ? truncate(data.label, MAX_LABEL) : byName ? byName.label : truncate(prettifyName(stateKey), MAX_LABEL);

    const updated = parseIso(data.updated_at);
    const expiresMin = Number(data.expires_in_minutes);
    const safeExpires = Number.isFinite(expiresMin) && expiresMin > 0 && expiresMin <= 10080 ? expiresMin : 60;
    const ageMs = updated ? Math.max(0, now - updated.getTime()) : null;
    const future = updated ? now - updated.getTime() < -5 * 60 * 1000 : false;
    const stale = ageMs === null || future || ageMs > safeExpires * 60000;

    const line = data.line ? truncate(data.line, MAX_LINE) : "مفيش سطر من الوكيل";

    let poseFile = "";
    let poseMissing = false;
    if (byName) poseFile = byName.file;
    else {
      poseFile = fbFile;
      poseMissing = true;
    }

    return Object.assign({}, base, {
      ok: true,
      kind: stale ? "stale" : "fresh",
      stateKey: stateKey,
      label: stale ? "قديم · " + label : label,
      line: line,
      status: metaStatus,
      color: stale ? STATUS_COLORS.idle : statusColor(metaStatus),
      dot: stale ? STATUS_COLORS.idle : statusColor(metaStatus),
      timeText: updated ? formatClock(updated) + " · " + formatAge(ageMs) : "وقت مش معروف",
      ageText: ageMs === null ? "" : formatAge(ageMs),
      poseFile: poseFile,
      poseSrc: poseFile ? imageBase + poseFile : "",
      poseMissing: poseMissing,
      note: poseMissing ? "مفيش صورة للوضعية دي — دي البديلة" : future ? "الوقت في المستقبل" : "",
      stale: stale,
      posesCount: list.length,
      updatedAt: data.updated_at || "",
    });
  }

  // مخطّط المكالمات: mfathy://pose?name=x · mfathy://ask?text=y · mfathy://router · mfathy://close
  function parseCallback(url) {
    const s = String(url || "");
    if (s.toLowerCase().indexOf(SCHEME) !== 0) return null;
    const rest = s.slice(SCHEME.length);
    const qi = rest.indexOf("?");
    const action = (qi === -1 ? rest : rest.slice(0, qi)).replace(/\/+$/, "").toLowerCase();
    const query = qi === -1 ? "" : rest.slice(qi + 1);
    const params = {};
    if (query) {
      const parts = query.split("&");
      for (let i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        const eq = parts[i].indexOf("=");
        const k = eq === -1 ? parts[i] : parts[i].slice(0, eq);
        const v = eq === -1 ? "" : parts[i].slice(eq + 1);
        let dec = v;
        try {
          dec = decodeURIComponent(v.replace(/\+/g, " "));
        } catch (e) {
          dec = v;
        }
        params[k] = dec;
      }
    }
    return { action: action, params: params, raw: s };
  }

  // الحالة الجديدة لما فتحي يدوس على وضعية. بتحافظ على السطر والوقت بيتجدد.
  function buildStateForPose(poseKey, poses, prev, nowMs, isoFn) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const list = Array.isArray(poses) ? poses : [];
    const hit = list.filter(function (p) {
      return p.key === poseKey;
    })[0];
    if (!hit) return { ok: false, error: "الوضعية مش موجودة: " + truncate(poseKey, 40) };
    const p = prev && typeof prev === "object" && !Array.isArray(prev) ? prev : {};
    const iso = typeof isoFn === "function" ? isoFn : function (d) {
      return d.toISOString();
    };
    const out = {
      state: hit.key,
      line: truncate(p.line || "", MAX_LINE),
      updated_at: iso(new Date(now)),
      expires_in_minutes: Number.isFinite(Number(p.expires_in_minutes)) && Number(p.expires_in_minutes) > 0
        ? Math.min(10080, Number(p.expires_in_minutes))
        : 60,
      priority: 2,
      label: hit.label,
      status: hit.status,
      agent: "فتحي",
      source: "تطبيق ميني فتحي",
    };
    return { ok: true, state: out };
  }

  // سؤال فتحي: السطر بيروح للحالة، والنص الكامل بيروح لـ inbox.json للأيجنت.
  function buildAskUpdate(text, poses, prev, nowMs, isoFn) {
    const clean = truncate(text, MAX_ASK);
    if (!clean) return { ok: false, error: "النص فاضي" };
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const p = prev && typeof prev === "object" && !Array.isArray(prev) ? prev : {};
    const iso = typeof isoFn === "function" ? isoFn : function (d) {
      return d.toISOString();
    };
    const list = Array.isArray(poses) ? poses : [];
    const currentKey = String(p.state || "").trim();
    const hit = list.filter(function (x) {
      return x.key === currentKey;
    })[0] || list.filter(function (x) {
      return x.key.toLowerCase() === "ask";
    })[0] || (list.length ? list[0] : null);

    const state = {
      state: hit ? hit.key : currentKey || "ask",
      line: truncate(clean, MAX_LINE),
      updated_at: iso(new Date(now)),
      expires_in_minutes: 60,
      priority: 2,
      agent: "فتحي",
      source: "سؤال من التطبيق",
    };
    if (hit) {
      state.label = hit.label;
      state.status = hit.status;
    }
    return { ok: true, state: state, full: clean };
  }

  function pushInbox(list, entry, maxItems) {
    const cap = Number.isFinite(maxItems) && maxItems > 0 ? maxItems : 50;
    const arr = Array.isArray(list) ? list.slice() : [];
    arr.push(entry);
    return arr.slice(Math.max(0, arr.length - cap));
  }

  // إعدادات الراوتر. مفيش إعدادات = مفيش راوتر، ومنقولها صريح.
  function routerRequest(cfg) {
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
      return { ok: false, error: "مفيش router.json — الراوتر مش متاح" };
    }
    const host = String(cfg.host || "").trim();
    if (!host) return { ok: false, error: "مفيش host في router.json" };
    const port = Number(cfg.port);
    if (!Number.isFinite(port) || port <= 0 || port > 65535) {
      return { ok: false, error: "port غلط في router.json" };
    }
    let path = String(cfg.path || "/").trim();
    if (!path) path = "/";
    if (path.charAt(0) !== "/") path = "/" + path;
    const timeout = Number.isFinite(Number(cfg.timeout_seconds)) ? Number(cfg.timeout_seconds) : 3;
    return {
      ok: true,
      url: "http://" + host + ":" + port + path,
      timeout: Math.max(1, Math.min(10, timeout)),
    };
  }

  function routerResultText(status, body, error) {
    if (error) return "الراوتر مش متاح · " + truncate(error, 80);
    if (!Number.isFinite(status) || status <= 0) return "الراوتر مش متاح";
    if (status >= 200 && status < 300) {
      const t = truncate(String(body || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), 120);
      return "الراوتر رد (" + status + ")" + (t ? " · " + t : "");
    }
    return "الراوتر رد بكود " + status;
  }

  // ───────────────────────── HTML ─────────────────────────

  function buildGridHTML(poses, imageBase) {
    const list = Array.isArray(poses) ? poses : [];
    const base = typeof imageBase === "string" ? imageBase : POSES_DIR + "/";
    if (!list.length) {
      return '<p class="empty">مفيش وضعيات في poses/ — حط الصور جواه وبعدين افتح التطبيق تاني.</p>';
    }
    let out = '<div class="grid">';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      out +=
        '<button class="cell" data-key="' + esc(p.key) + '" data-label="' + esc(p.label) + '" onclick="pick(this)">' +
        '<span class="thumb"><img src="' + esc(base + p.file) + '" alt="" loading="lazy" onerror="this.parentNode.classList.add(\'miss\')"></span>' +
        '<span class="cap">' + esc(p.label) +
        (p.angle ? '<small class="ang">' + esc(p.angle) + "</small>" : "") +
        "</span>" +
        "</button>";
    }
    return out + "</div>";
  }

  function buildPageHTML(view, poses, opts) {
    const v = view || {};
    const o = opts || {};
    const color = v.color || STATUS_COLORS[DEFAULT_STATUS];
    const poseSrc = v.poseSrc || (v.poseFile ? POSES_DIR + "/" + v.poseFile : "");
    const img = poseSrc
      ? '<img id="pose" src="' + esc(poseSrc) + '" alt="" onerror="this.classList.add(\'miss\');document.getElementById(\'poseNote\').textContent=\'الصورة مش موجودة\';' +
        'document.getElementById(\'poseNote\').style.display=\'block\'">'
      : '<div class="nopose">مفيش صورة</div>';
    const note = v.note ? '<p id="poseNote" class="note">' + esc(v.note) + "</p>" : '<p id="poseNote" class="note" style="display:none"></p>';
    const stateLine = o.statusLine ? '<p class="status" id="status">' + esc(o.statusLine) + "</p>" : '<p class="status" id="status"></p>';

    return (
      "<!DOCTYPE html><html lang=\"ar\" dir=\"rtl\"><head>" +
      '<meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
      '<meta name="color-scheme" content="dark">' +
      '<meta name="mf-version" content="' + esc(APP_VERSION) + '">' +
      "<title>ميني فتحي</title>" +
      "<style>" + CSS + "</style>" +
      "</head><body>" +
      '<div class="app" id="app" style="--c:' + esc(color) + '">' +
      '<header class="hero" id="hero">' + img + "</header>" +
      '<main class="info">' +
      '<div class="titlerow"><span class="dot" id="dot"></span><h1 id="label">' + esc(v.label || "مفيش حالة") + "</h1></div>" +
      '<p class="line" id="line">' + esc(v.line || "") + "</p>" +
      note +
      '<p class="time" id="time">' + esc(v.timeText || "—") + "</p>" +
      stateLine +
      "</main>" +
      '<nav class="bar">' +
      '<button class="btn" onclick="openSheet(\'poses\')"><b>غيّر حالتي</b><small>' + esc(String((poses || []).length)) + " وضعية</small></button>" +
      '<button class="btn" onclick="openSheet(\'ask\')"><b>اسأل الأيجنت</b><small>سطر واحد</small></button>' +
      '<button class="btn" onclick="probeRouter()"><b>الراوتر</b><small>الشبكة المحلية</small></button>' +
      "</nav>" +
      "</div>" +

      '<div class="sheet" id="sheet-poses" aria-hidden="true">' +
      '<div class="sheethead"><span>اختار وضعيتك</span><button class="x" onclick="closeSheet(\'poses\')">تم</button></div>' +
      '<div class="sheetbody">' + buildGridHTML(poses, o.imageBase) + "</div></div>" +

      '<div class="sheet" id="sheet-ask" aria-hidden="true">' +
      '<div class="sheethead"><span>اسأل الأيجنت</span><button class="x" onclick="closeSheet(\'ask\')">إلغاء</button></div>' +
      '<div class="sheetbody">' +
      '<p class="hint">السطر بيروح لملف الحالة، والأيجنت بيقراه في النبضة الجاية. مش شات لحظي.</p>' +
      '<textarea id="askText" maxlength="300" rows="4" placeholder="اكتب سؤالك هنا…"></textarea>' +
      '<button class="send" onclick="sendAsk()">ابعته</button>' +
      '<p class="hint small" id="askCount">0 / 300</p>' +
      "</div></div>" +

      '<div class="sheet" id="sheet-router" aria-hidden="true">' +
      '<div class="sheethead"><span>الراوتر</span><button class="x" onclick="closeSheet(\'router\')">تم</button></div>' +
      '<div class="sheetbody">' +
      '<p class="hint">بيحاول يكلم الراوتر على اللابتوب في الشبكة المحلية. لو مش لاقيه، بيقول.</p>' +
      '<p class="rstate" id="routerState">لسه مجرّبناش</p>' +
      '<button class="send" onclick="probeRouter()">جرّب تاني</button>' +
      "</div></div>" +

      '<div class="toast" id="toast"></div>' +
      "<script>" + PAGE_JS + "</script>" +
      "</body></html>"
    );
  }

  const CSS = [
    "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}",
    "html,body{margin:0;padding:0;height:100%;background:#0B0E13;color:#F2F4F7;",
    "font-family:-apple-system,'SF Arabic',system-ui,sans-serif}",
    "body{padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}",
    ".app{display:flex;flex-direction:column;min-height:100%;max-width:520px;margin:0 auto}",
    ".hero{position:relative;flex:0 0 auto;height:40vh;min-height:220px;max-height:330px;",
    "display:flex;align-items:flex-end;justify-content:center;overflow:hidden;",
    "background:radial-gradient(115% 78% at 50% 98%,color-mix(in srgb,var(--c) 44%,transparent) 0%,",
    "color-mix(in srgb,var(--c) 8%,transparent) 46%,rgba(11,14,19,0) 72%),#0B0E13}",
    ".hero:after{content:'';position:absolute;inset:auto 0 0 0;height:96px;",
    "background:linear-gradient(to bottom,rgba(11,14,19,0),#0B0E13)}",
    "#pose{height:100%;max-width:100%;object-fit:contain;object-position:bottom;z-index:1;filter:drop-shadow(0 14px 26px rgba(0,0,0,.5))}",
    "#pose.miss{opacity:.25}",
    ".nopose{color:#8E8E93;font-size:15px;padding-bottom:60px;z-index:1}",
    ".info{flex:1 1 auto;display:flex;flex-direction:column;justify-content:center;padding:10px 20px 6px;text-align:center}",
    ".titlerow{display:flex;align-items:center;justify-content:center;gap:9px}",
    ".dot{width:10px;height:10px;border-radius:50%;background:var(--c);",
    "box-shadow:0 0 0 4px color-mix(in srgb,var(--c) 22%,transparent)}",
    "h1{font-size:24px;font-weight:800;margin:0;letter-spacing:-.2px}",
    ".line{font-size:15px;color:#C6CBD3;margin:8px 0 0;line-height:1.5;min-height:22px}",
    ".note{font-size:12px;color:#FF9F0A;margin:6px 0 0}",
    ".time{font-size:12px;color:#7C838E;margin:10px 0 0;font-variant-numeric:tabular-nums}",
    ".status{font-size:12px;color:#7C838E;margin:6px 0 0;min-height:0}",
    ".bar{display:flex;gap:10px;padding:14px 16px calc(16px + env(safe-area-inset-bottom));margin-top:0;flex:0 0 auto}",
    ".btn{flex:1;appearance:none;border:1px solid rgba(255,255,255,.09);",
    "background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.03));",
    "color:#F2F4F7;border-radius:15px;padding:12px 6px;display:flex;flex-direction:column;",
    "align-items:center;gap:3px;font-family:inherit;cursor:pointer}",
    ".btn:active{transform:scale(.97)}",
    ".btn b{font-size:13.5px;font-weight:700}",
    ".btn small{font-size:10.5px;color:#8E8E93}",
    ".sheet{position:fixed;inset:0;background:#0B0E13;z-index:20;display:flex;flex-direction:column;",
    "transform:translateY(100%);transition:transform .26s cubic-bezier(.32,.72,0,1);visibility:hidden}",
    ".sheet.open{transform:translateY(0);visibility:visible}",
    ".sheethead{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;",
    "border-bottom:1px solid rgba(255,255,255,.07);font-weight:700;font-size:15px;",
    "padding-top:calc(16px + env(safe-area-inset-top))}",
    ".x{appearance:none;border:0;background:transparent;color:#0A84FF;font-size:15px;font-weight:600;",
    "font-family:inherit;padding:6px 2px;cursor:pointer}",
    ".sheetbody{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:14px 14px 30px}",
    ".grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}",
    ".cell{appearance:none;border:1px solid rgba(255,255,255,.07);background:#151A22;border-radius:14px;",
    "padding:0;overflow:hidden;display:flex;flex-direction:column;cursor:pointer;font-family:inherit}",
    ".cell:active{transform:scale(.97)}",
    ".thumb{display:block;height:78px;background:#0F1319;position:relative}",
    ".thumb img{width:100%;height:100%;object-fit:contain;object-position:bottom}",
    ".thumb.miss:after{content:'صورة ناقصة';position:absolute;inset:0;display:flex;align-items:center;",
    "justify-content:center;font-size:10px;color:#7C838E}",
    ".cap{display:block;font-size:11px;color:#C6CBD3;padding:6px 4px 7px;text-align:center;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}",
    ".ang{display:block;font-size:9px;color:#7C838E;margin-top:1px}",
    ".empty{color:#8E8E93;font-size:14px;text-align:center;padding:40px 10px;line-height:1.7}",
    ".hint{font-size:12.5px;color:#8E8E93;line-height:1.6;margin:2px 2px 12px}",
    ".hint.small{font-size:11px;margin-top:8px;text-align:left;direction:ltr}",
    "textarea{width:100%;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:#151A22;",
    "color:#F2F4F7;font-family:inherit;font-size:15px;padding:12px;resize:none;line-height:1.5}",
    "textarea:focus{outline:none;border-color:rgba(10,132,255,.6)}",
    ".send{width:100%;margin-top:12px;appearance:none;border:0;border-radius:14px;padding:14px;",
    "background:#0A84FF;color:#fff;font-size:15px;font-weight:700;font-family:inherit;cursor:pointer}",
    ".send:active{opacity:.85}",
    ".rstate{font-size:14px;color:#E6E9EE;background:#151A22;border-radius:14px;padding:14px;line-height:1.6}",
    ".toast{position:fixed;left:50%;bottom:calc(26px + env(safe-area-inset-bottom));transform:translate(-50%,20px);",
    "background:#1E242E;color:#F2F4F7;font-size:13px;padding:10px 16px;border-radius:20px;opacity:0;",
    "transition:opacity .2s,transform .2s;pointer-events:none;z-index:40;max-width:88%;text-align:center}",
    ".toast.show{opacity:1;transform:translate(-50%,0)}",
    "@media (prefers-reduced-motion:reduce){*{transition:none!important}}",
  ].join("");

  const PAGE_JS = [
    "function q(id){return document.getElementById(id)}",
    "function toast(t){var e=q('toast');e.textContent=t;e.classList.add('show');",
    "clearTimeout(window.__tt);window.__tt=setTimeout(function(){e.classList.remove('show')},2200)}",
    "function openSheet(n){q('sheet-'+n).classList.add('open')}",
    "function closeSheet(n){q('sheet-'+n).classList.remove('open')}",
    "function nav(u){window.location.href=u}",
    // فتحي داس على وضعية: الصفحة تتغيّر فورًا، وبعدين الكود يكتب الملف.
    "function pick(el){var k=el.getAttribute('data-key');",
    "var img=el.querySelector('img');var cap=el.querySelector('.cap');",
    "var lab=el.getAttribute('data-label')||cap.textContent;",
    "if(img){var p=q('pose');if(p){p.src=img.src;p.classList.remove('miss')}}",
    "q('label').textContent=lab;q('line').textContent='اتغيّرت من التطبيق';",
    "closeSheet('poses');toast('غيّرت الحالة لـ '+lab);",
    "nav('mfathy://pose?name='+encodeURIComponent(k))}",
    "function sendAsk(){var t=q('askText').value.trim();",
    "if(!t){toast('اكتب حاجة الأول');return}",
    "q('askText').value='';q('askCount').textContent='0 / 300';closeSheet('ask');",
    "toast('اتبعت للأيجنت');nav('mfathy://ask?text='+encodeURIComponent(t))}",
    "function probeRouter(){openSheet('router');q('routerState').textContent='بجرّب…';nav('mfathy://router')}",
    "function routerResult(t){q('routerState').textContent=t}",
    // بينده من Scriptable بعد ما يكتب الملف: بيأكّد أو بيصحّح.
    "window.updateUI=function(p){try{",
    "if(p.label)q('label').textContent=p.label;",
    "if(p.line)q('line').textContent=p.line;",
    "if(p.timeText)q('time').textContent=p.timeText;",
    "if(p.color){document.getElementById('app').style.setProperty('--c',p.color);}",
    "if(p.poseFile){var p2=q('pose');if(p2){p2.src='poses/'+p.poseFile;p2.classList.remove('miss')}}",
    "if(p.note){var n=q('poseNote');n.textContent=p.note;n.style.display='block'}",
    "if(p.toast)toast(p.toast);",
    "if(p.error)toast(p.error);",
    "}catch(e){}}",
    "var ta=q('askText');if(ta){ta.addEventListener('input',function(){q('askCount').textContent=ta.value.length+' / 300'})}",
  ].join("\n");

  // ───────────────────────── قراءة وكتابة على الجهاز ─────────────────────────

  function ios() {
    try {
      return typeof FileManager !== "undefined" && typeof WebView !== "undefined";
    } catch (e) {
      return false;
    }
  }

  function dirCandidates() {
    const list = [];
    function add(fm, dir, src) {
      if (fm && dir) list.push({ fm: fm, dir: dir, src: src });
    }
    let ic = null;
    try {
      ic = FileManager.iCloud();
    } catch (e) {
      ic = null;
    }
    if (ic) {
      try {
        if (typeof ic.bookmarkExists === "function" && ic.bookmarkExists(FOLDER)) add(ic, ic.bookmarkedPath(FOLDER), "bookmark:" + FOLDER);
      } catch (e) {}
      try {
        if (typeof ic.bookmarkExists === "function" && ic.bookmarkExists("iCloud Drive")) {
          add(ic, ic.joinPath(ic.bookmarkedPath("iCloud Drive"), FOLDER), "bookmark:iCloud Drive");
        }
      } catch (e) {}
      try {
        add(ic, ic.joinPath(ic.documentsDirectory(), FOLDER), "iCloud");
      } catch (e) {}
    }
    try {
      const lf = FileManager.local();
      add(lf, lf.joinPath(lf.documentsDirectory(), FOLDER), "local");
    } catch (e) {}
    return list;
  }

  function firstExistingDir() {
    const list = dirCandidates();
    for (let i = 0; i < list.length; i++) {
      try {
        if (list[i].fm.fileExists(list[i].dir)) return list[i];
      } catch (e) {}
    }
    // مفيش مجلد خالص: بنعمل واحد محلي. Scriptable بيسمح بالكتابة هناك دايماً،
    // ومن غير أي إعداد من فتحي.
    try {
      const lf = FileManager.local();
      const dir = lf.joinPath(lf.documentsDirectory(), FOLDER);
      try {
        if (!lf.fileExists(dir)) lf.createDirectory(dir, true);
      } catch (e) {}
      return { fm: lf, dir: dir, src: "local-created", created: true };
    } catch (e) {
      return null;
    }
  }

  function readJsonFile(fm, path) {
    try {
      if (!fm.fileExists(path)) return { exists: false, data: null, raw: null, error: null };
    } catch (e) {
      return { exists: false, data: null, raw: null, error: null };
    }
    let raw = null;
    try {
      raw = fm.readString(path);
    } catch (e) {
      return { exists: true, data: null, raw: null, error: e && e.message ? e.message : String(e) };
    }
    try {
      return { exists: true, data: JSON.parse(raw), raw: raw, error: null };
    } catch (e) {
      return { exists: true, data: null, raw: raw, error: "JSON بايظ" };
    }
  }

  function isoLocal(d) {
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? "+" : "-";
    const a = Math.abs(off);
    return (
      d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" +
      two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) +
      sign + two(Math.floor(a / 60)) + ":" + two(a % 60)
    );
  }

  function writeJsonAtomic(fm, dir, name, obj) {
    const text = JSON.stringify(obj, null, 2) + "\n";
    try {
      if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    } catch (e) {}
    const target = fm.joinPath(dir, name);
    const tmp = fm.joinPath(dir, "." + name + ".tmp");
    fm.writeString(tmp, text);
    try {
      if (fm.fileExists(target)) fm.remove(target);
    } catch (e) {}
    fm.move(tmp, target);
    return target;
  }

  // مؤقت لمرة واحدة. في Scriptable بنستخدم Timer.schedule (مفيش مؤقتات ويب).
  function scheduleOnce(seconds, callback) {
    try {
      if (typeof Timer === "function" && typeof Timer.schedule === "function") {
        return Timer.schedule(seconds, false, callback);
      }
    } catch (e) {}
    // بره Scriptable (اختبارات نود) مفيش مؤقت — بنرجّع null ومفيش كسر.
    return null;
  }

  function fetchJson(url, timeoutSec) {
    // بيرجع {data} أو {error}. مفيش نت = خطأ واضح، مش استثناء بيكسر التطبيق.
    if (typeof Request !== "function") return Promise.resolve({ error: "Request مش متاح" });
    return new Promise(function (resolve) {
      let done = false;
      const finish = function (v) {
        if (!done) {
          done = true;
          resolve(v);
        }
      };
      try {
        const r = new Request(url);
        r.timeoutInterval = timeoutSec || 8;
        r.method = "GET";
        r.loadString()
          .then(function (text) {
            try {
              finish({ data: JSON.parse(text), raw: text });
            } catch (e) {
              finish({ error: "JSON بايظ من الموقع" });
            }
          })
          .catch(function (e) {
            finish({ error: e && e.message ? e.message : String(e) });
          });
      } catch (e) {
        finish({ error: e && e.message ? e.message : String(e) });
      }
      // Scriptable مفيهوش مؤقتات ويب. المؤقت بتاعه هو Timer.schedule.
      // لو الـpromise خلص الأول، الـdone بيمنع أي رد تاني من المؤقت.
      scheduleOnce((timeoutSec || 8) + 0.5, function () {
        finish({ error: "الموقع مش بيرد" });
      });
    });
  }

  // المصدر البعيد: poses.json من الموقع، وبعدين الكاش المحلي لو النت قطع.
  async function loadRemote(found) {
    const out = {
      poses: [],
      source: "none",
      imageBase: SITE_BASE + "/poses/",
      fallbackFile: "fallback.png",
      remoteError: null,
      cacheUsed: false,
    };
    const remote = await fetchJson(REMOTE_POSES, 8);
    if (remote.data) {
      out.poses = buildPoseList(remote.data.poses || remote.data, {});
      if (out.poses.length) {
        out.source = "remote";
        if (found && found.fm && found.dir) {
          try {
            writeJsonAtomic(found.fm, found.dir, CACHE_FILE, remote.data);
          } catch (e) {}
        }
        return out;
      }
      out.remoteError = "poses.json من الموقع فاضي";
    } else {
      out.remoteError = remote.error || "الموقع مش متاح";
    }
    if (found && found.fm && found.dir) {
      const cached = readJsonFile(found.fm, found.fm.joinPath(found.dir, CACHE_FILE));
      if (cached.data) {
        const list = buildPoseList(cached.data.poses || cached.data, {});
        if (list.length) {
          out.poses = list;
          out.source = "cache";
          out.cacheUsed = true;
          return out;
        }
      }
    }
    return out;
  }

  async function loadAll() {
    const found = firstExistingDir();
    const base = {
      found: null,
      raw: null,
      stateError: null,
      poses: [],
      indexMeta: {},
      posesDir: null,
      stateObj: null,
      fallbackFile: null,
      source: "none",
      imageBase: POSES_DIR + "/",
      remoteError: null,
      cacheUsed: false,
    };

    // مفيش مجلد خالص: الموقع هو المصدر.
    if (!found) {
      const remote = await loadRemote(null);
      return Object.assign({}, base, remote, { source: remote.source });
    }

    const fm = found.fm;
    const dir = found.dir;
    let posesDir = null;
    try {
      const p = fm.joinPath(dir, POSES_DIR);
      posesDir = fm.fileExists(p) ? p : dir;
    } catch (e) {
      posesDir = dir;
    }

    let names = [];
    try {
      if (fm.fileExists(posesDir) && fm.isDirectory(posesDir)) names = fm.listContents(posesDir);
    } catch (e) {
      names = [];
    }
    names = (names || []).filter(function (n) {
      return /\.(png|jpe?g|webp)$/i.test(n) && n.charAt(0) !== ".";
    });

    const idx = readJsonFile(fm, fm.joinPath(dir, INDEX_FILE));
    const idx2 = idx.data ? idx : readJsonFile(fm, fm.joinPath(posesDir, INDEX_FILE));
    const meta = (idx2.data && idx2.data.states) || {};
    const st = readJsonFile(fm, fm.joinPath(dir, STATE_FILE));
    const poses = buildPoseList(names, meta);
    let fallbackFile = findFallback(names);

    // صور محلية موجودة؟ يبقى محلي الأول.
    if (poses.length) {
      return Object.assign({}, base, {
        found: found,
        raw: st.raw,
        stateError: st.error,
        poses: poses,
        indexMeta: meta,
        posesDir: posesDir,
        stateObj: st.data,
        fallbackFile: fallbackFile,
        source: "local",
        imageBase: POSES_DIR + "/",
      });
    }

    // مفيش صور محلية: نجرّب الموقع، وبعده الكاش.
    const remote = await loadRemote(found);
    return Object.assign({}, base, remote, {
      found: found,
      raw: st.raw,
      stateError: st.error,
      indexMeta: meta,
      posesDir: posesDir,
      stateObj: st.data,
      fallbackFile: fallbackFile || remote.fallbackFile,
    });
  }

  async function main() {
    const data = await loadAll();
    const now = Date.now();
    const view = resolveView(data.raw, now, data.poses, {
      error: data.stateError,
      fallbackFile: data.fallbackFile || undefined,
      imageBase: data.imageBase,
    });
    const wv = new WebView();
    let busy = false;

    function push(payload) {
      try {
        wv.evaluateJavaScript("window.updateUI(" + JSON.stringify(payload) + ")").catch(function () {});
      } catch (e) {}
    }

    async function handle(url) {
      const cb = parseCallback(url);
      if (!cb) return;
      if (busy) return;
      busy = true;
      try {
        if (cb.action === "pose" || cb.action === "ask") {
          // مفيش مجلد على الجهاز؟ نعرض بس، ونقول ليه مش بنكتب.
          if (!data.found || !data.found.fm) {
            push({
              error: "مفيش مجلد MiniFathy على الجهاز — العرض شغال، والكتابة لأ",
              toast: "مش قادر أكتب: مفيش مجلد MiniFathy",
            });
            return;
          }
        }
        if (cb.action === "pose") {
          const built = buildStateForPose(cb.params.name, data.poses, data.stateObj, Date.now(), isoLocal);
          if (!built.ok) {
            push({ error: built.error, toast: built.error });
            return;
          }
          try {
            writeJsonAtomic(data.found.fm, data.found.dir, STATE_FILE, built.state);
          } catch (e) {
            push({ error: "الكتابة فشلت", toast: "الكتابة فشلت — الحالة متغيرتش" });
            return;
          }
          data.stateObj = built.state;
          const v2 = resolveView(JSON.stringify(built.state), Date.now(), data.poses, {});
          push({
            label: v2.label,
            line: v2.line,
            timeText: v2.timeText,
            color: v2.color,
            poseFile: v2.poseFile,
            toast: "اتحفظت · " + v2.label,
          });
        } else if (cb.action === "ask") {
          const built = buildAskUpdate(cb.params.text, data.poses, data.stateObj, Date.now(), isoLocal);
          if (!built.ok) {
            push({ error: built.error, toast: built.error });
            return;
          }
          try {
            writeJsonAtomic(data.found.fm, data.found.dir, STATE_FILE, built.state);
            const inboxPath = data.found.fm.joinPath(data.found.dir, INBOX_FILE);
            const inbox = readJsonFile(data.found.fm, inboxPath);
            const list = pushInbox(inbox.data && inbox.data.items ? inbox.data.items : [], {
              text: built.full,
              at: isoLocal(new Date()),
            }, 50);
            writeJsonAtomic(data.found.fm, data.found.dir, INBOX_FILE, { items: list });
          } catch (e) {
            push({ error: "الكتابة فشلت", toast: "الكتابة فشلت — السؤال متبعتش" });
            return;
          }
          data.stateObj = built.state;
          push({ line: built.state.line, timeText: formatClock(new Date()) + " · دلوقتي", toast: "السؤال اتكتب · الأيجنت بيقراه في النبضة الجاية" });
        } else if (cb.action === "router") {
          const cfg = readJsonFile(data.found.fm, data.found.fm.joinPath(data.found.dir, ROUTER_FILE));
          const req = routerRequest(cfg.data);
          if (!req.ok) {
            wv.evaluateJavaScript("routerResult(" + JSON.stringify(req.error) + ")").catch(function () {});
            return;
          }
          let text = "";
          try {
            const r = new Request(req.url);
            r.timeoutInterval = req.timeout;
            r.method = "GET";
            const body = await r.loadString();
            text = routerResultText(r.response && r.response.statusCode, body, null);
          } catch (e) {
            text = routerResultText(0, null, e && e.message ? e.message : String(e));
          }
          wv.evaluateJavaScript("routerResult(" + JSON.stringify(text) + ")").catch(function () {});
        }
      } finally {
        busy = false;
      }
    }

    wv.shouldAllowRequest = function (request) {
      const url = request && request.url ? String(request.url) : "";
      if (url.toLowerCase().indexOf(SCHEME) === 0) {
        handle(url).catch(function () {});
        return false;
      }
      return true;
    };

    // baseURL: ملف محلي لو الصور من الجهاز، وhttps بتاع الموقع لو الصور من النت.
    let baseURL;
    if (data.source === "local" && data.found && data.posesDir) {
      baseURL = "file://" + encodeURI(data.found.dir) + "/";
    } else {
      baseURL = SITE_BASE + "/";
    }
    await wv.loadHTML(buildPageHTML(view, data.poses, { imageBase: data.imageBase }), baseURL);
    await wv.present(true);
    Script.complete();
  }

  return {
    // منطق خالص
    esc: esc,
    truncate: truncate,
    statusColor: statusColor,
    statusWord: statusWord,
    formatClock: formatClock,
    formatAge: formatAge,
    parseIso: parseIso,
    prettifyName: prettifyName,
    buildPoseList: buildPoseList,
    findFallback: findFallback,
    loadRemote: loadRemote,
    loadAll: loadAll,
    firstExistingDir: firstExistingDir,
    dirCandidates: dirCandidates,
    writeJsonAtomic: writeJsonAtomic,
    resolveView: resolveView,
    APP_VERSION: APP_VERSION,
    fetchJson: fetchJson,
    scheduleOnce: scheduleOnce,
    angleWord: angleWord,
    pickMeta: pickMeta,
    isFallbackKey: isFallbackKey,
    resolveView: resolveView,
    parseCallback: parseCallback,
    buildStateForPose: buildStateForPose,
    buildAskUpdate: buildAskUpdate,
    pushInbox: pushInbox,
    routerRequest: routerRequest,
    routerResultText: routerResultText,
    buildGridHTML: buildGridHTML,
    buildPageHTML: buildPageHTML,
    isoLocal: isoLocal,
    CSS: CSS,
    PAGE_JS: PAGE_JS,
    SITE_BASE: SITE_BASE,
    REMOTE_POSES: REMOTE_POSES,
    CACHE_FILE: CACHE_FILE,
    ios: ios,
    main: main,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = APP;
} else {
  APP.main().catch(function (err) {
    const a = new Alert();
    a.title = "ميني فتحي — مشكلة";
    a.message = err && err.message ? err.message : String(err);
    a.addAction("تمام");
    a.present();
  });
}
