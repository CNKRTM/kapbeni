// ════════════════════════════════════════════════════════════════════════════
//  Paket-/Kredi-Bestellungen (Etappe 1 Zahlung, 07.12.2026).
//
//  Kap Beni ist nur Plattform: Geld fließt hier ausschließlich für eigene Leistungen
//  (İlan-Pakete, Kredi) an Compendus. Kein Kauf zwischen Nutzern, keine Treuhand.
//
//  Seit Sitzung 21 (Süper İlan) zusätzlich kalem_tipi 'super' (ilan_id, super_fiyat_id) und
//  'super_kurumsal' (Kontingent) – Preis aus lib/superIlan.js, Verbuchung unten in odendiIsaretle().
//
//  Sitzung 24 (07.12.2026): kalem_tipi 'super_sepet' = Süper-Sammelkasse (mehrere İlanlar, eine Zahlung),
//  Zeilen in siparis_kalemleri (netto/kdv/tutar in Kuruş). Kopf zusätzlich netto_toplam, indirim_netto
//  (Belegrabatt/Kupon, seit 08.12.2026 aus lib/kupon.js), matrah, toplam_kurus. Verbuchung: alle Zeilen in EINER Transaktion.
//
//  Ablauf: hesapla() rechnet Beträge NUR aus der DB (paketler / kredi_paketleri /
//  paket_kuponlari) → olustur() legt Bestellung + Einwilligungen in einer Transaktion an →
//  routes/odeme.js startet iyzico → Callback → odendiIsaretle() verbucht genau einmal
//  (Abo bzw. Kredi-Gutschrift wie die frühere Gutschrift-Logik, Kupon zählt erst jetzt),
//  setzt fatura_durum='bekliyor' (Etappe 2 KolayBi holt dort ab).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const crypto = require('crypto');
const { pool } = require('../db/pool');

const SURE_DK = 30;   // offene Bestellung verfällt nach 30 min (iyzico-Token gilt ebenso lange)
const r2 = (n) => Math.round(Number(n) * 100) / 100;

// Rechtstexte, denen beim Kauf zugestimmt wird: Hash + Sürüm aus der ausgelieferten Datei
const METIN_DIR = '/opt/kapbeni/Kapbeni_Prod/src/src/pages/legal/metinler';
const BELGELER = { mesafeli_satis: 'mesafeli-satis.html', on_bilgilendirme: 'on-bilgilendirme.html' };
function belgeBilgi(belge) {
  try {
    const t = fs.readFileSync(`${METIN_DIR}/${BELGELER[belge]}`, 'utf8');
    const m = t.match(/Sürüm\s+([^·<]{1,40})/);
    return { surum: m ? m[1].trim() : null, hash: crypto.createHash('sha256').update(t).digest('hex') };
  } catch { return { surum: null, hash: null }; }
}

async function olay(db, siparisId, ad, detay = {}) {
  try { await db.query('INSERT INTO siparis_olaylari (siparis_id, olay, detay) VALUES ($1,$2,$3)', [siparisId, ad, detay]); }
  catch (e) { console.error('[siparis] olay', ad, e.message); }
}

/** Offene Bestellungen nach Fristablauf auf „basarisiz“ (Cron alle 5 min und beim Abruf). */
async function suresiDolanlar(db = pool) {
  const { rows } = await db.query(`UPDATE paket_siparisleri SET durum='basarisiz', durum_sebebi='sure_doldu', basarisiz_at=now(), updated_at=now()
     WHERE durum='beklemede' AND odeme_son_tarih < now() RETURNING id`);
  for (const r of rows) await olay(db, r.id, 'sure_doldu', { dk: SURE_DK });
  if (rows.length) await require('./kupon').serbestBirak(db, rows.map((r) => r.id)).catch((e) => console.error('[siparis] kupon', e.message));
  return rows.length;
}

class SiparisHata extends Error { constructor(msg, status = 400, ek = {}) { super(msg); this.status = status; this.ek = ek; } }

function tutarlar(listeBrutto, indirim, kdvOrani) {
  const toplam = r2(listeBrutto - indirim);
  const ara = r2(toplam / (1 + Number(kdvOrani) / 100));
  return { liste_fiyati: r2(listeBrutto), indirim: r2(indirim), toplam, ara_toplam: ara, kdv_orani: Number(kdvOrani), kdv_tutari: r2(toplam - ara) };
}

