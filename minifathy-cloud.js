/* ميني فتحي — المخزن المشترك على GitHub
   بديل الراوتر: بيقرا ويكتب state.json في ريبو خاص على GitHub، من أي شبكة،
   من غير أي جهاز شغال. التوكن بيتخزن على الجهاز نفسه (localStorage) ومش بيتبعت لحد.

   الاستخدام:
     MFCloud.save({ token: "github_pat_...", repo: "اسمك/minifathy-data" });
     var r = await MFCloud.get();      // { ok, doc, sha } أو { ok:false, error }
     var w = await MFCloud.put(doc);   // { ok, sha } أو { ok:false, error }
     var t = await MFCloud.selftest(); // بيكتب قيمة ويقراها ويتأكد إنها هي
*/
(function (root) {
  "use strict";

  var API = "https://api.github.com";
  var K = { token: "mf_gh_token", repo: "mf_gh_repo", file: "mf_gh_file", branch: "mf_gh_branch" };
  var DEFAULT_FILE = "state.json";
  var DEFAULT_BRANCH = "main";

  function ls() {
    try { return root.localStorage; } catch (e) { return null; }
  }

  function cfg() {
    var s = ls();
    return {
      token: (s && s.getItem(K.token)) || "",
      repo: (s && s.getItem(K.repo)) || "",
      file: (s && s.getItem(K.file)) || DEFAULT_FILE,
      branch: (s && s.getItem(K.branch)) || DEFAULT_BRANCH
    };
  }

  function save(o) {
    var s = ls();
    if (!s) return false;
    if (typeof o.token === "string") s.setItem(K.token, o.token.trim());
    if (typeof o.repo === "string") {
      s.setItem(K.repo, o.repo.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, ""));
    }
    if (typeof o.file === "string") s.setItem(K.file, o.file.trim() || DEFAULT_FILE);
    if (typeof o.branch === "string") s.setItem(K.branch, o.branch.trim() || DEFAULT_BRANCH);
    return true;
  }

  function ready() {
    var c = cfg();
    return !!(c.token && /^[\w.-]+\/[\w.-]+$/.test(c.repo));
  }

  // base64 للعربي: btoa لوحده بيرمي InvalidCharacterError على أي حرف فوق Latin-1
  function b64enc(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = "", i;
    for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64dec(b64) {
    var bin = atob(String(b64 || "").replace(/\s/g, ""));
    var out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(out);
  }

  function fileUrl(c) {
    return API + "/repos/" + c.repo + "/contents/" + c.file.split("/").map(encodeURIComponent).join("/");
  }

  function hdrs(c) {
    var h = { "Accept": "application/vnd.github+json" };
    if (c.token) h["Authorization"] = "Bearer " + c.token;
    return h;
  }

  // رسالة مفهومة بدل رقم الرد الصامت
  function statusText(status) {
    if (status === 401) return "التوكن مرفوض (401) — اعمله جديد";
    if (status === 403) return "التوكن مش معاه صلاحية على الريبو (403)";
    if (status === 404) return "الريبو أو الملف مش موجود، أو التوكن مش شايفه (404)";
    if (status === 409) return "حد كتب قبلك في نفس اللحظة (409) — جرّب تاني";
    if (status === 422) return "الطلب مرفوض (422) — غالباً التوكن مش معاه Contents: Read and write";
    return "رد " + status;
  }

  async function get() {
    var c = cfg();
    if (!c.repo) return { ok: false, error: "مفيش ريبو متسجل" };
    var res;
    try {
      res = await fetch(fileUrl(c) + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now(), {
        headers: hdrs(c),
        cache: "no-store"
      });
    } catch (e) {
      return { ok: false, error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (res.status === 404) return { ok: true, doc: null, sha: null };
    if (!res.ok) return { ok: false, error: statusText(res.status) };
    var j;
    try { j = await res.json(); } catch (e) { return { ok: false, error: "رد مش JSON" }; }
    var doc;
    try { doc = JSON.parse(b64dec(j.content)); } catch (e) { return { ok: false, error: "الملف مش JSON سليم" }; }
    return { ok: true, doc: doc, sha: j.sha };
  }

  async function put(doc, message) {
    var c = cfg();
    if (!ready()) return { ok: false, error: "التوكن أو الريبو ناقص" };
    var cur = await get();
    if (!cur.ok) return cur;
    var body = {
      message: message || "ميني فتحي: تحديث " + new Date().toISOString(),
      content: b64enc(JSON.stringify(doc)),
      branch: c.branch
    };
    if (cur.sha) body.sha = cur.sha;
    var res;
    try {
      res = await fetch(fileUrl(c), {
        method: "PUT",
        headers: Object.assign({ "Content-Type": "application/json" }, hdrs(c)),
        body: JSON.stringify(body)
      });
    } catch (e) {
      return { ok: false, error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (res.status === 409) return { ok: false, conflict: true, error: "حد تاني كتب في نفس اللحظة — جرّب تاني" };
    if (!res.ok) return { ok: false, error: statusText(res.status) };
    var j = null;
    try { j = await res.json(); } catch (e) {}
    return { ok: true, sha: (j && j.content && j.content.sha) || null };
  }

  // اختبار حقيقي: يكتب قيمة، يقراها، يقارنها، ويمسح ملف الاختبار.
  async function selftest() {
    var c = cfg();
    if (!ready()) return { ok: false, error: "لسه مفيش توكن أو ريبو" };
    var probe = { probe: "اختبار " + Date.now(), ar: "سطر عربي 🎯" };
    var url = API + "/repos/" + c.repo + "/contents/selftest.json";

    var w;
    try {
      w = await fetch(url, {
        method: "PUT",
        headers: Object.assign({ "Content-Type": "application/json" }, hdrs(c)),
        body: JSON.stringify({ message: "selftest", content: b64enc(JSON.stringify(probe)), branch: c.branch })
      });
    } catch (e) {
      return { ok: false, step: "write", error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (!w.ok) return { ok: false, step: "write", error: statusText(w.status) };

    var r;
    try {
      r = await fetch(url + "?ref=" + encodeURIComponent(c.branch) + "&t=" + Date.now(), {
        headers: hdrs(c), cache: "no-store"
      });
    } catch (e) {
      return { ok: false, step: "read", error: "الشبكة: " + ((e && e.message) || e) };
    }
    if (!r.ok) return { ok: false, step: "read", error: statusText(r.status) };

    var rj = await r.json();
    var got;
    try { got = JSON.parse(b64dec(rj.content)); } catch (e) { return { ok: false, step: "decode", error: "مقدرتش أفك الملف" }; }
    var same = got.probe === probe.probe && got.ar === probe.ar;

    try {
      await fetch(url, {
        method: "DELETE",
        headers: Object.assign({ "Content-Type": "application/json" }, hdrs(c)),
        body: JSON.stringify({ message: "selftest cleanup", sha: rj.sha, branch: c.branch })
      });
    } catch (e) {}

    return { ok: same, wrote: probe, read: got, match: same };
  }

  root.MFCloud = {
    cfg: cfg, save: save, ready: ready, get: get, put: put, selftest: selftest,
    b64enc: b64enc, b64dec: b64dec
  };
})(window);
