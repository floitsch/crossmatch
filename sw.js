// Copyright (C) 2027 Florian Loitsch.

const CACHE_PREFIX = 'crossmatch-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v11';
const HOME = new URL('./', self.location.href);
const INDEX = new URL('./index.html', HOME);
const SHELL_URLS = new Set([
  './',
  './style.css?v=11',
  './app.js?v=11',
  './install.js?v=10',
  './engine.js?v=5',
  './generator.js?v=8',
  './regex.js',
  './regex.js?v=8',
  './score-time.js',
  './score-time.js?v=11',
  './score-ui.js?v=11',
  './puzzle-clock.js',
  './letter-menu.js?v=11',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
].map(path => new URL(path, HOME).href));

self.addEventListener('install', event => {
  // Save a complete release for offline play. The outgoing worker keeps
  // its release until its open pages close.
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(
    [...SHELL_URLS].map(url => new Request(url, { cache: 'reload' })),
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

async function fetchShell(request, offlineURL) {
  let response;
  try {
    response = await fetch(request);
    if (response.status < 500) return response;
  } catch {
    // Serve the saved release if the network is unavailable.
  }
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match(offlineURL)) ?? response ?? Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== HOME.origin) return;
  const opensPuzzle = request.mode === 'navigate'
    && (url.pathname === HOME.pathname || url.pathname === INDEX.pathname);
  if (opensPuzzle || SHELL_URLS.has(url.href)) {
    event.respondWith(fetchShell(request, opensPuzzle ? HOME.href : url.href));
  }
});