/**
 * Preis aus der DB. { kalem_tipi, paket|kredi, kupon, tutarlar, urun_adi, tur }
 * user = Zeile aus users. Wirft SiparisHata.
 */
async function hesapla(db, user, { paket_id, kredi_paket_id, kupon_kodu }, opt = {}) {
  const tur = user.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel';
  if (kredi_paket_id) {
    const k = (await db.query('SELECT * FROM kredi_paketleri WHERE id=$1 AND aktif', [Number(kredi_paket_id) || 0])).rows[0];
    if (!k) throw new SiparisHata('Kredi paketi bulunamadı.', 404);
    if (String(kupon_kodu || '').trim()) throw new (require('./kupon').KuponHata)('uygulanamaz');
    return { tur, kalem_tipi: 'kredi', kredi: k, kupon: null, urun_adi: `${Number(k.kredi_tutari).toLocaleString('tr-TR')} TL Kap Beni Kredi`,
      snapshot: { kredi_tutari: Number(k.kredi_tutari), fiyat: Number(k.fiyat) }, ...tutarlar(k.fiyat, 0, k.kdv_orani) };
  }
  const p = (await db.query('SELECT * FROM paketler WHERE id=$1 AND aktif=true', [Number(paket_id) || 0])).rows[0];
  if (!p) throw new SiparisHata('Paket bulunamadı.', 404);
  if (!(Number(p.fiyat) > 0)) throw new SiparisHata('Bu paket ücretsizdir, ödeme gerekmez.');
  if ((p.hesap_tipi || 'bireysel') !== tur)
    throw new SiparisHata(p.hesap_tipi === 'kurumsal' ? 'Kurumsal paketler yalnız kurumsal hesaplar içindir.' : 'Bu paket bireysel hesaplar içindir.', 403);
  // Paket 26-K: Kurumsal-Pakete erst nach gültiger VKN
  if (tur === 'kurumsal' && !require('./kurumsal').vknDurumu(user).ok) throw new SiparisHata(require('./kurumsal').VKN_MESAJ, 403);
  // Netto-Preise (fiyat_kdv_dahil=false) werden auf Brutto hochgerechnet
  const listeBrutto = p.fiyat_kdv_dahil === false ? r2(Number(p.fiyat) * (1 + Number(p.kdv_orani) / 100)) : Number(p.fiyat);
  // Kupon (08.12.2026, lib/kupon.js): Belegrabatt auf den NETTO-Listenpreis wie bei Süper.
  // Ohne Kupon bleibt der Brutto-Listenpreis der Anker (unverändert). Mit Kupon: matrah = netto − Rabatt,
  // kdv = matrah × Satz, toplam = matrah + kdv.
  let t = tutarlar(listeBrutto, 0, p.kdv_orani);
  let kupon = null; let kuponGorunum = null;
  const K = require('./kupon');
  if (K.kodTemiz(kupon_kodu)) {
    const KDV = require('./kdv');
    const nettoK = KDV.kurus(t.ara_toplam);
    const args = { kod: kupon_kodu, user, tur: 'paket', satirlar: [{ netto_kurus: nettoK, urun_kodu: `paket_${p.id}` }] };
    const r = opt.req ? await K.onizlemeKontrol(db, opt.req, args) : await K.hesapla(db, args);
    kupon = r.kupon; kuponGorunum = K.gorunum(r.kupon, r.indirimNettoKurus);
    const b = KDV.belge([{ netto_kurus: nettoK, kdv_kurus: KDV.kurus(t.kdv_tutari), tutar_kurus: KDV.kurus(listeBrutto) }],
      { indirimNettoKurus: r.indirimNettoKurus, oran: Number(p.kdv_orani) });
    t = { liste_fiyati: r2(listeBrutto), indirim: KDV.tl(KDV.kurus(listeBrutto) - b.toplam_kurus), toplam: KDV.tl(b.toplam_kurus),
      ara_toplam: KDV.tl(b.matrah_kurus), kdv_orani: Number(p.kdv_orani), kdv_tutari: KDV.tl(b.kdv_kurus),
      netto_toplam: KDV.tl(b.netto_toplam_kurus), indirim_netto: KDV.tl(b.indirim_netto_kurus), matrah: KDV.tl(b.matrah_kurus), toplam_kurus: b.toplam_kurus };
  }
  if (!(t.toplam > 0)) throw new SiparisHata('Kupon sonrası tutar 0 olamaz.');
  return { tur, kalem_tipi: 'paket', paket: p, kupon, kupon_gorunum: kuponGorunum, urun_adi: `Kap Beni ${p.isim}`,
    snapshot: { isim: p.isim, fiyat: Number(p.fiyat), fiyat_kdv_dahil: p.fiyat_kdv_dahil !== false, ilan_hakki: p.ilan_hakki, sure_gun: p.sure_gun, hesap_tipi: p.hesap_tipi }, ...t };
}

