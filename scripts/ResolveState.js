// ResolveState.js — مستنتج الحالة (state resolver) لميني فتحي
//
// بياخد معطيات من Shortcut (JSON) ويطلّع حالة + ثقة + سبب قصير + تفصيل، وبيكتبها
// في state.json بأولوية 0 (أقل من أي حاجة فتحي كاتبها بنفسه) — ومبيمسحش حالته أبدًا.
//
// ترتيب الإشارات (من الأقوى للأضعف):
//   ١. حالة كتبها فتحي بنفسه        → بره السكربت خالص (shouldWrite)
//   ٢. الواي فاي (اسم الشبكة)        → networks.json
//   ٣. البلوتوث / CarPlay            → العربية = «في الطريق»
//   ٤. تمرين شغال من الصحة            → كورة = «بيلعب كورة»
//   ٥. التقويم (حدث دلوقتي) + الوقت
//   ٦. وضع التركيز
//   ٧. الشاحن + الوقت (شاحن بعد ١١ بالليل = نايم)
//   ٨. المسافة (places.json)
//   ٩. GeoHook — مساعد بيرفع/ينزّل الثقة بس
//  ١٠. الخطوات، وبعدها الوقت لوحده، وبعدها «مش عارف»
//
// الموقع بيتقرا بس لو ١–٧ ما حسمتش الحالة (توفير بطارية).
// كل حاجة محلية على التليفون: مفيش أي إحداثيات أو أسماء شبكات بتطلع منه.
//
// إيه المتاح فعلًا (اتأكدت منه في دوكيومنتيشن Scriptable و Shortcuts):
//   ✓ الوقت            — Date جوه Scriptable.
//   ✓ الشاحن/البطارية  — Device.isCharging() / Device.batteryLevel().
//   ✓ الموقع + الدقة   — Location.current() (latitude/longitude/horizontalAccuracy).
//   ✓ التقويم          — Calendar.forEvents() + CalendarEvent.between().
//   ✓ اسم شبكة الواي فاي — Shortcuts «Get Network Details» → Network Name (لازم إذن الموقع).
//   ✓ التركيز          — Shortcuts «Get Current Focus» (iOS 16.1+).
//   ✓ تمرين            — Shortcuts «Get Health Sample» → Workout.
//   ✗ اسم جهاز البلوتوث — مفيش إجراء أصلي في Shortcuts. البديل: أتمتة CarPlay
//                        («When CarPlay connects») أو تطبيق Actions («Get Audio Playback Destination»).
//   ✗ الخطوات          — Shortcuts «Get Health Sample» → Steps (Scriptable مفيهوش HealthKit).

const STATE_FILE = "state.json";
const PLACES_FILE = "places.json";
const NETWORKS_FILE = "networks.json";
const FOLDER = "MiniFathy";
const RESOLVER_PRIORITY = 0;
const RESOLVER_EXPIRES = 45;
const UNKNOWN_STATE = "مش عارف";

const DEFAULT_RADIUS_M = 300;
const ACCURACY_GOOD_M = 100;
const ACCURACY_USABLE_M = 500;
const EDGE_MARGIN_M = 50;
const OVERLAP_M = 100;
const DEDUP_MINUTES = 10; // نفس الحالة في أقل من كده = مش هنكتب تاني

// ───────────────────────── أدوات ─────────────────────────

function norm(value) {
  return String(value === null || value === undefined ? "" : value).trim().toLowerCase();
}

// تطبيع أسماء الشبكات: NFC + حروف صغيرة + مسافات واحدة. بيحل الحروف الغريبة
function normKey(value) {
  let t = String(value === null || value === undefined ? "" : value).trim();
  try { t = t.normalize("NFC"); } catch (e) {}
  return t.toLowerCase().replace(/\s+/g, " ");
}

// نسخة "فضفاضة": بتشيل كل حاجة مش حرف أو رقم (شرطات وأقواس وعلامات غريبة)
function looseKey(value) {
  let t = normKey(value);
  try { t = t.normalize("NFKD"); } catch (e) {}
  return t.replace(/[^\p{L}\p{N}]+/gu, "");
}

function parseNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim().replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseBool(value) {
  if (typeof value === "boolean") return value;
  const v = norm(value);
  if (v === "true" || v === "1" || v === "yes" || v === "نعم") return true;
  if (v === "false" || v === "0" || v === "no" || v === "لا") return false;
  return null;
}

function shortText(value, limit) {
  const t = String(value === null || value === undefined ? "" : value).trim();
  if (!t) return "";
  return t.length > (limit || 24) ? t.slice(0, (limit || 24) - 1) + "…" : t;
}

