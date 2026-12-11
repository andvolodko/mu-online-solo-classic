/**
 * MU Online Solo Classic - Offline PWA Service Worker
 * Caches the WebAssembly client, server worker, and ~220 MB game asset pack
 * for zero-network browser/PWA launches.
 */

const CACHE_VERSION = 'login116';
const CACHE_NAME = 'mu-solo-offline-' + CACHE_VERSION;

// Core shell + WASM binaries (~3.5 MB). The large ~220 MB shell_login.data pack
// is cached seamlessly on fetch and/or via ENSURE_OFFLINE_PACK after first load.
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest?v=' + CACHE_VERSION,
  './style.css?v=' + CACHE_VERSION,
  './bg_timer.js?v=' + CACHE_VERSION,
  './preloader.js?v=' + CACHE_VERSION,
  './app.js?v=' + CACHE_VERSION,
  './server_worker.js?v=' + CACHE_VERSION,
  './muserver.js?v=' + CACHE_VERSION,
  './muserver.wasm?v=' + CACHE_VERSION,
  './muserver.data?v=' + CACHE_VERSION,
  './shell_login.js?t=' + CACHE_VERSION,
  './shell_login.wasm?t=' + CACHE_VERSION,
  './preloader_screen_bg.jpg',
  './preloader_panel_bg.jpg',
  './favicon.ico?v=2',
  './favicon-32x32.png?v=2',
  './favicon-16x16.png?v=2',
  './apple-touch-icon.png?v=2',
  './icon-192.png',
  './favicon.png'
];

const DATA_PACK_URL = './shell_login.data?t=' + CACHE_VERSION;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('mu-solo-offline-') && k !== CACHE_NAME)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function handleNavigate(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const networkResp = await fetchWithTimeout(request, 2500);
    if (networkResp && networkResp.ok) {
      cache.put('./index.html', networkResp.clone()).catch(() => {});
      return networkResp;
    }
  } catch (err) {
    // Offline or timed out -> serve cached shell
  }
  const cached = (await cache.match('./index.html')) || (await cache.match('./'));
  if (cached) return cached;
  return fetch(request);
}

async function handleAsset(request, url) {
  const cache = await caches.open(CACHE_NAME);

  let cached = await cache.match(request);
  if (!cached && url.pathname.endsWith('/server_worker.js')) {
    cached = await cache.match('./server_worker.js?v=' + CACHE_VERSION);
  }
  if (!cached && url.pathname.endsWith('/shell_login.data')) {
    cached = await cache.match(DATA_PACK_URL);
  }
  if (cached) {
    return cached;
  }

  const networkResp = await fetch(request);
  if (networkResp && networkResp.ok && networkResp.type === 'basic') {
    cache.put(request, networkResp.clone()).catch(() => {});
  }
  return networkResp;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request));
    return;
  }

  event.respondWith(handleAsset(request, url));
});

async function ensureOfflineDataPack() {
  const cache = await caches.open(CACHE_NAME);
  const existing = await cache.match(DATA_PACK_URL);
  if (existing) {
    return true;
  }
  const resp = await fetch(DATA_PACK_URL, { cache: 'default' });
  if (!resp || !resp.ok) {
    throw new Error('Failed to cache data pack: ' + (resp ? resp.status : 'no response'));
  }
  await cache.put(DATA_PACK_URL, resp);
  return true;
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'ENSURE_OFFLINE_PACK') {
    event.waitUntil((async () => {
      try {
        await ensureOfflineDataPack();
        const clients = await self.clients.matchAll({ includeUncontrolled: true });
        for (const client of clients) {
          client.postMessage({ type: 'OFFLINE_READY', cached: true, version: CACHE_VERSION });
        }
      } catch (err) {
        const clients = await self.clients.matchAll({ includeUncontrolled: true });
        for (const client of clients) {
          client.postMessage({ type: 'OFFLINE_READY', cached: false, error: err.message });
        }
      }
    })());
  } else if (data.type === 'CHECK_OFFLINE_STATUS') {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hasData = !!(await cache.match(DATA_PACK_URL));
      if (event.source) {
        event.source.postMessage({ type: 'OFFLINE_STATUS', cached: hasData, version: CACHE_VERSION });
      }
    })());
  }
});