/**
 * Rechnungsangaben prüfen und normalisieren (Schnappschuss).
 * Fix 12: opt.kampanya (0-TL-Bestellung der Startaktion, keine Rechnung) → fehlende Angaben werden nicht verlangt.
 */
function faturaKontrol(user, f = {}, opt = {}) {
  const s = (v, n) => String(v ?? '').trim().slice(0, n);
  const k = user.hesap_tipi === 'kurumsal';
  // Leere Felder aus dem Konto ergänzen (Kurumsal: Firmenangaben)
  f = { ...f, unvan: f.unvan || (k ? user.firma_adi : ''), vkn: f.vkn || (k ? user.vkn : ''), vergi_dairesi: f.vergi_dairesi || (k ? user.vergi_dairesi : ''),
    adres: f.adres || (k ? user.ticari_adres : ''), il: f.il || user.sehir, ilce: f.ilce || user.ilce };
  const out = {
    fatura_ad_soyad: s(f.ad_soyad, 200) || s(`${user.ad || ''} ${user.soyad || ''}`, 200),
    fatura_unvan: s(f.unvan, 250) || null,
    fatura_vkn: s(f.vkn, 11).replace(/\D/g, '') || null,
    fatura_vergi_dairesi: s(f.vergi_dairesi, 120) || null,
    fatura_adres: s(f.adres, 500),
    fatura_il: s(f.il, 80),
    fatura_ilce: s(f.ilce, 80) || null,
    fatura_posta_kodu: s(f.posta_kodu, 10).replace(/\D/g, '') || null,
    fatura_eposta: s(user.email, 200),
    fatura_telefon: s(f.telefon || user.phone, 20) || null,
  };
  const eksik = [];
  if (user.hesap_tipi === 'kurumsal') {
    if (!out.fatura_unvan) eksik.push('unvan');
    const { vergiNoGecerli } = require('./dogrula');
    if (!out.fatura_vkn || !vergiNoGecerli(out.fatura_vkn)) eksik.push('vkn');
    if (!out.fatura_vergi_dairesi) eksik.push('vergi_dairesi');
  } else if (!out.fatura_ad_soyad) eksik.push('ad_soyad');
  if (out.fatura_adres.length < 5) eksik.push('adres');
  if (!out.fatura_il) eksik.push('il');
  if (eksik.length && !opt.kampanya) throw new SiparisHata('Fatura bilgileri eksik veya hatalı.', 400, { alanlar: eksik });
  if (eksik.includes('vkn')) out.fatura_vkn = null;   // Kampagne: ungültige VKN nicht speichern
  return out;
}

// K4 (Paket 26-G, Burak 08.12.2026): T.C./YKN auf der Rechnung ab Betrag nach Kupon ≥ Grenze (Sistem Ayarları,
// Standard 10.000 TL = Buraks „über 9.999“, gleiche Regel wie das Gateway: 422 earsiv_grenze_tckn). Nur Bireysel.
// Prüfziffer; hat das Konto eine geprüfte Nummer (tc_hmac), muss sie dazu passen. Klartext geht nur an das Gateway,
// gespeichert wird nur die Maske.
const TCKN_ZORUNLU = 'Bu tutardaki faturalar için T.C. kimlik no / YKN gereklidir.';
const TCKN_GECERSIZ = 'T.C. kimlik no / YKN geçerli değil.';
const TCKN_FARKLI = 'Bu numara kimlik doğrulamandaki numarayla eşleşmiyor.';
async function tcknKontrol(user, f = {}, toplam) {
  if (user.hesap_tipi === 'kurumsal') return null;
  const grenze = (await require('./siteAyar').faturaAyar(pool.query.bind(pool)).catch(() => null))?.tcknGrenze ?? require('./siteAyar').TCKN_GRENZE_STANDART;
  if (!(Number(toplam) >= grenze)) return null;
  const tc = String(f.tckn ?? '').replace(/\D/g, '');
  if (!tc) throw new SiparisHata(TCKN_ZORUNLU, 400, { alanlar: ['tckn'] });
  if (!require('./dogrula').tcknGecerli(tc) || tc === '11111111111') throw new SiparisHata(TCKN_GECERSIZ, 400, { alanlar: ['tckn'] });
  const u = (await pool.query('SELECT tc_hmac FROM users WHERE id=$1', [user.id])).rows[0];
  if (u?.tc_hmac && require('../services/tcDogrulama').hmac(tc) !== u.tc_hmac) throw new SiparisHata(TCKN_FARKLI, 400, { alanlar: ['tckn'] });
  return { tckn: tc, maske: '*********' + tc.slice(-2) };
}

