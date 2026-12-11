/* ════════════════════════════════════════════════════════════════════════════
 *  Kap Beni – Service Worker nur für Web-Push (Fix 16, 11.12.2026).
 *  Kein Offline-Cache, kein fetch-Handler: die Website lädt wie bisher über das Netz.
 *  - push: Nutzlast vom Server (api/src/lib/webPush.js) { baslik, icerik, link, resim, tur, olay, etiket }
 *          → Benachrichtigung mit Produktbild (image), Kap-Beni-Symbol, gleiches Ereignis ersetzt sich (tag).
 *  - notificationclick: offenes Kap-Beni-Fenster nach vorne holen und dorthin springen (postMessage an die
 *    SPA, lib/webPush.ts), sonst neues Fenster mit dem Link. Nur Links auf dieselbe Herkunft.
 * ════════════════════════════════════════════════════════════════════════════ */
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()) })

function zielAdresse(link) {
  try {
    const u = new URL(link || '/', self.location.origin)
    return u.origin === self.location.origin ? u.href : self.location.origin + '/'
  } catch (_) { return self.location.origin + '/' }
}

self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch (_) { d = { baslik: 'Kap Beni', icerik: e.data ? e.data.text() : '' } }
  const baslik = String(d.baslik || 'Kap Beni').slice(0, 120)
  const secenek = {
    body: String(d.icerik || '').slice(0, 240),
    icon: '/icon-128.png',
    badge: '/icon-128.png',
    data: { link: zielAdresse(d.link) },
    tag: d.etiket || undefined,
    renotify: !!d.etiket,
    lang: 'tr',
  }
  if (d.resim && typeof d.resim === 'string' && /^(\/uploads\/|https:\/\/)/.test(d.resim)) secenek.image = new URL(d.resim, self.location.origin).href
  e.waitUntil(self.registration.showNotification(baslik, secenek))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const ziel = (e.notification.data && e.notification.data.link) || self.location.origin + '/'
  e.waitUntil((async () => {
    const liste = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of liste) {
      if (new URL(c.url).origin !== self.location.origin) continue
      try { await c.focus() } catch (_) { /* weiter */ }
      const u = new URL(ziel)
      c.postMessage({ tip: 'kb-push-tikla', link: u.pathname + u.search + u.hash })
      return
    }
    await self.clients.openWindow(ziel)
  })())
})
