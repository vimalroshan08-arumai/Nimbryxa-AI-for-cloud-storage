const CACHE_NAME = "nimbryxa-public-assets-v1";
const PUBLIC_ASSETS = [
  "/manifest.webmanifest",
  "/icon-32.png",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  "/favicon.svg",
];
const PUBLIC_ASSET_PATHS = new Set(PUBLIC_ASSETS);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PUBLIC_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names
          .filter((name) => name.startsWith("nimbryxa-public-assets-") && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET"
    || url.origin !== self.location.origin
    || url.search
    || !PUBLIC_ASSET_PATHS.has(url.pathname)
  ) return;

  event.respondWith(
    caches.open(CACHE_NAME)
      .then(async (cache) => (await cache.match(request)) || fetch(request)),
  );
});
