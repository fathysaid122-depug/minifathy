// MiniFathy.js — Scriptable widget (small / medium / large)
//
// بيقرا state.json من مجلد MiniFathy، وبيقرا كل الصور اللي في poses/ ويبني الخريطة
// من أسماء الملفات. اسم الملف = اسم الحالة. مفيش ليستة ثابتة في الكود:
// زوّد صورة جديدة في poses/ واكتب اسمها في state.json، وخلاص.
//
// القواعد اللي الكود بيمشي عليها:
// - مفيش تخمين: ملف ناقص، وقت قديم، JSON بايظ، سطر فاضي، صورة مش موجودة — كل واحدة
//   ليها عرض صادق ومكتوب، مش صورة أو كلام يبان إنه حقيقي وهو مش حقيقي.
// - مفيش "تحديث لحظي": iOS هو اللي بيحدد امتى الودجت يتحدّث. الودجت بيعرض آخر حالة
//   معروفة ووقتها، وده اللي بيخليه مش كذّاب.

const FOLDER = "MiniFathy";
const STATE_FILE = "state.json";
const POSES_DIR = "poses";
const INDEX_FILE = "index.json";
const MAX_LINE = 60;
const MAX_LABEL = 22;
const MAX_ASK = 60; // سؤال فتحي بيتقص عند ٦٠ حرف في الودجت
const MAX_AGE_MINUTES = 10080; // أسبوع
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

const ANGLES = ["front", "quarter", "side", "back"];
const DEFAULT_ANGLE = "front";
const STATUS_COLORS = {
  busy: "#34C759",
  needs_you: "#FF9F0A",
  done: "#0A84FF",
  idle: "#8E8E93",
};
const DEFAULT_STATUS = "busy";
const FALLBACK_BASES = ["fallback", "_fallback", "default", "_default", "none"];
const IMAGE_EXT = [".png", ".jpg", ".jpeg", ".webp"];
const GRAY = "#8E8E93";
const APP_URL = "scriptable:///run/MiniFathyApp";
// الاسم اللي بيظهر للمستخدم. اسم الملف في سكريبتابل مش مهم — مفيش أي اعتماد على اسم السكربت.
const APP_NAME = "على مزاجك";
const RED = "#FF453A";

// ───────────────────────── منطق خالص (بيتختبر في نود) ─────────────────────────

function truncate(text, max) {
  const s = String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const cut = chars.slice(0, Math.max(0, max - 1)).join("").replace(/\s+$/, "");
  return cut + "…";
}

function normalizeName(value) {
  let t = String(icloudPlaceholderName(value) || (value === null || value === undefined ? "" : value)).trim();
  try {
    t = t.normalize("NFC");
  } catch (e) {}
  t = t.toLowerCase();
  for (let i = 0; i < IMAGE_EXT.length; i++) {
    if (t.length > IMAGE_EXT[i].length && t.slice(-IMAGE_EXT[i].length) === IMAGE_EXT[i]) {
      t = t.slice(0, -IMAGE_EXT[i].length);
      break;
    }
  }
  return t.replace(/\s+/g, " ").trim();
}

// ملف iCloud لسه مش منزّل اسمه ".front-happy.png.icloud" — بنعرف الاسم الحقيقي منه.
function icloudPlaceholderName(name) {
  if (typeof name !== "string") return null;
  if (name.charAt(0) !== "." || name.slice(-7) !== ".icloud") return null;
  const real = name.slice(1, -7);
  return real || null;
}

function isImageName(name) {
  const real = icloudPlaceholderName(name) || name;
  if (typeof real !== "string" || !real || real.charAt(0) === ".") return false;
  const low = real.toLowerCase();
  for (let i = 0; i < IMAGE_EXT.length; i++) if (low.slice(-IMAGE_EXT[i].length) === IMAGE_EXT[i]) return true;
  return false;
}

function parseIso(value) {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (!s) return null;
  const t = Date.parse(s);
  if (!Number.isFinite(t)) return null;
  return new Date(t);
}

function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// أرقام عربية-هندية زي التطبيق بالظبط (نفس الدالة في الملفين).
function ar(n) {
  const digits = "٠١٢٣٤٥٦٧٨٩";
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

// عمر الحالة: «من ٥ دقايق» · «من ساعتين» · «من ٣ أيام». نفس التطبيق بالظبط.
function formatAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "وقت التحديث مش مظبوط";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "دلوقتي";
  if (m < 60) return "من " + arabicCount(m, "دقيقة", "دقيقتين", "دقايق", "دقيقة");
  const h = Math.floor(m / 60);
  if (h < 24) return "من " + arabicCount(h, "ساعة", "ساعتين", "ساعات", "ساعة");
  const d = Math.floor(h / 24);
  return "من " + arabicCount(d, "يوم", "يومين", "أيام", "يوم");
}

function formatClock(date) {
  const h = date.getHours();
  const m = date.getMinutes();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ":" + (m < 10 ? "0" + m : m) + " " + (h < 12 ? "ص" : "م");
}

// بيبني خريطة الوضعيات من أسماء الملفات نفسها.
function buildPoseIndex(fileNames) {
  const names = [];
  const seen = {};
  let fallback = null;
  const list = fileNames || [];
  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!isImageName(raw)) continue;
    const norm = normalizeName(raw);
    if (!norm) continue;
    if (FALLBACK_BASES.indexOf(norm) !== -1) {
      if (!fallback) fallback = raw;
      continue;
    }
    if (seen[norm]) continue;
    seen[norm] = true;
    names.push(raw);
  }
  names.sort();
  return { names: names, fallback: fallback, meta: {} };
}

