// Service Worker(手書き・ビルド不要)。全パスは相対。アプリを更新して公開するたび CACHE_NAME の数字を上げる
const CACHE_NAME = 'manabi-v28';
const APP_SHELL = [
  './', './index.html', './aikotoba.js', './manifest.json', './styles.css',
  './src/main.js', './src/core.js', './src/icons.js', './src/outbox.js', './src/store.js', './src/logic.js',
  './src/parts.js', './src/today.js', './src/tracks.js', './src/progress.js', './src/log.js', './src/sheets.js', './src/plan.js', './src/player.js', './src/setup.js', './src/record.js', './src/fix.js', './src/book.js', './src/items.js', './src/shelf.js', './src/study.js', './src/settings.js', './src/art.js', './src/cover.js', './src/topic.js', './src/native.js',
  './icons/icon-192.png', './icons/icon-180.png', './icons/favicon-32.png',
].map((p) => new URL(p, self.registration.scope).toString());
const INDEX_URL = new URL('./index.html', self.registration.scope).toString();
const LIBS = 'https://esm.sh';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('manabi-') && k !== CACHE_NAME && k !== 'manabi-libs').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 部品(React など。版を固定しているので中身は変わらない)は控えを先に使う。圏外でも開けるように
  if (url.origin === LIBS) {
    event.respondWith(caches.open('manabi-libs').then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; })));
    return;
  }
  // データのやりとりは通信に任せる。同じ github.io のほかのアプリには手を出さない
  if (url.origin !== self.location.origin || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const net = fetch(req, { cache: 'no-cache' }).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; });
    event.waitUntil(net.catch(() => {}));
    try {
      const res = await Promise.race([net, new Promise((r) => setTimeout(r, 4000))]);
      if (res) return res;
    } catch (_) { /* 通信できない */ }
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    if (req.mode === 'navigate') { const idx = await cache.match(INDEX_URL); if (idx) return idx; }
    return net;
  })());
});

