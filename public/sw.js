/*
 * Lets the app open quickly and explain itself without a connection.
 * It never touches /api: commands, answers and costs always come straight from the server.
 */
const CACHE = 'diaz-ai-v1';
const OFFLINE_PAGE = '/offline.html';
const STATIC_FILES = '/_next/static/';
const MAX_FILES = 80;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_PAGE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/** These files carry a hash in their name, so a stored copy is never out of date. */
async function fromCacheFirst(request) {
  const cache = await caches.open(CACHE);
  const stored = await cache.match(request);
  if (stored) return stored;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const files = (await cache.keys()).filter((key) => new URL(key.url).pathname.startsWith(STATIC_FILES));
    // The oldest come first; files of earlier versions of the app fall out here.
    await Promise.all(files.slice(0, Math.max(0, files.length - MAX_FILES)).map((key) => cache.delete(key)));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(STATIC_FILES)) {
    event.respondWith(fromCacheFirst(request));
  } else if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_PAGE)));
  }
});
