// ════════════════════════════════════════════════════════════════════════════
//  Push in der App (Sammelliste 2 P19; Paket D1 = Sammelliste 4 P16/P25/P26, 07.12.2026).
//
//  Nutzt das offizielle Plugin @capacitor/push-notifications („PushNotifications“) – NUR wenn es in
//  der App steckt (Capacitor.isPluginAvailable). Das native Einbauen (Plugin, google-services.json,
//  POST_NOTIFICATIONS, Kanäle mit Ton res/raw/kb_msg) macht Paket D2. Ohne Plugin passiert nichts.
//
//  - Token-Registrierung bei Login, Konto- und Sprachwechsel (POST /bildirimler/push-cihaz mit
//    Gerätesprache, installId, App-Version, Marke/Modell) – unabhängig davon, ob der Server-Schlüssel
//    (FCM) schon eingetragen ist: so sind die Geräte bekannt, sobald Burak ihn einträgt.
//  - Abmelden meldet das Gerät ab (pushCikis, VOR dem Löschen des Tokens).
//  - Kanäle (Android) versioniert; die App legt sie nativ beim ersten Start an (D2), die SPA legt sie
//    zur Sicherheit noch einmal an (gleiche ID = keine Änderung) und löscht die alten IDs.
//  - Push im Vordergrund → Ereignis 'kapbeni:push' (UygulamaIciBildirim zeigt einen Hinweis).
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'
import { ve } from '../api'
import { IST_APP } from './app'
import { pluginVar, platform, appSurum, installId, cihazBilgi } from './cihaz'
import { aktifDil, DIL_DEGISTI } from './dil'

type Abo = { remove: () => Promise<void> }
type IzinDurumu = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale'
interface Kanal { id: string; name: string; description?: string; importance: 1 | 2 | 3 | 4 | 5; visibility?: -1 | 0 | 1; sound?: string; vibration?: boolean; lights?: boolean; lightColor?: string }
interface PushBildirim { id?: string; title?: string; body?: string; data?: Record<string, string> }
interface PushPlugin {
  checkPermissions(): Promise<{ receive: IzinDurumu }>
  requestPermissions(): Promise<{ receive: IzinDurumu }>
  register(): Promise<void>
  unregister?(): Promise<void>
  createChannel(c: Kanal): Promise<void>
  deleteChannel(c: { id: string }): Promise<void>
  listChannels(): Promise<{ channels: Kanal[] }>
  addListener(ev: 'registration', f: (t: { value: string }) => void): Promise<Abo>
  addListener(ev: 'registrationError', f: (e: { error: string }) => void): Promise<Abo>
  addListener(ev: 'pushNotificationReceived', f: (n: PushBildirim) => void): Promise<Abo>
  addListener(ev: 'pushNotificationActionPerformed', f: (a: { notification: PushBildirim }) => void): Promise<Abo>
}
const PushNotifications = registerPlugin<PushPlugin>('PushNotifications')

/** Android-Kanäle (gleiche IDs wie api/src/lib/push.js TURLER). Ton = res/raw/kb_msg.(mp3|wav). Nie umbenennen –
 *  bei Tonwechsel neue ID (_v2) hier UND im Server. Namen bleiben Türkisch (Android zeigt sie in den Einstellungen). */
export const KANALLAR: Kanal[] = [
  { id: 'kb_mesajlar_v1', name: 'Mesajlar', description: 'Yeni mesajlar', importance: 5, visibility: 1, sound: 'kb_msg', vibration: true, lights: true, lightColor: '#E53935' },
  { id: 'kb_teklifler_v1', name: 'Teklifler', description: 'Teklif, karşı teklif, kabul ve ret', importance: 5, visibility: 1, sound: 'kb_msg', vibration: true, lights: true, lightColor: '#E53935' },
  { id: 'kb_fiyat_v1', name: 'Fiyat düşüşü', description: 'Takip ettiğin ilanlarda fiyat düşüşü', importance: 4, visibility: 1, sound: 'kb_msg', vibration: true },
  { id: 'kb_hesap_v1', name: 'Hesap ve kimlik', description: 'Kimlik doğrulama, ilan durumu, hesap', importance: 4, visibility: 1, sound: 'kb_msg', vibration: true },
  { id: 'kb_degerlendirme_v1', name: 'Değerlendirme', description: 'Değerlendirme ve hatırlatmalar', importance: 4, visibility: 1, sound: 'kb_msg', vibration: true },
  { id: 'kb_telefon_v1', name: 'Bildirimler (telefon sesi)', description: 'Telefonun bildirim sesiyle', importance: 5, visibility: 1, vibration: true },
  { id: 'kb_sessiz_v1', name: 'Bildirimler (sessiz)', description: 'Sessiz bildirimler', importance: 3, visibility: 1, vibration: false },
]
const ESKI_KANALLAR = ['mesajlar', 'teklifler']

