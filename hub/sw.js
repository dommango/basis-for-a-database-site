// Service worker: caches the app shell (the page, its manifest and icons) so an installed
// copy opens instantly and still opens with no signal, while data.json and the game API stay
// network-first so a Sixer Card pick or a confirmed setlist never serves stale during the
// Ardmore run. Registered only from hub/src/core/pwa.js, which runs only when the server built
// the page with pwa:true (server/index.js) — see AGENTS.md's A7 note for why this file and
// manifest.webmanifest are the one exception to the outside-load allowlist there.
//
// Bump CACHE to force every installed copy to drop its shell and refetch on the next visit;
// day to day the fetch handler below already refreshes the shell in the background on every
// navigation, so this is only for a change that needs a hard break.
const CACHE = 'basis-for-a-database-v1';
const SHELL = ['/', '/manifest.webmanifest', '/favicon-32.png', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png'];
// The page's own server endpoints that must always be asked fresh: the archive's data and the
// Sixer Card / Tonight's Five game state. A request here that fails offline falls back to
// whatever the shell cache holds rather than refusing outright.
const NETWORK_FIRST = [/^\/data\.json$/, /^\/api\//];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (NETWORK_FIRST.some((re) => re.test(url.pathname))) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
    return;
  }

  // A query string (the preview key, ?preview=) varies the response at an address the cache
  // keys only by URL, so those requests go straight to the network rather than caching one
  // reader's copy for the next.
  if (url.search) return;

  // The shell: serve the cached copy at once, if there is one, and refresh it in the
  // background for the next visit — so a deploy reaches an installed copy within one open.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fresh = fetch(request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((cache) => cache.put(request, res.clone()));
          return res;
        })
        .catch(() => cached);
      return cached || fresh;
    }),
  );
});
