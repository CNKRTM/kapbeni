// ════════════════════════════════════════════════════════════════════════════
//  App-Modus der SPA (Android-App mit Capacitor, App-Vertrag 2, Sitzung 17, 04.12.2026).
//
//  - APP_BAU: Bau mit `npm run build:app` (Vite-Mode 'app', Ausgabe dist-app/, base './').
//    Dann zeigen /api/… und /uploads/… absolut auf https://kapbeni.com (die gebündelte Oberfläche
//    läuft in der WebView unter https://localhost).
//  - IST_APP: läuft tatsächlich in der nativen App (window.Capacitor.isNativePlatform()).
//    Nur dann: Header X-Kapbeni-Istemci, CSS-Klasse html.kb-app, Zurück-Taste, Tastatur, Plugins.
//  Die Web-Version bleibt unverändert: alles hier ist hinter APP_BAU bzw. IST_APP.
//  Statusleiste und Splash steuert die native Seite (App-Agent).
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'
import { appKanit } from './appKanit'

declare global {
  interface Window {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string; isPluginAvailable?: (n: string) => boolean }
    /** Native JS-Schnittstelle (KapBeniCihazPlugin.load, ab App mit Flavor normal/testhost): Host der App. */
    KapBeniOrtam?: { apiKok?: () => string; testHost?: () => boolean; testAnahtar?: () => string; appSurum?: () => string }
  }
}

export const APP_BAU: boolean = import.meta.env.MODE === 'app'
export const IST_APP: boolean = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.()
/** Version der App-Oberfläche (Build-Konstante, vite.config.ts → KAPBENI_APP_SURUM). */
export const APP_SURUM: string = (() => {
  // Ab App 0.34.0 meldet die Hülle ihre Version selbst (dieselbe Oberfläche läuft per Paket in mehreren App-Versionen)
  try { const v = window.KapBeniOrtam?.appSurum?.(); if (v && /^\d+\.\d+\.\d+/.test(v)) return v } catch { /* ältere App */ }
  return __APP_SURUM__
})()
/** Erlaubte Server der App (27-testapk, 09.12.2026): normale App kapbeni.com, Test-App (Flavor testhost)
 *  test.kapbeni.com. Derselbe SPA-Bau läuft in beiden; den Host meldet die native Seite synchron über
 *  window.KapBeniOrtam.apiKok(). Ältere Apps ohne Schnittstelle oder unbekannte Werte → kapbeni.com. */
const APP_KOK_STANDART = 'https://kapbeni.com'
const APP_KOK_TEST = 'https://test.kapbeni.com'
function appKoku(): string {
  try {
    const k = typeof window !== 'undefined' ? window.KapBeniOrtam?.apiKok?.() : null
    if (k === APP_KOK_STANDART || k === APP_KOK_TEST) return k
  } catch { /* Schnittstelle fehlt */ }
  return APP_KOK_STANDART
}
/** Basis für API und Medien: im App-Bau absolut, im Web relativ (leer). */
export const API_KOK: string = APP_BAU ? appKoku() : ''
/** Test-App gegen test.kapbeni.com (Flavor testhost): kein Ein-Klick-Update auf die normale APK. */
export const TEST_HOST_APP: boolean = APP_BAU && API_KOK === APP_KOK_TEST
export const API_BASE: string = `${API_KOK}/api`
/** Fix-Paket 2 (Punkt 19): Zugriffsschlüssel für test.kapbeni.com – nur die Test-App (Flavor hosttest) liefert ihn,
 *  damit sie auch im Mobilfunk (wechselnde IP) durch den Zugriffsschutz kommt. Wert nie loggen. */
const TEST_ANAHTAR: string = (() => {
  if (!TEST_HOST_APP) return ''
  try { const v = window.KapBeniOrtam?.testAnahtar?.(); return typeof v === 'string' && /^[0-9a-fA-F]{32,128}$/.test(v) ? v : '' } catch { return '' }
})()
/** Download der Android-App (Paket A, P15): Kimlik-Prüfung gibt es nur in der App. Bis zum Store-Eintrag
 *  die Test-APK auf kapbeni.com/indir (Symlink auf die aktuelle Version, /opt/kapbeni-indir). */
