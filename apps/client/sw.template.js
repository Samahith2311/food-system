// Service worker for the Lunch pass app.
// Rule one: /api/* is never cached or answered from cache. The QR code, portions and scans always come live
// from the server, so an old pass can never be shown. When the network is down the pages show their own
// offline state (the pass hides its QR), exactly as without this file.
// Cached: the app shell (index.html, network first) and the hashed build files (they never change).
// The build (vite.config.ts) fills in every file of this version, so the whole app is saved on first open
// and a new deploy gets a new cache name (old files are dropped).
const BUILD_FILES = __BUILD_FILES__;
const VERSION = 'lunch-' + __BUILD_ID__;
const SHELL = '/index.html';
const PRECACHE = [SHELL, '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', ...BUILD_FILES];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline</title><body style="font-family:system-ui;background:#edefec;color:#101214;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center">
<div><h1 style="margin:0 0 8px">No connection</h1><p style="margin:0 0 20px">Connect to the internet, then try again.</p>
<button onclick="location.reload()" style="font:inherit;font-weight:600;padding:14px 28px;border:0;border-radius:12px;background:#101214;color:#fff">Try again</button></div>`;

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // always live, never cached

  // Pages: network first so a new version shows at once; the saved shell only when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(SHELL, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(SHELL)) || new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })),
    );
    return;
  }

  // Hashed build files: cache first (their names change whenever their content does).
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Icons and manifest: serve the saved copy, refresh it in the background.
  event.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
