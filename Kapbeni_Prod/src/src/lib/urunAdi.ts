// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a (E4, 10.12.2026): Produktname einer Bestellung in der UI-Sprache.
//  Die API liefert neben urun_adi (gespeicherter türkischer Text, Rechnung bleibt Türkisch)
//  das strukturierte Feld urun (lib/paketSiparis.js urunYapi):
//    { tip:'super', gun, ilan_no } | { tip:'super_kurumsal', birim, birim_gun, gun } | { tip:'super_sepet', adet } | null
//  Ohne urun (andere Bestellarten, ältere API) bleibt es beim gespeicherten urun_adi.
//  Texte in i18n/<dil>/fix8a_server.ts.
// ════════════════════════════════════════════════════════════════════════════
import { t } from './dil'

export interface UrunYapi { tip?: string; gun?: number | null; ilan_no?: number | string | null; birim?: number | null; birim_gun?: number | null; adet?: number | null }

export function urunAdi(s: { urun_adi?: string | null; urun?: UrunYapi | null } | null | undefined): string {
  const u = s?.urun
  if (u?.tip === 'super' && u.gun) {
    return u.ilan_no != null && u.ilan_no !== ''
      ? t('Kap Beni Süper İlan {g} gün (İlan No {no})', { g: u.gun, no: String(u.ilan_no) })
      : t('Kap Beni Süper İlan {g} gün', { g: u.gun })
  }
  if (u?.tip === 'super_kurumsal' && u.birim && u.birim_gun && u.gun) {
    return t('Kap Beni Kurumsal Süper paketi ({b} × {bg} gün Süper İlan, {g} gün geçerli)', { b: u.birim, bg: u.birim_gun, g: u.gun })
  }
  if (u?.tip === 'super_sepet' && u.adet) return t('Kap Beni Süper İlan ({n} ilan)', { n: u.adet })
  return s?.urun_adi || ''
}
