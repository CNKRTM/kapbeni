// ════════════════════════════════════════════════════════════════════════════
//  T.C.-Status (Stufe D1) — eine Quelle für alle Anzeigen (Kayıt, Hesabım, İlan ver,
//  Satıcı-Box, Satıcı-Profil). Der Server liefert `tc_dogrulama_durumu`
//  ('yok' | 'bekliyor' | 'dogrulandi' | 'hatali'). Prüfziffer allein = 'bekliyor',
//  nie „doğrulandı“.
// ════════════════════════════════════════════════════════════════════════════
export type TcDurum = 'yok' | 'bekliyor' | 'dogrulandi' | 'hatali'

/** Status aus einem Nutzerobjekt (/auth/ben), mit Rückfall für ältere Antworten. */
export function tcDurumu(u: any): TcDurum {
  const d = u?.tc_dogrulama_durumu
  if (d === 'yok' || d === 'bekliyor' || d === 'dogrulandi' || d === 'hatali') return d
  return (u?.tc_kayitli || u?.tc_maske) ? 'bekliyor' : 'yok'
}

export const tcKayitliMi = (d: TcDurum) => d === 'bekliyor' || d === 'dogrulandi'

/** Kurztext für Abzeichen/Status. */
export const TC_METIN: Record<TcDurum, string> = {
  yok: 'Henüz eklenmedi',
  bekliyor: 'T.C. kimlik bilgisi girildi · doğrulama bekliyor',
  dogrulandi: 'T.C. kimlik doğrulandı',
  hatali: 'T.C. kimlik doğrulanamadı',
}

/** Erklärung (Tooltip/Hinweis) zum Status „bekliyor“. */
export const TC_BEKLIYOR_ACIKLAMA =
  'Numara kontrol haneleriyle denetlendi. Resmî kayıtla eşleştirme henüz yapılmadığı için durum „doğrulama bekliyor“ olarak görünür.'
