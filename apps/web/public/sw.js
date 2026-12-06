/*
 * Service worker de Carga24 (PWA).
 * - Las páginas se piden siempre al servidor; sin conexión se muestra la última copia.
 * - Los archivos de /assets/ (con hash en el nombre, no cambian nunca) se guardan.
 * - La API nunca pasa por la caché.
 * VERSION la reemplaza el build: cada publicación es un service worker nuevo,
 * y eso es lo que hace aparecer el aviso "Hay una versión nueva".
 */
const VERSION = '__VERSION__';
const CACHE = `carga24-${VERSION}`;

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['/'])));
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c.startsWith('carga24-') && c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

// La página pide pasar a la versión nueva cuando la persona toca "Actualizar".
self.addEventListener('message', (evento) => {
  if (evento.data === 'actualizar') self.skipWaiting();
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
