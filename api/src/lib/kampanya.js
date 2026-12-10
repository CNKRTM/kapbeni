// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 12 (10.12.2026, Burak): Startaktion „İlk 3 ay ücretsiz“ und KDV-Satz als Ayar.
//
//  site_ayarlari:
//   kampanya_ucretsiz_acik        '1' | '0'  (Schalter im Admin › Süper İlan › Fiyatlar, Standard AUS)
//   kampanya_ucretsiz_baslangic   'YYYY-MM-DD' (leer = sofort)    – Kalendertage Europe/Istanbul
//   kampanya_ucretsiz_bitis       'YYYY-MM-DD' (leer = offen; einschließlich dieses Tages)
//   kampanya_super_max_aktif      gleichzeitig aktive Gratis-Süper je Konto (Missbrauchsschutz, Standard 5)
//   kdv_orani                     KDV-Satz in % für Süper-Preise (Standard 20)
//
//  Während der Aktion kosten Süper İlan und Kurumsal-Kontingente 0 TL: Bestellung mit kampanya=true,
//  ohne Gateway und ohne Rechnung (lib/paketSiparis.js kampanyaTamamla). Die Oberfläche zeigt den
//  Normalpreis und den Hinweis „Kampanya: ücretsiz (… tarihine kadar)“ – kein Streichpreis, keine Prozentangabe.
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');

const ANAHTAR = ['kampanya_ucretsiz_acik', 'kampanya_ucretsiz_baslangic', 'kampanya_ucretsiz_bitis', 'kampanya_super_max_aktif', 'kdv_orani'];
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const MAX_AKTIF_STD = 5;
const KDV_STD = 20;

/** Heutiges Datum in der Türkei als 'YYYY-MM-DD' (sv-SE liefert ISO-Form). */
const bugun = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });

/** 'YYYY-MM-DD' + n Monate (Monatsende sauber: 30.11. + 3 = 28./29.02.) */
function ayEkle(tarih, n) {
  const [y, m, g] = tarih.split('-').map(Number);
  const z = new Date(Date.UTC(y, m - 1 + n, 1));
  const son = new Date(Date.UTC(z.getUTCFullYear(), z.getUTCMonth() + 1, 0)).getUTCDate();
  z.setUTCDate(Math.min(g, son));
  return z.toISOString().slice(0, 10);
}

let _c = null; let _t = 0;
async function ayarlar(db = pool, { frisch = false } = {}) {
  if (!frisch && _c && Date.now() - _t < 10000) return _c;
  const { rows } = await db.query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [ANAHTAR]);
  const o = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  _c = o; _t = Date.now();
  return o;
}
const onbellekSil = () => { _c = null; };

/** KDV-Satz (Ayar, 0–50), sonst 20. */
async function kdvOrani(db = pool) {
  const n = Number((await ayarlar(db).catch(() => ({}))).kdv_orani);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : KDV_STD;
}

/**
 * Zustand der Aktion → { acik, baslangic, bitis, aktif, durum: 'kapali'|'bekliyor'|'aktif'|'bitti', max_aktif }
 * aktif = Schalter an UND heute im Zeitraum.
 */
async function durum(db = pool, { simdi = new Date(), frisch = false } = {}) {
  const o = await ayarlar(db, { frisch }).catch(() => ({}));
  const acik = o.kampanya_ucretsiz_acik === '1';
  const bas = TARIH.test(o.kampanya_ucretsiz_baslangic || '') ? o.kampanya_ucretsiz_baslangic : null;
  const bit = TARIH.test(o.kampanya_ucretsiz_bitis || '') ? o.kampanya_ucretsiz_bitis : null;
  const h = bugun(simdi);
  let d = 'kapali';
  if (acik) d = bas && h < bas ? 'bekliyor' : bit && h > bit ? 'bitti' : 'aktif';
  const m = parseInt(o.kampanya_super_max_aktif, 10);
  return { acik, baslangic: bas, bitis: bit, aktif: d === 'aktif', durum: d, max_aktif: Number.isFinite(m) && m >= 1 && m <= 100 ? m : MAX_AKTIF_STD };
}

/** Öffentliche Form für /api/super/fiyatlar (nur was die Oberfläche braucht). */
const oeffentlich = (k) => ({ aktif: !!k.aktif, bitis: k.aktif ? k.bitis : null });

module.exports = { ANAHTAR, TARIH, MAX_AKTIF_STD, KDV_STD, bugun, ayEkle, ayarlar, onbellekSil, kdvOrani, durum, oeffentlich };
