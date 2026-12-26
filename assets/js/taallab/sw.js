// Taallab service worker: lets the app open offline and keeps the dictionary pieces you used.
// It never touches your words (those are in IndexedDB) and never caches other websites.
//   page, scripts, styles: network first, the cached copy when offline (so updates arrive at once)
//   dictionary pieces (…/taallab/dict/): cache first; a new dictionary version (?v=) starts a fresh cache

const V = new URL(self.location).searchParams.get('v') || 'dev';
const APP = 'taallab-app';
const DICT = `taallab-dict-${V}`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('taallab-dict-') && k !== DICT) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/taallab/dict/') || url.pathname.includes('/taallab/vendor/')) {
    event.respondWith(cacheFirst(req, url.pathname.includes('/dict/') ? DICT : APP));
  } else {
    event.respondWith(networkFirst(req));
  }
});

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(APP);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}
