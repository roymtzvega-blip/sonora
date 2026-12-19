// Trabajador de servicio: la app abre sin conexión y las portadas vistas quedan en caché.
const VERSION = 'sonora-v10';
const PORTADAS = 'sonora-portadas-v1';
const BASE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/api.js', 'js/db.js', 'js/store.js', 'js/player.js', 'js/lyrics.js', 'js/tags.js', 'js/fuentes.js', 'js/subsonic.js', 'js/youtube.js', 'js/md5.js',
  'js/radio.js', 'js/podcasts.js', 'js/mixes.js', 'js/importar.js', 'js/onda.js',
  'icons/icon.svg', 'icons/maskable.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== PORTADAS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function recortar(nombre, max) {
  const c = await caches.open(nombre);
  const ks = await c.keys();
  for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Aplicación: red primero (para recibir cambios), caché si no hay conexión.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r.ok && !url.search) caches.open(VERSION).then((c) => c.put(req, r.clone()));
          return r;
        })
        .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((r) => r || caches.match('index.html'))),
    );
    return;
  }

  // Portadas: caché primero y actualización en segundo plano.
  if (req.destination === 'image' && /\/content\//.test(url.pathname)) {
    e.respondWith(
      caches.open(PORTADAS).then(async (c) => {
        const guardada = await c.match(req);
        const red = fetch(req)
          .then((r) => {
            if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); recortar(PORTADAS, 400); }
            return r;
          })
          .catch(() => guardada);
        return guardada || red;
      }),
    );
  }
});
