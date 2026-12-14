// sw.js — offline shell for the library app
const V = "makhzan-v1";
const SHELL = ["./", "index.html", "css/app.css", "js/core.js", "js/ui.js", "js/shelf-view.js", "js/dictionary.js", "data/books.json", "data/manifest.json", "manifest.webmanifest", "img/icon.svg", "img/icon-192.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.includes("/api/")) return;
  if (u.pathname.endsWith(".pdf")) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(V).then((c) => c.put(e.request, copy)).catch(() => {});
    return res;
  }).catch(() => caches.match("index.html"))));
});
