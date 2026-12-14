const CACHE = "diamond-stock-v1.0.2";
const CORE = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./model.js",
  "./storage.js",
  "./cloud.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(CORE))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("diamond-stock-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.method !== "GET" ||
    new URL(e.request.url).origin !== self.location.origin
  )
    return;
  const url = new URL(e.request.url);
  if (
    !CORE.some(
      (p) => new URL(p, self.registration.scope).pathname === url.pathname,
    ) &&
    e.request.mode !== "navigate"
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
        }
        return r;
      })
      .catch(
        async () =>
          (await caches.match(e.request)) ||
          (await caches.match(
            new URL("./index.html", self.registration.scope).href,
          )),
      ),
  );
});
