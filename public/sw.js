// v3.8 service worker: installable app + works with a poor connection.
// App files: network first, saved copy when offline. A small list of harmless class/register/mark-sheet lookups is also kept
// so a teacher can open the sheet on a bad connection. Fees, results, documents and messages are NEVER stored.
// The saved lookups are wiped at every login and logout (message 'wipe').
const C = 'portal-v40', DATA = 'portal-data-v40', SHELL = ['/', '/style.css', '/app.js', '/icon.svg', '/modules.js', '/modules4.js', '/modules5.js', '/modules6.js', '/modules7.js', '/modules8.js', '/modules9.js', '/modules10.js', '/modules11.js', '/modules12.js', '/modules13.js', '/modules14.js', '/school.html', '/school.js', '/pwa.js'];
const SAFE = [/^\/api\/me$/, /^\/api\/classes$/, /^\/api\/subjects$/, /^\/api\/assignments$/, /^\/api\/marks$/, /^\/api\/register(\/classes)?$/, /^\/api\/students$/, /^\/api\/config$/];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C && x !== DATA).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('message', (e) => { if (e.data === 'wipe') e.waitUntil(caches.delete(DATA)); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith('/api/')) {
    if (!SAFE.some((re) => re.test(u.pathname))) return;
    e.respondWith(fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(DATA).then((c) => c.put(r, cp)); } return res; }).catch(() => caches.open(DATA).then((c) => c.match(r)).then((m) => m || new Response(JSON.stringify({ error: 'You are offline and this page was not saved on this phone.' }), { status: 503, headers: { 'content-type': 'application/json' } }))));
    return;
  }
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(C).then((c) => c.put(r, cp)); } return res; }).catch(() => caches.match(r).then((m) => m || caches.match('/'))));
});