const PLACE_KINDS = {
  "البيت": "home", "بيت": "home", "home": "home", "المنزل": "home",
  "الجامعة": "uni", "جامعة": "uni", "uni": "uni", "university": "uni", "الكلية": "uni", "كلية": "uni",
  "بره": "out", "outside": "out", "out": "out", "الشارع": "out",
  "الشغل": "work", "شغل": "work", "work": "work", "المكتب": "work",
};

function placeKind(name) {
  const raw = String(name === null || name === undefined ? "" : name).trim();
  if (!raw) return { kind: null, label: null };
  const mapped = PLACE_KINDS[raw] || PLACE_KINDS[raw.toLowerCase()];
  return mapped ? { kind: mapped, label: raw } : { kind: "other", label: raw };
}

function timeOfDay(hour) {
  if (hour >= 23 || hour < 6) return "night";
  if (hour < 10) return "morning";
  if (hour < 18) return "day";
  return "evening";
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = function (d) { return (d * Math.PI) / 180; };
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ───────────────────────── الإعدادات ─────────────────────────

function normalizePlaces(raw) {
  const out = { places: [], errors: [] };
  const src = raw && typeof raw === "object" ? (Array.isArray(raw) ? raw : raw.places) : null;
  if (!Array.isArray(src)) {
    if (raw !== null && raw !== undefined) out.errors.push("places.json مش فيه مصفوفة places");
    return out;
  }
  for (let i = 0; i < src.length; i++) {
    const p = src[i];
    if (!p || typeof p !== "object") { out.errors.push("مكان رقم " + (i + 1) + " مش كائن"); continue; }
    const lat = parseNumber(p.lat);
    const lon = parseNumber(p.lon);
    const name = typeof p.name === "string" ? p.name.trim() : "";
    if (!name) { out.errors.push("مكان رقم " + (i + 1) + " من غير name"); continue; }
    if (lat === null || lon === null) { out.errors.push(name + ": lat/lon مش أرقام"); continue; }
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { out.errors.push(name + ": إحداثيات خارج النطاق"); continue; }
    const radius = parseNumber(p.radius_m);
    out.places.push({
      name: name,
      lat: lat,
      lon: lon,
      radius_m: radius !== null && radius > 0 ? radius : DEFAULT_RADIUS_M,
      state: typeof p.state === "string" && p.state.trim() ? p.state.trim() : name,
      kind: typeof p.kind === "string" && p.kind.trim() ? p.kind.trim() : placeKind(name).kind,
    });
  }
  return out;
}

// networks.json → شبكات + بلوتوث العربية + تمارين
function normalizeNetworks(raw) {
  const out = { networks: [], carBluetooth: [], workouts: {}, errors: [], duplicates: [] };
  if (!raw || typeof raw !== "object") return out;

  const list = Array.isArray(raw) ? raw : raw.networks;
  if (Array.isArray(list)) {
    const seen = {};
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n || typeof n !== "object") { out.errors.push("شبكة رقم " + (i + 1) + " مش كائن"); continue; }
      const ssid = typeof n.ssid === "string" ? n.ssid.trim() : "";
      if (!ssid) { out.errors.push("شبكة رقم " + (i + 1) + " من غير ssid"); continue; }
      const state = typeof n.state === "string" && n.state.trim() ? n.state.trim() : ssid;
      const entry = { ssid: ssid, state: state, label: typeof n.label === "string" ? n.label.trim() : "" };
      const key = normKey(ssid);
      if (seen[key]) {
        out.duplicates.push(ssid);
        seen[key].ambiguous = true;
        entry.ambiguous = true;
      } else {
        seen[key] = entry;
      }
      out.networks.push(entry);
    }
  }

  const cars = raw.car_bluetooth;
  if (Array.isArray(cars)) {
    cars.forEach(function (c) {
      if (typeof c === "string" && c.trim()) out.carBluetooth.push(c.trim());
    });
  }

  const workouts = raw.workouts;
  if (workouts && typeof workouts === "object" && !Array.isArray(workouts)) {
    Object.keys(workouts).forEach(function (k) {
      if (typeof workouts[k] === "string" && workouts[k].trim()) out.workouts[normKey(k)] = workouts[k].trim();
    });
  }

  return out;
}

function findPlaceByName(places, name) {
  const want = norm(name);
  if (!want) return null;
  for (let i = 0; i < (places || []).length; i++) {
    if (norm(places[i].name) === want) return places[i];
  }
  return null;
}

// ───────────────────────── الواي فاي ─────────────────────────

