// Service worker de FitTrack: guarda una copia de la app en el móvil
// para que abra rápido y funcione aunque no haya internet.
// Cuando cambies index.html, sube este número (v1 -> v2) para que los móviles
// descarguen la versión nueva.
const VERSION = 'fittrack-v101';
// Prefijo de las cachés de ESTA app (para no tocar las de otra app del mismo dominio).
const PREFIJO = VERSION.replace(/v\d+$/, '');

const ARCHIVOS_APP = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon-maskable-512.png'
];

// Librerías externas que también guardamos para usar sin conexión.
const LIBRERIAS = [
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js'
];

self.addEventListener('install', evento => {
  evento.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(ARCHIVOS_APP);
    // NUEVO v80: conservamos lo que ya estaba descargado de fuera (librerías, modelos de IA)
    // para que la app siga funcionando sin conexión después de actualizarse.
    try {
      for (const nombre of (await caches.keys()).filter(n => n !== VERSION && n.startsWith(PREFIJO))) {
        const vieja = await caches.open(nombre);
        for (const peticion of await vieja.keys()) {
          if (new URL(peticion.url).origin === self.location.origin) continue;
          const r = await vieja.match(peticion);
          if (r) await cache.put(peticion, r);
        }
      }
    } catch (e) { /* no pasa nada */ }
    // Las librerías externas se guardan "como vengan" (si fallan, no pasa nada).
    await Promise.all(LIBRERIAS.map(url =>
      fetch(url, { mode: 'no-cors' }).then(r => cache.put(url, r)).catch(() => {})
    ));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', evento => {
  // Borra las copias de versiones antiguas.
  evento.waitUntil((async () => {
    const nombres = await caches.keys();
    await Promise.all(nombres.filter(n => n !== VERSION && n.startsWith(PREFIJO)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', evento => {
  const peticion = evento.request;
  if (peticion.method !== 'GET') return;
  const url = new URL(peticion.url);
  // La versión de Google Play vive en ./play/ con su propio service worker: no la tocamos.
  if (url.origin === self.location.origin && url.pathname.startsWith(new URL('./play/', self.registration.scope).pathname)) return;

  // Open Food Facts: siempre a internet (datos frescos), nunca de la copia.
  if (url.hostname.endsWith('openfoodfacts.org')) return;

  // La página principal: primero internet (para tener la última versión);
  // si no hay conexión, usamos la copia guardada.
  if (peticion.mode === 'navigate') {
    evento.respondWith(
      // MEJORADO v90: «no-store» se salta la caché del navegador (GitHub guarda 10 min).
      fetch(new Request(peticion, { cache: 'no-store' }))
        .then(r => { if (r.ok && r.type === 'basic') { const copia = r.clone(); caches.open(VERSION).then(c => c.put('./index.html', copia)).catch(() => {}); } return r; })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Resto (iconos, librerías, Tesseract…): primero la copia; si no está, internet y la guardamos.
  evento.respondWith(
    caches.match(peticion).then(guardada => guardada || fetch(peticion).then(r => {
      if (r && (r.ok || r.type === 'opaque')) {
        const copia = r.clone();
        caches.open(VERSION).then(c => c.put(peticion, copia));
      }
      return r;
    }))
  );
});

// NUEVO v76: al tocar un recordatorio, abrimos (o traemos al frente) la app.
self.addEventListener('notificationclick', evento => {
  evento.notification.close();
  evento.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of ventanas) { if ('focus' in v) return v.focus(); }
    if (self.clients.openWindow) return self.clients.openWindow('./');
  })());
});
