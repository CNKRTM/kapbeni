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
import { aktifDil, DIL_DEGISTI, t } from './dil'
import { webPushBaslat, webPushCikis } from './webPush'
import { pushPing } from './uygulamaIzleme'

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
  // Fix 16: eigener Kanal für „Favorilerime/Aramalarıma benzer Süper İlanlar“ (vorher kb_fiyat_v1). Server sendet ihn ab App vc 51.
  { id: 'kb_oneri_v1', name: 'Öneriler', description: 'Favorilerine ve aramalarına benzer Süper İlanlar', importance: 4, visibility: 1, sound: 'kb_msg', vibration: true },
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
  // Fix 16: kb_oneri_v1 heißt in der App-Sprache (gleiche Texte wie nativ BildirimKanallari.ONERI_METIN),
  // sonst würde dieser Aufruf den nativ übersetzten Namen auf Türkisch zurückstellen
  for (const k of KANALLAR) await PushNotifications.createChannel(k.id === 'kb_oneri_v1' ? { ...k, name: t('Öneriler'), description: t(k.description || '') } : k).catch(() => {})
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

// ── Fix 8a (E1/E3): Registrierungsfehler ─────────────────────────────────────
let sonHata: string | null = null
let tekrarSayisi = 0
let tekrarZamanlayici: ReturnType<typeof setTimeout> | null = null
const TEKRAR_MS = [30_000, 120_000, 600_000]

/** Letzter Fehler der Token-Registrierung (null = keiner bzw. Token da). Für Hesabım › Bildirimler. */
export function pushKayitHatasi(): string | null { return sonToken ? null : sonHata }
/** true, wenn dieses Gerät einen Push-Token hat. */
export function pushTokenVar(): boolean { return !!sonToken }

function hataMelde(hata: string) {
  try { if (!localStorage.getItem('sg_token')) return } catch { return }
  appSurum().then((s) => ve.post('/bildirimler/push-kayit-hatasi', {
    hata, app_surum: s.surum, platform: platform() === 'ios' ? 'ios' : 'android',
  })).catch(() => {})
}

function tekrarPlanla() {
  if (tekrarZamanlayici || sonToken || tekrarSayisi >= TEKRAR_MS.length) return
  tekrarZamanlayici = setTimeout(() => {
    tekrarZamanlayici = null; tekrarSayisi++
    PushNotifications.register().catch(() => {})
  }, TEKRAR_MS[tekrarSayisi])
}

/** Erneut registrieren (z. B. nach „Deneme bildirimi“ ohne Gerät oder beim Zurückkehren in die App). */
export async function pushYenidenKaydet(): Promise<void> {
  if (!IST_APP || !pluginVar('PushNotifications') || sonToken) return
  try { if ((await izinDurumu()) !== 'granted') return; tekrarSayisi = 0; await kaydet() } catch { /* still */ }
}

async function kaydet() {
  if (!dinleyiciler) {
    dinleyiciler = true
    await PushNotifications.addListener('registration', (t) => {
      sonToken = t.value
      sonHata = null; tekrarSayisi = 0
      try { localStorage.setItem(TOKEN_KEY, t.value) } catch { /* privat */ }
      tokenGonder(t.value)
    })
    // Fix 8a (E1/E3): Fehler merken, dem Server melden (Admin › Push tanılama) und später erneut versuchen.
    // FirebaseMessaging versucht nach SERVICE_NOT_AVAILABLE selbst nicht noch einmal („Won't retry“).
    await PushNotifications.addListener('registrationError', (e) => {
      sonHata = String(e?.error || 'hata').slice(0, 200)
      if (sonHata !== 'firebase-yapilandirilmamis') hataMelde(sonHata)
      tekrarPlanla()
    })
    // Fix 27 (Punkt 3): Tipp auf eine Push hört pushTipDinle() schon beim App-Start (main.tsx), nicht erst hier
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      // App offen: Hinweis + Ton in der App. Ab App 0.18.0 (Fix 10) zeigt Android die Push zusätzlich in der
      // Leiste (nativ, GuvenliPushPlugin/VordergrundBildirim; nicht, wenn genau dieser Chat offen ist).
      try { window.dispatchEvent(new CustomEvent('kapbeni:push', { detail: { baslik: n.title, icerik: n.body, link: n.data?.link, olay: n.data?.olay, tur: n.data?.tur } })) } catch { /* alt */ }
    })
    // Sprachwechsel → gleiche Registrierung mit neuer Sprache (Push-Texte in der Gerätesprache)
    window.addEventListener(DIL_DEGISTI, () => { if (sonToken) tokenGonder(sonToken) })
    // Fix 8a: App wieder im Vordergrund und noch kein Token → erneut registrieren
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !sonToken && sonHata) { tekrarSayisi = 0; PushNotifications.register().catch(() => {}) }
    })
  }
  await kanallariKur()
  await PushNotifications.register()
}