function prettifyName(value) {
  let t = String(value === null || value === undefined ? "" : value).trim();
  for (let i = 0; i < IMAGE_EXT.length; i++) {
    if (t.toLowerCase().slice(-IMAGE_EXT[i].length) === IMAGE_EXT[i]) {
      t = t.slice(0, -IMAGE_EXT[i].length);
      break;
    }
  }
  const parts = t.split(/[-_]+/).filter(function (p) { return p !== ""; });
  if (parts.length > 1 && ANGLES.indexOf(parts[0].toLowerCase()) !== -1) parts.shift();
  const out = parts.join(" ").replace(/\s+/g, " ").trim();
  return out || t;
}

// الحالة → ملف الصورة: اسم مطابق، وبعده الزاوية + الاسم، وبعده أي اسم فيه الحالة.
function resolvePose(index, stateName, angle, depth) {
  const names = (index && index.names) || [];
  const want = normalizeName(stateName);
  if (!want) return { file: null, exact: false, via: null };
  if (!names.length) return { file: null, exact: false, via: null };

  // اسم الحالة ممكن يشاور على صورة موجودة عن طريق index.json (alias)
  const own = metaFor(index, [stateName]);
  const alias = own && typeof own.image === "string" ? own.image.trim() : "";
  if (alias && (depth || 0) < 2) {
    const viaAlias = resolvePose(index, alias, angle, (depth || 0) + 1);
    if (viaAlias.file) return { file: viaAlias.file, exact: true, via: "alias" };
  }

  for (let i = 0; i < names.length; i++) {
    if (normalizeName(names[i]) === want) return { file: names[i], exact: true, via: "name" };
  }

  const a = ANGLES.indexOf(normalizeName(angle)) !== -1 ? normalizeName(angle) : DEFAULT_ANGLE;
  const angled = a + "-" + want;
  for (let i = 0; i < names.length; i++) {
    if (normalizeName(names[i]) === angled) return { file: names[i], exact: true, via: "angle" };
  }

  for (let i = 0; i < names.length; i++) {
    const v = normalizeName(names[i]);
    if (v.slice(-(want.length + 1)) === "-" + want || v.slice(0, want.length + 1) === want + "-") {
      return { file: names[i], exact: false, via: "partial" };
    }
  }
  // آخر محاولة: الحالة كلمة كاملة جوه اسم أطول، زي front-thinking-v2
  if (want.indexOf(" ") === -1) {
    for (let i = 0; i < names.length; i++) {
      const parts = normalizeName(names[i]).split(/[-_ ]+/);
      if (parts.indexOf(want) !== -1) return { file: names[i], exact: false, via: "token" };
    }
  }
  return { file: null, exact: false, via: null };
}

function metaFor(index, keys) {
  const meta = (index && index.meta) || {};
  for (let i = 0; i < keys.length; i++) {
    const k = normalizeName(keys[i]);
    if (k && meta[k]) return meta[k];
  }
  return {};
}

