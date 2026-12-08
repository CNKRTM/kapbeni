// ════════════════════════════════════════════════════════════════════════════
//  SMS-Code automatisch übernehmen (App 0.7.1 / Web v1.98, 08.12.2026).
//  - Android-App: natives Plugin „KapBeniSms“ (mobil/…/KapBeniSmsPlugin.kt)
//      1. SMS Retriever API – vollautomatisch, ohne Berechtigung; SMS muss den App-Hash enthalten
//      2. Rückfall SMS User Consent API – Android fragt einmal „İzin ver“
//    Keine READ_SMS-Berechtigung (Google-Play-Regeln).
//  - Browser (Chrome Android): WebOTP navigator.credentials.get({ otp }) – SMS endet mit
//    „@kapbeni.com #123456“. Die Android-WebView der App kann kein WebOTP, dort gilt das Plugin.
//  - iOS/sonstige: autocomplete="one-time-code" in OtpGiris (Tastatur schlägt den Code vor).
//  smsOtomatikHazirla() vor dem Senden aufrufen (Lauschen beginnt vor Eintreffen der SMS),
//  smsKodBekle() in OtpGiris: ruft den Rückruf mit dem Code, liefert eine Abmeldefunktion.
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'
import { IST_APP } from './app'

interface KapBeniSmsPlugin {
  baslat(): Promise<{ retriever: boolean; izin: boolean }>
  durdur(): Promise<void>
  hash(): Promise<{ hashler: string[] }>
  addListener(olay: 'kod', cb: (d: { kod: string; kaynak: 'retriever' | 'izin' }) => void): Promise<{ remove: () => Promise<void> }>
}
export const KapBeniSms = registerPlugin<KapBeniSmsPlugin>('KapBeniSms')

/** Plugin vorhanden? (App 0.7.0 und älter haben es nicht – dann nur Tastatur-Autofill) */
const pluginVar = (): boolean => IST_APP && !!window.Capacitor?.isPluginAvailable?.('KapBeniSms')

/** Lauschen starten, bevor die SMS angefordert wird. Fehler werden still ignoriert. */
export function smsOtomatikHazirla(): void {
  if (pluginVar()) KapBeniSms.baslat().catch(() => {})
}

/**
 * Auf den Code warten. cb bekommt den 6-stelligen Code (App: Plugin, Browser: WebOTP).
 * Rückgabe: Abmelden (beim Schließen der Maske / neuem Code).
 */
export function smsKodBekle(cb: (kod: string) => void): () => void {
  let aus = false
  if (pluginVar()) {
    let abmelden: (() => void) | null = null
    KapBeniSms.addListener('kod', (d) => { if (!aus && /^\d{6}$/.test(d?.kod || '')) cb(d.kod) })
      .then((h) => { if (aus) h.remove().catch(() => {}); else abmelden = () => { h.remove().catch(() => {}) } })
      .catch(() => {})
    KapBeniSms.baslat().catch(() => {})
    return () => { aus = true; abmelden?.(); KapBeniSms.durdur().catch(() => {}) }
  }
  // WebOTP (nur sichere Seite, Chrome Android). Abbruch per AbortController.
  if (!IST_APP && typeof window !== 'undefined' && 'OTPCredential' in window && navigator.credentials) {
    const ac = new AbortController()
    ;(navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions) as Promise<(Credential & { code?: string }) | null>)
      .then((c) => { const kod = (c?.code || '').replace(/\D/g, ''); if (!aus && kod.length === 6) cb(kod) })
      .catch(() => {})
    return () => { aus = true; ac.abort() }
  }
  return () => { aus = true }
}
