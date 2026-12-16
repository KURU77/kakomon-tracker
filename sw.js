// オンラインでは常に最新を取り、オフラインのときだけ控えを使う。
const PREFIX = 'kakomon-tracker-'; // 同じドメインの他アプリの控えには触らない
const CACHE = PREFIX + 'v1';
const FILES = ['./', 'css/style.css', 'data/books.js', 'js/xlsx.js', 'js/core.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request.url, { cache: 'no-cache' });
    if (res.ok) await cache.put(request.url, res.clone());
    return res;
  } catch {
    return (await cache.match(request.url, { ignoreSearch: true })) || Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && e.request.url.startsWith(self.registration.scope)) e.respondWith(respond(e.request));
});