/** Bestellung + Einwilligungen in einer Transaktion. */
async function olustur(user, h, fatura, { ip, userAgent, kaynak, mod, cayma = null }) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [s] } = await c.query(`INSERT INTO paket_siparisleri
      (user_id, musteri_no, tur, kalem_tipi, paket_id, kredi_paket_id, urun_adi, urun_snapshot, kupon_id, kupon_kodu,
       liste_fiyati, indirim, ara_toplam, kdv_orani, kdv_tutari, toplam, saglayici_mod, odeme_son_tarih,
       fatura_ad_soyad, fatura_unvan, fatura_vkn, fatura_vergi_dairesi, fatura_adres, fatura_il, fatura_ilce, fatura_posta_kodu,
       fatura_eposta, fatura_telefon, kaynak, ip, user_agent, test_verisi, super_fiyat_id, ilan_id, kampanya, saglayici)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now() + ($18 || ' minutes')::interval,
              $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36) RETURNING *`,
      [user.id, user.musteri_no || null, h.tur, h.kalem_tipi, h.paket?.id || null, h.kredi?.id || null, h.urun_adi, h.snapshot,
       h.kupon?.id || null, h.kupon?.kod || null, h.liste_fiyati, h.indirim, h.ara_toplam, h.kdv_orani, h.kdv_tutari, h.toplam, mod, String(SURE_DK),
       fatura.fatura_ad_soyad, fatura.fatura_unvan, fatura.fatura_vkn, fatura.fatura_vergi_dairesi, fatura.fatura_adres, fatura.fatura_il,
       fatura.fatura_ilce, fatura.fatura_posta_kodu, fatura.fatura_eposta, fatura.fatura_telefon, kaynak, ip || null,
       String(userAgent || '').slice(0, 500) || null, !!user.test_verisi, h.super?.id || null, h.ilan?.id || null, !!h.kampanya,
       // Fix 13: Bestellung der Startaktion läuft über keinen Zahlungsanbieter → saglayici 'kampanya' (Check in der DB)
       h.kampanya ? 'kampanya' : 'iyzico']);
    for (const belge of Object.keys(BELGELER)) {
      const b = belgeBilgi(belge);
      await c.query(`INSERT INTO siparis_onaylari (siparis_id, user_id, belge, belge_surum, belge_hash, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [s.id, user.id, belge, b.surum, b.hash, ip || null, String(userAgent || '').slice(0, 500) || null]);
    }
    // Fix 24: Pflicht-Zustimmung „Hizmetin hemen başlamasını onaylıyorum …“ als Nachweis (nur bei Kauf mit Betrag)
    if (cayma) await require('./caymaHakki').onayKaydet(c, s.id, user.id, { dil: cayma.dil, ip, userAgent });
    // Kopf-Beträge (Sitzung 24): Netto-Summe, Belegrabatt, Matrah, Toplam in Kuruş – auch bei Ein-Zeilen-Bestellungen
    const kdv = require('./kdv');
    await c.query(`UPDATE paket_siparisleri SET netto_toplam=$2, indirim_netto=$3, matrah=$4, toplam_kurus=$5 WHERE id=$1`,
      [s.id, h.netto_toplam ?? h.ara_toplam, h.indirim_netto ?? 0, h.matrah ?? h.ara_toplam, h.toplam_kurus ?? kdv.kurus(h.toplam)]);
    if (Array.isArray(h.kalemler)) {
      for (const k of h.kalemler) {
        await c.query(`INSERT INTO siparis_kalemleri (siparis_id, sira, kalem_tipi, ilan_id, super_fiyat_id, kod, ad, aciklama, adet, gun, faktor,
            netto_kurus, kdv_orani, kdv_kurus, tutar_kurus, snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [s.id, k.sira, k.kalem_tipi, k.ilan_id, k.super_fiyat_id, k.kod, k.ad, k.aciklama, k.adet, k.gun, k.faktor,
           k.netto_kurus, k.kdv_orani, k.kdv_kurus, k.tutar_kurus, k.snapshot]);
      }
      // Sicherung: Summe der Zeilen = Kopf (ohne Rabatt) – sonst lieber gar keine Bestellung
      const sum = h.kalemler.reduce((a, k) => a + k.tutar_kurus, 0);
      if (!(Number(h.indirim_netto || 0) > 0) && sum !== h.toplam_kurus) throw new Error('kalem toplamı tutmuyor');
      if (h.kampanya && h.toplam_kurus !== 0) throw new Error('kampanya toplamı 0 değil');
    }
    // Kupon: Reservierung in DIESER Transaktion (Limit ohne Wettlauf); scheitert sie, gibt es keine Bestellung
    if (h.kupon) await require('./kupon').rezerveEt(c, s, h);
    await olay(c, s.id, 'olusturuldu', { toplam: Number(s.toplam), kupon: s.kupon_kodu || null, indirim_netto: Number(h.indirim_netto || 0), kaynak, mod, kalem: Array.isArray(h.kalemler) ? h.kalemler.length : 1 });
    await c.query('COMMIT');
    return s;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/**
 * Erfolgreiche Zahlung genau einmal verbuchen. odeme = { paymentId, paymentTxId, paidPrice, taksit, paymentStatus }
 * Ergebnis: { art: 'verbucht'|'wiederholt'|'doppelt'|'eslesmedi', siparis }
 */
