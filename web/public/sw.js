// Service worker: makes Patchboard installable and opens instantly from the
// home screen. The app shell is cached; live data (/api) never is, because a
// dashboard showing stale numbers as if they were current is worse than one
// that says it's offline.

// v10: keeps only a real page as the offline copy, and leaves other caches on this address alone.
const CACHE = 'patchboard-v10';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/manifest-light.webmanifest', '/icon-192.png', '/icon-light-192.png', '/favicon.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // Only Patchboard's own older caches: another app served from this address keeps its own.
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('patchboard-') && k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // A household link's question isn't the app, and its address is the key to the device: never kept.
  if (url.pathname.startsWith('/join/')) return;

  // Pages: network first so deploys show up, cached shell when offline.
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          // A proxy's error page or a sign-in redirect isn't the app: keep the last good copy instead.
          if (res.ok && !res.redirected && (res.headers.get('content-type') ?? '').includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  // Hashed build assets never change, so cache first. Only a real file is
  // kept: a 404 or an HTML page in its place would stick until the next version.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then(
        (hit) =>
          hit ||
          fetch(event.request).then((res) => {
            if (res.ok && !(res.headers.get('content-type') ?? '').includes('text/html')) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(event.request, copy));
            }
            return res;
          }),
      ),
    );
  }
});
