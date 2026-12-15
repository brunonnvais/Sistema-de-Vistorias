/* =========================================================================
 * sw.js — Service Worker: cacheia o app (app shell) para funcionamento 100%
 * offline. Estratégia NETWORK-FIRST: online sempre traz a versão mais nova;
 * offline (ou falha de rede) usa o cache. Assim atualizações chegam na hora.
 * ========================================================================= */
const CACHE = 'vs-vistoria-v147';
const ASSETS = [
  './',
  './index.html',
  './galeria.html',
  './js/galeria.js',
  './cliente.html',
  './js/cliente.js',
  './manifest.json',
  './favicon.svg',
  './css/styles.css',
  './img/logo-vs.jpg',
  './img/vs-inspecta-simbolo.png',
  './img/planta.png',
  './img/mapa.png',
  './vendor/supabase.js',
  './js/data.js',
  './js/logo.js',
  './js/supabase-config.js',
  './js/auth.js',
  './js/db.js',
  './js/sync.js',
  './js/os.js',
  './js/image.js',
  './js/signature.js',
  './js/seed.js',
  './js/grid.js',
  './js/pdf.js',
  './js/app.js',
  './vendor/jspdf.umd.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // deixa recursos externos passarem direto
  // Network-first: tenta a rede, atualiza o cache; se falhar (offline), usa o cache.
  e.respondWith(
    fetch(e.request)
      .then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return resp;
      })
      .catch(() => caches.match(e.request))
  );
});
