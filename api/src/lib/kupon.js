// ════════════════════════════════════════════════════════════════════════════
//  Kupon-System (08.12.2026, GO Burak; Bauplan uebergabe/24-audit-kupon-cankartim.md, Nachtrag 35).
//
//  Kap-Beni-Preise sind NETTO + 20 % KDV. Der Kupon ist deshalb ein BELEGRABATT auf die Netto-Summe:
//    Positionen bleiben beim vollen Listenpreis, Kopf: indirim_netto, matrah = Σ netto − indirim_netto,
//    kdv = matrah × 20 % (gerundet), toplam = matrah + kdv = iyzico-Betrag (lib/kdv.js belge()).
//    Beispiel 49/149/349 netto, 10 %: İskonto 54,70 · Matrah 492,30 · KDV 98,46 · Toplam 590,76.
//  Festbetrag (sabit), Höchstrabatt (max_indirim) und Mindestbetrag (min_tutar) sind ebenfalls NETTO.
//
//  Besser als Cankartim (Audit § 5):
//   - Server rechnet immer selbst (Preise aus der DB), ein ungültiger Kupon bricht die Bestellung ab.
//   - Nutzung zählt erst nach bestätigter Zahlung: beim Start nur Reservierung (kupon_kullanimlari
//     'rezerve', gilt bis odeme_son_tarih), Fehlschlag/Ablauf → 'iptal', Zahlung → 'kullanildi',
//     İade → 'iade' (Nutzung zurück). Limits zählen 'kullanildi' + noch gültige 'rezerve'.
//   - Limit ohne Wettlauf: Kupon-Zeile wird beim Reservieren gesperrt (FOR UPDATE), dann neu gezählt.
//   - Limit je Kunde (kisi_basi_limit), Höchstrabatt bei Prozent, Prozent 0,01–100 (DB-CHECK).
//   - Rate-Limit: 10 Prüfungen/Minute je Konto bzw. IP, nach 5 falschen Codes in 15 min Sperre.
//     „Gibt es nicht“ und „inaktiv“ haben dieselbe Meldung.
//   - Fehler als Code (kupon_hata) → Texte in 7 Sprachen im Frontend (lib/kupon.ts).
//  Bindung an Produkte: kapsam ('super' | 'super_kurumsal' | 'paket') + optional urun_kodlari
//  (super_fiyatlar.kod bzw. 'paket_<id>'). Kap Beni verkauft hier nur eigene Leistungen.
// ════════════════════════════════════════════════════════════════════════════
const { SiparisHata } = require('./paketSiparis');
const KDV = require('./kdv');

const KAPSAMLAR = ['super', 'super_kurumsal', 'paket'];
const MIN_MATRAH_KURUS = 100;   // nach Rabatt bleibt mindestens 1,00 TL netto (iyzico braucht einen Betrag > 0)

// Türkische Grundtexte (Rückfall; die Oberfläche übersetzt über kupon_hata)
const METIN = {
  kod_gerekli: 'Kupon kodu girin.',
  gecersiz: 'Geçersiz kupon kodu.',
  henuz_baslamadi: 'Bu kupon henüz geçerli değil.',
  suresi_doldu: 'Bu kuponun süresi dolmuş.',
  limit_doldu: 'Bu kuponun kullanım limiti dolmuş.',
  kisi_limiti: 'Bu kuponu kullanım hakkınız dolmuş.',
  min_tutar: 'Bu kupon için en az {tutar} (KDV hariç) tutarında alışveriş gerekir.',
  uygulanamaz: 'Bu kupon seçtiğiniz ürünlerde geçerli değil.',
  cok_deneme: 'Çok fazla kupon denemesi. Lütfen 15 dakika sonra tekrar deneyin.',
};

class KuponHata extends SiparisHata {
  constructor(kod, p = {}, status = 400) {
    const tutar = p.tutar != null ? `${Number(p.tutar).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺` : '';
    super(METIN[kod].replace('{tutar}', tutar), status, { kupon_hata: kod, ...p });
    this.kod = kod;
  }
}

