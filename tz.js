// tz.js — توقيت على مزاجك ثابت على القاهرة (Africa/Cairo)
// كل حساب لتاريخ أو وقت أو حدود اليوم (النهاردة / متأخر / بكرة) بيمر من هنا،
// مش من توقيت الجهاز. كده لو الموبايل على توقيت لندن أو طوكيو، اليوم لسه يوم القاهرة.

(function (root) {
  "use strict";

  var TZ_NAME = "Africa/Cairo";
  var MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  var WEEKDAYS = ["الأحد", "الاتنين", "الثلاثا", "الأربعا", "الخميس", "الجمعة", "السبت"];

  function two(n) {
    return n < 10 ? "0" + n : String(n);
  }

  // هل المتصفح بيعرف مناطق زمنية بالاسم؟ (كل متصفح حديث بيوعد بـiOS 10+)
  var hasIntl = (function () {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: TZ_NAME }).format(new Date());
      return true;
    } catch (e) {
      return false;
    }
  })();

  var fmt = null;
  function partsFormatter() {
    if (fmt) return fmt;
    fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ_NAME,
      hour12: false,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    return fmt;
  }

  function msOf(value) {
    if (typeof value === "number" && isFinite(value)) return value;
    if (value instanceof Date) return value.getTime();
    if (typeof value === "string") return Date.parse(value);
    return NaN;
  }

  // أجزاء التاريخ والوقت في القاهرة للحظة معينة.
  function parts(value) {
    var t = msOf(value);
    if (!isFinite(t)) return { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0, degraded: false, invalid: true };
    var d = new Date(t);
    if (!hasIntl) {
      // احتياطي صريح: توقيت الجهاز. degraded=true عشان الواجهة تقول إن ده مش مظبوط.
      return {
        y: d.getFullYear(),
        mo: d.getMonth() + 1,
        d: d.getDate(),
        h: d.getHours(),
        mi: d.getMinutes(),
        s: d.getSeconds(),
        degraded: true
      };
    }
    var out = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0, degraded: false };
    var list = partsFormatter().formatToParts(d);
    for (var i = 0; i < list.length; i++) {
      var type = list[i].type;
      var val = Number(list[i].value);
      if (type === "year") out.y = val;
      else if (type === "month") out.mo = val;
      else if (type === "day") out.d = val;
      else if (type === "hour") out.h = val % 24;
      else if (type === "minute") out.mi = val;
      else if (type === "second") out.s = val;
    }
    return out;
  }

  // "2026-12-31" بتوقيت القاهرة
  function dateKey(value) {
    var p = parts(value);
    if (p.invalid) return "";
    return p.y + "-" + two(p.mo) + "-" + two(p.d);
  }

  // "18:30" بتوقيت القاهرة
  function clock(value) {
    var p = parts(value);
    if (p.invalid) return "";
    return two(p.h) + ":" + two(p.mi);
  }

  // فرق القاهرة عن UTC بالدقايق في اللحظة دي (+120 شتاءً، +180 في التوقيت الصيفي).
  function offsetMinutes(value) {
    var t = msOf(value);
    if (!isFinite(t)) return 0;
    var p = parts(t);
    var wall = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    var second = Math.floor(t / 1000) * 1000;
    return Math.round((wall - second) / 60000);
  }

  function offsetText(value) {
    var m = offsetMinutes(value);
    var sign = m >= 0 ? "+" : "-";
    var a = Math.abs(m);
    return sign + two(Math.floor(a / 60)) + ":" + two(a % 60);
  }

  // ISO محلي بتوقيت القاهرة: "2026-12-31T18:30:00+02:00"
  function isoLocal(value) {
    var p = parts(value);
    if (p.invalid) return "";
    return (
      p.y + "-" + two(p.mo) + "-" + two(p.d) + "T" +
      two(p.h) + ":" + two(p.mi) + ":" + two(p.s) + offsetText(value)
    );
  }

  // ── مفاتيح التواريخ (YYYY-MM-DD) — حسابها في UTC عشان مفيش توقيت صيفي يلخبط اليوم ──

  function keyParts(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
    if (!m) return null;
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    var probe = new Date(Date.UTC(y, mo - 1, d));
    if (!isFinite(probe.getTime())) return null;
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
    return { y: y, mo: mo, d: d };
  }

  function validKey(key) {
    return !!keyParts(key);
  }

  // يوم الأسبوع لمفتاح تاريخ: 0 = الأحد
  function keyDay(key) {
    var p = keyParts(key);
    if (!p) return -1;
    return new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay();
  }

  function addDaysKey(key, n) {
    var p = keyParts(key);
    if (!p) return "";
    var d = new Date(Date.UTC(p.y, p.mo - 1, p.d + Number(n || 0)));
    return d.getUTCFullYear() + "-" + two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate());
  }

  // "الخميس، 31 ديسمبر" — بنص عربي وأرقام لاتينية، بتوقيت القاهرة.
  function formatDay(key) {
    var p = keyParts(key);
    if (!p) return "";
    if (hasIntl) {
      try {
        var d = new Date(Date.UTC(p.y, p.mo - 1, p.d, 12, 0, 0));
        return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
          timeZone: TZ_NAME,
          weekday: "long",
          day: "numeric",
          month: "long"
        }).format(d);
      } catch (e) {
        // كمل للاحتياطي تحت
      }
    }
    return (WEEKDAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()] || "") + " " + p.d + " " + (MONTHS[p.mo - 1] || "");
  }

  function monthName(index) {
    return MONTHS[index] || "";
  }

  var TZ = {
    name: TZ_NAME,
    degraded: !hasIntl,
    MONTHS: MONTHS,
    WEEKDAYS: WEEKDAYS,
    two: two,
    parts: parts,
    dateKey: dateKey,
    clock: clock,
    offsetMinutes: offsetMinutes,
    offsetText: offsetText,
    isoLocal: isoLocal,
    validKey: validKey,
    keyDay: keyDay,
    addDaysKey: addDaysKey,
    formatDay: formatDay,
    monthName: monthName
  };

  root.MF_TZ = TZ;

  if (typeof module !== "undefined" && module.exports) module.exports = TZ;
})(typeof window !== "undefined" ? window : globalThis);
