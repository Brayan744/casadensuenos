// Service worker del panel: red primero, y una pantalla amable si no hay internet
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#2a231c;color:#f3e9cf;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h2>Sin conexión</h2><p>Revisa tu internet y vuelve a intentar.</p><button onclick="location.reload()" style="padding:12px 22px;border-radius:99px;border:0;background:#c9a24c;color:#fff;font-size:16px">Reintentar</button></div>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
