// Burak 23.12.2026: Hinweisfenster „Kurumsal hesap“ (components/kb/FirmaModal.tsx) von überall öffnen.
//  - api/index.ts: Server meldet eine Grenze für Privatkonten ({ firma_oneri: true, kod, sinir })
//  - Bildirim/Push-Link /#/panel/genel?firma=1 (wie lib/satildiSoru.ts: gemerkt, einmal verbraucht)
//  - Hesabım › Ayarlar, İlan ver (Adet-Obergrenze)
export const FIRMA_OLAY = 'kb-firma-oneri'
export interface FirmaDetay { kod?: string; sinir?: number }
let merk: FirmaDetay | null = null

export function firmaOner(d: FirmaDetay = {}): void {
  merk = d
  try { window.dispatchEvent(new Event(FIRMA_OLAY)) } catch { /* alt */ }
}
/** Gemerkter Wunsch (verbraucht) – auch wenn das Fenster beim Ereignis noch nicht bereit war */
export function firmaAl(): FirmaDetay | null { const d = merk; merk = null; return d }
export function firmaPruefe(link: string | null | undefined): void {
  if (/#\/panel[^?]*\?(?:.*&)?firma=1\b/.test(String(link || ''))) firmaOner({ kod: 'BILDIRIM' })
}
