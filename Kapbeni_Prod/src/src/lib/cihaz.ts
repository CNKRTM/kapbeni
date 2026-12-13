// ════════════════════════════════════════════════════════════════════════════
//  Gerät und App-Version (Paket D1, Sammelliste 4 P16/P20/P21/P23, 07.12.2026).
//
//  Die SPA nutzt native Capacitor-Plugins NUR, wenn sie in der App stecken
//  (Capacitor.isPluginAvailable). Die native Seite baut Paket D2 (mobil/):
//   - @capacitor/app            App.getInfo() → { version, build }   (gibt es schon)
//   - KapBeniCihaz (eigenes Plugin, Kotlin):
//       bilgi()  → { marka, uretici, model, osSurum, bildirimIzni, kanallar?, pilOptimizasyonu? }
//       ayarAc({ hedef, kanal? }) → { acildi }   hedef: bildirim | kanal | autostart | pil | uygulama
//  Fehlt ein Plugin (heutige App 0.4.4, Web), liefern die Funktionen Rückfallwerte.
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'
import { IST_APP, APP_SURUM } from './app'

export const pluginVar = (ad: string): boolean => {
  try { return IST_APP && !!window.Capacitor?.isPluginAvailable?.(ad) } catch { return false }
}
export const platform = (): 'android' | 'ios' | 'web' => {
  if (!IST_APP) return 'web'
  return window.Capacitor?.getPlatform?.() === 'ios' ? 'ios' : 'android'
}

export interface CihazBilgi {
  marka?: string; uretici?: string; model?: string; osSurum?: string
  /** Erlaubnis für Benachrichtigungen auf dem Telefon */
  bildirimIzni?: 'granted' | 'denied' | 'prompt'
  /** Kanäle mit Wichtigkeit (Android): importance 0 = vom Nutzer abgeschaltet */
  kanallar?: { id: string; importance: number; ses?: boolean }[]
  /** true = Akku-Optimierung aktiv (Push kann sich verspäten) */
  pilOptimizasyonu?: boolean
}
export type AyarHedef = 'bildirim' | 'kanal' | 'autostart' | 'pil' | 'uygulama'
interface KapBeniCihazPlugin {
  bilgi(): Promise<CihazBilgi>
  ayarAc(o: { hedef: AyarHedef; kanal?: string }): Promise<{ acildi: boolean }>
  /** Fix 26 (ab App 0.28.0): Datei nativ in den App-Speicher laden und den Android-Teilen-Dialog öffnen */
  dosyaPaylas(o: { url: string; ad: string; mime: string; baslik?: string }): Promise<{ durum: string }>
}
const KapBeniCihaz = registerPlugin<KapBeniCihazPlugin>('KapBeniCihaz')

/** Geräteinfos (nur App mit Plugin, sonst {}). */
export async function cihazBilgi(): Promise<CihazBilgi> {
  if (!pluginVar('KapBeniCihaz')) return {}
  try { return (await KapBeniCihaz.bilgi()) || {} } catch { return {} }
}
/** Fix 26: Datei (nur eigene https-Adresse der App) nativ ablegen und teilen.
 *  true = Teilen-Dialog offen; false = Plugin/Methode fehlt (ältere App) → Aufrufer nimmt den Rückfall.
 *  Fehler beim Laden der Datei werden als Error weitergereicht. */
export async function dosyaPaylas(url: string, ad: string, mime: string, baslik?: string): Promise<boolean> {
  if (!pluginVar('KapBeniCihaz')) return false
  try {
    await KapBeniCihaz.dosyaPaylas({ url, ad, mime, baslik })
    return true
  } catch (e: any) {
    // Ältere App ohne die Methode (UNIMPLEMENTED) → Rückfall; sonst echter Fehler
    if (e?.code === 'UNIMPLEMENTED' || /not implemented/i.test(String(e?.message || ''))) return false
    throw e
  }
}
/** Öffnet eine Einstellungsseite des Telefons. false = nicht möglich (Plugin fehlt oder Ziel gibt es nicht). */
export async function ayarAc(hedef: AyarHedef, kanal?: string): Promise<boolean> {
  if (!pluginVar('KapBeniCihaz')) return false
  try { return !!(await KapBeniCihaz.ayarAc({ hedef, kanal })).acildi } catch { return false }
}

export interface AppSurum { surum: string; kod: number | null; kaynak: 'native' | 'build' | 'web' }
let _surum: AppSurum | null = null
/** App-Version: nativ aus App.getInfo() (versionName/versionCode), sonst Build-Variable; im Web die Web-Version. */
export async function appSurum(): Promise<AppSurum> {
  if (_surum) return _surum
  if (!IST_APP) return (_surum = { surum: __APP_VERSION__, kod: null, kaynak: 'web' })
  try {
    const { App } = await import('@capacitor/app')
    const i = await App.getInfo()
    const kod = parseInt(String(i.build), 10)
    return (_surum = { surum: i.version || APP_SURUM, kod: Number.isFinite(kod) ? kod : null, kaynak: 'native' })
  } catch {
    return (_surum = { surum: APP_SURUM, kod: null, kaynak: 'build' })
  }
}

/** Anonyme Installations-ID (beim ersten Start erzeugt, bleibt bis zur Deinstallation). */
const INSTALL_KEY = 'kb_install_id'
export function installId(): string {
  try {
    let v = localStorage.getItem(INSTALL_KEY)
    if (!v || !/^[A-Za-z0-9._:-]{8,64}$/.test(v)) {
      v = (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2, 12))
      localStorage.setItem(INSTALL_KEY, v)
    }
    return v
  } catch { return 'yok-' + Date.now().toString(36) }
}

/** „0.4.10“ gegen „0.4.4“ → 1 / 0 / -1 */
export function surumKarsilastir(a: string, b: string): number {
  const x = String(a).split('.').map((n) => parseInt(n, 10) || 0), y = String(b).split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1 }
  return 0
}

/** Handy-Browser (nicht App, nicht Desktop): 'android' | 'ios' | null */
export function mobilTarayici(): 'android' | 'ios' | null {
  if (IST_APP || typeof navigator === 'undefined') return null
  const ua = navigator.userAgent || ''
  if (/Android/i.test(ua) && /Mobile|Android/i.test(ua)) return 'android'
  if (/iPhone|iPod/i.test(ua)) return 'ios'
  // iPadOS meldet sich als Mac, hat aber Touch
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1)) return 'ios'
  return null
}
