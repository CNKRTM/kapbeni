// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Kundenliste und Kundenakte (Auftragssammlung A, G, H, L; v1.25/v1.26).
//  Eingebunden aus server.js: require('./musteri')(app, { db, adminAuth, … }).
//
//  Kundennummer = users.musteri_no (KP-JJJJ-NNNNNNN) ist der Schluessel in der
//  Adresse (#/musteri/<no>/<reiter>). AKTİF = letztes Inserat (auch archiviert)
//  in den letzten 28 Tagen. Abzeichenfarbe: kurumsal gelb, k rot, e blau, sonst grau.
//  Inseratsbilder kommen direkt aus dem Inserat (ilan_fotograflar.url), beendete
//  Inserate aus dem Archiv (signierte Adresse, siehe server.js arsivZeile).
// ════════════════════════════════════════════════════════════════════════════
const { telefonNormalize, vknGecerli } = require('../api/src/lib/dogrula');

const ASKIDA = ['askida', 'banli', 'banlı', 'parked'];
const GEHEIM = ['password_hash', 'reset_token', 'reset_token_exp', 'email_dogrulama_token', 'telefon_otp', 'otp_expires_at', 'tc_no_hash', 'tc_hmac', 'tc_dogrulama_referans', 'token_version'];
const OLAY_TUR = {
  giris: 'giris', giris_basarisiz: 'giris', kayit: 'hesap', ilan_olustur: 'ilan', ilan_duzenle: 'ilan', ilan_sil: 'ilan', ilan_kaldirildi: 'ilan',
  ilan_reddedildi: 'ilan', ilan_satildi: 'ilan', ilan_pasif: 'ilan', ilan_yeniden: 'ilan', ilan_satis_geri: 'ilan', kurumsal_gecis: 'hesap', ticari_itiraz: 'hesap', mesaj: 'mesaj', teklif: 'teklif', teklif_alindi: 'teklif', sikayet: 'sikayet', belge: 'belge',
  hesap_silme_talebi: 'hesap', hesap_silme_iptal: 'hesap', hesap_anonim: 'hesap', hesap_askiya: 'hesap', hesap_aktif: 'hesap',
  // E2E2: neuere Ereignisse (v1.51–v1.55) bekamen sonst den Rohschlüssel als Titel
  sifre_sifirlama_talebi: 'hesap', sifre_yenilendi: 'hesap', sifre_degisti: 'hesap', degerlendirme: 'guven', engelle: 'guven', engel_kaldir: 'guven',
  siparis_iptal: 'finans',
};
const OLAY_AD = {
  giris: 'Giriş', giris_basarisiz: 'Başarısız giriş', kayit: 'Kayıt oldu', ilan_olustur: 'İlan oluşturdu', ilan_duzenle: 'İlan düzenledi',
  ilan_sil: 'İlanı sildi', ilan_kaldirildi: 'İlan kaldırıldı (admin)', ilan_reddedildi: 'İlan reddedildi', ilan_satildi: 'Satıldı olarak işaretledi', ilan_pasif: 'Yayından kaldırdı', ilan_yeniden: 'Yeniden yayınladı', ilan_satis_geri: 'Satışı geri aldı (alıcı vazgeçti)', kurumsal_gecis: 'Kurumsal hesaba geçti', ticari_itiraz: 'Ticari satış incelemesi istedi', mesaj: 'Mesaj gönderdi',
  teklif: 'Teklif verdi', teklif_alindi: 'Teklif aldı', sikayet: 'Şikayet etti', belge: 'Belge', hesap_silme_talebi: 'Hesap silme talebi',
  hesap_silme_iptal: 'Silme talebi iptal', hesap_anonim: 'Hesap anonimleştirildi', hesap_askiya: 'Hesap askıya alındı', hesap_aktif: 'Askı kaldırıldı',
  sifre_sifirlama_talebi: 'Şifre sıfırlama istedi', sifre_yenilendi: 'Şifreyi bağlantıyla yeniledi', sifre_degisti: 'Şifresini değiştirdi',
  degerlendirme: 'Değerlendirme yaptı', engelle: 'Bir kullanıcıyı engelledi', engel_kaldir: 'Engeli kaldırdı',
  siparis_iptal: 'Siparişini iptal etti (hesaptan)',
};
const hesapDurum = (u) => u.durum === 'silindi' ? 'silindi' : u.durum === 'silme_bekliyor' ? 'silme_bekliyor' : ASKIDA.includes(u.durum) ? 'askida' : 'aktif';
const temizle = (u) => { const o = { ...u }; GEHEIM.forEach((k) => delete o[k]); o.tc_kayitli = ['bekliyor', 'dogrulandi'].includes(u.tc_dogrulama_durumu) || !!(u.tc_no_hash || u.tc_hmac); return o; };
const SIRALA = {
  no: 'musteri_no', ad: "lower(COALESCE(NULLIF(firma_adi,''), ad || ' ' || COALESCE(soyad,'')))", kayit: 'created_at',
  son_giris: 'son_giris', son_ilan: 'son_ilan', ilan: 'ilan_sayisi',
};

const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const BELGE_DIR = process.env.BELGE_DIR || '/var/www/kapbeni/belgeler';   // gleich wie api/src/routes/isletme.js
const belgeLink = (req, id) => 'belge/dosya/' + id + '?t=' + encodeURIComponent(
  jwt.sign({ k: 'belge', id: String(id), sid: req.admin.sid, aid: req.admin.id }, process.env.JWT_SECRET, { expiresIn: '30m' }));

