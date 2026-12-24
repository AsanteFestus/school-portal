// v3.8: installable app, offline queue for marks and registers, wipe saved lookups at login/logout.
(() => {
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  const wipe = () => { try { navigator.serviceWorker && navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage('wipe'); } catch {} };
  const KEY = 'portal-outbox', QUEUE_OK = /^\/api\/(marks|register)$/;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const save = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch {} };
  const banner = (t) => { let b = document.getElementById('offbar'); if (!t) { if (b) b.remove(); return; } if (!b) { b = document.createElement('div'); b.id = 'offbar'; b.className = 'offline-bar'; document.body.appendChild(b); } b.textContent = t; };
  const status = () => { const n = load().length; banner(!navigator.onLine ? 'You are offline. Marks and registers you save will be sent when the connection returns.' + (n ? ' (' + n + ' waiting)' : '') : n ? n + ' saved item(s) waiting to be sent...' : ''); };
  const native = window.fetch.bind(window);
  let replaying = false;
  async function replay() {
    if (replaying || !navigator.onLine) return; replaying = true;
    try {
      let q = load();
      while (q.length) {
        const it = q[0]; let r;
        try { r = await native(it.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'sms' }, body: it.body }); } catch { break; }
        if (r.status === 401) break; // not signed in yet: keep it for later
        q = load().slice(1); save(q);
        if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch {} alert('A saved ' + (it.url.includes('marks') ? 'marks sheet' : 'register') + ' could not be sent: ' + (m || 'rejected by the server') + '. Please enter it again.'); }
        else if (typeof toast === 'function') toast('A saved ' + (it.url.includes('marks') ? 'marks sheet' : 'register') + ' was sent.');
      }
    } finally { replaying = false; status(); }
  }
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input.url, path = url.replace(location.origin, '').split('?')[0], method = ((init && init.method) || 'GET').toUpperCase();
    try {
      const res = await native(input, init);
      if (method === 'POST' && (path === '/api/login' || path === '/api/login/2fa' || path === '/api/logout')) wipe();
      return res;
    } catch (err) {
      if (method === 'POST' && QUEUE_OK.test(path) && init && typeof init.body === 'string' && !navigator.onLine) {
        const q = load(); q.push({ url: path, body: init.body, at: Date.now() }); save(q); status();
        return new Response(JSON.stringify({ saved: 0, queued: true, notified: 0, errors: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw err;
    }
  };
  addEventListener('online', () => { status(); replay(); }); addEventListener('offline', status);
  addEventListener('load', () => { status(); setTimeout(replay, 2500); });
  // "Install this app" button (Android/Chrome); iPhone users use Share > Add to Home Screen.
  let ev = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; const b = document.createElement('button'); b.textContent = 'Install app'; b.className = 'sm'; b.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:55'; b.onclick = () => { ev.prompt(); b.remove(); }; document.body.appendChild(b); });
})();