// تحليل نص الملف → وصف كامل للعرض. كل فرع حالة حقيقية، مفيش فرع بيخمّن.
function analyze(raw, now, readError, index) {
  const t = now instanceof Date ? now.getTime() : (typeof now === "number" ? now : Date.now());
  const idx = index || { names: [], fallback: null, meta: {} };

  function broken(label, reason, when) {
    return {
      kind: "broken",
      label: label,
      line: truncate(reason, MAX_LINE),
      timeText: when ? "آخر تحديث " + formatClock(when) : "مفيش وقت موثوق",
      color: RED,
      poseFile: null,
      poseNote: null,
      status: null,
      state: null,
      expiresAt: null,
    };
  }

  if (readError) return broken("مقدرتش أقرا", "الملف موجود بس مش مقروء: " + String(readError));

  if (raw === null || raw === undefined) {
    return {
      kind: "missing",
      label: "مفيش حالة",
      line: "مفيش ملف " + STATE_FILE,
      timeText: "مفيش وقت",
      color: GRAY,
      poseFile: null,
      poseNote: null,
      status: null,
      state: null,
      expiresAt: null,
    };
  }
  if (typeof raw !== "string") return broken("ملف بايظ", "اللي اتقرا مش نص");
  if (raw.trim() === "") return broken("ملف فاضي", "الملف موجود بس جواه صفر حرف");

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return broken("JSON بايظ", "الملف مش JSON سليم");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return broken("ملف بايظ", "المحتوى مش كائن JSON");

  const when = parseIso(data.updated_at);
  if (!when) {
    if (data.updated_at !== undefined && typeof data.updated_at !== "string") {
      return broken("نوع غلط", "updated_at لازم يكون نص ISO 8601");
    }
    return broken("مفيش وقت", "updated_at ناقص أو مش تاريخ صالح");
  }

  const mins = toNumber(data.expires_in_minutes);
  if (mins === null) return broken("حقل ناقص", "expires_in_minutes ناقص أو مش رقم", when);
  if (mins <= 0) return broken("مدة غلط", "expires_in_minutes لازم أكبر من صفر", when);
  if (mins > MAX_AGE_MINUTES) return broken("مدة غلط", "expires_in_minutes أطول من أسبوع", when);

  const stateField = typeof data.state !== "undefined" ? data.state : data.mood;
  if (typeof stateField !== "string") {
    if (typeof stateField === "undefined") return broken("حقل ناقص", "state ناقص (اسم الحالة = اسم ملف الصورة)", when);
    return broken("نوع غلط", "state لازم يكون نص", when);
  }
  const stateName = stateField.trim();
  if (!stateName) return broken("حقل ناقص", "state فاضي", when);

  if (typeof data.line !== "undefined" && data.line !== null && typeof data.line !== "string") {
    return broken("نوع غلط", "line لازم يكون نص", when);
  }
  if (typeof data.label !== "undefined" && data.label !== null && typeof data.label !== "string") {
    return broken("نوع غلط", "label لازم يكون نص", when);
  }
  if (typeof data.angle !== "undefined" && data.angle !== null && typeof data.angle !== "string") {
    return broken("نوع غلط", "angle لازم يكون نص", when);
  }

  const age = t - when.getTime();
  if (age < -FUTURE_TOLERANCE_MS) return broken("وقت في المستقبل", "updated_at بعد دلوقتي — ساعة الجهاز أو الملف غلط", when);

  const angle = typeof data.angle === "string" ? data.angle : DEFAULT_ANGLE;
  const hit = resolvePose(idx, stateName, angle);
  const poseFile = hit.file || idx.fallback || null;
  const poseMissing = !hit.file;
  const poseNote = poseMissing ? (poseFile ? "صورة بديلة" : "مفيش صورة") : null;

  const meta = metaFor(idx, [hit.file, stateName, angle + "-" + stateName]);
  const labelRaw =
    typeof data.label === "string" && data.label.trim() ? data.label : (meta.label ? String(meta.label) : prettifyName(stateName));
  const label = truncate(labelRaw, MAX_LABEL) || "بلا اسم";

  let status = typeof data.status === "string" && data.status.trim() ? data.status.trim() : (meta.status || DEFAULT_STATUS);
  if (!Object.prototype.hasOwnProperty.call(STATUS_COLORS, status)) status = DEFAULT_STATUS;

  // سؤال فتحي من التطبيق: حقل لوحده، مش سطر الأيجنت.
  // (1.4.0 كان بيكتب السؤال في line — بنقراه ونعرضه كسؤال، مش كسطر أيجنت.)
  const qField = typeof data.question === "string" ? data.question.trim() : "";
  const legacyQuestion =
    !qField &&
    typeof data.source === "string" &&
    data.source.indexOf("سؤال") !== -1 &&
    typeof data.line === "string"
      ? data.line.trim()
      : "";
  const question = qField || legacyQuestion ? truncate(qField || legacyQuestion, MAX_ASK) : "";
  const lineRaw = typeof data.line === "string" && !legacyQuestion ? data.line : "";
  const line = lineRaw.trim() === "" ? "مفيش سطر من الأيجنت" : truncate(lineRaw, MAX_LINE);

  // priority بقى بيتقرا: 0-1 عادي، 2 مهم، 3 عاجل.
  const prioNum = toNumber(data.priority);
  const priority = prioNum !== null && prioNum >= 0 && prioNum <= 3 && Math.floor(prioNum) === prioNum ? prioNum : 1;

  const expires = new Date(when.getTime() + mins * 60000);
  const stale = t > expires.getTime();
  const safeAge = Math.max(0, age);
  const baseTime = formatClock(when);

  const timeText = stale
    ? "آخر تحديث " + baseTime + " · " + formatAge(safeAge) + (poseNote ? " · " + poseNote : "")
    : formatAge(safeAge) + " · " + baseTime + (poseNote ? " · " + poseNote : "");

  return {
    kind: stale ? "stale" : "fresh",
    label: stale ? "قديم · " + label : label,
    line: line,
    question: question,
    priority: priority,
    timeText: timeText,
    color: stale ? GRAY : STATUS_COLORS[status],
    poseFile: poseFile,
    poseMissing: poseMissing,
    poseNote: poseNote,
    status: status,
    state: stateName,
    ageMs: safeAge,
    expiresAt: expires,
  };
}

// ───────────────────────── قراءة من الجهاز ─────────────────────────

function candidates() {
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
  // مكان واحد معروف للاتنين (التطبيق والشورت كت): iCloud Drive/Scriptable/MiniFathy.
  // الـbookmarks بتتفتح جوه التطبيق بس، فمش بنعتمد عليها هنا.
  if (ic) {
    try {
      add(ic, ic.joinPath(ic.documentsDirectory(), FOLDER), "iCloud Drive/Scriptable/MiniFathy");
    } catch (e) {}
  }
  try {
    const lf = FileManager.local();
    add(lf, lf.joinPath(lf.documentsDirectory(), FOLDER), "local");
  } catch (e) {}
  return list;
}

