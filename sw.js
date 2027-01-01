const CACHE_NAME = "tc-lifeline-shell-v10";
const TILE_CACHE = "tc-lifeline-tiles-v2";
const MAX_TILES = 150;

const APP_SHELL = [
  "./",
  "./index.html",
  "./privacy.html",
  "./css/style.css?v=9",
  "./js/config.js?v=9",
  "./js/app.js?v=9",
  "./manifest.json"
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

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept Supabase or ping/version-check HEAD requests
  if (url.hostname.includes("supabase.co") || req.cache === "no-store") return;

  // Cache OpenStreetMap / CARTO map tiles with bounded limit
  if (
    url.hostname.endsWith("tile.openstreetmap.org") ||
    url.hostname.includes("basemaps.cartocdn.com")
  ) {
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

  // Network-first with cache fallback for app shell & Leaflet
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
