const CACHE_NAME = 'silky-html-shell-v1';
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './demos.js',
  './app.js',
  './icon.svg',
  './manifest.webmanifest'
];

function openVaultDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('SilkyHtmlVault', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('files')) {
        const store = db.createObjectStore('files', { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('inbox')) {
        db.createObjectStore('inbox', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Android PWA Web Share Target: receive shared .html file directly
  if (event.request.method === 'POST' && url.searchParams.has('share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const file = formData.get('file');
          const text = formData.get('text') || '';
          const title = formData.get('title') || '';
          const payload = { id: 'incoming', ts: Date.now(), title, text };
          if (file && typeof file.arrayBuffer === 'function') {
            payload.fileName = file.name || 'shared.html';
            payload.buffer = await file.arrayBuffer();
          }
          const db = await openVaultDB();
          await new Promise((resolve, reject) => {
            const tx = db.transaction('inbox', 'readwrite');
            tx.objectStore('inbox').put(payload);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          });
          db.close();
          return Response.redirect(new URL('./?from-share=1', self.location.href).href, 303);
        } catch (err) {
          return Response.redirect(new URL('./', self.location.href).href, 303);
        }
      })()
    );
    return;
  }

  // Only handle same-origin GET requests for shell assets
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
