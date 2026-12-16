const CACHE = "diamond-stock-v1.0.5";
const CORE = [
  "./",
  "./index.html",
  "./style.css?v=105",
  "./app.js?v=105",
  "./model.js?v=105",
  "./storage.js?v=104",
  "./cloud.js?v=104",
  "./firebase-config.js?v=104",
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
    fetch(e.request, { cache: "no-cache" })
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
          (e.request.mode === "navigate"
            ? await caches.match(
                new URL("./index.html", self.registration.scope).href,
              )
            : Response.error()),
      ),
  );
});