async function odendiIsaretle(siparisId, odeme, opt = {}) {
  const kampanya = !!opt.kampanya;   // Fix 12: 0-TL-Bestellung der Startaktion (ohne Zahlung, ohne Rechnung)
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [s] } = await c.query('SELECT * FROM paket_siparisleri WHERE id=$1 FOR UPDATE', [siparisId]);
    if (!s) { await c.query('ROLLBACK'); return { art: 'eslesmedi' }; }
    if (s.durum === 'odendi') {
      await c.query('COMMIT');
      const ayni = s.iyzico_payment_id && s.iyzico_payment_id === String(odeme.paymentId);
      if (!ayni) await olay(pool, s.id, 'ikinci_odeme', { paymentId: odeme.paymentId, onceki: s.iyzico_payment_id, not: 'Manuel kontrol: ikinci belastung' });
      return { art: ayni ? 'wiederholt' : 'doppelt', siparis: s };
    }
    // Verfallene Bestellung, deren Zahlung doch noch ankommt: Geld ist geflossen → trotzdem verbuchen
    if (kampanya && !(s.kampanya && Number(s.toplam) === 0)) { await c.query('ROLLBACK'); return { art: 'eslesmedi', siparis: s }; }
    const gec = s.durum === 'basarisiz' && s.durum_sebebi === 'sure_doldu';
    if (s.durum !== 'beklemede' && !gec) {
      await c.query('COMMIT');
      await olay(pool, s.id, 'eslesmeyen_odeme', { durum: s.durum, paymentId: odeme.paymentId, not: 'Ödeme alındı ama sipariş açık değil — manuel kontrol' });
      return { art: 'eslesmedi', siparis: s };
    }
    let abonelikId = null; let krediHareketId = null; let superUuid = null; const superDetay = {};
    if (s.kalem_tipi === 'super_sepet') {
      // Sammelkasse: jede Zeile in DIESER Transaktion setzen/verlängern. Wirft eine Zeile, rollt alles zurück
      // (nichts halb gebucht); die Zahlung bleibt dann offen und der Callback/Admin kann es erneut versuchen.
      const SI = require('./superIlan');
      const { rows: kl } = await c.query('SELECT * FROM siparis_kalemleri WHERE siparis_id=$1 ORDER BY sira FOR UPDATE', [s.id]);
      if (!kl.length) throw new Error('sipariş kalemleri yok');
      const sonuc = []; superDetay.super_uuids = [];
      for (const k of kl) {
        const u = k.ilan_id ? await SI.superUzat(c, k.ilan_id, k.gun, 'siparis', { siparisId: s.id, userId: s.user_id }) : null;
        if (u) {
          await c.query('UPDATE siparis_kalemleri SET uygulandi_at=now(), onceki_bitis=$2, yeni_bitis=$3 WHERE id=$1', [k.id, u.onceki, u.yeni]);
          superDetay.super_uuids.push(u.uuid);
          sonuc.push({ ilan_id: k.ilan_id, gun: k.gun, boost_bitis: u.yeni });
        } else sonuc.push({ ilan_id: k.ilan_id, ilan_yok: true, not: 'İlan yok — manuel kontrol / iade' });
      }
      superDetay.kalemler = sonuc;
    } else if (s.kalem_tipi === 'super') {
      // Süper İlan (Sitzung 21): setzen bzw. verlängern; İlan gelöscht → Geld ist trotzdem geflossen, manuell prüfen
      const SI = require('./superIlan');
      const gun = Number(s.urun_snapshot?.gun || 0);
      const u = s.ilan_id && gun > 0 ? await SI.superUzat(c, s.ilan_id, gun, 'siparis', { siparisId: s.id, userId: s.user_id }) : null;
      if (u) { superUuid = u.uuid; Object.assign(superDetay, { ilan_id: s.ilan_id, gun, boost_bitis: u.yeni, uzatma: !!u.onceki }); }
      else Object.assign(superDetay, { ilan_yok: true, not: 'Süper İlan uygulanamadı (ilan yok) — manuel kontrol / iade' });
    } else if (s.kalem_tipi === 'super_kurumsal') {
      const k = await require('./superIlan').kontingentAc(c, s);
      Object.assign(superDetay, { kontingent_id: k.id, birim: k.birim_toplam, bitis: k.bitis });
    } else if (s.kalem_tipi === 'paket') {
      // wie früher /abonelik/satin-al: Abo ab jetzt, Laufzeit sure_gun, İlan hakkı des Pakets
      const p = (await c.query('SELECT * FROM paketler WHERE id=$1', [s.paket_id])).rows[0];
      const snap = s.urun_snapshot || {};
      const sure = Number(p?.sure_gun ?? snap.sure_gun ?? 30); const hak = Number(p?.ilan_hakki ?? snap.ilan_hakki ?? 0);
      const { rows: [a] } = await c.query(`INSERT INTO abonelikler (kullanici_id, paket_id, bitis, ilan_hakki, ilan_hakki_kalan, kupon_kodu, odeme_tutari, siparis_id)
         VALUES ($1,$2, now() + ($3 || ' days')::interval, $4, $4, $5, $6, $7) RETURNING id`,
        [s.user_id, s.paket_id, String(sure), hak, s.kupon_kodu, Math.round(Number(s.toplam)), s.id]);
      abonelikId = a.id;
    } else {
      // wie früher /krediler/satin-al: Guthaben + Bewegung
      const kt = Number(s.urun_snapshot?.kredi_tutari || 0);
      await c.query('UPDATE users SET kredi_bakiye=COALESCE(kredi_bakiye,0)+$1 WHERE id=$2', [kt, s.user_id]);
      const { rows: [kh] } = await c.query(`INSERT INTO kredi_hareketler (user_id, tutar, tip, aciklama) VALUES ($1,$2,'satin-alma',$3) RETURNING id`,
        [s.user_id, kt, `${kt} TL kredi (${Number(s.toplam)} TL ödeme, ${s.siparis_no})`]);
      krediHareketId = kh.id;
    }
    // Kupon zählt erst jetzt (alle Kalem-Typen); auch bei verspäteter Zahlung nach Ablauf der Reservierung
    if (s.kupon_id) superDetay.kupon_sayildi = await require('./kupon').kullanildi(c, s.id);
    const { rows: [yeni] } = await c.query(`UPDATE paket_siparisleri SET durum='odendi', durum_sebebi=$2, odendi_at=now(), updated_at=now(),
        iyzico_payment_id=$3, iyzico_payment_tx_id=$4, iyzico_odeme_durumu=$5, odenen_tutar=$6, taksit=$7,
        abonelik_id=$8, kredi_hareket_id=$9, fatura_durum=$10
      WHERE id=$1 RETURNING *`,
      [s.id, kampanya ? 'kampanya' : gec ? 'gec_odeme' : null, String(odeme.paymentId || ''), odeme.paymentTxId || null, odeme.paymentStatus || 'SUCCESS',
       odeme.paidPrice != null ? Number(odeme.paidPrice) : null, odeme.taksit || null, abonelikId, krediHareketId,
       // Fix 12: Startaktion ohne Rechnung über 0 TL (Begründung im Bericht 27-fix12; Steuerberater bestätigen lassen)
       kampanya ? 'yok' : 'bekliyor']);
    await olay(c, s.id, kampanya ? 'kampanya_onay' : 'odendi', { paymentId: odeme.paymentId, tutar: Number(odeme.paidPrice), gec, kampanya, abonelik_id: abonelikId, kredi_hareket_id: krediHareketId, ...superDetay });
    await c.query('COMMIT');
    for (const uu of [superUuid, ...(superDetay.super_uuids || [])].filter(Boolean)) {
      try { await require('./meiliSync').syncListing(uu); } catch (e) { console.error('[siparis] meili', e.message); }
    }
    if (s.kalem_tipi === 'super_kurumsal') require('./firmaPaket').hemen(s.user_id);   // größere Anzeigengrenze sofort
    if (kampanya) return { art: 'verbucht', siparis: yeni };   // keine Rechnung, keine „Ödemeniz alındı“-Meldung (Ergebnis sieht der Kunde sofort)
    // Etappe 2: Rechnung (KolayBi) entkoppelt anstoßen – wirft nie, blockiert die Zahlung nie; Cron „fatura_kuyruk“ holt nach
    try { require('./fatura').kuyrugaAl(yeni.id); } catch (e) { console.error('[siparis] fatura kuyruk', e.message); }
    await odemeBildirimi(yeni, odeme);
    return { art: 'verbucht', siparis: yeni };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/** Fix-Paket 2 (E2E2 Befund 5): In-App-Bildirim + Push „Ödemeniz alındı“ nach verbuchter Zahlung.
 *  Genau einmal (odendiIsaretle verbucht nur einmal). Texte = Vorlagen in Kapbeni_Prod lib/bildirimMetin.ts
 *  (dort in der Nutzersprache angezeigt). Wirft nie – die Zahlung ist schon verbucht. */
