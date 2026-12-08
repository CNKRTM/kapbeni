// ════════════════════════════════════════════════════════════════════════════
//  Handynummer per SMS-Code bestätigen, von überall aus (NetGSM OTP Stufe 2, 08.12.2026).
//  Die API verlangt die Bestätigung vor der Kimlik-Prüfung (POST /kimlik/app/kod → 409
//  kod 'TELEFON_DOGRULAMA'). telefonDogrulaIste() öffnet das GSM-Fenster (App.tsx hört auf das
//  Ereignis) und liefert true, sobald die Nummer bestätigt ist, sonst false (geschlossen).
// ════════════════════════════════════════════════════════════════════════════
export const TELEFON_DOGRULA_OLAY = 'kb-telefon-dogrula'
export interface TelefonDogrulaIstek { bitti: (ok: boolean) => void }

export function telefonDogrulaIste(): Promise<boolean> {
  return new Promise((bitti) => {
    window.dispatchEvent(new CustomEvent<TelefonDogrulaIstek>(TELEFON_DOGRULA_OLAY, { detail: { bitti } }))
  })
}

/** Ist das ein „erst Telefon bestätigen“-Fehler der API? */
export const telefonGerekli = (e: unknown): boolean => (e as { kod?: string } | null)?.kod === 'TELEFON_DOGRULAMA'