function wifiSignal(ssid, cfg) {
  const raw = String(ssid === null || ssid === undefined ? "" : ssid).trim();
  if (!raw) return null; // مفيش واي فاي (بيانات موبايل) → مش إشارة
  const networks = (cfg && cfg.networks) || [];
  if (!networks.length) return null;

  const key = normKey(raw);
  const loose = looseKey(raw);

  const exact = networks.filter(function (n) { return normKey(n.ssid) === key; });
  if (exact.length === 1) {
    const hit = exact[0];
    const ambiguous = hit.ambiguous === true;
    return {
      state: hit.state,
      kind: placeKind(hit.state).kind,
      confidence: ambiguous ? "medium" : "high",
      reason: "واي فاي: " + (hit.label || hit.ssid),
      detail: "متصل بشبكة " + raw + (ambiguous ? " (فيه أكتر من شبكة بنفس الاسم في الإعدادات)" : ""),
      source: "wifi",
      matched: hit.ssid,
    };
  }
  if (exact.length > 1) {
    const states = {};
    exact.forEach(function (n) { states[n.state] = true; });
    if (Object.keys(states).length === 1) {
      return {
        state: exact[0].state,
        kind: placeKind(exact[0].state).kind,
        confidence: "medium",
        reason: "واي فاي: " + raw,
        detail: "أكتر من شبكة في الإعدادات بنفس الاسم، بس نفس الحالة",
        source: "wifi",
        matched: raw,
      };
    }
    return {
      state: null,
      ambiguous: true,
      reason: "شبكة " + raw + " متكررة بحالتين",
      detail: "شبكتين بنفس الاسم وفي الإعدادات ليهم حالتين مختلفتين — مش هخمّن",
    };
  }

  // مطابقة فضفاضة: نفس الاسم بس بشرطة مختلفة أو حرف غريب
  const looseHits = networks.filter(function (n) { return loose && looseKey(n.ssid) === loose; });
  if (looseHits.length === 1) {
    return {
      state: looseHits[0].state,
      kind: placeKind(looseHits[0].state).kind,
      confidence: "medium",
      reason: "واي فاي: " + (looseHits[0].label || looseHits[0].ssid),
      detail: "الاسم مش مطابق بالحرف لـ«" + looseHits[0].ssid + "» بس نفس الحروف",
      source: "wifi",
      matched: looseHits[0].ssid,
    };
  }
  return { state: null, unknown: raw, reason: "شبكة مش معروفة: " + raw, detail: "الشبكة «" + raw + "» مش في networks.json" };
}

// ───────────────────────── البلوتوث / التمرين ─────────────────────────

function bluetoothSignal(bt, cfg) {
  if (!bt) return null;
  let name = "";
  let connected = null;
  if (typeof bt === "string") {
    name = bt.trim();
    connected = true;
  } else if (typeof bt === "object") {
    connected = parseBool(bt.connected);
    name = String(bt.name || bt.device || "").trim();
  }
  if (connected === false) return null;
  if (!name) return null;

  const cars = (cfg && cfg.carBluetooth) || [];
  const key = normKey(name);
  const loose = looseKey(name);
  const isCar = cars.some(function (c) {
    const ck = normKey(c);
    return ck === key || (loose && looseKey(c) === loose) || key.indexOf(ck) > -1;
  });
  const genericCar = /carplay|car multimedia|العربية|سيارة|عربية/i.test(name);
  if (!isCar && !genericCar) return null;

  return {
    state: "في الطريق",
    kind: "out",
    confidence: isCar ? "high" : "medium",
    reason: "بلوتوث العربية: " + shortText(name, 18),
    detail: "متصل بـ" + name + (isCar ? " (جهاز معروف في الإعدادات)" : " (مطابقة كلمة)"),
    source: "bluetooth",
  };
}

function workoutSignal(workout, cfg) {
  const name = typeof workout === "string" ? workout.trim() : (workout && typeof workout === "object" ? String(workout.type || workout.name || "").trim() : "");
  if (!name) return null;
  const map = (cfg && cfg.workouts) || {};
  const key = normKey(name);
  let state = map[key];
  if (!state) {
    const loose = looseKey(name);
    Object.keys(map).forEach(function (k) { if (!state && loose && looseKey(k) === loose) state = map[k]; });
  }
  if (!state) return null;
  return {
    state: state,
    kind: "other",
    confidence: "high",
    reason: "تمرين: " + shortText(name, 18),
    detail: "فيه تمرين شغال من الصحة: " + name,
    source: "workout",
  };
}

// ───────────────────────── التقويم والتركيز ─────────────────────────

function calendarSignal(cal) {
  if (!cal || cal.busy !== true) return null;
  if (cal.startsIn !== null && cal.startsIn !== undefined && cal.startsIn > 5) return null;
  const title = shortText(cal.title, 22);
  return {
    state: "مشغول",
    kind: "busy",
    confidence: "high",
    reason: title ? "تقويم: " + title : "تقويم: فيه حدث دلوقتي",
    detail: title ? "التقويم فيه حدث دلوقتي: " + cal.title : "التقويم فيه حدث دلوقتي",
    source: "calendar",
  };
}

