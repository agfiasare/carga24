/*
 * Service worker de Carga24 (PWA).
 * - Las páginas se piden siempre al servidor; sin conexión se muestra la última copia.
 * - Los archivos de /assets/ (con hash en el nombre, no cambian nunca) se guardan.
 * - La API nunca pasa por la caché.
 * VERSION la reemplaza el build: cada publicación es un service worker nuevo.
 * El nuevo se activa enseguida (no queda en espera): F5 o una pestaña nueva ya traen la versión nueva, como
 * cualquier web. Las pestañas que estaban abiertas se enteran al cambiar de service worker y se recargan
 * solas si no se están mirando, o muestran una pantalla que pide actualizar (ver src/pwa.ts).
 */
const VERSION = '__VERSION__';
const CACHE = `carga24-${VERSION}`;

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c.startsWith('carga24-') && c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

// Las páginas de versiones anteriores le piden al service worker nuevo que se active cuando la persona toca
// "Actualizar". Como este ya se activa solo, a esa página le basta con recargarse.
self.addEventListener('message', (evento) => {
  if (evento.data !== 'actualizar') return;
  self.skipWaiting();
  const pagina = evento.source;
  if (pagina && 'navigate' in pagina) pagina.navigate(pagina.url).catch(() => undefined);
});

self.addEventListener('fetch', (evento) => {
  const { request } = evento;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    evento.respondWith(
      fetch(request)
        .then((respuesta) => {
          const copia = respuesta.clone();
          caches.open(CACHE).then((cache) => cache.put('/', copia));
          return respuesta;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/iconos/') || url.pathname.startsWith('/marca/')) {
    evento.respondWith(
      caches.match(request).then(
        (guardada) =>
          guardada ??
          fetch(request).then((respuesta) => {
            if (respuesta.ok) {
              const copia = respuesta.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copia));
            }
            return respuesta;
          }),
      ),
    );
  }
});