async function findState() {
  const list = candidates();
  const checked = [];
  // أول مجلد مرشح موجود فعلاً — بيرجع حتى لو مفيش state.json، عشان الشورت كت
  // يعرف يكتب أول ملف بدل ما يقول «مش لاقي المجلد».
  let fallback = null;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    let isDir = false;
    try {
      isDir = c.fm.fileExists(c.dir) && c.fm.isDirectory(c.dir);
    } catch (e) {
      isDir = false;
    }
    if (isDir) {
      fallback = c;
      break;
    }
  }
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    let path = null;
    try {
      path = c.fm.joinPath(c.dir, STATE_FILE);
    } catch (e) {
      continue;
    }
    checked.push(path);
    let exists = false;
    try {
      exists = c.fm.fileExists(path);
    } catch (e) {
      exists = false;
    }
    if (!exists) continue;

    let raw = null;
    let error = null;
    try {
      try {
        await c.fm.downloadFileFromiCloud(path);
      } catch (e) {}
      raw = c.fm.readString(path);
    } catch (e) {
      error = e && e.message ? e.message : String(e);
    }
    return { raw: raw, error: error, fm: c.fm, dir: c.dir, src: c.src, path: path, checked: checked };
  }
  if (fallback) {
    return {
      raw: null,
      error: null,
      fm: fallback.fm,
      dir: fallback.dir,
      src: fallback.src,
      path: null,
      exists: false,
      checked: checked,
    };
  }
  return { raw: null, error: null, fm: null, dir: null, src: null, path: null, exists: false, checked: checked };
}

function poseDirs(fm, dir) {
  const dirs = [];
  try {
    dirs.push(fm.joinPath(dir, POSES_DIR));
  } catch (e) {}
  dirs.push(dir);
  return dirs;
}

// كل الصور اللي في poses/ (أو جنب state.json لو مفيش poses/).
async function readPoseIndex(fm, dir) {
  const empty = { names: [], fallback: null, meta: {}, dir: null, checked: [] };
  if (!fm || !dir) return empty;

  const dirs = poseDirs(fm, dir);
  let index = null;
  let source = null;

  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i];
    let names = [];
    try {
      if (fm.fileExists(d) && fm.isDirectory(d)) names = fm.listContents(d);
    } catch (e) {
      names = [];
    }
    // ملفات iCloud اللي لسه مش منزّلة بتيجي باسم ".x.png.icloud" — بنرجّع الاسم الحقيقي
    names = (names || []).map(function (n) {
      return icloudPlaceholderName(n) || n;
    });
    if (!names || !names.length) continue;
    const built = buildPoseIndex(names);
    if (!built.names.length && !built.fallback) continue;
    index = built;
    source = d;
    break;
  }

  if (!index) return empty;

  // index.json اختياري: أسماء عربية للعرض + لون النقطة لكل وضعية.
  const indexPaths = [];
  try {
    indexPaths.push(fm.joinPath(source, INDEX_FILE));
  } catch (e) {}
  try {
    indexPaths.push(fm.joinPath(dir, INDEX_FILE));
  } catch (e) {}

  for (let i = 0; i < indexPaths.length; i++) {
    const p = indexPaths[i];
    let exists = false;
    try {
      exists = fm.fileExists(p);
    } catch (e) {
      exists = false;
    }
    if (!exists) continue;
    try {
      try {
        await fm.downloadFileFromiCloud(p);
      } catch (e) {}
      const parsed = JSON.parse(fm.readString(p));
      const states = parsed && typeof parsed === "object" ? (parsed.states || parsed) : null;
      if (states && typeof states === "object") {
        Object.keys(states).forEach(function (k) {
          const v = states[k];
          const entry = typeof v === "string" ? { label: v } : (v && typeof v === "object" ? v : null);
          if (!entry) return;
          index.meta[normalizeName(k)] = {
            label: typeof entry.label === "string" ? entry.label : undefined,
            status: typeof entry.status === "string" ? entry.status : undefined,
            image: typeof entry.image === "string" ? entry.image : undefined,
          };
        });
      }
    } catch (e) {}
  }

  index.dir = source;
  index.checked = dirs;
  return index;
}

async function loadPoseImage(fm, dir, fileName) {
  if (!fm || !dir || !fileName) return null;
  const dirs = poseDirs(fm, dir);

  for (let i = 0; i < dirs.length; i++) {
    let path = null;
    try {
      path = fm.joinPath(dirs[i], fileName);
    } catch (e) {
      continue;
    }
    let exists = false;
    try {
      exists = fm.fileExists(path);
    } catch (e) {
      exists = false;
    }
    if (!exists) {
      // ممكن يكون موجود بس لسه مش منزّل: ".name.png.icloud"
      const ph = fm.joinPath(dirs[i], "." + fileName + ".icloud");
      let phExists = false;
      try {
        phExists = fm.fileExists(ph);
      } catch (e) {
        phExists = false;
      }
      if (phExists) {
        try {
          await fm.downloadFileFromiCloud(ph);
        } catch (e) {}
        try {
          exists = fm.fileExists(path);
        } catch (e) {
          exists = false;
        }
      }
    }
    if (!exists) continue;
    try {
      await fm.downloadFileFromiCloud(path);
    } catch (e) {}
    try {
      const img = Image.fromFile(path);
      if (img) return img;
    } catch (e) {}
  }

  // محاولة تانية: مطابقة بالاسم بعد التطبيع (فرق NFC/NFD في أسماء الملفات)
  const want = normalizeName(fileName);
  for (let i = 0; i < dirs.length; i++) {
    let names = [];
    try {
      if (fm.fileExists(dirs[i]) && fm.isDirectory(dirs[i])) names = fm.listContents(dirs[i]);
    } catch (e) {
      names = [];
    }
    for (let j = 0; j < names.length; j++) {
      if (normalizeName(names[j]) !== want) continue;
      const path = fm.joinPath(dirs[i], names[j]);
      try {
        await fm.downloadFileFromiCloud(path);
      } catch (e) {}
      try {
        const img = Image.fromFile(path);
        if (img) return img;
      } catch (e) {}
    }
  }
  return null;
}

