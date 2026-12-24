// Service worker: keeps a copy of the app shell (the page, its manifest and icons) and the
// archive's data.json so an installed copy still opens with no signal. Every request it handles
// goes to the network first and only falls back to that copy when the network fails, so an
// online reader always gets the current build and data during the Ardmore run. Registered only
// from hub/src/core/pwa.js, which runs only when the server built the page with pwa:true
// (server/index.js) — see AGENTS.md's A7 note for why this file and manifest.webmanifest are
// the one exception to the outside-load allowlist there.
//
// Bump CACHE to make every installed copy drop what it holds on the next visit.
const CACHE = 'basis-for-a-database-v2';
const SHELL = ['/', '/manifest.webmanifest', '/favicon-32.png', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png'];
// The only addresses this worker touches. Everything else — the Sixer Card / Tonight's Five
// game API (no-store, and stale the moment a pick locks), the private admin pages, /healthz —
// passes straight to the network and is never written to the cache.
const KEPT = new Set([...SHELL, '/data.json']);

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
  const url = new URL(request.url);
  // A query string (the preview key, ?preview=) varies the response at an address the cache
  // keys only by URL, so those requests go straight to the network too.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search || !KEPT.has(url.pathname)) return;

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          // Kept by path, not by the request, whose URL can hold a move link's code after # (skeleton.mjs, MOVE_SCRIPT).
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(url.pathname, copy)));
        }
        return res;
      })
      .catch(() => caches.match(url.pathname).then((cached) => cached || Response.error())),
  );
});