const kodTemiz = (k) => String(k ?? '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 50);

/** Belegte Nutzungen (bezahlt + noch gültig reserviert), optional ohne eine Bestellung. */
async function belegt(db, kuponId, userId = null) {
  const { rows: [r] } = await db.query(`SELECT
      count(*) FILTER (WHERE durum='kullanildi' OR (durum='rezerve' AND son_tarih > now()))::int AS toplam,
      count(*) FILTER (WHERE user_id=$2 AND (durum='kullanildi' OR (durum='rezerve' AND son_tarih > now())))::int AS kisi
    FROM kupon_kullanimlari WHERE kupon_id=$1`, [kuponId, userId]);
  return r;
}

/**
 * Kupon prüfen und Rabatt rechnen (ohne zu schreiben).
 * satirlar = [{ netto_kurus, urun_kodu }] (volle Listenpreise), tur = 'super' | 'super_kurumsal' | 'paket'.
 * → { kupon, indirimNettoKurus, uygunNettoKurus } · wirft KuponHata.
 */
async function hesapla(db, { kod, user, tur, satirlar }) {
  const k = kodTemiz(kod);
  if (!k) throw new KuponHata('kod_gerekli');
  const kupon = (await db.query('SELECT * FROM paket_kuponlari WHERE upper(kod)=$1', [k])).rows[0];
  if (!kupon || !kupon.aktif) throw new KuponHata('gecersiz');
  const simdi = Date.now();
  if (kupon.baslangic && new Date(kupon.baslangic).getTime() > simdi) throw new KuponHata('henuz_baslamadi');
  if (kupon.gecerlilik_bitis && new Date(kupon.gecerlilik_bitis).getTime() <= simdi) throw new KuponHata('suresi_doldu');
  if (!(kupon.kapsam || []).includes(tur)) throw new KuponHata('uygulanamaz');
  const b = await belegt(db, kupon.id, user?.id || null);
  if (kupon.kullanim_limiti && b.toplam >= kupon.kullanim_limiti) throw new KuponHata('limit_doldu');
  if (kupon.kisi_basi_limit && user?.id && b.kisi >= kupon.kisi_basi_limit) throw new KuponHata('kisi_limiti');
  const toplamNetto = satirlar.reduce((a, s) => a + s.netto_kurus, 0);
  if (kupon.min_tutar != null && toplamNetto < KDV.kurus(kupon.min_tutar)) throw new KuponHata('min_tutar', { tutar: Number(kupon.min_tutar) });
  const kodlar = kupon.urun_kodlari || [];
  const uygun = kodlar.length ? satirlar.filter((s) => kodlar.includes(s.urun_kodu)) : satirlar;
  const uygunNetto = uygun.reduce((a, s) => a + s.netto_kurus, 0);
  if (!(uygunNetto > 0)) throw new KuponHata('uygulanamaz');
  let ind = kupon.indirim_tipi === 'yuzde'
    ? Math.round(Number(((uygunNetto * Number(kupon.indirim_degeri)) / 100).toFixed(6)))
    : KDV.kurus(kupon.indirim_degeri);
  if (kupon.max_indirim != null) ind = Math.min(ind, KDV.kurus(kupon.max_indirim));
  ind = Math.min(ind, uygunNetto, Math.max(0, toplamNetto - MIN_MATRAH_KURUS));
  if (!(ind > 0)) throw new KuponHata('uygulanamaz');
  return { kupon, indirimNettoKurus: ind, uygunNettoKurus: uygunNetto };
}

/** Öffentliche Kurzform für die Oberfläche (keine Limits/Zähler nach außen). */
const gorunum = (kupon, indirimNettoKurus) => kupon ? ({
  kod: kupon.kod, tip: kupon.indirim_tipi, deger: Number(kupon.indirim_degeri),
  max_indirim: kupon.max_indirim != null ? Number(kupon.max_indirim) : null, indirim_netto: KDV.tl(indirimNettoKurus || 0),
}) : null;

// ── Rate-Limit / Fehlversuche ───────────────────────────────────────────────
/** Vor jeder Code-Prüfung aus der Oberfläche. Wirft KuponHata('cok_deneme', …, 429). */
async function denemeKontrol(db, userId, ip) {
  const { rows: [r] } = await db.query(`SELECT
      count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS dakika,
      count(*) FILTER (WHERE NOT basarili AND created_at > now() - interval '15 minutes')::int AS hatali
    FROM kupon_denemeleri WHERE (user_id=$1 OR ($2::text IS NOT NULL AND ip=$2)) AND created_at > now() - interval '15 minutes'`,
  [userId || null, ip || null]);
  if (r.dakika >= 10 || r.hatali >= 5) throw new KuponHata('cok_deneme', {}, 429);
}
async function denemeKaydet(db, userId, ip, basarili) {
  try {
    await db.query('INSERT INTO kupon_denemeleri (user_id, ip, basarili) VALUES ($1,$2,$3)', [userId || null, ip || null, !!basarili]);
    // Alte Zeilen gelegentlich wegräumen (Protokoll, keine Geschäftsdaten)
    if (Math.random() < 0.02) await db.query(`DELETE FROM kupon_denemeleri WHERE created_at < now() - interval '2 days'`);
  } catch (e) { console.error('[kupon] deneme', e.message); }
}

/**
 * Prüfung aus der Oberfläche (Vorschau): Rate-Limit + hesapla() + Protokoll.
 * Nur Fehler, die auf einen falschen/erratenen Code deuten, zählen als Fehlversuch.
 */
async function onizlemeKontrol(db, req, args) {
  const { istemciIp } = require('./olay');
  const ip = istemciIp(req);
  await denemeKontrol(db, req.user?.id, ip);
  try {
    const r = await hesapla(db, args);
    await denemeKaydet(db, req.user?.id, ip, true);
    return r;
  } catch (e) {
    if (e instanceof KuponHata) await denemeKaydet(db, req.user?.id, ip, !['gecersiz', 'kod_gerekli'].includes(e.kod));
    throw e;
  }
}

// ── Reservierung / Verbrauch / Freigabe / İade ──────────────────────────────
/**
 * In der Bestell-Transaktion c (paketSiparis.olustur): Kupon sperren, Limits neu zählen, reservieren.
 * Wirft KuponHata → ROLLBACK (keine Bestellung).
 */
async function rezerveEt(c, siparis, h) {
  if (!h.kupon) return;
  const { rows: [k] } = await c.query('SELECT * FROM paket_kuponlari WHERE id=$1 FOR UPDATE', [h.kupon.id]);
  if (!k || !k.aktif) throw new KuponHata('gecersiz');
  const b = await belegt(c, k.id, siparis.user_id);
  if (k.kullanim_limiti && b.toplam >= k.kullanim_limiti) throw new KuponHata('limit_doldu');
  if (k.kisi_basi_limit && b.kisi >= k.kisi_basi_limit) throw new KuponHata('kisi_limiti');
  await c.query(`INSERT INTO kupon_kullanimlari (kupon_id, siparis_id, user_id, durum, indirim_netto, indirim_brutto, son_tarih, test_verisi)
     VALUES ($1,$2,$3,'rezerve',$4,$5,$6,$7)`,
  [k.id, siparis.id, siparis.user_id, h.indirim_netto ?? 0, h.indirim ?? 0, siparis.odeme_son_tarih, !!siparis.test_verisi]);
}

/** Nach bestätigter Zahlung (in der Transaktion von odendiIsaretle). Auch eine verfallene Reservierung zählt (Geld ist geflossen). */
async function kullanildi(c, siparisId) {
  const { rows } = await c.query(`UPDATE kupon_kullanimlari SET durum='kullanildi', kullanildi_at=now(), iptal_at=NULL
     WHERE siparis_id=$1 AND durum IN ('rezerve','iptal') RETURNING kupon_id`, [siparisId]);
  for (const r of rows) await c.query('UPDATE paket_kuponlari SET kullanim_sayisi=kullanim_sayisi+1, updated_at=now() WHERE id=$1', [r.kupon_id]);
  return rows.length;
}

/** Fehlschlag/Ablauf: Reservierung freigeben (idempotent). */
async function serbestBirak(db, siparisIds) {
  const ids = (Array.isArray(siparisIds) ? siparisIds : [siparisIds]).filter(Boolean);
  if (!ids.length) return 0;
  const { rowCount } = await db.query(`UPDATE kupon_kullanimlari SET durum='iptal', iptal_at=now()
     WHERE siparis_id = ANY($1::int[]) AND durum='rezerve'`, [ids]);
  return rowCount;
}

/** İade: Nutzung zurückgeben (in der Transaktion von lib/iade.js). */
async function iadeEt(c, siparisId) {
  const { rows } = await c.query(`UPDATE kupon_kullanimlari SET durum='iade', iptal_at=now()
     WHERE siparis_id=$1 AND durum='kullanildi' RETURNING kupon_id`, [siparisId]);
  for (const r of rows) await c.query('UPDATE paket_kuponlari SET kullanim_sayisi=GREATEST(0, kullanim_sayisi-1), updated_at=now() WHERE id=$1', [r.kupon_id]);
  return rows.length;
}

module.exports = { KAPSAMLAR, METIN, KuponHata, kodTemiz, hesapla, gorunum, onizlemeKontrol, denemeKontrol, denemeKaydet,
  rezerveEt, kullanildi, serbestBirak, iadeEt, belegt, MIN_MATRAH_KURUS };
