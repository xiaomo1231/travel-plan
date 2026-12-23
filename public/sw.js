const cache = "escape-v27";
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
      caches.delete("escape-v16"),
      caches.delete("escape-v17"),
      caches.delete("escape-v18"),
      caches.delete("escape-v19"),
      caches.delete("escape-v20"),
      caches.delete("escape-v21"),
      caches.delete("escape-v22"),
      caches.delete("escape-v23"),
      caches.delete("escape-v24"),
      caches.delete("escape-v25"),
      caches.delete("escape-v26"),
      self.clients.claim(),
    ]),
  );
const files = [
  "/",
  "/app.js",
  "/album.js",
  "/retrospect.js",
  "/souvenir.js",
  "/postcard.js",
  "/weather.js",
  "/stay.js",
  "/nights.js",
  "/stay-ui.js",
  "/brief.js",
  "/access.js",
  "/review.js",
  "/pulse.js",
  "/pulse-ui.js",
  "/arrival-ui.js",
  "/arrival.js",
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
  "/phone.js",
  "/calendar.js",
  "/slips.js",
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
  "/discover.js",
  "/extras.js",
  "/cq.json",
  "/stamps.webp",
  "/travel.webp",
];
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  );
// A shared URL may contain a signed query. Never send it in a GET request
// or put the form / response in the offline cache.
const pending = new Map();
self.onmessage = (e) => {
  if (e.data?.type === "checkOffline" && e.ports[0]) {
    e.waitUntil(
      caches
        .open(cache)
        .then(async (c) => {
          const saved = new Set((await c.keys()).map((k) => k.url));
          e.ports[0].postMessage({
            missing: files.filter(
              (file) => !saved.has(new URL(file, self.location.origin).href),
            ).length,
          });
        })
        .catch(() => e.ports[0].postMessage({ missing: -1 })),
    );
    return;
  }
  if (e.data?.type !== "receiveGuide" || !e.ports[0]) return;
  const id = e.data.id,
    entry = pending.get(id);
  pending.delete(id);
  e.ports[0].postMessage(
    entry?.until > Date.now() ? entry.file || entry.text : "",
  );
};
async function receive(request) {
  const data = await request.formData();
  const file = data.get("receipt");
  if (
    file &&
    (!/^image\/(jpeg|png|webp)$/.test(file.type) ||
      file.size > 24000000 ||
      data.getAll("receipt").length !== 1)
  )
    return Response.redirect(
      new URL("/#receive=fileError", self.location.origin).href,
      303,
    );
  const text = ["url", "text", "title"]
    .map((k) => data.get(k))
    .filter((x) => typeof x === "string")
    .join("\n")
    .slice(0, 24576);
  const id = crypto.randomUUID();
  if (pending.size >= 8) pending.delete(pending.keys().next().value);
  if (file) for (const [k, v] of pending) if (v.file) pending.delete(k);
  pending.set(id, { text, file, until: Date.now() + 60000 });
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
  ) {
    const u = new URL(e.request.url);
    // Only serve files the active worker installed. Never cache API data,
    // the host setup check, remote windows, or arbitrary share queries.
    if (u.search || !files.includes(u.pathname)) return;
    e.respondWith(
      caches
        .open(cache)
        .then((c) => c.match(e.request))
        .catch(() => null)
        .then((hit) => hit || fetch(e.request)),
    );
  }
};
self.onpush = (e) => {
  let data;
  try {
    data = e.data.json();
  } catch {
    return;
  }
  if (!/^[a-f0-9]{32}$/.test(data?.tag) || typeof data.body !== "string")
    return;
  e.waitUntil(
    self.registration.showNotification("出逃计划", {
      body: data.body.slice(0, 100),
      icon: "/escape.svg",
      tag: "trip-" + data.tag,
      data: { tag: data.tag },
    }),
  );
};
self.onnotificationclick = (e) => {
  const tag = e.notification.data?.tag;
  e.notification.close();
  if (/^[a-f0-9]{32}$/.test(tag))
    e.waitUntil(self.clients.openWindow("/#alert=" + tag));
};
