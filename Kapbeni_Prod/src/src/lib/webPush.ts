// ════════════════════════════════════════════════════════════════════════════
//  Fix 16 (11.12.2026): Web-Push für die Website (Browser-Benachrichtigungen), E2E3 „Web-Push fehlt“.
//
//  - Nur Website, nie in der App (dort FCM, lib/push.ts). Service Worker /sw.js (public/sw.js) zeigt die
//    Benachrichtigung (mit Produktbild) und öffnet beim Klick die richtige Seite.
//  - Erlaubnis NUR nach einer Nutzeraktion (Knopf in Hesabım › Bildirimler bzw. Hinweis in der Glocke),
//    nie automatisch beim Laden. Abmelden jederzeit (Knopf) und beim Abmelden vom Konto.
//  - Abo: POST /bildirimler/web-push { endpoint, keys, dil }; Sprache folgt der Website (Sprachwechsel →
//    erneut senden). Konto-/Gerätewechsel: beim Login wird ein vorhandenes Abo nur dann neu verknüpft,
//    wenn DIESER Browser es für dieses Konto eingeschaltet hat (localStorage kb_webpush = Konto-ID).
// ════════════════════════════════════════════════════════════════════════════
import { ve } from '../api'
import { IST_APP } from './app'
import { aktifDil, DIL_DEGISTI } from './dil'

export type WebPushDurum = 'desteklenmiyor' | 'sunucu_kapali' | 'engellendi' | 'kapali' | 'acik'
const ANAHTAR_KEY = 'kb_webpush'
export const WEBPUSH_DEGISTI = 'kapbeni:webpush'

export function webPushDestek(): boolean {
  try {
    return !IST_APP && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window
      && 'Notification' in window && window.isSecureContext
  } catch { return false }
}

const b64uZuBytes = (s: string): Uint8Array => {
  const p = '='.repeat((4 - (s.length % 4)) % 4)
  const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

let _anahtar: { aktif: boolean; anahtar: string | null } | null = null
async function sunucuAnahtari() {
  if (_anahtar) return _anahtar
  try { _anahtar = await ve.get<{ aktif: boolean; anahtar: string | null }>('/bildirimler/web-push/anahtar') }
  catch { _anahtar = { aktif: false, anahtar: null } }
  return _anahtar
}

let _kayit: Promise<ServiceWorkerRegistration | null> | null = null
/** Service Worker registrieren (ohne Erlaubnis-Abfrage). */
export function swKaydet(): Promise<ServiceWorkerRegistration | null> {
  if (!webPushDestek()) return Promise.resolve(null)
  if (!_kayit) _kayit = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null)
  return _kayit
}

async function abonelik(): Promise<PushSubscription | null> {
  const r = await swKaydet()
  if (!r) return null
  try { return await r.pushManager.getSubscription() } catch { return null }
}

const kontoId = (): string => {
  try { const t = localStorage.getItem('sg_token'); if (!t) return ''; const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return String(p.id ?? p.userId ?? p.sub ?? '') } catch { return '' }
}

async function sunucuyaGonder(s: PushSubscription) {
  const j = s.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
  await ve.post('/bildirimler/web-push', { endpoint: j.endpoint, keys: j.keys, dil: aktifDil() })
}

/** Aktueller Zustand für die Oberfläche. */
export async function webPushDurum(): Promise<WebPushDurum> {
  if (!webPushDestek()) return 'desteklenmiyor'
  const k = await sunucuAnahtari()
  if (!k.aktif || !k.anahtar) return 'sunucu_kapali'
  if (Notification.permission === 'denied') return 'engellendi'
  if (Notification.permission !== 'granted') return 'kapali'
  const s = await abonelik()
  let bende = ''
  try { bende = localStorage.getItem(ANAHTAR_KEY) || '' } catch { /* privat */ }
  return s && bende && bende === kontoId() ? 'acik' : 'kapali'
}

const bildir = () => { try { window.dispatchEvent(new Event(WEBPUSH_DEGISTI)) } catch { /* alt */ } }

/** Einschalten – nur aus einem Klick heraus aufrufen (Browser verlangt eine Nutzergeste). */
export async function webPushAc(): Promise<WebPushDurum> {
  if (!webPushDestek()) return 'desteklenmiyor'
  const k = await sunucuAnahtari()
  if (!k.aktif || !k.anahtar) return 'sunucu_kapali'
  const izin = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (izin !== 'granted') { bildir(); return izin === 'denied' ? 'engellendi' : 'kapali' }
  const r = await swKaydet()
  if (!r) return 'desteklenmiyor'
  let s = await r.pushManager.getSubscription()
  if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uZuBytes(k.anahtar) as unknown as BufferSource })
  await sunucuyaGonder(s)
  try { localStorage.setItem(ANAHTAR_KEY, kontoId() || '1') } catch { /* privat */ }
  bildir()
  return 'acik'
}

/** Ausschalten: Abo beim Server löschen und im Browser kündigen. */
export async function webPushKapat(): Promise<WebPushDurum> {
  try { localStorage.removeItem(ANAHTAR_KEY) } catch { /* privat */ }
  const s = await abonelik()
  if (s) {
    await ve.del('/bildirimler/web-push', { endpoint: s.endpoint }).catch(() => {})
    await s.unsubscribe().catch(() => false)
  }
  bildir()
  return webPushDestek() ? 'kapali' : 'desteklenmiyor'
}

/** Abmelden vom Konto (VOR dem Entfernen von sg_token): Abo dieses Browsers löschen. */
export function webPushCikis(): void {
  if (!webPushDestek()) return
  let bende = ''
  try { bende = localStorage.getItem(ANAHTAR_KEY) || ''; localStorage.removeItem(ANAHTAR_KEY) } catch { /* privat */ }
  if (!bende) return
  abonelik().then((s) => {
    if (!s) return
    ve.del('/bildirimler/web-push', { endpoint: s.endpoint }).catch(() => {}).finally(() => { s.unsubscribe().catch(() => false) })
  }).catch(() => {})
}

let _dinleyici = false
/** Nach dem Login: Klick-Ziele aus dem Service Worker übernehmen, vorhandenes eigenes Abo auffrischen
 *  (Sprache, neuer Schlüssel). Fragt nie nach der Erlaubnis. */
export async function webPushBaslat(onLink: (link: string) => void): Promise<void> {
  if (!webPushDestek()) return
  if (!_dinleyici) {
    _dinleyici = true
    navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
      const d = e.data as { tip?: string; link?: string } | null
      if (d && d.tip === 'kb-push-tikla' && typeof d.link === 'string') onLink(d.link)
    })
    window.addEventListener(DIL_DEGISTI, () => { webPushDurum().then(async (z) => { const s = z === 'acik' ? await abonelik() : null; if (s) sunucuyaGonder(s).catch(() => {}) }) })
  }
  try {
    if ((await webPushDurum()) !== 'acik') return
    const s = await abonelik()
    if (s) await sunucuyaGonder(s)
  } catch { /* still */ }
}