module.exports = function musteriRouten(app, { db, adminAuth, auditAdmin, clientIp, arsivZeile, olayLib, Y }) {
  const q = (sql, p) => db.query(sql, p);
  const fehler = (res, e, wo) => { console.error(`[musteri/${wo}]`, e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); };
  async function kunde(no) {
    const { rows } = await q('SELECT * FROM users WHERE musteri_no=$1', [String(no || '').slice(0, 20)]);
    return rows[0] || null;
  }
  // Eine Route je Kunde: 404, wenn die Nummer unbekannt ist.
  const mitKunde = (fn) => async (req, res) => {
    try { const u = await kunde(req.params.no); if (!u) return res.status(404).json({ hata: 'Müşteri bulunamadı' }); await fn(req, res, u); }
    catch (e) { fehler(res, e, req.path.split('/').pop()); }
  };

  // ── LISTE (serverseitig: Suche, Filter, Sortierung, Seiten) ──────────────
  const LISTE_BASIS = `
    SELECT u.id, u.musteri_no, u.ad, u.soyad, u.email, u.phone, u.hesap_tipi, u.firma_adi, u.vkn, u.cinsiyet, u.durum, u.ban_sebebi,
           u.test_verisi, u.created_at, u.silinme_istegi, u.silindi_at, u.kurumsal_onaylandi, u.kayitli_satici, u.sehir, u.ilce,
           u.tc_dogrulama_durumu, u.kimlik_belge_turu, (u.telefon_dogrulanan IS NOT NULL AND u.telefon_dogrulanan = u.phone) AS gsm_dogrulandi,
           GREATEST((SELECT max(created_at) FROM ilanlar WHERE user_id=u.id), (SELECT max(ilan_created_at) FROM ilan_arsiv WHERE user_id=u.id)) AS son_ilan,
           (SELECT count(*) FROM ilanlar WHERE user_id=u.id)::int AS ilan_sayisi,
           COALESCE((SELECT max(created_at) FROM musteri_olaylari WHERE user_id=u.id AND olay='giris'),
                    (SELECT max(giris_tarihi) FROM kullanici_girisler WHERE user_id=u.id AND basarili IS NOT FALSE)) AS son_giris
      FROM users u`;
  app.get('/admin/api/musteriler', adminAuth, async (req, res) => {
    try {
      const w = [], p = [];
      const par = (v) => { p.push(v); return '$' + p.length; };
      const s = String(req.query.q || '').trim().slice(0, 100);
      if (s) {
        if (/^[0-9a-f:.]+$/i.test(s) && /[.:]/.test(s) && s.length >= 4) {
          const x = par(s + '%');
          w.push(`(id IN (SELECT user_id FROM musteri_olaylari WHERE ip LIKE ${x}) OR id IN (SELECT user_id FROM kullanici_girisler WHERE ip_adresi LIKE ${x}))`);
        } else {
          const l = par('%' + s + '%');
          const teile = [`musteri_no ILIKE ${l}`, `(ad || ' ' || COALESCE(soyad,'')) ILIKE ${l}`, `firma_adi ILIKE ${l}`, `email ILIKE ${l}`];
          const ziffern = s.replace(/\D/g, '');
          const tel = telefonNormalize(s);
          if (tel) teile.push(`phone = ${par(tel)}`);
          if (ziffern.length >= 4) { teile.push(`regexp_replace(COALESCE(phone,''),'\\D','','g') LIKE ${par('%' + ziffern + '%')}`); teile.push(`vkn LIKE ${par(ziffern + '%')}`); }
          w.push('(' + teile.join(' OR ') + ')');
        }
      }
      const tip = String(req.query.tip || '');
      if (tip === 'bireysel') w.push("COALESCE(hesap_tipi,'bireysel') <> 'kurumsal'");
      if (tip === 'kurumsal') w.push("hesap_tipi = 'kurumsal'");
      if (tip === 'kurumsal_onay') w.push("hesap_tipi = 'kurumsal' AND kayitli_satici IS NOT TRUE");
      // Paket 26-K: Kurumsal ohne gültige VKN (leer oder falsche Länge; Prüfziffer prüft die Akte) und Kimlik-Filter
      if (tip === 'vkn_bekliyor') w.push("hesap_tipi = 'kurumsal' AND (vkn IS NULL OR vkn !~ '^([0-9]{10}|[0-9]{11})$')");
      const kd = String(req.query.kimlik || '');
      if (kd === 'dogrulandi') w.push("tc_dogrulama_durumu = 'dogrulandi'");
      if (kd === 'bekliyor') w.push("tc_dogrulama_durumu IS DISTINCT FROM 'dogrulandi'");   // E2E2: keine Freigabe mehr, nur Kayıtlı ja/nein
      const d = String(req.query.durum || '');
      if (d === 'aktif') w.push("durum='aktif' AND son_ilan > NOW() - interval '28 days'");
      if (d === 'aktif_degil') w.push("durum='aktif' AND (son_ilan IS NULL OR son_ilan <= NOW() - interval '28 days')");
      if (d === 'silme_bekliyor' || d === 'silindi') w.push(`durum = ${par(d)}`);
      if (d === 'askida') w.push(`durum = ANY(${par(ASKIDA)}::text[])`);
      const t = String(req.query.test ?? '');
      if (t === '0') w.push('test_verisi IS NOT TRUE');
      if (t === '1') w.push('test_verisi IS TRUE');
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.bas || '')) w.push(`created_at >= ${par(req.query.bas)}::date`);
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.bit || '')) w.push(`created_at < ${par(req.query.bit)}::date + 1`);
      const sira = SIRALA[req.query.sirala] || 'created_at';
      const yon = req.query.yon === 'asc' ? 'ASC' : 'DESC';
      const limit = Math.min(100, Math.max(5, parseInt(req.query.limit, 10) || 25));
      const sayfa = Math.max(1, parseInt(req.query.sayfa, 10) || 1);
      const { rows } = await q(`WITH x AS (${LISTE_BASIS})
        SELECT *, (son_ilan > NOW() - interval '28 days') AS aktif_28, count(*) OVER()::int AS toplam
          FROM x ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
         ORDER BY ${sira} ${yon} NULLS LAST, id DESC LIMIT ${limit} OFFSET ${(sayfa - 1) * limit}`, p);
      const testW = t === '0' ? 'WHERE test_verisi IS NOT TRUE' : t === '1' ? 'WHERE test_verisi IS TRUE' : '';
      const kpi = (await q(`WITH x AS (${LISTE_BASIS}) SELECT count(*)::int toplam,
          count(*) FILTER (WHERE durum='aktif' AND son_ilan > NOW()-interval '28 days')::int aktif,
          count(*) FILTER (WHERE durum='aktif' AND (son_ilan IS NULL OR son_ilan <= NOW()-interval '28 days'))::int aktif_degil,
          count(*) FILTER (WHERE durum='silme_bekliyor')::int silme_bekliyor, count(*) FILTER (WHERE durum='silindi')::int silindi,
          count(*) FILTER (WHERE durum = ANY($1::text[]))::int askida, count(*) FILTER (WHERE hesap_tipi='kurumsal')::int kurumsal,
          count(*) FILTER (WHERE hesap_tipi='kurumsal' AND kayitli_satici IS NOT TRUE)::int kurumsal_onay,
          count(*) FILTER (WHERE test_verisi)::int test FROM x ${testW}`, [ASKIDA])).rows[0];
      res.json({ satirlar: rows.map((r) => { const { toplam, ...o } = r; return { ...o, hesap_durum: hesapDurum(r) }; }),
        toplam: rows[0]?.toplam || 0, sayfa, limit, kpi });
    } catch (e) { fehler(res, e, 'liste'); }
  });

  // Alte Adresse #/kullanicilar/<id> -> Kundennummer
  app.get('/admin/api/musteri-no/:id(\\d+)', adminAuth, async (req, res) => {
    const r = (await q('SELECT musteri_no FROM users WHERE id=$1', [req.params.id])).rows[0];
    r ? res.json(r) : res.status(404).json({ hata: 'Müşteri bulunamadı' });
  });

  // ── AKTE: Kopf, Kennzahlen, Gewerbe, Verteilung ──────────────────────────
  app.get('/admin/api/musteriler/:no', adminAuth, mitKunde(async (req, res, u) => {
    const id = u.id;
    // Lesezugriff auf personenbezogene Daten protokollieren (C1), nicht jede Liste
    if (Y) Y.adminLog(req, { olay: 'musteri.goruntule', hedefTip: 'musteri', hedefId: u.musteri_no, hedefOzet: u.musteri_no });
    const one = async (sql, p = [id]) => (await q(sql, p)).rows[0];
    const [il, ar, son, mes, tek, sik, kyc, abo, kat, giris] = await Promise.all([
      one(`SELECT count(*)::int toplam, count(*) FILTER (WHERE ilan_durum='aktif')::int aktif, count(*) FILTER (WHERE ilan_durum='satildi')::int satildi,
             count(*) FILTER (WHERE ilan_durum='moderasyonda')::int moderasyonda, round(avg(ai_score))::int ai_ort FROM ilanlar WHERE user_id=$1`),
      one(`SELECT count(DISTINCT ilan_uuid)::int n FROM ilan_arsiv WHERE user_id=$1 AND grund <> 'reddedildi'`),
      one(`SELECT GREATEST((SELECT max(created_at) FROM ilanlar WHERE user_id=$1), (SELECT max(ilan_created_at) FROM ilan_arsiv WHERE user_id=$1)) AS son_ilan`),
      one(`SELECT count(*)::int n, count(*) FILTER (WHERE tehlikeli)::int riskli,
             (SELECT count(*)::int FROM konusmalar WHERE alici_id=$1 OR satici_id=$1) konusma FROM mesajlar WHERE gonderen_id=$1`),
      one(`SELECT count(*) FILTER (WHERE alici_id=$1)::int verilen, count(*) FILTER (WHERE satici_id=$1)::int alinan,
             count(*) FILTER (WHERE status='kabul')::int kabul FROM teklifler WHERE alici_id=$1 OR satici_id=$1`),
      one(`SELECT count(*) FILTER (WHERE s.sikayet_eden=$1)::int eden,
             count(*) FILTER (WHERE s.ilan_uuid IN (SELECT uuid FROM ilanlar WHERE user_id=$1 UNION SELECT ilan_uuid FROM ilan_arsiv WHERE user_id=$1))::int hakkinda,
             count(*) FILTER (WHERE COALESCE(s.durum,'beklemede') IN ('beklemede','acik','yeni') AND s.ilan_uuid IN (SELECT uuid FROM ilanlar WHERE user_id=$1))::int acik
             FROM sikayet s`),
      one('SELECT id, durum, created_at FROM kyc_results WHERE user_id=$1 ORDER BY id DESC LIMIT 1'),
      one(`SELECT a.bitis, p.isim FROM abonelikler a JOIN paketler p ON p.id=a.paket_id WHERE a.kullanici_id=$1 AND a.durum='aktif' ORDER BY a.bitis DESC NULLS LAST LIMIT 1`).catch(() => null),
      q(`SELECT COALESCE(pp.ad, p.ad, k.ad, 'Kategori yok') AS k, count(*)::int n FROM (
            SELECT kategori_id FROM ilanlar WHERE user_id=$1
            UNION ALL SELECT kategori_id FROM ilan_arsiv a WHERE user_id=$1 AND grund <> 'reddedildi' AND NOT EXISTS (SELECT 1 FROM ilanlar WHERE uuid=a.ilan_uuid)
          ) x LEFT JOIN kategoriler k ON k.id=x.kategori_id LEFT JOIN kategoriler p ON p.id=k.parent_id LEFT JOIN kategoriler pp ON pp.id=p.parent_id
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, [id]).then((r) => r.rows),
      one(`SELECT max(created_at) AS son, count(DISTINCT ip)::int ipler FROM musteri_olaylari WHERE user_id=$1 AND olay='giris'`),
    ]);
    const sonIlan = son.son_ilan ? new Date(son.son_ilan) : null;
    const gun = sonIlan ? Math.floor((Date.now() - sonIlan) / 864e5) : null;
    const silmeKalan = u.durum === 'silme_bekliyor' && u.silinme_istegi
      ? Math.max(0, 30 - Math.floor((Date.now() - new Date(u.silinme_istegi)) / 864e5)) : null;
    res.json({
      musteri: temizle(u), hesap_durum: hesapDurum(u), aktif: gun != null && gun <= 28, son_ilan: sonIlan, son_ilan_gun: gun,
      silme_kalan_gun: silmeKalan, vkn_gecerli: u.vkn ? vknGecerli(u.vkn) : null,
      // Paket 26-K: drei Häkchen Kimlik / GSM / VKN mit Dokumenttyp und Prüfweg
      dogrulama: require('../api/src/lib/kimlikZorunlu').dogrulamaOzeti(u),
      kpi: { ilan: il, arsiv: ar.n, mesaj: mes, teklif: tek, sikayet: sik, giris },
      kyc: kyc || null, paket: abo || null, kategoriler: kat,
    });
  }));

  // ── İLANLAR (aktuelle direkt aus dem Inserat, beendete aus dem Archiv) ────
  async function ilanVerileri(id) {
    const { rows: il } = await q(`SELECT i.id, i.uuid, i.ilan_no, i.ilan_numarasi, i.baslik, i.fiyat, i.durum, i.ilan_durum, i.yayin_durum, i.sehir, i.ilce,
        i.ai_score, i.ai_karar, i.ai_not, i.created_at, i.updated_at, i.goruntulenme, i.sikayet_sayisi, i.video_url, k.ad AS kategori_ad, p.ad AS ust_kategori,
        (SELECT json_agg(url ORDER BY sira, id) FROM ilan_fotograflar WHERE ilan_id=i.id) AS fotolar,
        (SELECT v.deger FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id AND t.alan_adi='marka' LIMIT 1) AS marka
      FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id LEFT JOIN kategoriler p ON p.id=k.parent_id
      WHERE i.user_id=$1 ORDER BY i.created_at DESC`, [id]);
    const { rows: ar } = await q(`SELECT * FROM ilan_arsiv WHERE user_id=$1 ORDER BY created_at DESC`, [id]);
    return { il, ar };
  }
  app.get('/admin/api/musteriler/:no/ilanlar', adminAuth, mitKunde(async (req, res, u) => {
    const { il, ar } = await ilanVerileri(u.id);
    res.json({ ilanlar: il, arsiv: ar.map((a) => arsivZeile(req, a)) });
  }));

  // ── ZEITLEISTE ───────────────────────────────────────────────────────────
  app.get('/admin/api/musteriler/:no/zaman', adminAuth, mitKunde(async (req, res, u) => {
    const id = u.id;
    const { rows: ev } = await q('SELECT * FROM musteri_olaylari WHERE user_id=$1 ORDER BY created_at DESC LIMIT 600', [id]);
    const { il, ar } = await ilanVerileri(id);
    const ilanMap = new Map(il.map((x) => [String(x.uuid), x]));
    const arMap = new Map(); ar.forEach((a) => { if (!arMap.has(String(a.ilan_uuid))) arMap.set(String(a.ilan_uuid), arsivZeile(req, a)); });
    const ilanKurz = (uuid) => {
      const x = ilanMap.get(String(uuid));
      if (x) return { uuid: x.uuid, baslik: x.baslik, fiyat: x.fiyat, kategori: [x.ust_kategori, x.kategori_ad].filter(Boolean).join(' › '), durum: x.ilan_durum,
        marka: x.marka, zustand: x.durum, foto: (x.fotolar || [])[0] || null, ai: x.ai_score, arsiv: false };
      const a = arMap.get(String(uuid));
      if (a) return { uuid: a.ilan_uuid, baslik: a.baslik, fiyat: a.fiyat, kategori: a.kategori_ad, durum: a.grund, marka: a.marka, zustand: a.durum,
        foto: (a.bilder || [])[0]?.url || null, arsiv: true, arsiv_id: a.id };
      return null;
    };
    const mesajIds = ev.filter((e) => e.olay === 'mesaj' && /^\d+$/.test(e.hedef_id || '')).map((e) => +e.hedef_id);
    const mesajMap = new Map((await q(`SELECT m.id, m.metin, m.tehlikeli, m.tehlike_turu, i.baslik FROM mesajlar m JOIN konusmalar k ON k.id=m.konusma_id
        LEFT JOIN ilanlar i ON i.id=k.ilan_id WHERE m.id = ANY($1::int[])`, [mesajIds])).rows.map((m) => [String(m.id), m]));
    const teklifMap = new Map((await q(`SELECT t.id, t.teklif_fiyat, t.status, i.baslik, i.uuid FROM teklifler t LEFT JOIN ilanlar i ON i.id=t.ilan_id
        WHERE t.alici_id=$1 OR t.satici_id=$1`, [id])).rows.map((t) => [String(t.id), t]));
    const eintrag = (e) => {
      const o = { zaman: e.created_at, olay: e.olay, tur: OLAY_TUR[e.olay] || 'hesap', ad: OLAY_AD[e.olay] || e.olay, ip: e.ip, sehir: e.sehir, ulke: e.ulke,
        isp: e.isp, cihaz: e.cihaz, tarayici: e.tarayici, os: e.os, detay: e.detay || {} };
      if (o.tur === 'ilan' || o.tur === 'sikayet') o.ilan = ilanKurz(e.hedef_id);
      if (e.olay === 'mesaj') o.mesaj = mesajMap.get(String(e.hedef_id)) || null;
      if (e.olay === 'teklif') o.teklif = teklifMap.get(String(e.hedef_id)) || null;
      return o;
    };
    const liste = ev.map(eintrag);
    // Ergaenzungen ohne Ereigniszeile: aeltere Inserate, erhaltene Gebote, Kontovorgaenge aus audit_log
    const mitEreignis = new Set(ev.filter((e) => e.olay === 'ilan_olustur').map((e) => String(e.hedef_id)));
    for (const x of il) if (!mitEreignis.has(String(x.uuid)))
      liste.push({ zaman: x.created_at, olay: 'ilan_olustur', tur: 'ilan', ad: OLAY_AD.ilan_olustur, ilan: ilanKurz(x.uuid), detay: { kaynak: 'ilanlar' } });
    for (const t of teklifMap.values()) {
      const r = (await q('SELECT alici_id, satici_id, created_at FROM teklifler WHERE id=$1', [t.id])).rows[0];
      if (r && r.satici_id === id) liste.push({ zaman: r.created_at, olay: 'teklif_alindi', tur: 'teklif', ad: OLAY_AD.teklif_alindi, teklif: t, detay: {} });
    }
    const { rows: au } = await q(`SELECT olay, created_at, detay, ip_adresi FROM audit_log
        WHERE (user_id=$1 AND olay IN ('hesap.silme_iptal','hesap.anonimlestirildi'))
           OR (hedef_tip='user' AND hedef_id=$1 AND kaynak='admin' AND olay LIKE 'user.%') ORDER BY created_at DESC LIMIT 100`, [id]);
    const AU = { 'hesap.silme_iptal': 'hesap_silme_iptal', 'hesap.anonimlestirildi': 'hesap_anonim' };
    for (const a of au) {
      const olay = AU[a.olay] || (/askida|ban|park/.test(a.olay) ? 'hesap_askiya' : /aktif/.test(a.olay) ? 'hesap_aktif' : null);
      if (olay && !ev.some((e) => e.olay === olay && Math.abs(new Date(e.created_at) - new Date(a.created_at)) < 5000))
        liste.push({ zaman: a.created_at, olay, tur: 'hesap', ad: OLAY_AD[olay], ip: a.ip_adresi, detay: a.detay || {} });
    }
    // Fix-Paket 2 (Admin-Test Befund 14): Bestellung, Zahlung, Rechnung, İade in der Zeitleiste – nur mit Recht finans:oku
    if (!Y || Y.darf(req, 'finans', 'oku')) for (const f of await finansOlaylari(id)) liste.push(f);
    liste.sort((a, b) => new Date(b.zaman) - new Date(a.zaman));
    res.json({ olaylar: liste });
  }));

  // ── MESAJLAR (alle Unterhaltungen, riskante markiert) ────────────────────
  app.get('/admin/api/musteriler/:no/mesajlar', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT k.id, k.created_at, i.baslik, i.uuid AS ilan_uuid, k.alici_id, k.satici_id,
        ua.musteri_no AS alici_no, ua.ad AS alici_ad, ua.soyad AS alici_soyad, ua.cinsiyet AS alici_cinsiyet, ua.hesap_tipi AS alici_tip,
        us.musteri_no AS satici_no, us.ad AS satici_ad, us.soyad AS satici_soyad, us.cinsiyet AS satici_cinsiyet, us.hesap_tipi AS satici_tip,
        (SELECT json_agg(json_build_object('id',m.id,'gonderen_id',m.gonderen_id,'metin',m.metin,'tehlikeli',m.tehlikeli,'tur',m.tehlike_turu,'zaman',m.created_at) ORDER BY m.id)
           FROM mesajlar m WHERE m.konusma_id=k.id) AS mesajlar
      FROM konusmalar k LEFT JOIN ilanlar i ON i.id=k.ilan_id JOIN users ua ON ua.id=k.alici_id JOIN users us ON us.id=k.satici_id
      WHERE k.alici_id=$1 OR k.satici_id=$1 ORDER BY k.created_at DESC LIMIT 100`, [u.id]);
    res.json({ konusmalar: rows });
  }));

  // ── TEKLİFLER ────────────────────────────────────────────────────────────
  app.get('/admin/api/musteriler/:no/teklifler', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT t.*, i.baslik, i.uuid AS ilan_uuid, i.fiyat AS ilan_fiyat,
        ua.musteri_no AS alici_no, ua.ad AS alici_ad, ua.soyad AS alici_soyad, us.musteri_no AS satici_no, us.ad AS satici_ad, us.soyad AS satici_soyad
      FROM teklifler t LEFT JOIN ilanlar i ON i.id=t.ilan_id JOIN users ua ON ua.id=t.alici_id JOIN users us ON us.id=t.satici_id
      WHERE t.alici_id=$1 OR t.satici_id=$1 ORDER BY t.created_at DESC`, [u.id]);
    res.json({ teklifler: rows.map((t) => ({ ...t, yon: t.alici_id === u.id ? 'verilen' : 'alinan' })) });
  }));

  // ── ŞİKAYETLER (vom Kunden und gegen seine Inserate) ─────────────────────
  app.get('/admin/api/musteriler/:no/sikayetler', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT s.*, COALESCE(i.baslik, a.baslik) AS ilan_baslik, i.user_id AS ilan_sahibi,
        e.musteri_no AS eden_no, e.ad AS eden_ad, e.soyad AS eden_soyad,
        CASE WHEN s.sikayet_eden=$1 THEN 'eden' ELSE 'hakkinda' END AS yon
      FROM sikayet s LEFT JOIN ilanlar i ON i.uuid=s.ilan_uuid
      LEFT JOIN LATERAL (SELECT baslik, user_id FROM ilan_arsiv WHERE ilan_uuid=s.ilan_uuid ORDER BY id DESC LIMIT 1) a ON true
      LEFT JOIN users e ON e.id=s.sikayet_eden
      WHERE s.sikayet_eden=$1 OR i.user_id=$1 OR a.user_id=$1 ORDER BY s.created_at DESC`, [u.id]);
    res.json({ sikayetler: rows });
  }));

  // ── E2E2: İLAN-AYRINTI (alle Felder eines aktuellen İlans, nur für dieses Konto) ──
  app.get('/admin/api/musteriler/:no/ilanlar/:uuid', adminAuth, mitKunde(async (req, res, u) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.uuid)) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const i = (await q(`SELECT i.*, k.ad AS kategori_ad, p.ad AS ust_kategori, ab.musteri_no AS alici_no,
        COALESCE(NULLIF(ab.firma_adi,''), trim(ab.ad || ' ' || COALESCE(ab.soyad,''))) AS alici_ad, ga.ad_soyad AS gizleyen
      FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id LEFT JOIN kategoriler p ON p.id=k.parent_id
      LEFT JOIN users ab ON ab.id=i.alici_id LEFT JOIN admin_users ga ON ga.id=i.gizli_admin_id
      WHERE i.uuid=$1 AND i.user_id=$2`, [req.params.uuid, u.id])).rows[0];
    if (!i) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const [foto, oz, say, bay] = await Promise.all([
      q('SELECT url, ana_foto, (sha256 IS NOT NULL) AS hash_var FROM ilan_fotograflar WHERE ilan_id=$1 ORDER BY ana_foto DESC, sira, id', [i.id]),
      q(`SELECT t.etiket, t.alan_adi, v.deger FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=$1 ORDER BY t.sira, t.id`, [i.id]),
      q(`SELECT (SELECT count(*)::int FROM favoriler WHERE ilan_id=$1) favori, (SELECT count(*)::int FROM teklifler WHERE ilan_id=$1) teklif,
          (SELECT count(*)::int FROM konusmalar WHERE ilan_id=$1) konusma, (SELECT count(*)::int FROM sikayet WHERE ilan_uuid=$2) sikayet`, [i.id, i.uuid]),
      q(`SELECT tip, aciklama, kaynak, cozuldu, olusturma_tarihi FROM risk_bayraklari WHERE ilan_id=$1 ORDER BY olusturma_tarihi DESC LIMIT 20`, [i.id]),
    ]);
    // nur unkritische Felder ausgeben (keine internen Hash-Werte)
    const ALAN = ['uuid', 'ilan_no', 'ilan_numarasi', 'baslik', 'aciklama', 'fiyat', 'pazarlik', 'teklife_acik', 'durum', 'ilan_durum', 'yayin_durum', 'sehir', 'ilce',
      'elden_teslim', 'teslimat_elden', 'teslimat_kargo', 'kargo_var', 'goruntulenme', 'views', 'favori_sayisi', 'sikayet_sayisi', 'ai_score', 'ai_karar', 'ai_not',
      'created_at', 'updated_at', 'son_gecerlilik', 'satildi_at', 'alici_no', 'alici_ad', 'gizli_sebep', 'gizli_at', 'gizli_kaynak', 'gizleyen', 'admin_kontrol_at',
      'test_verisi', 'video_url', 'video_durum', 'kategori_ad', 'ust_kategori'];
    const ilan = {}; ALAN.forEach((k) => { ilan[k] = i[k] ?? null; });
    if (Y) Y.adminLog(req, { olay: 'ilan.goruntule', modul: 'musteriler', aksiyon: 'oku', hedefTip: 'ilan', hedefId: i.uuid, hedefOzet: i.baslik });
    res.json({ ilan, fotolar: foto.rows, ozellikler: oz.rows, sayilar: say.rows[0], bayraklar: bay.rows });
  }));

  // ── Fix-Paket 2: GELD-SEITE der Kundenakte (Siparişler, Ödemeler, İadeler, Faturalar + Zeitleiste) ──
  // Recht: Modul finans (yetki.js), nur lesen. Werte 1:1 aus der DB, keine Berechnung außer Summen.
  const FINANS_OLAY = {
    olusturuldu: ['siparis_olustu', 'Sipariş oluşturuldu'], odendi: ['odeme_alindi', 'Ödeme alındı'], basarisiz: ['odeme_basarisiz', 'Ödeme başarısız'],
    sure_doldu: ['odeme_basarisiz', 'Ödeme süresi doldu'], fatura_olusturuldu: ['fatura_kesildi', 'Fatura kesildi'], fatura_gonderildi: ['fatura_gonderildi', 'Fatura e-postalandı'],
    fatura_mail_atlandi: ['fatura_mail_atlandi', 'Fatura e-postası gönderilmedi (test)'], fatura_iptal: ['fatura_iptal', 'Fatura iptal edildi'],
    iade_baslatildi: ['iade_baslatildi', 'İade başlatıldı'], iade_odeme_basarili: ['iade_odendi', 'İade ödendi'], iade_odeme_hata: ['iade_hata', 'İade ödemesi başarısız'],
    iade_hak_geri_alindi: ['iade_hak', 'Paket/Süper geri alındı'],
    musteri_iptal_talebi: ['iade_baslatildi', 'Müşteri iptali (hesaptan)'],
  };
  async function finansOlaylari(userId) {
    const { rows } = await q(`SELECT o.created_at, o.olay, o.detay, s.siparis_no, s.urun_adi, s.toplam, s.odenen_tutar, s.durum
      FROM siparis_olaylari o JOIN paket_siparisleri s ON s.id=o.siparis_id
      WHERE s.user_id=$1 AND o.olay = ANY($2) ORDER BY o.created_at DESC LIMIT 300`, [userId, Object.keys(FINANS_OLAY)]);
    return rows.map((r) => {
      // Fatura iptal (Webhook) hat sonst kein Gegenstück; die Detaildaten bleiben knapp (keine Kartendaten)
      const [olay, ad] = FINANS_OLAY[r.olay];
      const tutar = r.olay === 'musteri_iptal_talebi' ? (r.detay?.iade_tutari ?? null) : r.olay.startsWith('iade') ? (r.detay?.tutar ?? r.odenen_tutar ?? r.toplam) : (r.olay === 'odendi' ? (r.detay?.tutar ?? r.odenen_tutar) : r.toplam);
      return { zaman: r.created_at, olay, tur: 'finans', ad, detay: { baslik: `${r.siparis_no} · ${r.urun_adi || ''}`, siparis_no: r.siparis_no,
        urun: r.urun_adi, tutar: tutar != null ? Number(tutar) : null, kaynak: r.detay?.kaynak || null, fatura_no: r.detay?.no || null } };
    });
  }
  app.get('/admin/api/musteriler/:no/finans', adminAuth, mitKunde(async (req, res, u) => {
    const [sip, iad, olaylar] = await Promise.all([
      q(`SELECT s.siparis_no, s.durum, s.kalem_tipi, s.urun_adi, s.tur, s.toplam, s.odenen_tutar, s.kupon_kodu, s.saglayici, s.saglayici_mod,
           s.created_at, s.odendi_at, s.iade_at, s.iyzico_payment_id, s.gateway_odeme_id, s.fatura_durum, s.fatura_no, s.fatura_tipi, s.fatura_tarihi,
           (s.fatura_pdf_yol IS NOT NULL) AS pdf_var, s.fatura_mail_at, s.fatura_mail_atlandi_at, s.fatura_hata, s.test_verisi
         FROM paket_siparisleri s WHERE s.user_id=$1 ORDER BY s.id DESC LIMIT 200`, [u.id]),
      q(`SELECT s.siparis_no, i.durum, i.odeme_durum, i.hak_durum, i.belge_durum, i.bildirim_durum, i.tutar, i.sebep, i.odeme_aksiyon, i.kaynak, i.aciklama, i.created_at, i.updated_at
         FROM siparis_iadeleri i JOIN paket_siparisleri s ON s.id=i.siparis_id WHERE s.user_id=$1 ORDER BY i.id DESC LIMIT 100`, [u.id]),
      finansOlaylari(u.id),
    ]);
    const s = sip.rows;
    const odenen = s.filter((x) => ['odendi', 'iade'].includes(x.durum));
    const ozet = {
      siparis: s.length, odenen_adet: odenen.length,
      odenen_toplam: odenen.reduce((t, x) => t + Number(x.odenen_tutar ?? x.toplam ?? 0), 0),
      iade_adet: iad.rows.length, iade_toplam: iad.rows.filter((x) => x.odeme_durum === 'basarili').reduce((t, x) => t + Number(x.tutar || 0), 0),
      fatura_adet: s.filter((x) => x.fatura_no).length, acik: s.filter((x) => x.durum === 'beklemede').length,
    };
    if (Y) Y.adminLog(req, { olay: 'musteri.finans_goruntule', modul: 'finans', aksiyon: 'oku', hedefTip: 'musteri', hedefId: u.musteri_no });
    res.json({ ozet, siparisler: s, iadeler: iad.rows, olaylar });
  }));

  // ── E2E2: FAVORİLER (was das Konto merkt + wie oft seine İlanlar gemerkt werden) ──
  app.get('/admin/api/musteriler/:no/favoriler', adminAuth, mitKunde(async (req, res, u) => {
    const [ken, ilan] = await Promise.all([
      q(`SELECT f.created_at, i.uuid, i.baslik, i.fiyat, i.ilan_durum, s.musteri_no AS satici_no,
           COALESCE(NULLIF(s.firma_adi,''), trim(s.ad || ' ' || COALESCE(s.soyad,''))) AS satici_ad
         FROM favoriler f JOIN ilanlar i ON i.id=f.ilan_id JOIN users s ON s.id=i.user_id WHERE f.user_id=$1 ORDER BY f.created_at DESC LIMIT 200`, [u.id]),
      q(`SELECT i.uuid, i.baslik, count(f.id)::int n, max(f.created_at) son FROM ilanlar i JOIN favoriler f ON f.ilan_id=i.id
         WHERE i.user_id=$1 GROUP BY i.id ORDER BY n DESC LIMIT 100`, [u.id]),
    ]);
    res.json({ kendi: ken.rows, ilanlarina: ilan.rows });
  }));

  // ── E2E2: DEĞERLENDİRMELER (verdiği und aldığı, inkl. gizlenen) ──
  app.get('/admin/api/musteriler/:no/degerlendirmeler', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT d.id, d.rol, d.puan, d.yorum, d.cevap, d.cevap_at, d.durum, d.gorunur_at, d.gizli_sebep, d.gizli_at, d.sikayet_sayisi, d.created_at,
        CASE WHEN d.degerlendiren=$1 THEN 'verdigi' ELSE 'aldigi' END AS yon,
        x.musteri_no AS karsi_no, COALESCE(NULLIF(x.firma_adi,''), trim(x.ad || ' ' || COALESCE(x.soyad,''))) AS karsi_ad,
        COALESCE(i.baslik, (SELECT baslik FROM ilan_arsiv WHERE ilan_uuid=d.ilan_uuid ORDER BY id DESC LIMIT 1)) AS ilan_baslik
      FROM degerlendirmeler d LEFT JOIN users x ON x.id = CASE WHEN d.degerlendiren=$1 THEN d.degerlendirilen ELSE d.degerlendiren END
      LEFT JOIN ilanlar i ON i.uuid=d.ilan_uuid
      WHERE d.degerlendiren=$1 OR d.degerlendirilen=$1 ORDER BY d.created_at DESC LIMIT 200`, [u.id]);
    res.json({ degerlendirmeler: rows, ozet: { satici: { ort: u.satici_puan_ort, say: u.satici_puan_say }, alici: { ort: u.alici_puan_ort, say: u.alici_puan_say } } });
  }));

  // ── E2E2: ENGELLER (beide Richtungen; der Blockierte erfährt nichts davon) ──
  app.get('/admin/api/musteriler/:no/engeller', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT e.id, e.created_at, CASE WHEN e.engelleyen=$1 THEN 'engelledi' ELSE 'engellendi' END AS yon,
        x.musteri_no AS karsi_no, COALESCE(NULLIF(x.firma_adi,''), trim(x.ad || ' ' || COALESCE(x.soyad,''))) AS karsi_ad, x.cinsiyet AS karsi_cinsiyet, x.hesap_tipi AS karsi_tip
      FROM kullanici_engeller e JOIN users x ON x.id = CASE WHEN e.engelleyen=$1 THEN e.engellenen ELSE e.engelleyen END
      WHERE e.engelleyen=$1 OR e.engellenen=$1 ORDER BY e.created_at DESC LIMIT 200`, [u.id]);
    res.json({ engeller: rows });
  }));

  // ── IP & CİHAZ ───────────────────────────────────────────────────────────
  app.get('/admin/api/musteriler/:no/ip', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT id, olay, ip, sehir, ulke, isp, cihaz, tarayici, os, created_at, detay FROM musteri_olaylari
       WHERE user_id=$1 AND ip IS NOT NULL ORDER BY created_at DESC LIMIT 400`, [u.id]);
    // Risiko einfach und nachvollziehbar: Fehlversuch / riskante Nachricht / Ausland = yüksek,
    // erstmals gesehene IP = orta, sonst düşük.
    const erste = new Map();
    [...rows].reverse().forEach((r) => { if (!erste.has(r.ip)) erste.set(r.ip, r.id); });
    const satirlar = rows.map((r) => {
      const risk = r.olay === 'giris_basarisiz' || r.detay?.tehlikeli || (r.ulke && !['Türkiye', '—'].includes(r.ulke)) ? 'yuksek'
        : erste.get(r.ip) === r.id && rows.length > 1 ? 'orta' : 'dusuk';
      return { ...r, ad: OLAY_AD[r.olay] || r.olay, risk };
    });
    const { rows: ipler } = await q(`SELECT ip, max(sehir) sehir, max(ulke) ulke, max(isp) isp, count(*)::int n, min(created_at) ilk, max(created_at) son
       FROM musteri_olaylari WHERE user_id=$1 AND ip IS NOT NULL GROUP BY ip ORDER BY max(created_at) DESC`, [u.id]);
    const { rows: cihazlar } = await q(`SELECT cihaz, tarayici, os, count(*)::int n, max(created_at) son FROM musteri_olaylari
       WHERE user_id=$1 AND cihaz IS NOT NULL AND cihaz <> '—' GROUP BY 1,2,3 ORDER BY max(created_at) DESC`, [u.id]);
    // Andere Konten mit derselben IP (Hinweis auf Mehrfachkonten)
    const { rows: ortak } = await q(`SELECT DISTINCT m.ip, x.musteri_no, x.ad, x.soyad FROM musteri_olaylari m JOIN users x ON x.id=m.user_id
       WHERE m.user_id<>$1 AND m.ip IN (SELECT DISTINCT ip FROM musteri_olaylari WHERE user_id=$1 AND ip IS NOT NULL) AND m.ip NOT LIKE '127.%' LIMIT 30`, [u.id]);
    res.json({ satirlar, ipler, cihazlar, ortak });
  }));

  // ── BELGELER (Gewerbe-Unterlagen + KYC) ──────────────────────────────────
  app.get('/admin/api/musteriler/:no/belgeler', adminAuth, mitKunde(async (req, res, u) => {
    const [b, k, kd] = await Promise.all([
      q(`SELECT b.*, a.ad_soyad AS inceleyen FROM musteri_belgeleri b LEFT JOIN admin_users a ON a.id=b.inceleyen_admin WHERE b.user_id=$1 ORDER BY b.id`, [u.id]),
      q('SELECT id, durum, selfie_score, liveness_score, red_sebebi, created_at, updated_at FROM kyc_results WHERE user_id=$1 ORDER BY id DESC', [u.id]),
      q('SELECT id, status, admin_notu, created_at, (kimlik_foto_url IS NOT NULL) AS kimlik_var, (selfie_foto_url IS NOT NULL) AS selfie_var FROM kyc_dogrulama WHERE user_id=$1 ORDER BY id DESC', [u.id]),
    ]);
    // v1.60: Kunden-Uploads (routes/isletme.js) liegen außerhalb von /uploads; Link mit 30-min-Token wie beim Archiv
    const belgeler = b.rows.map((x) => ({ ...x, dosya_link: x.dosya_url ? belgeLink(req, x.id) : null, dosya_url: !!x.dosya_url }));
    res.json({ belgeler, kyc: k.rows, kyc_dogrulama: kd.rows, kurumsal: u.hesap_tipi === 'kurumsal', kayitli_satici: !!u.kayitli_satici, kayitli_satici_at: u.kayitli_satici_at || null });
  }));
  app.post('/admin/api/musteriler/:no/belgeler/:id(\\d+)', adminAuth, mitKunde(async (req, res, u) => {
    const karar = req.body?.karar;
    if (!['onayli', 'reddedildi', 'bekliyor'].includes(karar)) return res.status(400).json({ hata: 'Geçersiz karar' });
    const sebep = String(req.body?.sebep || '').trim().slice(0, 500) || null;
    if (karar === 'reddedildi' && !sebep) return res.status(400).json({ hata: 'Red sebebi zorunludur' });
    const r = await q(`UPDATE musteri_belgeleri SET durum=$1, red_sebebi=$2, inceleyen_admin=$3, inceleme_at=NOW() WHERE id=$4 AND user_id=$5 RETURNING tur`,
      [karar, karar === 'reddedildi' ? sebep : null, req.admin.id, req.params.id, u.id]);
    if (!r.rows[0]) return res.status(404).json({ hata: 'Belge bulunamadı' });
    await auditAdmin('belge.' + karar, req.admin.id, { hedefTip: 'user', hedefId: u.id, detay: { belge_id: +req.params.id, tur: r.rows[0].tur, sebep } });
    res.json({ ok: true });
  }));

  // Belge-Datei öffnen: <a href> kann keinen Bearer senden → signiertes Token mit Sitzung (30 min).
  app.get('/admin/api/belge/dosya/:id(\\d+)', async (req, res) => {
    try {
      const d = jwt.verify(String(req.query.t || ''), process.env.JWT_SECRET);
      if (d.k !== 'belge' || d.id !== req.params.id) return res.status(403).end();
      const o = (await db.query('SELECT kapandi_at, kilitli, bitis FROM admin_oturumlar WHERE id=$1', [d.sid])).rows[0];
      if (!o || o.kapandi_at || o.kilitli || new Date(o.bitis) < new Date()) return res.status(401).end();
      const r = (await db.query('SELECT dosya_url, user_id, tur FROM musteri_belgeleri WHERE id=$1', [req.params.id])).rows[0];
      if (!r?.dosya_url || r.dosya_url.includes('..')) return res.status(404).end();
      const p = path.join(BELGE_DIR, r.dosya_url);
      if (!p.startsWith(BELGE_DIR + path.sep) || !fs.existsSync(p)) return res.status(404).end();
      await auditAdmin('belge.goruntule', d.aid || null, { hedefTip: 'user', hedefId: r.user_id, detay: { belge_id: +req.params.id, tur: r.tur } }).catch(() => {});
      res.set('Cache-Control', 'private, no-store');
      res.set('Content-Disposition', 'inline');
      res.sendFile(p);
    } catch { res.status(403).end(); }
  });

  // ── NOTLAR (intern, Kunde sieht sie nie) ─────────────────────────────────
  app.get('/admin/api/musteriler/:no/notlar', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT n.id, n.not_metni, n.olusturma_tarihi, a.ad_soyad, a.email FROM admin_kullanici_notlar n
       LEFT JOIN admin_users a ON a.id=n.admin_id WHERE n.kullanici_id=$1 ORDER BY n.olusturma_tarihi DESC`, [u.id]);
    res.json({ notlar: rows });
  }));
  app.post('/admin/api/musteriler/:no/notlar', adminAuth, mitKunde(async (req, res, u) => {
    const metin = String(req.body?.not || '').trim();
    if (!metin) return res.status(400).json({ hata: 'Not boş olamaz' });
    if (metin.length > 4000) return res.status(400).json({ hata: 'Not en fazla 4000 karakter olabilir' });
    await q('INSERT INTO admin_kullanici_notlar(kullanici_id,admin_id,not_metni,olusturma_tarihi) VALUES($1,$2,$3,NOW())', [u.id, req.admin.id, metin]);
    await auditAdmin('musteri.not', req.admin.id, { hedefTip: 'user', hedefId: u.id });
    res.json({ ok: true });
  }));

  // ── AKTIONEN ─────────────────────────────────────────────────────────────
  app.post('/admin/api/musteriler/:no/askiya-al', adminAuth, mitKunde(async (req, res, u) => {
    const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
    if (!sebep) return res.status(400).json({ hata: 'Askıya alma sebebi zorunludur' });
    if (['silindi', 'silme_bekliyor'].includes(u.durum)) return res.status(409).json({ hata: 'Bu hesap silme sürecinde; askıya alınamaz' });
    await q("UPDATE users SET durum='askida', ban_sebebi=$1 WHERE id=$2", [sebep, u.id]);
    await require('../api/src/lib/meiliSync').syncNutzer(u.id);   // Stufe B: İlanlar gesperrter Konten aus der Suche
    // Stufe C2: Hinweis an den Kunden (Verlauf in kullanici_uyarilar; Login zeigt den Grund erst nach richtigem Passwort)
    await uyariYaz(req, u, sebep, 'askiya');
    await auditAdmin('user.askida', req.admin.id, { hedefTip: 'user', hedefId: u.id, detay: { sebep } });
    await olayLib.yaz({ userId: u.id, olay: 'hesap_askiya', hedefTip: 'user', hedefId: u.id, ip: null, userAgent: '', detay: { sebep, admin_id: req.admin.id } });
    res.json({ ok: true });
  }));
  app.post('/admin/api/musteriler/:no/aktifle', adminAuth, mitKunde(async (req, res, u) => {
    if (!ASKIDA.includes(u.durum)) return res.status(409).json({ hata: 'Hesap askıda değil' });
    await q("UPDATE users SET durum='aktif', ban_sebebi=NULL WHERE id=$1", [u.id]);
    await require('../api/src/lib/meiliSync').syncNutzer(u.id);
    // E-Fix #9: Kunde erfährt auch die Aufhebung (vorher stand im aktiven Konto nur „Hesabınız askıya alındı“)
    await require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'admin_uyari', baslik: 'Hesabınız yeniden etkin',
      icerik: 'Hesabınızdaki kısıtlama kaldırıldı. Kap Beni’yi yeniden kullanabilirsiniz.', link: '/#/panel' });
    await auditAdmin('user.aktif', req.admin.id, { hedefTip: 'user', hedefId: u.id, detay: { onceki: u.durum, sebep: u.ban_sebebi } });
    await olayLib.yaz({ userId: u.id, olay: 'hesap_aktif', hedefTip: 'user', hedefId: u.id, ip: null, userAgent: '', detay: { admin_id: req.admin.id } });
    res.json({ ok: true });
  }));
  // ── HINWEISE AN DEN KUNDEN (Stufe C2) ───────────────────────────────────
  // Eintrag in kullanici_uyarilar + Benachrichtigung im Kundenkonto (bildirimler, tip admin_uyari).
  async function uyariYaz(req, u, neden, tip) {
    await q('INSERT INTO kullanici_uyarilar(kullanici_id, admin_id, neden, tip) VALUES($1,$2,$3,$4)', [u.id, req.admin.id, neden, tip]);
    const baslik = tip === 'askiya' ? 'Hesabınız askıya alındı' : 'Kap Beni ekibinden bilgilendirme';
    await require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'admin_uyari', baslik, icerik: neden, link: '/#/panel', icerikMax: 2000 });
    await Y.adminLog(req, { olay: 'musteri.uyari', modul: 'musteriler', aksiyon: 'duzenle', hedefTip: 'user', hedefId: u.musteri_no, sebep: neden, sonraki: { tip } });
  }
  app.get('/admin/api/musteriler/:no/uyarilar', adminAuth, mitKunde(async (req, res, u) => {
    const { rows } = await q(`SELECT w.id, w.neden, w.tip, w.olusturma_tarihi, w.okundu_at, COALESCE(a.ad_soyad, a.email) admin
      FROM kullanici_uyarilar w LEFT JOIN admin_users a ON a.id=w.admin_id WHERE w.kullanici_id=$1 ORDER BY w.olusturma_tarihi DESC LIMIT 100`, [u.id]);
    res.json({ uyarilar: rows });
  }));
  app.post('/admin/api/musteriler/:no/uyari', adminAuth, mitKunde(async (req, res, u) => {
    const neden = String(req.body?.neden || '').trim();
    if (!neden) return res.status(400).json({ hata: 'Mesaj boş olamaz' });
    if (neden.length > 1000) return res.status(400).json({ hata: 'Mesaj en fazla 1000 karakter olabilir' });
    if (u.durum === 'silindi') return res.status(409).json({ hata: 'Hesap silinmiş' });
    await uyariYaz(req, u, neden, 'uyari');
    res.json({ ok: true });
  }));
  // ── P5: NACHRICHT AN DEN KUNDEN („Mesaj gönder“) ─────────────────────────
  // Bildirim im Konto + E-Mail in der Sprache des Kunden (bilgiMail, escaped). Testkonten bekommen keine Mail.
  // Verlauf in kullanici_uyarilar (tip 'mesaj'), damit „Müşteriye giden bildirimler“ ihn zeigt.
  app.post('/admin/api/musteriler/:no/mesaj', adminAuth, mitKunde(async (req, res, u) => {
    const konu = String(req.body?.konu || '').trim().slice(0, 120);
    const metin = String(req.body?.metin || '').trim();
    if (!konu) return res.status(400).json({ hata: 'Konu zorunludur' });
    if (!metin) return res.status(400).json({ hata: 'Mesaj boş olamaz' });
    if (metin.length > 2000) return res.status(400).json({ hata: 'Mesaj en fazla 2000 karakter olabilir' });
    if (['silindi'].includes(u.durum) || u.silindi_at) return res.status(409).json({ hata: 'Hesap silinmiş' });
    const BM = require('../api/src/lib/bilgiMail');
    const a = await BM.alici(u.id);
    const dil = a?.dil || 'tr';
    const m = BM.metinler('admin_mesaj', dil);
    await q('INSERT INTO kullanici_uyarilar(kullanici_id, admin_id, neden, tip) VALUES($1,$2,$3,$4)', [u.id, req.admin.id, konu + ' — ' + metin, 'mesaj']);   // P8: neden ist text (vorher varchar 255)
    await require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'admin_uyari', baslik: `${m.baslik}: ${konu}`, icerik: metin, link: '/#/bildirimler', push: { tur: 'hesap' }, icerikMax: 2000 });
    const mail = BM.olustur('admin_mesaj', dil, { ad: a?.ad, p: { konu }, alinti: metin, link: '/#/panel' });
    const sonuc = await BM.gonder({ to: u.email, test: u.test_verisi, ...mail });
    await Y.adminLog(req, { olay: 'musteri.mesaj', modul: 'musteriler', aksiyon: 'duzenle', hedefTip: 'user', hedefId: u.musteri_no, sebep: konu,
      sonraki: { dil, eposta: sonuc.gonderildi ? 'gonderildi' : (sonuc.atlandi || sonuc.kanal || 'gonderilmedi') } });
    res.json({ ok: true, eposta: !!sonuc.gonderildi, eposta_durum: sonuc.gonderildi ? 'gonderildi' : (sonuc.atlandi || sonuc.kanal || 'gonderilmedi'), dil });
  }));

  // ── P5: KONTO LÖSCHEN (zweistufig im Admin, serverseitig Kontrollwort) ────
  // Gleicher Weg wie der Kundenantrag (lib/hesapSilme): silme_bekliyor, 30 Tage Frist, danach Anonymisierung
  // durch den Cron. Nichts wird sofort endgültig gelöscht; in der Frist kann der Admin den Antrag zurücknehmen.
  // Geschützt: Betreiber-/Inhaberkonten und Konten mit Admin-Rolle.
  const KORUNAN = new Set([1, 547, 548]);
  app.delete('/admin/api/musteriler/:no', adminAuth, mitKunde(async (req, res, u) => {
    const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
    if (!sebep) return res.status(400).json({ hata: 'Silme sebebi zorunludur' });
    if (String(req.body?.onay || '').trim() !== u.musteri_no) return res.status(400).json({ hata: 'Onay için müşteri numarasını yazın' });
    if (KORUNAN.has(Number(u.id)) || u.rol === 'admin') return res.status(403).json({ hata: 'Bu hesap korumalı; silinemez' });
    if (u.durum === 'silindi') return res.status(409).json({ hata: 'Hesap zaten silinmiş' });
    if (u.durum === 'silme_bekliyor') return res.status(409).json({ hata: 'Bu hesap için silme talebi zaten var' });
    const r = await require('../api/src/lib/hesapSilme').silmeTalebi(u.id, { kaynak: 'admin' });
    await q('INSERT INTO admin_kullanici_notlar(kullanici_id,admin_id,not_metni,olusturma_tarihi) VALUES($1,$2,$3,NOW())', [u.id, req.admin.id, 'Hesap silme başlatıldı (admin): ' + sebep]);
    await Y.adminLog(req, { olay: 'musteri.sil', modul: 'musteriler', aksiyon: 'sil', hedefTip: 'user', hedefId: u.musteri_no, sebep,
      onceki: { durum: u.durum }, sonraki: { durum: 'silme_bekliyor', silinecek_tarih: r.silinecek_tarih } });
    await olayLib.yaz({ userId: u.id, olay: 'hesap_silme_talebi', hedefTip: 'user', hedefId: u.id, ip: null, userAgent: '', detay: { silinecek_tarih: r.silinecek_tarih, admin_id: req.admin.id, sebep } });
    res.json({ ok: true, silinecek_tarih: r.silinecek_tarih });
  }));
  app.post('/admin/api/musteriler/:no/silme-iptal', adminAuth, mitKunde(async (req, res, u) => {
    if (u.durum !== 'silme_bekliyor') return res.status(409).json({ hata: 'Bu hesap için silme talebi yok' });
    const ok = await require('../api/src/lib/hesapSilme').silmeIptal(u.id, { kaynak: 'admin' });
    if (!ok) return res.status(409).json({ hata: 'Silme talebi geri alınamadı' });
    await Y.adminLog(req, { olay: 'musteri.silme_iptal', modul: 'musteriler', aksiyon: 'duzenle', hedefTip: 'user', hedefId: u.musteri_no,
      onceki: { durum: 'silme_bekliyor' }, sonraki: { durum: 'aktif' } });
    await olayLib.yaz({ userId: u.id, olay: 'hesap_silme_iptal', hedefTip: 'user', hedefId: u.id, ip: null, userAgent: '', detay: { admin_id: req.admin.id } });
    res.json({ ok: true });
  }));
  app.put('/admin/api/musteriler/:no/cinsiyet', adminAuth, mitKunde(async (req, res, u) => {
    const c = req.body?.cinsiyet;
    if (![null, 'k', 'e'].includes(c ?? null)) return res.status(400).json({ hata: 'Geçersiz değer' });
    await q('UPDATE users SET cinsiyet=$1 WHERE id=$2', [c ?? null, u.id]);
    await auditAdmin('musteri.cinsiyet', req.admin.id, { hedefTip: 'user', hedefId: u.id, detay: { cinsiyet: c ?? null } });
    res.json({ ok: true });
  }));

  // ── DIŞA AKTAR (JSON komplett, CSV = Zeitleiste) ─────────────────────────
  app.get('/admin/api/musteriler/:no/disa-aktar', adminAuth, mitKunde(async (req, res, u) => {
    await auditAdmin('musteri.disa_aktar', req.admin.id, { hedefTip: 'user', hedefId: u.id, detay: { bicim: req.query.bicim || 'json' } });
    const zaman = (await q('SELECT * FROM musteri_olaylari WHERE user_id=$1 ORDER BY created_at', [u.id])).rows;
    const dosya = `${u.musteri_no}-${new Date().toISOString().slice(0, 10)}`;
    if (req.query.bicim === 'csv') {
      const esc = (v) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const kopf = ['zaman', 'olay', 'hedef_tip', 'hedef_id', 'ip', 'sehir', 'ulke', 'isp', 'cihaz', 'tarayici', 'os', 'detay'];
      const csv = '﻿' + [kopf.join(';'), ...zaman.map((r) => kopf.map((k) => esc(k === 'zaman' ? new Date(r.created_at).toISOString() : r[k])).join(';'))].join('\n');
      res.set('Content-Disposition', `attachment; filename="${dosya}.csv"`).type('text/csv; charset=utf-8').send(csv);
      return;
    }
    const [ilan, mesaj, teklif, sikayet, belge, notlar] = await Promise.all([
      ilanVerileri(u.id),
      // E2E2: Chat-Inhalte nur mit Leserecht „mesajlar“ (Muhasebe sieht sie nicht)
      (!Y || Y.darf(req, 'mesajlar', 'oku'))
        ? q('SELECT m.* FROM mesajlar m JOIN konusmalar k ON k.id=m.konusma_id WHERE k.alici_id=$1 OR k.satici_id=$1 ORDER BY m.id', [u.id]).then((r) => r.rows)
        : Promise.resolve('yetki yok'),
      q('SELECT * FROM teklifler WHERE alici_id=$1 OR satici_id=$1 ORDER BY id', [u.id]).then((r) => r.rows),
      q('SELECT * FROM sikayet WHERE sikayet_eden=$1 OR ilan_uuid IN (SELECT uuid FROM ilanlar WHERE user_id=$1) ORDER BY id', [u.id]).then((r) => r.rows),
      q('SELECT * FROM musteri_belgeleri WHERE user_id=$1 ORDER BY id', [u.id]).then((r) => r.rows),
      q('SELECT * FROM admin_kullanici_notlar WHERE kullanici_id=$1 ORDER BY id', [u.id]).then((r) => r.rows),
    ]);
    res.set('Content-Disposition', `attachment; filename="${dosya}.json"`).json({
      olusturma: new Date().toISOString(), musteri: temizle(u), ilanlar: ilan.il,
      arsiv: ilan.ar.map((a) => ({ ...a, bilder: (a.bilder || []).map((b) => ({ url: b.url, arsivde: !!b.arsiv })) })),
      olaylar: zaman, mesajlar: mesaj, teklifler: teklif, sikayetler: sikayet, belgeler: belge, notlar,
    });
  }));
};

module.exports.hesapDurum = hesapDurum;