function focusSignal(focus) {
  const f = norm(focus);
  if (!f) return null;
  if (f === "sleep" || f === "نوم" || f === "النوم") return { kind: "sleep", state: "نايم", confidence: "high", reason: "تركيز النوم" };
  if (f === "work" || f === "شغل" || f === "الشغل") return { kind: "work", state: "شغال", confidence: "medium", reason: "تركيز الشغل" };
  if (f === "personal" || f === "شخصي") return { kind: "home", state: "في البيت", confidence: "medium", reason: "تركيز شخصي" };
  return { kind: "other", state: null, confidence: "low", reason: "تركيز غير معروف: " + focus };
}

function kindsAgree(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const pair = [a, b].sort().join("|");
  return pair === "uni|work" || pair === "home|sleep";
}

// ───────────────────────── الموقع ─────────────────────────

function matchPlace(coords, places) {
  if (!coords) return null;
  const lat = parseNumber(coords.lat);
  const lon = parseNumber(coords.lon);
  if (lat === null || lon === null) return { error: "إحداثيات غلط" };
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { error: "إحداثيات خارج النطاق" };
  const list = places || [];
  if (!list.length) return null;

  const acc = parseNumber(coords.accuracy);
  if (acc !== null && acc > ACCURACY_USABLE_M) {
    return { error: "دقة الـGPS سيئة (" + Math.round(acc) + " م) — مش هستخدم الموقع", accuracy: acc };
  }

  const hits = [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const d = distanceMeters(lat, lon, p.lat, p.lon);
    if (d <= p.radius_m) hits.push({ place: p, distance: d });
  }
  if (!hits.length) return null;
  hits.sort(function (a, b) { return a.distance - b.distance; });

  const best = hits[0];
  const notes = [];
  let confidence = "high";
  if (acc === null) { confidence = "medium"; notes.push("دقة الـGPS مش معروفة"); }
  else if (acc > ACCURACY_GOOD_M) { confidence = "medium"; notes.push("دقة الـGPS " + Math.round(acc) + " م"); }
  if (best.distance > best.place.radius_m - EDGE_MARGIN_M) {
    if (confidence === "high") confidence = "medium";
    notes.push("قريب من الحد");
  }
  if (hits.length > 1 && Math.abs(hits[1].distance - best.distance) < OVERLAP_M) {
    confidence = "medium";
    notes.push("مكانين متداخلين: " + best.place.name + " و" + hits[1].place.name);
  }
  return { place: best.place, distance: best.distance, confidence: confidence, notes: notes };
}

// ───────────────────────── القلب ─────────────────────────

function stateOf(place) { return (place && (place.state || place.name)) || null; }

function finish(base, used) {
  return {
    state: base.state,
    confidence: base.confidence,
    reason: base.reason,
    detail: base.detail || base.reason,
    source: base.source,
    kind: base.kind || null,
    used: used || [],
  };
}

function unknown(reason, detail) {
  return { state: UNKNOWN_STATE, confidence: "unknown", reason: reason || "مفيش معطيات كافية", detail: detail || "مفيش معطيات كافية", source: "none", kind: null, used: [] };
}

// ٢–٧: إشارات مش محتاجة GPS
function resolveCheap(sig) {
  const cfg = sig.cfg || { networks: [], carBluetooth: [], workouts: {} };

  const wifi = wifiSignal(sig.wifi, cfg);
  if (wifi && wifi.state) return finish({ state: wifi.state, kind: wifi.kind, confidence: wifi.confidence, reason: wifi.reason, detail: wifi.detail, source: "wifi" }, ["wifi"]);
  if (wifi && wifi.ambiguous) sig.wifiAmbiguous = wifi.reason;

  const bt = bluetoothSignal(sig.bluetooth, cfg);
  if (bt) return finish(bt, ["bluetooth"]);

  const wo = workoutSignal(sig.workout, cfg);
  if (wo) return finish(wo, ["workout"]);

  const cal = calendarSignal(sig.calendar);
  if (cal) return finish(cal, ["calendar", "time"]);

  const fs = focusSignal(sig.focus);
  if (fs && fs.state) return finish({ state: fs.state, kind: fs.kind, confidence: fs.confidence, reason: fs.reason, detail: fs.reason, source: "focus" }, ["focus"]);

  const tod = timeOfDay(sig.now.getHours());
  if (sig.charging === true && tod === "night") {
    return finish({ state: "نايم", kind: "sleep", confidence: "high", reason: "شاحن + وقت متأخر", detail: "على الشاحن والوقت بعد ١١ بالليل", source: "charging" }, ["charging", "time"]);
  }
  return null;
}

