// PayEven PWA Service Worker — enables standalone installation on desktop & mobile
// without caching authenticated API responses or stale bundles.
const SW_VERSION = "payeven-sw-v1";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  // Network-first pass-through so live API/vault state is never served stale
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
