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

export const KIMLIK_OLAY = 'kb-kimlik-degisti'
const olay = () => window.dispatchEvent(new Event(KIMLIK_OLAY))

export async function kimlikAppBaslat(): Promise<KimlikSonuc> {
  try {
    const r = await ve.post<{ kod: string }>('/kimlik/app/kod')
    return await KapBeniKimlik.baslat({ kod: r.kod, apiBase: API_BASE })
  } finally { olay() }
}

export async function kimlikDemoBaslat(): Promise<KimlikSonuc> {
  const r = await ve.post<{ kod: string }>('/kimlik/app/demo/kod')
  return KapBeniKimlik.baslat({ kod: r.kod, apiBase: API_BASE })
}

/** true = geprüft, false = nicht geprüft, null = unbekannt/nicht angemeldet */
export function useKimlikKontrol(angemeldet: boolean): { kontrolEdildi: boolean | null; yenile: () => void } {
  const [kontrolEdildi, setK] = useState<boolean | null>(null)
  const yenile = useCallback(() => {
    if (!angemeldet) { setK(null); return }
    // E2E-1 F8: geprüft = App-Kimlik-Kontrolle ODER Status „dogrulandi“ (z. B. Admin-Test-Schalter, künftige Wege)
    ve.get<{ kimlik_kontrol: unknown | null; tc_dogrulama_durumu?: string }>('/kimlik/app/durum')
      .then((d) => setK(!!d?.kimlik_kontrol || d?.tc_dogrulama_durumu === 'dogrulandi'))
      .catch(() => {})
  }, [angemeldet])
  useEffect(() => {
    yenile()
    window.addEventListener(KIMLIK_OLAY, yenile)
    return () => window.removeEventListener(KIMLIK_OLAY, yenile)
  }, [yenile])
  return { kontrolEdildi, yenile }
}