function needsLocation(sig) {
  return resolveCheap(sig) === null;
}

// ٨–١٠: المسافة، GeoHook، وبعدهم الباقي
function resolveRest(sig, placesInput) {
  const list = Array.isArray(placesInput) ? placesInput : ((placesInput && placesInput.places) || []);
  const loc = matchPlace(sig.coords, list);
  const hook = sig.place ? findPlaceByName(list, sig.place) : null;
  const locOk = loc && loc.place;

  if (locOk) {
    const base = {
      state: stateOf(loc.place),
      kind: loc.place.kind,
      confidence: loc.confidence,
      reason: "جوه " + loc.place.name,
      detail: "المسافة: " + Math.round(loc.distance) + " متر من " + loc.place.name + (loc.notes.length ? " (" + loc.notes.join("، ") + ")" : ""),
      source: "distance",
    };
    const used = ["location"];
    if (hook) {
      used.push("geohook");
      if (norm(hook.name) === norm(loc.place.name)) {
        base.confidence = "high";
        base.reason = "المسافة و GeoHook: " + loc.place.name;
        base.detail += " + GeoHook قال نفس المكان";
      } else {
        base.confidence = "medium";
        base.reason = "المسافة: " + loc.place.name + " (GeoHook قال " + hook.name + ")";
        base.detail += " — بس GeoHook قال " + hook.name;
      }
    }
    return finish(base, used);
  }

  if (hook) {
    return finish({
      state: stateOf(hook), kind: hook.kind, confidence: "medium",
      reason: "GeoHook: " + hook.name,
      detail: "GeoHook قال إنك في " + hook.name + " (إشارة مساعدة)",
      source: "geohook",
    }, ["geohook"]);
  }

  if (sig.place) {
    const pk = placeKind(sig.place);
    const DEFAULT_STATES = { uni: "في الجامعة", home: "في البيت", work: "شغال", out: "في الطريق" };
    return finish({
      state: DEFAULT_STATES[pk.kind] || String(sig.place).trim(),
      kind: pk.kind,
      confidence: "medium",
      reason: "الشورت كت: " + String(sig.place).trim(),
      detail: "الشورت كت بعت المكان: " + String(sig.place).trim(),
      source: "shortcut",
    }, ["place"]);
  }

  if (sig.steps !== null && sig.steps >= 400) {
    return finish({
      state: "ماشي في الشارع", kind: "out", confidence: "medium",
      reason: sig.steps + " خطوة في آخر ساعة",
      detail: sig.steps + " خطوة في آخر ساعة من غير موقع",
      source: "steps",
    }, ["steps"]);
  }

  if (timeOfDay(sig.now.getHours()) === "night") {
    return finish({
      state: "نايم", kind: "sleep", confidence: "low",
      reason: "وقت متأخر",
      detail: "الوقت بعد ١١ بالليل ومفيش أي إشارة تانية",
      source: "time",
    }, ["time"]);
  }

  return unknown("مفيش معطيات كافية", "مفيش إشارة واحدة قادت لحالة");
}

function resolve(sig, placesInput) {
  return resolveCheap(sig) || resolveRest(sig, placesInput);
}

// ───────────────────────── حالة فتحي ─────────────────────────

function isLive(state, now) {
  if (!state || typeof state !== "object") return false;
  const when = Date.parse(String(state.updated_at || ""));
  const mins = parseNumber(state.expires_in_minutes);
  if (!Number.isFinite(when) || mins === null) return false;
  return now.getTime() < when + mins * 60000;
}

function isResolverState(state) {
  const src = norm(state && state.source);
  const agent = norm(state && state.agent);
  return src.indexOf("resolvestate") === 0 || agent.indexOf("resolvestate") > -1;
}

function shouldWrite(current, resolution, now, options) {
  const opts = options || {};
  if (!resolution || !resolution.state || resolution.state === UNKNOWN_STATE) {
    return { write: false, why: "مفيش معطيات كفاية — مش هكتب «مش عارف»" };
  }
  if (resolution.confidence === "low" && opts.force !== true) {
    return { write: false, why: "الثقة ضعيفة — مش هكتب" };
  }
  if (current && isLive(current, now) && !isResolverState(current)) {
    const prio = parseNumber(current.priority);
    if (prio === null || prio >= 1) {
      return { write: false, why: "فيه حالة مكتوبة بإيدك لسه شغالة (أولوية " + (prio === null ? "?" : prio) + ")" };
    }
  }
  // منع التكرار: نفس الحالة الحالية ومن قريب → مفيش كتابة، ومفيش ضغط على الودجت
  if (current && isResolverState(current) && norm(current.state) === norm(resolution.state)) {
    const when = Date.parse(String(current.updated_at || ""));
    const limit = opts.dedupMinutes === undefined ? DEDUP_MINUTES : opts.dedupMinutes;
    if (Number.isFinite(when)) {
      const ageMin = (now.getTime() - when) / 60000;
      if (ageMin >= 0 && ageMin < limit) {
        return { write: false, why: "نفس الحالة اتكتبت من " + Math.round(ageMin) + " دقيقة — مش هكتب تاني" };
      }
    }
  }
  return { write: true, why: "" };
}

