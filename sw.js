/* Copyright (c) 2026 ethanh-dev. All rights reserved. See LICENSE. */
// Keeps the app itself on the phone. Data is cached separately, never here.
const V = 'run-9c79edde0e', FILES = ["./", "cards.js", "charts.js", "charts.js.orig", "crowd.js", "engine.js", "github.js", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable.png", "icon.svg", "index.html", "leaflet.css", "leaflet.js", "manifest.webmanifest", "maps.js", "model.js", "plan.js", "ready.js", "style.css", "style.css.orig", "sync.js", "theme.js", "ui.js", "weather.js", "worker.js"];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('run-') && x !== V && x !== 'run-fonts').map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) { e.respondWith(caches.open('run-fonts').then(async c => { const h = await c.match(e.request); if (h) return h; const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })); return; }
  if (u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await c.match('index.html')) || fetch(e.request)));
});
