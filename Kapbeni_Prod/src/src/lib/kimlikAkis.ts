// ════════════════════════════════════════════════════════════════════════════
//  Kimlik-Ablauf in der Android-App (Sitzung 17, 04.12.2026, Burak):
//  - kimlikAppBaslat(): Code fürs eigene Konto holen und den nativen Ablauf starten.
//  - kimlikDemoBaslat(): Demo ohne Konto (nur Staging, 10× aufs Logo) – nichts wird gespeichert.
//  - useKimlikKontrol(): ist das Konto schon geprüft? (für den Kimlik-Knopf in der unteren Leiste;
//    der Knopf verschwindet, sobald die Prüfung erledigt ist).
//  Nach jedem Ablauf wird das Ereignis 'kb-kimlik-degisti' gesendet, damit sich alles neu lädt.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useState } from 'react'
import { ve } from '../api'
import { API_BASE, KapBeniKimlik, type KimlikSonuc } from './app'
import { telefonDogrulaIste, telefonGerekli } from './telefonDogrula'

export const KIMLIK_OLAY = 'kb-kimlik-degisti'
const olay = () => window.dispatchEvent(new Event(KIMLIK_OLAY))

/**
 * Code für die Kimlik-Prüfung holen. NetGSM OTP Stufe 2: Ist die Handynummer noch nicht per SMS-Code
 * bestätigt (409 TELEFON_DOGRULAMA), öffnet sich zuerst das GSM-Fenster; danach wird es einmal neu versucht.
 * Schließt der Nutzer das Fenster, endet der Ablauf still (Fehler mit code 'iptal', wie der native Abbruch).
 */
export async function kimlikKodAl(): Promise<{ kod: string; son: string }> {
  try {
    return await ve.post<{ kod: string; son: string }>('/kimlik/app/kod')
  } catch (e) {
    if (!telefonGerekli(e)) throw e
    const ok = await telefonDogrulaIste()
    if (!ok) throw Object.assign(new Error('iptal'), { code: 'iptal' })
    return await ve.post<{ kod: string; son: string }>('/kimlik/app/kod')
  }
}

export async function kimlikAppBaslat(): Promise<KimlikSonuc> {
  try {
    const r = await kimlikKodAl()
    return await KapBeniKimlik.baslat({ kod: r.kod, apiBase: API_BASE })
  } finally { olay() }
}

export async function kimlikDemoBaslat(): Promise<KimlikSonuc> {
  const r = await ve.post<{ kod: string }>('/kimlik/app/demo/kod')
  return KapBeniKimlik.baslat({ kod: r.kod, apiBase: API_BASE })
}

/** true = geprüft, false = nicht geprüft, null = unbekannt/nicht angemeldet */
export function useKimlikKontrol(angemeldet: boolean, kontoId: string = ''): { kontrolEdildi: boolean | null; yenile: () => void } {
  const [kontrolEdildi, setK] = useState<boolean | null>(null)
  const yenile = useCallback(() => {
    if (!angemeldet) { setK(null); return }
    // E2E-1 F8: geprüft = App-Kimlik-Kontrolle ODER Status „dogrulandi“ (z. B. Admin-Test-Schalter, künftige Wege)
    ve.get<{ kimlik_kontrol: unknown | null; tc_dogrulama_durumu?: string }>('/kimlik/app/durum')
      .then((d) => setK(!!d?.kimlik_kontrol || d?.tc_dogrulama_durumu === 'dogrulandi'))
      .catch(() => {})
  }, [angemeldet, kontoId])
  // E2E 26 F1: beim Kontowechsel das Ergebnis des vorherigen Kontos sofort verwerfen
  useEffect(() => { setK(null) }, [kontoId])
  useEffect(() => {
    yenile()
    window.addEventListener(KIMLIK_OLAY, yenile)
    return () => window.removeEventListener(KIMLIK_OLAY, yenile)
  }, [yenile])
  return { kontrolEdildi, yenile }
}
