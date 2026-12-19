// ==================== SERVICE WORKER (FamilyExchange PWA) ====================
const SHELL_CACHE = 'familyexchange-shell-v3.0.0';
const CDN_CACHE = 'familyexchange-cdn-v3.0.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './my-list.html',
  './css/styles.css',
  './js/storage.js',
  './js/i18n.js',
  './js/pwa.js',
  './js/participant.js',
  './js/app.js',
  './manifest.webmanifest',
  './assets/icons/favicon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png'
];

const CDN_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net'
];

const BYPASS_HOSTS = [
  'firebaseio.com',
  'firebasedatabase.app',
  'emailjs.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== CDN_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!url.protocol.startsWith('http')) return;

  // Never cache Firebase RTDB or EmailJS API traffic in SW (handled by CloudStorage snapshot cache)
  if (BYPASS_HOSTS.some((h) => url.hostname.includes(h))) {
    return;
  }

  // Stale-While-Revalidate for CDN fonts, icons, and scripts
  if (CDN_HOSTS.some((h) => url.hostname.includes(h))) {
    event.respondWith(
      caches.open(CDN_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Same-origin App Shell: Network-First with instant Cache Fallback for offline support & fresh deploys
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          // Match ignoring query string for ?id=... participant links
          const cachedExact = await caches.match(request);
          if (cachedExact) return cachedExact;
          const cachedIgnoreSearch = await caches.match(request, { ignoreSearch: true });
          if (cachedIgnoreSearch) return cachedIgnoreSearch;
          if (request.mode === 'navigate') {
            return caches.match('./my-list.html');
          }
          throw new Error('Offline resource unavailable');
        })
    );
  }
});