const ODEME_METIN = {
  super: '{siparis} numaralı siparişiniz onaylandı. Süper İlan artık aktif.',
  super_sepet: '{siparis} numaralı siparişiniz onaylandı. Süper İlan artık aktif.',
  super_kurumsal: '{siparis} numaralı siparişiniz onaylandı. Süper İlan hakları hesabınıza tanımlandı.',
  kredi: '{siparis} numaralı siparişiniz onaylandı. Krediniz hesabınıza eklendi.',
  paket: '{siparis} numaralı siparişiniz onaylandı. Paketiniz hesabınıza tanımlandı.',
};
async function odemeBildirimi(s, odeme = {}) {
  try {
    const betrag = Number(odeme.paidPrice != null ? odeme.paidPrice : s.toplam);
    const tutar = betrag.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
    const vorlage = ODEME_METIN[s.kalem_tipi] || ODEME_METIN.paket;
    const superMi = String(s.kalem_tipi || '').startsWith('super') && s.kalem_tipi !== 'super_kurumsal';
    await require('./bildirim').gonder({ userId: s.user_id, tip: 'odeme', kaynakTip: 'siparis', kaynakId: s.id,
      baslik: `Ödemeniz alındı: ${tutar}`, icerik: vorlage.replace('{siparis}', s.siparis_no),
      link: superMi ? '/#/panel/ilanlarim' : '/#/panel/paketler',
      push: { tur: 'hesap', metin: { anahtar: superMi ? 'odeme_super' : 'odeme_alindi', p: { tutar, siparis: s.siparis_no } }, olay: `odeme:${s.id}` } });
    await olay(pool, s.id, 'odeme_bildirim', { kanal: 'uygulama' });
  } catch (e) { console.error('[siparis] bildirim', e.message); }
}

