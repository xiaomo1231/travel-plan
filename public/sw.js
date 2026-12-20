const cache = "escape-v1";
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) =>
        c.addAll([
          "/",
          "/app.js",
          "/core.js",
          "/icons.js",
          "/style.css",
          "/banner.webp",
        ]),
      ),
  );
self.onfetch = (e) => {
  if (e.request.method === "GET")
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
};