function pad2(n) { return n < 10 ? "0" + n : "" + n; }

function isoLocal(date) {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) + "T" +
    pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + ":" + pad2(date.getSeconds()) +
    sign + pad2(Math.floor(abs / 60)) + ":" + pad2(abs % 60);
}

function buildStateRecord(resolution, now) {
  const line = "استنتاج: " + (resolution.reason || "");
  return {
    state: resolution.state,
    line: line.length > 60 ? line.slice(0, 59) + "…" : line,
    updated_at: isoLocal(now),
    expires_in_minutes: RESOLVER_EXPIRES,
    priority: RESOLVER_PRIORITY,
    agent: "ResolveState",
    source: ("ResolveState[" + (resolution.source || "?") + "]: " + (resolution.detail || resolution.reason || "")).slice(0, 120),
  };
}

// ───────────────────────── المدخلات ─────────────────────────

function readSignals(input, deviceNow) {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const out = { ignored: [], missing: [], cfg: null };

  const nowDate = raw.now ? new Date(String(raw.now)) : (deviceNow || new Date());
  out.now = Number.isFinite(nowDate.getTime()) ? nowDate : (deviceNow || new Date());
  if (raw.now && !Number.isFinite(nowDate.getTime())) out.ignored.push("now (تاريخ مش مفهوم)");

  // الواي فاي: نص أو {ssid}
  const wifiRaw = raw.wifi !== undefined ? raw.wifi : (raw.ssid !== undefined ? raw.ssid : raw.network);
  if (wifiRaw && typeof wifiRaw === "object") out.wifi = String(wifiRaw.ssid || wifiRaw.name || "").trim() || null;
  else out.wifi = typeof wifiRaw === "string" && wifiRaw.trim() ? wifiRaw.trim() : null;
  if (!out.wifi) out.missing.push("wifi");

  out.bluetooth = raw.bluetooth !== undefined ? raw.bluetooth : (raw.carplay !== undefined ? raw.carplay : null);
  if (!out.bluetooth) out.missing.push("bluetooth");

  out.workout = raw.workout !== undefined ? raw.workout : null;
  if (!out.workout) out.missing.push("workout");

  let coords = null;
  const c = raw.coords || raw.location;
  if (c && typeof c === "object") {
    coords = {
      lat: parseNumber(c.lat !== undefined ? c.lat : c.latitude),
      lon: parseNumber(c.lon !== undefined ? c.lon : c.longitude),
      accuracy: parseNumber(c.accuracy !== undefined ? c.accuracy : c.horizontalAccuracy),
    };
  } else if (raw.lat !== undefined || raw.lon !== undefined) {
    coords = { lat: parseNumber(raw.lat), lon: parseNumber(raw.lon), accuracy: parseNumber(raw.accuracy) };
  }
  if (coords && (coords.lat === null || coords.lon === null)) {
    out.ignored.push("coords (إحداثيات ناقصة أو مش أرقام)");
    coords = null;
  }
  out.coords = coords;
  if (!coords) out.missing.push("coords");

  const placeRaw = raw.place !== undefined ? raw.place : raw.placeName;
  out.place = typeof placeRaw === "string" && placeRaw.trim() ? placeRaw.trim() : null;
  out.placeSource = norm(raw.source) === "geohook" || raw.from === "geohook" ? "geohook" : (out.place ? "shortcut" : null);
  if (!out.place) out.missing.push("place");

  const charging = parseBool(raw.charging);
  out.charging = charging;
  if (charging === null) out.missing.push("charging");

  const steps = parseNumber(raw.steps !== undefined ? raw.steps : raw.steps_last_hour);
  if (steps === null) { out.steps = null; out.missing.push("steps"); }
  else if (steps < 0 || steps > 100000) { out.steps = null; out.ignored.push("steps (رقم مستحيل: " + steps + ")"); }
  else out.steps = steps;

  const focusRaw = raw.focus !== undefined ? raw.focus : raw.focusMode;
  out.focus = focusRaw === null || focusRaw === undefined || norm(focusRaw) === "" ? null : String(focusRaw).trim();
  if (!out.focus) out.missing.push("focus");

  let cal = raw.calendar;
  if (typeof cal === "string") {
    try { cal = JSON.parse(cal); } catch (e) { cal = null; out.ignored.push("calendar (نص مش JSON)"); }
  }
  if (cal && typeof cal === "object" && !Array.isArray(cal)) {
    out.calendar = {
      busy: parseBool(cal.busy) === true,
      startsIn: parseNumber(cal.starts_in_minutes),
      title: typeof cal.title === "string" ? cal.title : null,
    };
  } else {
    out.calendar = null;
    out.missing.push("calendar");
  }

  out.battery = parseNumber(raw.battery);
  return out;
}