/** Fix 12: 0-TL-Bestellung der Startaktion sofort verbuchen (kein Gateway, keine Rechnung). */
const kampanyaTamamla = (siparisId) => odendiIsaretle(siparisId, { paymentId: 'KAMPANYA', paidPrice: 0, paymentStatus: 'KAMPANYA' }, { kampanya: true });

/** Fehlgeschlagene Zahlung vermerken (nur offene Bestellungen). */
async function basarisizIsaretle(siparisId, sebep, detay = {}) {
  const { rows } = await pool.query(`UPDATE paket_siparisleri SET durum='basarisiz', durum_sebebi=$2, basarisiz_at=now(), updated_at=now(),
      iyzico_odeme_durumu=COALESCE($3, iyzico_odeme_durumu) WHERE id=$1 AND durum='beklemede' RETURNING id`,
    [siparisId, String(sebep || 'odeme_basarisiz').slice(0, 300), detay.paymentStatus || null]);
  await olay(pool, siparisId, 'basarisiz', { sebep: String(sebep || '').slice(0, 300), ...detay, guncellendi: rows.length });
  if (rows.length) await require('./kupon').serbestBirak(pool, siparisId).catch((e) => console.error('[siparis] kupon', e.message));
}

/**
 * E4 (Fix-Paket 8a): Produktname strukturiert, damit die SPA ihn in der UI-Sprache baut (lib/urunAdi.ts).
 * urun_adi bleibt der gespeicherte türkische Text (Rechnung/Beleg = Rechtsdokument, unverändert).
 * ilan_no = einheitliche Nummer der Detailseite (ilanlar.ilan_no, E2); Rückfall Snapshot (Altbestand: ilan_numarasi).
 */