export type PushIzin = 'granted' | 'denied' | 'prompt' | 'yok' | 'web'
/** Erlaubnis-Zustand: 'web' (Browser), 'yok' (App ohne Push-Plugin), sonst granted/denied/prompt. */
export async function izinDurumu(): Promise<PushIzin> {
  if (!IST_APP) return 'web'
  if (!pluginVar('PushNotifications')) return 'yok'
  try {
    const r = (await PushNotifications.checkPermissions()).receive
    return r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'prompt'
  } catch { return 'yok' }
}

/** Fragt nach der Erlaubnis (Android 13+/iOS-Dialog). Danach Kanäle + Registrierung. */
export async function izinIste(): Promise<PushIzin> {
  if (!IST_APP) return 'web'
  if (!pluginVar('PushNotifications')) return 'yok'
  try {
    const r = (await PushNotifications.requestPermissions()).receive
    if (r === 'granted') await kaydet()
    return r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'prompt'
  } catch { return 'yok' }
}

async function kanallariKur() {
  if (platform() !== 'android') return
  for (const k of KANALLAR) await PushNotifications.createChannel(k).catch(() => {})
  for (const id of ESKI_KANALLAR) await PushNotifications.deleteChannel({ id }).catch(() => {})
}

let sonToken: string | null = null
let dinleyiciler = false
let onLinkRef: ((l: string) => void) | null = null
const TOKEN_KEY = 'kb_push_token'

/** Token mit Gerätedaten an den Server (nur angemeldet). */
async function tokenGonder(token: string) {
  try { if (!localStorage.getItem('sg_token')) return } catch { return }
  const [s, c] = await Promise.all([appSurum(), cihazBilgi()])
  const izin = await izinDurumu()
  await ve.post('/bildirimler/push-cihaz', {
    token, platform: platform() === 'ios' ? 'ios' : 'android', dil: aktifDil(), install_id: installId(),
    app_surum: s.surum, surum_kodu: s.kod, marka: c.marka || c.uretici, model: c.model, os_surum: c.osSurum,
    bildirim_izni: izin === 'granted' || izin === 'denied' || izin === 'prompt' ? izin : undefined,
  }).catch(() => {})
}

async function kaydet() {
  if (!dinleyiciler) {
    dinleyiciler = true
    await PushNotifications.addListener('registration', (t) => {
      sonToken = t.value
      try { localStorage.setItem(TOKEN_KEY, t.value) } catch { /* privat */ }
      tokenGonder(t.value)
    })
    await PushNotifications.addListener('registrationError', () => { /* ohne google-services.json: still */ })
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const l = a?.notification?.data?.link
      if (l && onLinkRef) onLinkRef(l)
    })
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      // App offen: Hinweis + Ton in der App (Android zeigt Vordergrund-Push sonst nicht an)
      try { window.dispatchEvent(new CustomEvent('kapbeni:push', { detail: { baslik: n.title, icerik: n.body, link: n.data?.link, olay: n.data?.olay, tur: n.data?.tur } })) } catch { /* alt */ }
    })
    // Sprachwechsel → gleiche Registrierung mit neuer Sprache (Push-Texte in der Gerätesprache)
    window.addEventListener(DIL_DEGISTI, () => { if (sonToken) tokenGonder(sonToken) })
  }
  await kanallariKur()
  await PushNotifications.register()
}

/** Nach dem Login (und bei Kontowechsel) aufrufen. Fragt NICHT nach der Erlaubnis – das macht der
 *  Erklärschirm beim ersten Start (PushIzinEkrani) bzw. Hesabım › Bildirimler. */
export async function pushBaslat(onLink: (link: string) => void) {
  onLinkRef = onLink
  if (!IST_APP || !pluginVar('PushNotifications')) return
  try {
    if ((await izinDurumu()) !== 'granted') return
    if (sonToken) { await tokenGonder(sonToken); return }   // Kontowechsel: gleicher Token, neues Konto
    await kaydet()
  } catch { /* Plugin/Firebase nicht eingerichtet: still bleiben */ }
}

/** Abmelden: Gerät beim Server abmelden. VOR dem Entfernen von sg_token aufrufen (ve liest den Token sofort). */
export function pushCikis(): void {
  let t = sonToken
  try { t = t || localStorage.getItem(TOKEN_KEY) } catch { /* privat */ }
  if (!t) return
  ve.del('/bildirimler/push-cihaz', { token: t }).catch(() => {})
}
