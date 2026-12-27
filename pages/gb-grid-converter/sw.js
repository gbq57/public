// SPDX-License-Identifier: CC0-1.0
const cachePrefix = "gb-grid-converter-app-";
const cacheName = cachePrefix + "beta-q-1";
const appUrl = new URL("./", self.location.href);
const indexUrl = new URL("index.html", appUrl).href;
const appFiles = [
  "index.html", "style.css", "app.js", "converter.js", "grid.js", "coordinates.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png",
];
const assetUrls = new Set(appFiles.map(file => new URL(file, appUrl).href));

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll([...assetUrls].map(url => new Request(url, { cache: "reload" })))));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== appUrl.origin) return;
  const isAppNavigation = request.mode === "navigate"
    && (url.pathname === appUrl.pathname || url.pathname === appUrl.pathname + "index.html");
  const cacheKey = isAppNavigation ? indexUrl : url.href;
  if (!assetUrls.has(cacheKey)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(cacheKey) ?? fetch(request);
  })());
});