function urunYapi(s) {
  const sn = s.urun_snapshot || {};
  if (s.kalem_tipi === 'super') return { tip: 'super', gun: sn.gun ?? null, ilan_no: s.ilan_no_guncel || sn.ilan_no || null };
  if (s.kalem_tipi === 'super_kurumsal') return { tip: 'super_kurumsal', ad: sn.ad || null, birim: sn.birim ?? null, birim_gun: sn.birim_gun ?? null, gun: sn.gun ?? null };
  if (s.kalem_tipi === 'super_sepet') return { tip: 'super_sepet', adet: sn.adet ?? (Array.isArray(sn.kalemler) ? sn.kalemler.length : null) };
  return null;
}

/** Kundenansicht (ohne interne Kennungen). */
const kundeGorunum = (s) => ({
  urun: urunYapi(s),
  siparis_no: s.siparis_no, durum: s.durum, kalem_tipi: s.kalem_tipi, urun_adi: s.urun_adi, tur: s.tur, kampanya: !!s.kampanya,
  liste_fiyati: Number(s.liste_fiyati), indirim: Number(s.indirim), ara_toplam: Number(s.ara_toplam), kdv_orani: Number(s.kdv_orani),
  kdv_tutari: Number(s.kdv_tutari), toplam: Number(s.toplam), para_birimi: s.para_birimi, kupon_kodu: s.kupon_kodu,
  created_at: s.created_at, odendi_at: s.odendi_at, odeme_son_tarih: s.odeme_son_tarih,
  // Süper İlan: İlan und Tage bzw. Einheiten (nur bei kalem_tipi super/super_kurumsal)
  // Sammelkasse/Kopf (Sitzung 24): Netto-Summe, Belegrabatt, Matrah; Zeilen nur, wenn der Aufrufer sie anhängt (s.kalemler)
  netto_toplam: s.netto_toplam != null ? Number(s.netto_toplam) : null, indirim_netto: Number(s.indirim_netto || 0),
  matrah: s.matrah != null ? Number(s.matrah) : null,
  kalemler: Array.isArray(s.kalemler) ? s.kalemler.map((k) => ({ sira: k.sira, ilan_id: k.ilan_id, ilan_uuid: k.snapshot?.ilan_uuid || null,
    baslik: k.snapshot?.baslik || null, ad: k.ad, gun: k.gun, ilan_no: k.ilan_no_guncel || k.snapshot?.ilan_no || null, netto: k.netto_kurus / 100, kdv: k.kdv_kurus / 100, tutar: k.tutar_kurus / 100,
    boost_bitis: k.yeni_bitis || null })) : undefined,
  super: ['super', 'super_kurumsal'].includes(s.kalem_tipi) ? { kod: s.urun_snapshot?.kod || null, gun: s.urun_snapshot?.gun ?? null,
    birim: s.urun_snapshot?.birim ?? null, ilan_id: s.ilan_id || null, ilan_uuid: s.urun_snapshot?.ilan_uuid || null,
    boost_bitis: s.super_boost_bitis || null, kontingent_bitis: s.super_kontingent_bitis || null } : null,
  fatura_durum: s.fatura_durum, fatura_no: s.fatura_no, fatura_pdf: !!s.fatura_pdf_yol, sandbox: s.saglayici_mod !== 'live',
  sebep: s.durum === 'basarisiz' ? (s.durum_sebebi === 'sure_doldu' ? 'Ödeme süresi doldu.' : 'Ödeme tamamlanamadı.') : null,
});

module.exports = { SURE_DK, SiparisHata, hesapla, faturaKontrol, tcknKontrol, TCKN_ZORUNLU, TCKN_GECERSIZ, TCKN_FARKLI, olustur, odendiIsaretle, kampanyaTamamla, basarisizIsaretle, suresiDolanlar, olay, kundeGorunum, urunYapi, belgeBilgi, tutarlar };