// ───────────────────────── وضع الشورت كت (من غير واجهة) ─────────────────────────

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

function isoLocal(date) {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return (
    date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) +
    "T" + pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + ":" + pad2(date.getSeconds()) +
    sign + pad2(Math.floor(abs / 60)) + ":" + pad2(abs % 60)
  );
}

// المعامل اللي جاي من الشورت كت: نص، أو قاموس، أو query في اللينك.
function shortcutPayload() {
  if (typeof args === "undefined" || !args) return null;
  let p = null;
  try {
    p = args.shortcutParameter;
  } catch (e) {
    p = null;
  }
  if (p !== null && p !== undefined && p !== "") return p;
  try {
    if (args.plainTexts && args.plainTexts.length) return args.plainTexts[0];
  } catch (e) {}
  try {
    const q = args.queryParameters;
    if (q && Object.keys(q).length) return q;
  } catch (e) {}
  return null;
}

function buildShortcutState(req, now) {
  const r = req && typeof req === "object" ? req : { state: String(req === null || req === undefined ? "" : req) };
  const pick = function (keys) {
    for (let i = 0; i < keys.length; i++) if (typeof r[keys[i]] !== "undefined" && r[keys[i]] !== null) return r[keys[i]];
    return undefined;
  };

  const stateName = String(pick(["state", "mood", "الحالة"]) || "").trim();
  const out = { errors: [] };
  if (!stateName) {
    out.errors.push("state ناقص (اسم الحالة = اسم ملف الصورة)");
    return out;
  }

  const expiresRaw = pick(["expires", "expires_in_minutes", "expiresInMinutes", "minutes"]);
  const expires = typeof expiresRaw === "undefined" ? 60 : toNumber(expiresRaw);
  if (expires === null || expires < 1 || expires > MAX_AGE_MINUTES) {
    out.errors.push("expires لازم رقم بين 1 و " + MAX_AGE_MINUTES);
    return out;
  }

  const prioRaw = pick(["priority"]);
  const priority = typeof prioRaw === "undefined" ? 1 : toNumber(prioRaw);
  if (priority === null || priority < 0 || priority > 3 || Math.floor(priority) !== priority) {
    out.errors.push("priority لازم رقم صحيح بين 0 و 3");
    return out;
  }

  const lineRaw = pick(["line", "text", "سطر"]);
  const statusRaw = pick(["status"]);
  const labelRaw = pick(["label"]);
  const angleRaw = pick(["angle"]);

  out.state = {
    state: stateName,
    line: truncate(lineRaw === undefined ? "" : lineRaw, MAX_LINE),
    updated_at: isoLocal(now || new Date()),
    expires_in_minutes: expires,
    priority: priority,
  };
  if (typeof statusRaw === "string" && STATUS_COLORS[statusRaw.trim()]) out.state.status = statusRaw.trim();
  if (typeof labelRaw === "string" && labelRaw.trim()) out.state.label = truncate(labelRaw, MAX_LABEL);
  if (typeof angleRaw === "string" && angleRaw.trim()) out.state.angle = angleRaw.trim().toLowerCase();
  return out;
}

// كتابة على الهدف مباشرة: مفيش لحظة الملف مش موجود.
// (قبل كده كنا ب نحذف الهدف وبعدين ننقل — بينهم كان فيه وقت الودجت بيقرا فيه ملف مش موجود.)
function writeStateAtomic(fm, dir, stateObj) {
  const text = JSON.stringify(stateObj, null, 2) + "\n";
  let created = false;
  try {
    if (!fm.fileExists(dir)) {
      fm.createDirectory(dir, true);
      created = true;
    }
  } catch (e) {}
  const target = fm.joinPath(dir, STATE_FILE);
  fm.writeString(target, text);
  let back = null;
  try {
    back = fm.readString(target);
  } catch (e) {
    back = null;
  }
  if (back !== text) {
    // محاولة تانية لو الكتابة اتقطعت في النص
    fm.writeString(target, text);
    back = fm.readString(target);
    if (back !== text) throw new Error("الملف مش اتكتب صح");
  }
  return { path: target, createdDir: created };
}

async function runShortcut(payload) {
  const found = await findState();
  const index = found.fm ? await readPoseIndex(found.fm, found.dir) : { names: [], fallback: null, meta: {} };
  const raw = typeof payload === "string" ? payload.trim() : "";
  const cmd = raw.toLowerCase();

  if (cmd === "show" || cmd === "read" || cmd === "اقرا" || cmd === "اقرأ") {
    const view = analyze(found.raw, Date.now(), found.error, index);
    Script.setShortcutOutput({
      ok: view.kind === "fresh" || view.kind === "stale",
      kind: view.kind,
      state: view.state,
      label: view.label,
      line: view.line,
      pose: view.poseFile,
      poses_found: index.names.length,
      time: view.timeText,
    });
    Script.complete();
    return;
  }

  const built = buildShortcutState(payload, new Date());
  if (built.errors.length) {
    Script.setShortcutOutput({ ok: false, error: built.errors.join(" · ") });
    Script.complete();
    return;
  }

  if (!found.dir) {
    Script.setShortcutOutput({ ok: false, error: "مش لاقي مجلد MiniFathy في iCloud — شغل السكربت من التطبيق مرة الأول" });
    Script.complete();
    return;
  }

  try {
    const wrote = writeStateAtomic(found.fm, found.dir, built.state);
    Script.setShortcutOutput({
      ok: true,
      state: built.state.state,
      line: built.state.line,
      expires_in_minutes: built.state.expires_in_minutes,
      path: wrote.path,
    });
  } catch (e) {
    Script.setShortcutOutput({ ok: false, error: "الكتابة فشلت: " + (e && e.message ? e.message : String(e)) });
  }
  Script.complete();
}

