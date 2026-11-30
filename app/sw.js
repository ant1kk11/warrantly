// Офлайн-режим: файлы приложения берутся из сети, а без интернета — из кэша.
const CACHE = 'warrantly-v3';
const FILES = ['./', './index.html', './manifest.json', './config.js', './js/i18n.js', './js/help.js', './js/cloud.js', './js/app.js', './fonts/fonts.css', './icons/icon-192.png', './icons/icon-512.png', './icons/mark.svg'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  const same = u.origin === location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || u.pathname.includes('/fonts/') || u.pathname.includes('/vendor/');
  if (!same && !font) return; // Supabase, курсы валют и прочее — только сеть
  if (font) { // шрифты и библиотеки почти не меняются: сначала кэш
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })));
    return;
  }
  // файлы приложения: сначала сеть, чтобы обновления приходили сразу
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html'))));
});
