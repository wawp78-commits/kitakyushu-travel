// 앱 파일만 저장한다. 구글 지도 응답은 저장하지 않는다.
const CACHE = 'kitakyushu-travel-v9';
const FILES = ['./', 'styles.css', 'icon.svg', 'mascot.svg', 'manifest.webmanifest',
  'assets/mojiko.jpg', 'assets/title.woff2', 'assets/text-regular.woff2', 'assets/text-bold.woff2', 'assets/FONTS.txt',
  ...['app', 'backup', 'coords', 'dom', 'form', 'google', 'links', 'model', 'schedule', 'store'].map((n) => `js/${n}.js`)];
const urls = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kitakyushu-travel-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 새 파일을 먼저 받고, 연결이 없거나 3초 넘게 걸리면 저장한 파일을 쓴다.
async function respond(request, key) {
  const cache = await caches.open(CACHE);
  const fresh = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  fresh.catch(() => {});
  const saved = await cache.match(key);
  if (!saved) return fresh;
  const slow = new Promise((resolve) => { setTimeout(() => resolve(saved), 3000); });
  return Promise.race([fresh.catch(() => saved), slow]);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  const key = (url.origin + url.pathname).replace(/index\.html$/, '');
  if (urls.has(key)) event.respondWith(respond(event.request, key));
});
