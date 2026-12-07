const CACHE = 'ruang-uang-v15';
const SHELL = [
  './', './index.html', './manifest.json',
  './assets/css/styles.css',
  './assets/js/tailwind.js', './assets/js/lucide.js', './assets/js/chart.umd.min.js', './assets/js/supabase.js',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png', './assets/icons/apple-touch-icon.png', './assets/icons/icon.svg',
  './js/app.js', './js/config.js', './js/constants.js', './js/utils.js', './js/finance.js', './js/prices.js',
  './js/db.js', './js/auth.js', './js/pbkdf2.js', './js/ui.js', './js/forms.js', './js/investment-forms.js',
  './js/pages/home.js', './js/pages/transactions.js', './js/pages/money.js',
  './js/pages/investments.js', './js/pages/profile.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