// ───────────────────────── الرسم ─────────────────────────

const SIZES = {
  small: { imgH: 68, label: 13, line: 10, time: 8, pad: 10, gap: 6, radius: 10 },
  medium: { imgH: 120, label: 16, line: 12, time: 10, pad: 13, gap: 8, radius: 12 },
  large: { imgH: 220, label: 19, line: 14, time: 11, pad: 16, gap: 10, radius: 14 },
};

function primaryText() {
  return Color.dynamic(new Color("#111318"), new Color("#F2F3F7"));
}
function secondaryText() {
  return Color.dynamic(new Color("#6B7280"), new Color("#9BA1AC"));
}

// ── مساعدات الرسم ──

// العربي بيبدأ من اليمين. كل نص في الودجت بيتحاذى يمين.
function rtl(textObj) {
  try {
    if (typeof textObj.rightAlignText === "function") textObj.rightAlignText();
  } catch (e) {}
  return textObj;
}

function priorityBadge(priority) {
  if (priority === 3) return { text: "عاجل", color: RED };
  if (priority === 2) return { text: "مهم", color: "#FF9F0A" };
  return null;
}

// ميعاد التحديث اللي بنطلبه: الأقرب من انتهاء الحالة أو ١٥ دقيقة
// (و٥ دقايق لو الحالة مهمة). iOS مش ملزم، بس ده أقرب طلب.
function nextRefreshDate(view) {
  const now = Date.now();
  const base = view && view.priority >= 2 ? 5 * 60000 : 15 * 60000;
  const soon = now + base;
  const exp = view && view.expiresAt instanceof Date ? view.expiresAt.getTime() : 0;
  return new Date(exp > now ? Math.min(exp, soon) : soon);
}

function addPoseImage(row, poseImage, view, height) {
  const wi = row.addImage(poseImage);
  const h = height;
  const wd = Math.round((h * poseImage.size.width) / poseImage.size.height);
  wi.imageSize = new Size(wd, h);
  wi.applyFittingContentMode();
  wi.imageOpacity = view.kind === "stale" ? 0.35 : view.poseMissing ? 0.55 : 1;
  return wi;
}

function addPlaceholderCard(row, view, size) {
  const card = row.addStack();
  card.layoutVertically();
  card.centerAlignContent();
  card.setPadding(10, 10, 10, 10);
  card.cornerRadius = size.radius;
  card.backgroundColor = Color.dynamic(new Color("#F2F3F5"), new Color("#2B2F37"));
  const ph = card.addText("؟");
  ph.font = Font.systemFont(size.label + 6);
  ph.textColor = secondaryText();
  ph.centerAlignText();
  return card;
}

// شاشة القفل: مقاسات مختلفة خالص، مش medium مصغّر.
function buildLockWidget(view, poseImage, family) {
  const w = new ListWidget();
  w.backgroundColor = Color.clear;
  try {
    w.url = APP_URL;
  } catch (e) {}

  if (family === "accessoryInline") {
    const t = w.addText("● " + view.label + (view.kind === "stale" ? " · قديم" : ""));
    t.font = Font.systemFont(13);
    t.textColor = new Color(view.color);
    t.lineLimit = 1;
    return w;
  }

  if (family === "accessoryCircular") {
    const hasImg = poseImage && poseImage.size && poseImage.size.height > 0;
    if (hasImg) {
      const wi = w.addImage(poseImage);
      wi.imageSize = new Size(44, 44);
      wi.applyFittingContentMode();
      wi.imageOpacity = view.kind === "stale" ? 0.35 : 1;
    } else {
      const t = w.addText("؟");
      t.font = Font.systemFont(22);
      t.centerAlignText();
      t.textColor = secondaryText();
    }
    w.setPadding(2, 2, 2, 2);
    return w;
  }

  // accessoryRectangular
  w.setPadding(2, 4, 2, 4);
  const row = w.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 6;
  const hasImg = poseImage && poseImage.size && poseImage.size.height > 0;
  if (hasImg) addPoseImage(row, poseImage, view, 34);
  const col = row.addStack();
  col.layoutVertically();
  col.spacing = 1;
  const name = rtl(col.addText(view.label));
  name.font = Font.boldSystemFont(12);
  name.textColor = primaryText();
  name.lineLimit = 1;
  name.minimumScaleFactor = 0.7;
  const lineText = rtl(col.addText(view.question ? "سؤالك: " + view.question : view.line));
  lineText.font = Font.systemFont(9);
  lineText.textColor = secondaryText();
  lineText.lineLimit = 1;
  const timeText = rtl(col.addText(view.timeText));
  timeText.font = Font.systemFont(8);
  timeText.textColor = secondaryText();
  timeText.lineLimit = 1;
  return w;
}

