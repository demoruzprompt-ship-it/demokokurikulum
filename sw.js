'use strict';
// Service worker ringkas: hanya menyimpan fail statik (rangka laman dan ikon) supaya aplikasi boleh dipasang
// dan dibuka laju. TIDAK menyimpan data murid atau jawapan API (permintaan ke Apps Script tidak disentuh).
const VERSI = 'kokurikulum-v11';
const FAIL = ['./', 'index.html', 'manifest.webmanifest', 'logo-sekolah.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSI).then((c) => c.addAll(FAIL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== VERSI).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
// Rangkaian dahulu supaya versi baharu sentiasa diambil; simpanan hanya bila luar talian.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const salin = r.clone(); caches.open(VERSI).then((c) => c.put(e.request, salin)); }
    return r;
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});
