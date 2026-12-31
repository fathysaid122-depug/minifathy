// sw.js — service worker لعلى مزاجك
// offline-first: الملفات الأساسية تتخزن في الأول، وصور الوضعيات تتخزن من poses.json.
// أي طلب مش من نفس الأصل (زي اللابتوب على الشبكة المحلية) مش بيتلمس خالص.

var VERSION = "mf-v10";
var SHELL = [
  "./",
  "index.html",
  "app.css",
  "tz.js",
  "minifathy-cloud.js",
  "app.js",
  "tasks.js",
  "dashboard.js",
  "manifest.json",
  "config.json",
  "maktaba/index.html",
  "designs/index.html",
  "poses/poses.json",
  "icons/icon-96.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-1024.png",
  "icons/apple-touch-icon-180.png",
  "icons/maskable-192.png",
  "icons/maskable-512.png",
  "splash/splash-750x1334.png",
  "splash/splash-828x1792.png",
  "splash/splash-1125x2436.png",
  "splash/splash-1170x2532.png",
  "splash/splash-1284x2778.png",
  "splash/splash-1668x2388.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    (async function () {
      var cache = await caches.open(VERSION);
      // كل ملف لوحده: لو واحد فشل، الباقي بيتخزن.
      await Promise.all(
        SHELL.map(function (url) {
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
        })
      );
      // صور الوضعيات: من poses.json
      try {
        var res = await fetch("poses/poses.json", { cache: "reload" });
        var data = await res.json();
        var list = (data && data.poses) || [];
        await Promise.all(
          list.map(function (p) {
            return cache.add(new Request("poses/" + p.file, { cache: "reload" })).catch(function () {});
          })
        );
        await cache.add(new Request("poses/fallback.png", { cache: "reload" })).catch(function () {});
      } catch (e) {
        // مفيش نت وقت التثبيت؟ اللي اتخزن كفاية، والباقي هيتخزن أول ما يفتح.
      }
      self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      var keys = await caches.keys();
      await Promise.all(
        keys.map(function (k) {
          return k === VERSION ? null : caches.delete(k);
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  // الراوتر على الشبكة المحلية: مش بتاعنا، سيبه للشبكة.
  if (url.origin !== self.location.origin) return;

  // الصفحة: شبكة الأول، ولو مفيش نت نرجّع index.html من الكاش.
  if (req.mode === "navigate") {
    event.respondWith(
      (async function () {
        try {
          var fresh = await fetch(req);
          var cache = await caches.open(VERSION);
          cache.put("index.html", fresh.clone()).catch(function () {});
          return fresh;
        } catch (e) {
          var cache2 = await caches.open(VERSION);
          return (await cache2.match("index.html")) || (await cache2.match("./")) || Response.error();
        }
      })()
    );
    return;
  }

  // الباقي: كاش الأول، وبعدين شبكة (وبيتخزن).
  event.respondWith(
    (async function () {
      var cache = await caches.open(VERSION);
      var hit = await cache.match(req);
      if (hit) return hit;
      try {
        var res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone()).catch(function () {});
        return res;
      } catch (e) {
        var fb = await cache.match("poses/fallback.png");
        if (fb && /\.(png|jpe?g|webp)$/i.test(url.pathname)) return fb;
        return Response.error();
      }
    })()
  );
});

self.addEventListener("message", function (event) {
  if (event.data === "skip-waiting") self.skipWaiting();
});