function buildWidget(view, poseImage, family) {
  if (family === "accessoryInline" || family === "accessoryCircular" || family === "accessoryRectangular") {
    return buildLockWidget(view, poseImage, family);
  }

  const s = SIZES[family] || SIZES.medium;
  const w = new ListWidget();
  w.backgroundColor = Color.dynamic(new Color("#FFFFFF"), new Color("#1B1E24"));
  w.setPadding(s.pad, s.pad + 2, s.pad, s.pad - 2);
  // الدوسة على الودجت تفتح التطبيق (مش تشغّل سكربت الودجت).
  try {
    w.url = APP_URL;
  } catch (e) {}

  const row = w.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  // العربي بيبدأ من اليمين: الصورة على الشمال والكلام على اليمين.
  if (poseImage && poseImage.size && poseImage.size.height > 0) {
    addPoseImage(row, poseImage, view, s.imgH);
  } else {
    addPlaceholderCard(row, view, s);
  }

  row.addSpacer(s.gap);

  const col = row.addStack();
  col.layoutVertically();
  col.spacing = 3;
  col.topAlignContent();

  const head = col.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  head.spacing = 5;
  head.addSpacer(null); // يزق محتوى الهيدر لليمين
  const name = head.addText(APP_NAME);
  name.font = Font.mediumSystemFont(10);
  name.textColor = secondaryText();
  const dot = head.addText("●");
  dot.font = Font.systemFont(9);
  dot.textColor = new Color(view.color);
  const badge = priorityBadge(view.priority);
  if (badge) {
    const b = head.addText(badge.text);
    b.font = Font.boldSystemFont(9);
    b.textColor = new Color(badge.color);
  }

  const stateText = rtl(col.addText(view.label));
  stateText.font = Font.boldSystemFont(s.label);
  stateText.textColor = primaryText();
  stateText.lineLimit = 1;
  stateText.minimumScaleFactor = 0.6;

  const lineText = rtl(col.addText(view.line));
  lineText.font = Font.systemFont(s.line);
  lineText.textColor = view.kind === "stale" ? secondaryText() : primaryText();
  lineText.lineLimit = family === "small" ? 1 : 2;
  lineText.minimumScaleFactor = 0.8;

  // سؤال فتحي: سطر صغير لوحده، مش مكان سطر الأيجنت.
  if (view.question) {
    const q = rtl(col.addText("سؤالك: " + view.question));
    q.font = Font.systemFont(s.line - 1);
    q.textColor = secondaryText();
    q.lineLimit = 1;
    q.minimumScaleFactor = 0.8;
  }

  col.addSpacer(null); // مساحة مرنة: بتزق وقت آخر تحديث لتحت، زي المعاينة بالظبط

  const timeText = rtl(col.addText(view.timeText));
  timeText.font = Font.systemFont(s.time);
  timeText.textColor = secondaryText();
  timeText.lineLimit = 1;
  timeText.minimumScaleFactor = 0.7;

  try {
    w.refreshAfterDate = nextRefreshDate(view);
  } catch (e) {}

  return w;
}

function renderFatal(err) {
  const w = new ListWidget();
  w.backgroundColor = Color.dynamic(new Color("#FFFFFF"), new Color("#1B1E24"));
  w.setPadding(14, 14, 14, 14);
  const t1 = w.addText(APP_NAME + " — خطأ");
  t1.font = Font.boldSystemFont(15);
  t1.textColor = new Color(RED);
  const t2 = w.addText(truncate(err && err.message ? err.message : String(err), 120));
  t2.font = Font.systemFont(11);
  t2.textColor = secondaryText();
  t2.lineLimit = 4;
  return w;
}

// ── المخزن المشترك على GitHub (بديل ملف iCloud) ──
const MF_GH_REPO = "fathysaid122-depug/minifathy-data";
const MF_GH_FILE = "state.json";
const MF_GH_BRANCH = "main";

// توكن المخزن المشترك. مفيش توكن = مفيش مخزن سحابي، وده مش «خطأ قراءة».
function mfHasToken() {
  try {
    return !!Keychain.get("mf_gh_token");
  } catch (e) {
    return false;
  }
}

function mfHeaders() {
  return {
    "Authorization": "Bearer " + (Keychain.get("mf_gh_token") || ""),
    "Accept": "application/vnd.github+json"
  };
}

