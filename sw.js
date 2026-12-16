// Service worker: aplikacija se može instalirati i radi bez interneta.
// Datoteke aplikacije poslužuju se iz spremljene kopije; novu verziju aplikacija ponudi sama (version.json).
// Pozivi na GitHub i Claude API nikad se ne spremaju.
const CACHE = 'rekonstrukcija-app';
const CORE = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'js/app.js', 'js/offers.js', 'js/compare.js', 'js/import.js', 'js/state.js', 'js/store.js', 'js/util.js', 'js/version.js', 'js/docs.js', 'js/mail.js', 'js/icons.js',
  'vendor/xlsx.full.min.js', 'vendor/mammoth.browser.min.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs',
  'vendor/fonts/inter-latin-wght-normal.woff2', 'vendor/fonts/inter-latin-ext-wght-normal.woff2', 'vendor/fonts/space-grotesk-latin-wght-normal.woff2', 'vendor/fonts/space-grotesk-latin-ext-wght-normal.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    for (const u of CORE) {
      if (await c.match(u)) continue;
      try { const res = await fetch(new Request(u, { cache: 'reload' })); if (res.ok) await c.put(u, res); } catch (err) {}
    }
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'rekonstrukcija-dijeljeno').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Ponuda podijeljena iz druge aplikacije (Android): spremi datoteke i otvori aplikaciju.
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const c = await caches.open('rekonstrukcija-dijeljeno');
        let i = 0;
        for (const f of fd.getAll('ponuda')) {
          if (f && f.size) await c.put('dijeljeno-' + (i++) + '-' + Date.now(), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'ponuda') } }));
        }
      } catch (err) {}
      return Response.redirect(new URL('./?akcija=dijeljeno', self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/version.json')) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request.url.split('?')[0], copy)); }
    return res;
  }).catch(() => caches.match('index.html'))));
});