/** Nach dem Login (und bei Kontowechsel) aufrufen. Fragt NICHT nach der Erlaubnis – das macht der
 *  Erklärschirm beim ersten Start (PushIzinEkrani) bzw. Hesabım › Bildirimler. */
export async function pushBaslat(onLink: (link: string) => void) {
  onLinkRef = onLink
  // Fix 16: Website → Web-Push (nur vorhandenes, selbst eingeschaltetes Abo auffrischen, keine Abfrage)
  if (!IST_APP) { webPushBaslat(onLink).catch(() => {}); return }
  if (!pluginVar('PushNotifications')) return
  try {
    if ((await izinDurumu()) !== 'granted') return
    if (sonToken) { await tokenGonder(sonToken); return }   // Kontowechsel: gleicher Token, neues Konto
    await kaydet()
  } catch { /* Plugin/Firebase nicht eingerichtet: still bleiben */ }
}

/** Abmelden: Gerät beim Server abmelden. VOR dem Entfernen von sg_token aufrufen (ve liest den Token sofort). */
export function pushCikis(): void {
  if (!IST_APP) { webPushCikis(); return }   // Fix 16: Browser-Abo dieses Kontos löschen
  let t = sonToken
  try { t = t || localStorage.getItem(TOKEN_KEY) } catch { /* privat */ }
  if (!t) return
  ve.del('/bildirimler/push-cihaz', { token: t }).catch(() => {})
}

// ── Fix 27 (Punkt 3): Tipp auf eine Push öffnet das Ziel – auch bei Kaltstart, Hintergrund und Vordergrund ──
// Bisher hing der Listener erst nach Login + Erlaubnis + Registrierung (kaydet). Beim Kaltstart kam der Tipp
// dadurch mitten im Startablauf an (oder nie, z. B. ohne Token/abgemeldet) → sichtbar blieb die Startseite.
// Jetzt: Listener sofort beim Start (das Plugin hält das Ereignis bis dahin zurück), Link merken
// (Modulvariable + sessionStorage) und App.tsx wendet ihn an, sobald die Sitzung geprüft ist – braucht er ein
// Konto und niemand ist angemeldet, erst nach dem Login.
export const PUSH_TIP = 'kapbeni:push-tip'
const LINK_KEY = 'kb_push_link'
const LINK_GUELTIG_MS = 15 * 60_000
let bekleyenLink: { l: string; ts: number } | null = null
let tipDinleniyor = false

export async function pushTipDinle(): Promise<void> {
  if (!IST_APP || tipDinleniyor || !pluginVar('PushNotifications')) return
  tipDinleniyor = true
  try {
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const d = a?.notification?.data || {}
      pushPing()   // Admin › Push tanılama / Uygulama: Tipp kam in der SPA an (source 'push')
      const l = typeof d.link === 'string' ? d.link : ''
      if (!l || l === '/') return
      bekleyenLink = { l, ts: Date.now() }
      try { sessionStorage.setItem(LINK_KEY, JSON.stringify(bekleyenLink)) } catch { /* privat */ }
      try { window.dispatchEvent(new CustomEvent(PUSH_TIP, { detail: l })) } catch { /* alt */ }
    })
  } catch { tipDinleniyor = false }
}

/** Gemerkter Push-Link (älter als 15 min verfällt). al=true → verbrauchen. */
export function bekleyenPushLink(al = false): string | null {
  let b = bekleyenLink
  if (!b) { try { const r = sessionStorage.getItem(LINK_KEY); b = r ? JSON.parse(r) : null } catch { b = null } }
  const gueltig = !!b && typeof b.l === 'string' && Date.now() - Number(b.ts) < LINK_GUELTIG_MS
  if (al || !gueltig) { bekleyenLink = null; try { sessionStorage.removeItem(LINK_KEY) } catch { /* privat */ } }
  return gueltig && b ? b.l : null
}

/** Braucht das Ziel ein Konto? (Mesajlar, Hesabım/Panel, Süper verlängern) */
export function linkHesapIster(link: string): boolean {
  const h = String(link || '').replace(/^\/+/, '').replace(/^#\/?/, '')
  return /^(mesajlar|panel)(\/|\?|$)/.test(h) || /[?&]super=uzat(&|$)/.test(h)
}