function parsePayload(payload) {
  if (payload === null || payload === undefined) return { input: {}, error: "مفيش معطيات جاية من الشورت كت" };
  if (typeof payload === "string") {
    const s = payload.trim();
    if (!s) return { input: {}, error: "المعامل فاضي" };
    if (s.charAt(0) === "{" || s.charAt(0) === "[") {
      try { return { input: JSON.parse(s), error: null }; } catch (e) { return { input: {}, error: "المعامل JSON بايظ" }; }
    }
    return { input: { place: s }, error: null };
  }
  if (typeof payload === "object") return { input: payload, error: null };
  return { input: {}, error: "نوع المعامل مش مفهوم" };
}

// ───────────────────────── الجهاز ─────────────────────────

function candidates() {
  const list = [];
  const add = function (fm, dir, src) { if (fm && dir) list.push({ fm: fm, dir: dir, src: src }); };
  let ic = null;
  try { ic = FileManager.iCloud(); } catch (e) { ic = null; }
  if (ic) {
    try {
      if (typeof ic.bookmarkExists === "function" && ic.bookmarkExists("MiniFathy")) add(ic, ic.bookmarkedPath("MiniFathy"), "bookmark");
    } catch (e) {}
    try { add(ic, ic.joinPath(ic.documentsDirectory(), FOLDER), "icloud"); } catch (e) {}
  }
  try {
    const lf = FileManager.local();
    add(lf, lf.joinPath(lf.documentsDirectory(), FOLDER), "local");
  } catch (e) {}
  return list;
}

function folder() {
  const list = candidates();
  for (let i = 0; i < list.length; i++) {
    let exists = false;
    try { exists = list[i].fm.fileExists(list[i].dir); } catch (e) { exists = false; }
    if (exists) return list[i];
  }
  return list.length ? list[0] : { fm: null, dir: null };
}

function readCurrentState() {
  const c = folder();
  if (!c.dir) return { fm: null, dir: null, path: null, data: null };
  let path = null;
  try { path = c.fm.joinPath(c.dir, STATE_FILE); } catch (e) { return { fm: c.fm, dir: c.dir, path: null, data: null }; }
  let exists = false;
  try { exists = c.fm.fileExists(path); } catch (e) { exists = false; }
  if (!exists) return { fm: c.fm, dir: c.dir, path: path, data: null };
  try { return { fm: c.fm, dir: c.dir, path: path, data: JSON.parse(c.fm.readString(path)) }; }
  catch (e) { return { fm: c.fm, dir: c.dir, path: path, data: null }; }
}

function readJsonFile(name) {
  const c = folder();
  if (!c.dir) return { data: null, error: "مش لاقي مجلد MiniFathy", missing: true };
  let path = null;
  try { path = c.fm.joinPath(c.dir, name); } catch (e) { return { data: null, error: "مسار " + name + " غلط" }; }
  let exists = false;
  try { exists = c.fm.fileExists(path); } catch (e) { exists = false; }
  if (!exists) return { data: null, missing: true };
  try { return { data: JSON.parse(c.fm.readString(path)), missing: false }; }
  catch (e) { return { data: null, error: name + " مش JSON سليم", missing: false }; }
}

function writeStateAtomic(fm, dir, stateObj) {
  const text = JSON.stringify(stateObj, null, 2) + "\n";
  try { if (!fm.fileExists(dir)) fm.createDirectory(dir, true); } catch (e) {}
  const target = fm.joinPath(dir, STATE_FILE);
  const tmp = fm.joinPath(dir, "." + STATE_FILE + ".tmp");
  fm.writeString(tmp, text);
  try { if (fm.fileExists(target)) fm.remove(target); } catch (e) {}
  fm.move(tmp, target);
  return target;
}

// ───────────────────────── التشغيل ─────────────────────────

function payloadFromArgs() {
  if (typeof args === "undefined" || !args) return null;
  let p = null;
  try { p = args.shortcutParameter; } catch (e) { p = null; }
  if (p !== null && p !== undefined && p !== "") return p;
  try { if (args.plainTexts && args.plainTexts.length) return args.plainTexts[0]; } catch (e) {}
  try {
    const q = args.queryParameters;
    if (q && Object.keys(q).length) return q;
  } catch (e) {}
  return null;
}