export const APP_INDIR_URL: string = 'https://kapbeni.com/indir/KapBeni-test.apk'
/** Wert des Headers X-Kapbeni-Istemci (Server: Turnstile-Ausnahme mit engeren Limits). */
export const ISTEMCI: string = `${(IST_APP && window.Capacitor?.getPlatform?.()) || 'android'}/${APP_SURUM}`

/** Relative Medien-/API-Adresse im App-Bau absolut machen ('/uploads/x.webp' → 'https://kapbeni.com/uploads/x.webp'). */
export function mutlakUrl(u: string): string {
  return API_KOK && /^\/(api|uploads)\//.test(u) ? API_KOK + u : u
}

// ── Native Plugins (App-Agent baut die Android-Seite mit denselben Namen) ─────
export interface GirisYaniti {
  token: string
  bilgi: string | null
  silme_iptal: boolean
  user: { id: number; email: string; ad: string | null; musteri_no: string | null }
}
export interface KapBeniGirisPlugin {
  /** Öffnet Google/Apple im Custom Tab, tauscht den Einmalcode und liefert die /auth/giris-Antwort.
   *  Abbruch: rejected mit code 'iptal'. */
  oauth(o: { saglayici: 'google' | 'apple' }): Promise<GirisYaniti>
}
export interface KimlikKontrol { ad: string; ok: boolean | null; aciklama: string }
export interface KimlikSonuc { durum: 'dogrulandi' | 'hatali'; rozet: string | null; kontroller: KimlikKontrol[]; hata?: string }
export interface KapBeniKimlikPlugin {
  /** Einwilligung → Adım 1–4 nativ (Chip, Canlılık, Gesicht auf dem Gerät); Abbruch: rejected 'iptal'. */
  baslat(o: { kod: string; apiBase: string }): Promise<KimlikSonuc>
}
export const KapBeniGiris = registerPlugin<KapBeniGirisPlugin>('KapBeniGiris')
export const KapBeniKimlik = registerPlugin<KapBeniKimlikPlugin>('KapBeniKimlik')

/** Abbruch durch den Nutzer (Plugin rejected mit code 'iptal')? */
export const iptalMi = (e: unknown): boolean => (e as { code?: string } | null)?.code === 'iptal'

// ── Start (main.tsx ruft das vor dem ersten Render auf) ──────────────────────
let gestartet = false
export function appBaslat(): void {
  if (gestartet || typeof window === 'undefined') return
  gestartet = true
  if (APP_BAU) adressenUmlenken()
  if (!IST_APP) return
  document.documentElement.classList.add('kb-app')
  linkleriAbfangen()
  klavyeAyarla()
}

