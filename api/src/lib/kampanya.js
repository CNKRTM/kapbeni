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
//
//  Fix 13 (10.12.2026): Eine aktive Aktion hat IMMER ein Enddatum (Standard Start + 3 Monate).
//   1. DB-Trigger trg_kampanya_bitis (Migration 20261210_fix13_kampanya.sql) schreibt Start/Ende fest, sobald der
//      Schalter auf '1' steht und ein Datum fehlt – egal ob Admin, API oder SQL.
//   2. durum() leitet beim Lesen zusätzlich ein Ende ab, falls der Trigger umgangen wurde (z. B. COPY/Restore):
//      Anker = Start, sonst der Zeitpunkt, an dem der Schalter gesetzt wurde (site_ayarlari.guncelleme). Der Anker
//      ist fest, damit sich das Ende nicht täglich verschiebt.
//
//  Fix 14 (10.12.2026, Burak): Der Schalter steuert auch die Anzeige. Aktion aktiv → Süper-/Kurumsal-Preise in Web
//   und App ausgegraut (Normalpreis klein „Kampanya sonrası …“ erkennbar, kein Streichpreis), prominent der Hinweis
//   „Yeni kullanıcılar için ücretsiz“ mit Enddatum. Gilt inhaltlich für ALLE Konten (beim Start sind alle neu),
//   keine Einschränkung auf das Registrierungsdatum (offene Frage an Burak).
// ════════════════════════════════════════════════════════════════════════════
const { pool } = require('../db/pool');

const ANAHTAR = ['kampanya_ucretsiz_acik', 'kampanya_ucretsiz_baslangic', 'kampanya_ucretsiz_bitis', 'kampanya_super_max_aktif', 'kdv_orani'];
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const MAX_AKTIF_STD = 5;
const KDV_STD = 20;
const STANDART_AY = 3;   // Fix 13: Standardlaufzeit einer Aktion ohne Enddatum (Monate)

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
  const { rows } = await db.query('SELECT anahtar, deger, guncelleme FROM site_ayarlari WHERE anahtar = ANY($1)', [ANAHTAR]);
  const o = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  // Fix 13: Zeitpunkt des Einschaltens (Anker für ein abgeleitetes Ende, siehe Kopf)
  const ac = rows.find((r) => r.anahtar === 'kampanya_ucretsiz_acik');
  Object.defineProperty(o, '_acik_zaman', { value: ac?.guncelleme || null, enumerable: false });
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
  let bit = TARIH.test(o.kampanya_ucretsiz_bitis || '') ? o.kampanya_ucretsiz_bitis : null;
  // Fix 13: aktive Aktion ohne Ende → Ende ableiten (Start bzw. Einschaltzeitpunkt + 3 Monate)
  let bitisTuretildi = false;
  if (acik && !bit) {
    const anker = bas || (o._acik_zaman ? bugun(new Date(o._acik_zaman)) : bugun(simdi));
    bit = ayEkle(anker, STANDART_AY); bitisTuretildi = true;
  }
  const h = bugun(simdi);
  let d = 'kapali';
  if (acik) d = bas && h < bas ? 'bekliyor' : bit && h > bit ? 'bitti' : 'aktif';
  const m = parseInt(o.kampanya_super_max_aktif, 10);
  return { acik, baslangic: bas, bitis: bit, bitis_turetildi: bitisTuretildi, aktif: d === 'aktif', durum: d, max_aktif: Number.isFinite(m) && m >= 1 && m <= 100 ? m : MAX_AKTIF_STD };
}

/** Fix 14 (10.12.2026, Burak): Kennung des Hinweistexts in der Aktion (Oberfläche: „Yeni kullanıcılar için ücretsiz“). */
const HINWEIS = 'yeni_kullanicilar_ucretsiz';

/**
 * Öffentliche Form für /api/super/fiyatlar (nur was die Oberfläche braucht).
 * Fix 14: Anzeige-Flags – solange die Aktion aktiv ist, blendet die Oberfläche die Preise dezent aus
 * (fiyat_gizli: grau, klein „Kampanya sonrası …“, kein Streichpreis) und zeigt den Hinweis `hinweis`
 * mit dem Enddatum klein darunter. Schalter aus oder Ende erreicht → beides weg, Preise normal.
 */
const oeffentlich = (k) => ({
  aktif: !!k.aktif,
  bitis: k.aktif ? k.bitis : null,
  fiyat_gizli: !!k.aktif,
  hinweis: k.aktif ? HINWEIS : null,
});

module.exports = { HINWEIS, ANAHTAR, TARIH, MAX_AKTIF_STD, KDV_STD, STANDART_AY, bugun, ayEkle, ayarlar, onbellekSil, kdvOrani, durum, oeffentlich };
