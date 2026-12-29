const VERSION = new URL(self.location).searchParams.get('v') || 'dev';
const CACHE = `chain-reaction-${VERSION}`;

const CORE = [
  './',
  'index.html',
  'app.js',
  'art.js',
  'audio.js',
  'board-view.js',
  'bot.js',
  'cards.js',
  'engine.js',
  'firebase-config.js',
  'fx.js',
  'net.js',
  'profile.js',
  'pwa.js',
  'puzzles.js',
  'words.js',
  'drama.js',
  'rules.js',
  'version.js',
  'styles.css',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/logo.webp',
  'icons/favicon.png',
  'sounds/turn-sound.mp3',
  'sounds/card-lay-sound.mp3',
  'sounds/wild-card-sound.mp3',
  'sounds/remove-card-sound.mp3',
  'sounds/sequence-sound.mp3',
  'sounds/win-sound.mp3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(CORE.map((url) => fetch(url, { cache: 'reload' }).then((res) => cache.put(url, res)).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(async () => {
        const clientsList = await self.clients.matchAll({ type: 'window' });
        for (const client of clientsList) client.postMessage({ type: 'NEW_VERSION', version: VERSION });
      })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Version checks must reach the server, and fail honestly when offline.
  if (url.searchParams.has('nocache')) return;
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(req, copy)));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((cached) => cached || caches.match('index.html'))
      )
  );
});
