const cache = "escape-v15";
self.onactivate = (e) =>
  e.waitUntil(
    Promise.all([
      caches.delete("escape-v1"),
      caches.delete("escape-v2"),
      caches.delete("escape-v3"),
      caches.delete("escape-v4"),
      caches.delete("escape-v5"),
      caches.delete("escape-v6"),
      caches.delete("escape-v7"),
      caches.delete("escape-v8"),
      caches.delete("escape-v9"),
      caches.delete("escape-v10"),
      caches.delete("escape-v11"),
      caches.delete("escape-v12"),
      caches.delete("escape-v13"),
      caches.delete("escape-v14"),
      self.clients.claim(),
    ]),
  );
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) =>
        c.addAll([
          "/",
          "/app.js",
          "/weather.js",
          "/stay.js",
          "/nights.js",
          "/stay-ui.js",
          "/brief.js",
          "/access.js",
          "/review.js",
          "/quotes.js",
          "/studio.js",
          "/studio.css",
          "/mobile.css",
          "/field.js",
          "/onroad.js",
          "/app.webmanifest",
          "/escape.svg",
          "/inbox.js",
          "/core.js",
          "/rooms.js",
          "/expenses.js",
          "/companion.js",
          "/icons.js",
          "/style.css",
          "/banner.webp",
          "/leaflet.js",
          "/leaflet.css",
          "/map.js",
          "/sample-roads.js",
          "/legs.js",
          "/rhythm.js",
          "/bags.js",
          "/video.js",
          "/imports.js",
          "/extras.js",
          "/cq.json",
          "/stamps.webp",
          "/travel.webp",
        ]),
      )
      .then(() => self.skipWaiting()),
  );
self.onfetch = (e) => {
  if (
    e.request.method === "GET" &&
    new URL(e.request.url).origin === self.location.origin
  )
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
};