async function main() {
  const parsed = parsePayload(payloadFromArgs());
  const input = parsed.input || {};
  const now = new Date();
  const sig = readSignals(input, now);

  const placesInfo = readJsonFile(PLACES_FILE);
  const networksInfo = readJsonFile(NETWORKS_FILE);
  const cfg = normalizeNetworks(networksInfo.data || {});
  sig.cfg = cfg;
  const places = normalizePlaces(placesInfo.data || {});

  let locationError = null;
  let locationUsed = false;
  let resolution = resolveCheap(sig);

  if (!resolution) {
    if (!sig.coords) {
      try {
        const l = await Location.current();
        locationUsed = true;
        if (l && l.latitude !== undefined) {
          sig.coords = { lat: l.latitude, lon: l.longitude, accuracy: l.horizontalAccuracy };
        }
      } catch (e) {
        locationUsed = true;
        locationError = e && e.message ? e.message : String(e);
      }
    }
    resolution = resolveRest(sig, places);
  }

  const current = readCurrentState();
  const decision = shouldWrite(current.data, resolution, sig.now, { force: parseBool(input.force) === true });
  const dryRun = parseBool(input.dry_run) === true || parseBool(input.dryRun) === true || norm(input.command) === "explain";

  const out = {
    ok: !parsed.error,
    error: parsed.error || null,
    state: resolution.state,
    confidence: resolution.confidence,
    reason: resolution.reason,
    detail: resolution.detail,
    source: resolution.source,
    used: resolution.used,
    missing: sig.missing,
    ignored: sig.ignored,
    wifi_unknown: resolution.source !== "wifi" && sig.wifi && !cfg.networks.some(function (n) { return normKey(n.ssid) === normKey(sig.wifi); }) ? sig.wifi : null,
    networks: cfg.networks.length,
    places: places.places.length,
    config_errors: cfg.errors.concat(places.errors),
    location_used: locationUsed,
    location_error: locationError,
    unavailable: [
      "bluetooth name: مفيش إجراء أصلي في Shortcuts — استخدم أتمتة CarPlay أو تطبيق Actions",
      "steps/workout: من Shortcuts «Get Health Sample» (Scriptable مفيهوش HealthKit)",
      "focus: من Shortcuts «Get Current Focus»",
      "wifi: من Shortcuts «Get Network Details» (بيحتاج إذن الموقع)",
    ],
    wrote: false,
    write_skipped_reason: decision.why || null,
  };

  if (decision.write && !dryRun && current.dir) {
    try {
      out.state_file = writeStateAtomic(current.fm, current.dir, buildStateRecord(resolution, sig.now));
      out.wrote = true;
    } catch (e) {
      out.error = "الكتابة فشلت: " + (e && e.message ? e.message : String(e));
      out.ok = false;
    }
  } else if (decision.write && !current.dir) {
    out.write_skipped_reason = "مش لاقي مجلد MiniFathy في iCloud — شغل MiniFathy مرة من التطبيق الأول";
  }

  Script.setShortcutOutput(out);
  Script.complete();
}

// ───────────────────────── التصدير ─────────────────────────

const RS = {
  UNKNOWN_STATE: UNKNOWN_STATE,
  DEDUP_MINUTES: DEDUP_MINUTES,
  DEFAULT_RADIUS_M: DEFAULT_RADIUS_M,
  normKey: normKey,
  looseKey: looseKey,
  timeOfDay: timeOfDay,
  placeKind: placeKind,
  distanceMeters: distanceMeters,
  normalizePlaces: normalizePlaces,
  normalizeNetworks: normalizeNetworks,
  wifiSignal: wifiSignal,
  bluetoothSignal: bluetoothSignal,
  workoutSignal: workoutSignal,
  calendarSignal: calendarSignal,
  focusSignal: focusSignal,
  kindsAgree: kindsAgree,
  findPlaceByName: findPlaceByName,
  matchPlace: matchPlace,
  readSignals: readSignals,
  resolve: resolve,
  resolveCheap: resolveCheap,
  resolveRest: resolveRest,
  needsLocation: needsLocation,
  isLive: isLive,
  isResolverState: isResolverState,
  shouldWrite: shouldWrite,
  buildStateRecord: buildStateRecord,
  isoLocal: isoLocal,
  parsePayload: parsePayload,
  writeStateAtomic: writeStateAtomic,
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = RS;
} else {
  main().catch(function (err) {
    try {
      Script.setShortcutOutput({ ok: false, error: String(err && err.message ? err.message : err) });
    } catch (e) {}
    Script.complete();
  });
}
