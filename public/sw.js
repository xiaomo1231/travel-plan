const cache = "escape-v16";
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
      caches.delete("escape-v15"),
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
          "/outing.js",
          "/wander.js",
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
// A shared URL may contain a signed query. Never send it in a GET request
// or put the form / response in the offline cache.
const pending = new Map();
self.onmessage = (e) => {
  if (e.data?.type !== "receiveGuide" || !e.ports[0]) return;
  const id = e.data.id,
    entry = pending.get(id);
  pending.delete(id);
  e.ports[0].postMessage(entry?.until > Date.now() ? entry.text : "");
};
async function receive(request) {
  const data = await request.formData();
  const text = ["url", "text", "title"]
    .map((k) => data.get(k))
    .filter((x) => typeof x === "string")
    .join("\n")
    .slice(0, 24576);
  const id = crypto.randomUUID();
  if (pending.size >= 8) pending.delete(pending.keys().next().value);
  pending.set(id, { text, until: Date.now() + 60000 });
  setTimeout(() => pending.delete(id), 60000);
  return Response.redirect(
    new URL("/#receive=" + id, self.location.origin).href,
    303,
  );
}
self.onfetch = (e) => {
  if (
    e.request.method === "POST" &&
    e.request.url === self.location.origin + "/receive"
  ) {
    e.respondWith(
      receive(e.request).catch(() =>
        Response.redirect(self.location.origin + "/#receive=failed", 303),
      ),
    );
    return;
  }
  if (
    e.request.method === "GET" &&
    new URL(e.request.url).origin === self.location.origin
  )
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
};
