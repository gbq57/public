const cacheName = 'dishwasher-v1';
const appUrl = new URL('./', self.location.href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([
    appUrl.href, './manifest.webmanifest', './icon-192.png', './icon-512.png'
  ])));
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== appUrl.origin || event.request.method !== 'GET') return;
  if (event.request.mode === 'navigate' &&
      (url.pathname === appUrl.pathname || url.pathname === appUrl.pathname + 'index.html')) {
    event.respondWith(fetch(event.request).catch(async () =>
      (await caches.open(cacheName)).match(appUrl.href)));
  } else if (['manifest.webmanifest', 'icon-192.png', 'icon-512.png'].some(
    asset => url.pathname === appUrl.pathname + asset
  )) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(event.request)) ?? fetch(event.request)));
  }
});
