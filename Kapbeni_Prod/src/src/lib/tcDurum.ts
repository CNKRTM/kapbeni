// ════════════════════════════════════════════════════════════════════════════
//  Kimlik-Status (Stufe D1, Paket A P14) — eine Quelle für alle Anzeigen (Hesabım, İlan ver,
//  Satıcı-Box, Satıcı-Profil). Der Server liefert `tc_dogrulama_durumu`
//  ('yok' | 'bekliyor' | 'dogrulandi' | 'hatali'). Seit Paket A zählt nur 'dogrulandi'
//  (Chip-Prüfung in der App); alles andere = „Kimlik doğrulama bekliyor“. Die T.C. selbst
//  geht nie an den Browser.
// ════════════════════════════════════════════════════════════════════════════
export type TcDurum = 'yok' | 'bekliyor' | 'dogrulandi' | 'hatali'

/** Status aus einem Nutzerobjekt (/auth/ben). */
export function tcDurumu(u: any): TcDurum {
  const d = u?.tc_dogrulama_durumu
  if (d === 'yok' || d === 'bekliyor' || d === 'dogrulandi' || d === 'hatali') return d
  return u?.tc_dogrulandi ? 'dogrulandi' : 'yok'
}

/** Darf der Nutzer veröffentlichen? Nur mit geprüfter Kimlik (oder wenn der Server die Pflicht abgeschaltet hat). */
export const kimlikTamamMi = (u: any) => tcDurumu(u) === 'dogrulandi' || u?.tc_zorunlu === false

/** Kurztext für Abzeichen/Status. */
export const TC_METIN: Record<TcDurum, string> = {
  yok: 'Kimlik doğrulama bekliyor',
  bekliyor: 'Kimlik doğrulama bekliyor',
  dogrulandi: 'Kimliğin doğrulandı ✓',
  hatali: 'Kimlik doğrulanamadı',
}