/** fetch('/api/…') und <img src="/uploads/…"> auf https://kapbeni.com umlenken (nur App-Bau). */
function adressenUmlenken() {
  const asil = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (typeof input === 'string') { url = mutlakUrl(input); input = url }
    if (IST_APP && url.startsWith(API_BASE + '/')) {
      const h = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined))
      h.set('X-Kapbeni-Istemci', ISTEMCI)
      if (TEST_ANAHTAR) h.set('X-Kapbeni-Test-Anahtar', TEST_ANAHTAR)
      // Fix 35: Beweis über Google Play (nur wenn der Server ihn verlangt)
      const kopf: Record<string, string> = { 'X-Kapbeni-Istemci': ISTEMCI, ...(TEST_ANAHTAR ? { 'X-Kapbeni-Test-Anahtar': TEST_ANAHTAR } : {}) }
      const kanit = await appKanit(asil, API_BASE, url, init?.method || (input instanceof Request ? input.method : 'GET'), kopf)
      if (kanit) h.set('X-Kapbeni-App-Kanit', kanit)
      init = { ...init, headers: h }
    }
    return asil(input, init)
  }
  // React setzt src/srcset/poster per setAttribute. Hier umschreiben, bevor der Browser lädt
  // (ein MutationObserver käme zu spät: der erste Abruf ginge an https://localhost).
  const setAttr = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name: string, value: string) {
    if (typeof value === 'string') {
      if ((name === 'src' || name === 'poster') && value.startsWith('/uploads/')) value = API_KOK + value
      else if (name === 'srcset' && value.includes('/uploads/')) value = value.replace(/(^|,\s*)\/uploads\//g, `$1${API_KOK}/uploads/`)
    }
    return setAttr.call(this, name, value)
  }
  // Sammelliste 2, Punkt 11/12: React setzt src bei <img> teils über die Eigenschaft (img.src = …),
  // nicht über setAttribute. Dann blieb die große Vorschau und der Banner leer (Abruf an https://localhost).
  // Deshalb auch die Eigenschafts-Setter von img/video/source umlenken.
  const eigenschaft = (proto: object, feld: string) => {
    const d = Object.getOwnPropertyDescriptor(proto, feld)
    if (!d?.set || !d.get) return
    Object.defineProperty(proto, feld, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set(v: unknown) {
        if (typeof v === 'string') {
          if (feld === 'srcset') v = v.includes('/uploads/') ? v.replace(/(^|,\s*)\/uploads\//g, `$1${API_KOK}/uploads/`) : v
          else if ((v as string).startsWith('/uploads/')) v = API_KOK + v
        }
        d.set!.call(this, v)
      },
    })
  }
  eigenschaft(HTMLImageElement.prototype, 'src')
  eigenschaft(HTMLImageElement.prototype, 'srcset')
  eigenschaft(HTMLMediaElement.prototype, 'src')
  eigenschaft(HTMLVideoElement.prototype, 'poster')
  eigenschaft(HTMLSourceElement.prototype, 'src')
  eigenschaft(HTMLSourceElement.prototype, 'srcset')
}

/** Links in der App: interne Hash-Adressen in der App öffnen (auch target=_blank, z. B. Rechtstexte),
 *  Links auf kapbeni.com (und test.kapbeni.com) ebenfalls in der App statt im Browser. */
function linkleriAbfangen() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a) return
    const href = a.getAttribute('href') || ''
    let hash: string | null = null
    if (/^\/?#\//.test(href)) hash = href.replace(/^\//, '')
    else {
      const m = href.match(/^https?:\/\/(?:www\.|test\.)?kapbeni\.com\/?(#\/.*)?$/i)
      if (m) hash = m[1] || '#/'
    }
    if (hash === null) return
    e.preventDefault()
    if (window.location.hash !== hash) window.location.hash = hash
  }, true)
}

/** Tastatur: fokussiertes Feld ins Bild holen (Resize-Modus stellt die native Seite ein). */
function klavyeAyarla() {
  const zeigen = () => {
    const el = document.activeElement as HTMLElement | null
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  import('@capacitor/keyboard').then(({ Keyboard }) => {
    Keyboard.addListener('keyboardDidShow', () => setTimeout(zeigen, 50)).catch(() => {})
  }).catch(() => {})
  // Fokuswechsel bei offener Tastatur (nächstes Feld) löst kein keyboardDidShow aus
  document.addEventListener('focusin', () => setTimeout(zeigen, 300))
}

/** Android-Zurück-Taste binden; Rückgabe löst die Bindung. */
export function geriTusuBagla(handler: () => void): () => void {
  if (!IST_APP) return () => {}
  let los: (() => void) | null = null
  let aktiv = true
  import('@capacitor/app').then(({ App }) => App.addListener('backButton', handler))
    .then((h) => { if (aktiv) los = () => h.remove(); else h.remove() })
    .catch(() => {})
  return () => { aktiv = false; los?.() }
}
export function appKucult(): void {
  import('@capacitor/app').then(({ App }) => App.minimizeApp()).catch(() => {})
}
