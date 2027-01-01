const CACHE_NAME = "tc-lifeline-shell-v14";
const TILE_CACHE = "tc-lifeline-tiles-v2";
const MAX_TILES = 150;

const APP_SHELL = [
  "./",
  "./index.html",
  "./privacy.html",
  "./css/style.css?v=14",
  "./js/config.js?v=14",
  "./js/app.js?v=14",
  "./manifest.json",
  "./android-chrome-192x192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch((err) => console.warn("Precache warning:", err))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== TILE_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

/* =========================================================
   WEB PUSH NOTIFICATIONS (IN-SCOPE PWA + SOUND ENABLED)
========================================================= */

self.addEventListener("push", (event) => {
  let payload = {
    title: "T&C Life Line",
    body: "You have a new update.",
    tag: "tc-lifeline-msg",
    url: "./"
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const isUrgent =
    String(payload.tag || "").startsWith("call-") ||
    String(payload.tag || "").startsWith("sos-");

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "./android-chrome-192x192.png",
      badge: "./android-chrome-192x192.png",
      tag: payload.tag || "tc-lifeline-msg",
      renotify: true,
      silent: false,
      requireInteraction: isUrgent,
      vibrate: isUrgent ? [300, 120, 300, 120, 300] : [200, 100, 200],
      data: { url: payload.url || "./" }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const baseScope = self.registration.scope; // https://carehospitalsportal.github.io/Care-portal/
  const rawUrl = event.notification.data?.url || "./";
  const targetUrl = new URL(rawUrl, baseScope).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(baseScope) && "focus" in client) {
          return client.focus().then((focused) => {
            if (targetUrl.includes("?connect=") && focused && "navigate" in focused) {
              return focused.navigate(targetUrl);
            }
            return focused;
          });
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

/* =========================================================
   FETCH HANDLER
========================================================= */

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  if (
    req.cache === "no-store" ||
    url.hostname.includes("supabase.co") ||
    url.hostname.includes("photon.komoot.io") ||
    url.hostname.includes("nominatim.openstreetmap.org") ||
    url.hostname.includes("router.project-osrm.org") ||
    url.hostname.includes("overpass-api.de")
  ) {
    return;
  }

  if (url.hostname.endsWith("tile.openstreetmap.org")) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const netRes = await fetch(req);
          if (netRes.ok) {
            cache.put(req, netRes.clone());
            const keys = await cache.keys();
            if (keys.length > MAX_TILES) cache.delete(keys[0]);
          }
          return netRes;
        } catch {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && (url.origin === location.origin || url.hostname.includes("unpkg.com"))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
