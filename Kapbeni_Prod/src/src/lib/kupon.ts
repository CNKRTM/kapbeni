// ════════════════════════════════════════════════════════════════════════════
//  Kupon (08.12.2026) – Fehlertexte je Code und Formatierung. Der Server (api/src/lib/kupon.js)
//  liefert bei einem ungültigen Kupon { hata, kupon_hata, tutar? }; die Oberfläche übersetzt über den
//  Code (Schlüssel = türkischer Text, Übersetzungen in i18n/<dil>/kupon.ts). Rabatt ist ein
//  Belegrabatt auf die Netto-Summe (KDV hariç); die Beträge rechnet immer der Server.
// ════════════════════════════════════════════════════════════════════════════
import { t } from './dil'

export interface KuponBilgi { kod: string; tip: 'yuzde' | 'sabit'; deger: number; max_indirim: number | null; indirim_netto: number }

const HATA: Record<string, string> = {
  kod_gerekli: 'Kupon kodu girin.',
  gecersiz: 'Geçersiz kupon kodu.',
  henuz_baslamadi: 'Bu kupon henüz geçerli değil.',
  suresi_doldu: 'Bu kuponun süresi dolmuş.',
  limit_doldu: 'Bu kuponun kullanım limiti dolmuş.',
  kisi_limiti: 'Bu kuponu kullanım hakkınız dolmuş.',
  min_tutar: 'Bu kupon için en az {tutar} (KDV hariç) tutarında alışveriş gerekir.',
  uygulanamaz: 'Bu kupon seçtiğiniz ürünlerde geçerli değil.',
  cok_deneme: 'Çok fazla kupon denemesi. Lütfen 15 dakika sonra tekrar deneyin.',
}

/** Ist der Fehler ein Kupon-Fehler? → übersetzter Text, sonst null. */
export function kuponHataMetni(e: any, para: (n: number) => string): string | null {
  const d = e?.daten
  const kod = d?.kupon_hata
  if (!kod || !HATA[kod]) return null
  return t(HATA[kod], { tutar: d?.tutar != null ? para(Number(d.tutar)) : '' })
}

/** Kurzform „%10“ bzw. „50 ₺ (KDV hariç)“ für den grünen Kasten. */
export function kuponDeger(k: KuponBilgi, para: (n: number) => string): string {
  return k.tip === 'yuzde' ? `%${Number(k.deger).toLocaleString()}` : t('{tutar} (KDV hariç)', { tutar: para(k.deger) })
}