async function mfCloudState() {
  if (!mfHasToken()) return { ok: false, noToken: true };
  const url = "https://api.github.com/repos/" + MF_GH_REPO + "/contents/" + MF_GH_FILE +
              "?ref=" + MF_GH_BRANCH + "&t=" + Date.now();
  const req = new Request(url);
  req.method = "GET";
  req.headers = mfHeaders();
  req.timeoutInterval = 12;
  try {
    const j = await req.loadJSON();
    const text = Data.fromBase64String(String(j.content).replace(/\s/g, "")).toRawString();
    return { ok: true, raw: text, sha: j.sha };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

async function mfCloudWrite(doc) {
  if (!mfHasToken()) return { ok: false, noToken: true };
  const base = "https://api.github.com/repos/" + MF_GH_REPO + "/contents/" + MF_GH_FILE;
  let sha = null;
  const rq = new Request(base + "?ref=" + MF_GH_BRANCH + "&t=" + Date.now());
  rq.headers = mfHeaders();
  rq.timeoutInterval = 12;
  try { const j = await rq.loadJSON(); sha = j.sha; } catch (e) {}
  const body = {
    message: "على مزاجك: تحديث من الودجت",
    content: Data.fromString(JSON.stringify(doc)).toBase64String(),
    branch: MF_GH_BRANCH
  };
  if (sha) body.sha = sha;
  const req = new Request(base);
  req.method = "PUT";
  req.headers = Object.assign({ "Content-Type": "application/json" }, mfHeaders());
  req.body = JSON.stringify(body);
  req.timeoutInterval = 15;
  try {
    const j = await req.loadJSON();
    return { ok: true, sha: (j.content && j.content.sha) || null };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

// قرار مصدر الحالة: السحابة لو نجحت، وإلا المحلي.
// مفيش توكن؟ يبقى مفيش سحابة أصلًا — مش خطأ قراءة، والودجت يقول «مفيش حالة» بصدق.
function cloudReadDecision(cloud, found, hasToken) {
  const f = found || {};
  if (cloud && cloud.ok && typeof cloud.raw === "string") {
    return { raw: cloud.raw, src: "cloud", error: f.error || null };
  }
  if (!f.raw) {
    const err = hasToken && cloud && cloud.error ? cloud.error : null;
    return { raw: null, src: f.src || null, error: err };
  }
  return { raw: f.raw, src: f.src || null, error: f.error || null };
}

async function main() {
  const inWidget = typeof config !== "undefined" && config.runsInWidget;
  const inApp = typeof config !== "undefined" && config.runsInApp;
  const inShortcut = typeof config !== "undefined" && !inWidget && !inApp;

  // من الشورت كت أو سيري: مفيش واجهة خالص، بياخد الحالة من المعامل وبيكتب.
  if (inShortcut) {
    await runShortcut(shortcutPayload());
    return;
  }

  const found = await findState();
  const cloud = await mfCloudState();
  const pick2 = cloudReadDecision(cloud, found, mfHasToken());
  found.raw = pick2.raw;
  found.src = pick2.src;
  found.error = pick2.error;
  const index = found.fm ? await readPoseIndex(found.fm, found.dir) : { names: [], fallback: null, meta: {} };
  const view = analyze(found.raw, Date.now(), found.error, index);
  let poseImage = null;
  if (view.poseFile) poseImage = await loadPoseImage(found.fm, found.dir, view.poseFile);

  const family = typeof config !== "undefined" && config.widgetFamily ? config.widgetFamily : "medium";
  const w = buildWidget(view, poseImage, family);

  if (typeof config !== "undefined" && config.runsInWidget) {
    Script.setWidget(w);
  } else {
    console.log(
      "MiniFathy | src=" + (found.src || "none") +
      " | poses=" + index.names.length + (index.fallback ? " +fallback" : "") +
      " | state=" + (view.state || "-") +
      " | pose=" + (view.poseFile || "none") +
      " | kind=" + view.kind
    );
    if (family === "small") await w.presentSmall();
    else if (family === "large") await w.presentLarge();
    else if (family === "accessoryRectangular" && typeof w.presentAccessoryRectangular === "function") await w.presentAccessoryRectangular();
    else if (family === "accessoryInline" && typeof w.presentAccessoryInline === "function") await w.presentAccessoryInline();
    else if (family === "accessoryCircular" && typeof w.presentAccessoryCircular === "function") await w.presentAccessoryCircular();
    else await w.presentMedium();

    if (view.kind === "missing" || view.kind === "broken" || view.poseMissing) {
      const a = new Alert();
      a.title = view.kind === "missing" || view.kind === "broken" ? APP_NAME + " — الحالة مش مقروءة" : APP_NAME + " — الصورة مش موجودة";
      a.message =
        view.line +
        "\n\nالحالة: " + (view.state || "-") +
        "\nالصورة: " + (view.poseFile || "مفيش") +
        "\nعدد الصور اللي لقيتها: " + index.names.length +
        "\n\nالمسارات اللي اتجربت:\n" + (found.checked || []).join("\n");
      a.addAction("تمام");
      await a.present();
    }
  }
  Script.complete();
}

// ───────────────────────── نقطة التشغيل ─────────────────────────

const MF = {
  FOLDER: FOLDER,
  STATE_FILE: STATE_FILE,
  POSES_DIR: POSES_DIR,
  MAX_LINE: MAX_LINE,
  ANGLES: ANGLES,
  STATUS_COLORS: STATUS_COLORS,
  SIZES: SIZES,
  truncate: truncate,
  normalizeName: normalizeName,
  isImageName: isImageName,
  parseIso: parseIso,
  formatAge: formatAge,
  formatClock: formatClock,
  prettifyName: prettifyName,
  buildPoseIndex: buildPoseIndex,
  resolvePose: resolvePose,
  analyze: analyze,
  findState: findState,
  readPoseIndex: readPoseIndex,
  loadPoseImage: loadPoseImage,
  buildWidget: buildWidget,
  buildLockWidget: buildLockWidget,
  nextRefreshDate: nextRefreshDate,
  priorityBadge: priorityBadge,
  icloudPlaceholderName: icloudPlaceholderName,
  cloudReadDecision: cloudReadDecision,
  mfHasToken: mfHasToken,
  ar: ar,
  arabicCount: arabicCount,
  isoLocal: isoLocal,
  buildShortcutState: buildShortcutState,
  writeStateAtomic: writeStateAtomic,
};

// في نود: FileManager مش موجود. في Scriptable: موجود. الحارس على module لوحده
// ممكن يطلع صح غلط فيسيب الودجت فاضي.
if (typeof FileManager === "undefined" && typeof module !== "undefined" && module.exports) {
  module.exports = MF;
} else {
  main().catch(function (err) {
    try {
      const w = renderFatal(err);
      if (config.runsInWidget) Script.setWidget(w);
      else w.presentMedium();
    } catch (e) {}
    Script.complete();
  });
}
