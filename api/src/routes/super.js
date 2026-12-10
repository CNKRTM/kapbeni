// ════════════════════════════════════════════════════════════════════════════
//  /api/super — Süper İlan (Sitzung 21, 07.12.2026). Logik in lib/superIlan.js.
//
//  GET  /fiyatlar            öffentlich: Preisliste bireysel/kurumsal + Kategorie-Faktor
//  GET  /benim               (auth) eigene İlanlar mit Süper-Status + Kontingent
//  GET  /onizleme            (auth) ?kod=&ilan_id=  Beträge (wie /odeme/paket/onizleme)
//  POST /siparis             (auth) {ilan_id, kod, onaylar, fatura} → iyzico wie /odeme/paket/baslat
//  POST /kurumsal-siparis    (auth, nur kurumsal) {kod, onaylar, fatura} → wie oben
//  POST /kontingent-kullan   (auth, seit Fix 13 auch Link-Sitzung und App) {ilan_id} → 1 Einheit, 7 Tage Süper
//  Sitzung 24 (Sammelkasse, KDV netto + 20 %, Login-Link):
//  POST /sepet-onizleme      (auth, auch Link-Sitzung) {kalemler:[{ilan_id,kod}], kupon_kodu?} → Zeilen + Kopf (netto/KDV/brutto)
//  Kupon (08.12.2026): kupon_kodu in onizleme/sepet-onizleme (Rate-Limit) und in allen *siparis (Server prüft neu,
//  ungültig → 400 mit kupon_hata, keine Bestellung).
//  POST /sepet-siparis       (auth, auch Link-Sitzung) {kalemler, onaylar, fatura} → EINE iyzico-Zahlung
//  POST /baglanti-iste       (auth, nur normale Anmeldung) {ilan_id} → Mail mit Login-Link an die Konto-E-Mail (3/h)
// ════════════════════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const SI = require('../lib/superIlan');
const PS = require('../lib/paketSiparis');
const { odemeBaslat } = require('./odeme');

const hataYanit = (res, e, yer) => {
  if (e instanceof PS.SiparisHata) return res.status(e.status).json({ hata: e.message, ...e.ek });
  console.error('[super]', yer, e.message); return res.status(500).json({ hata: 'İşlem yapılamadı' });
};

router.get('/fiyatlar', async (req, res) => {
  // Fix 13: kurz cachen (wie lib/kampanya.js, 10 s), damit An/Aus der Aktion in App und Web schnell ankommt
  try { res.set('Cache-Control', 'public, max-age=10'); res.json(await SI.fiyatListesi()); }
  catch (e) { hataYanit(res, e, 'fiyatlar'); }
});

router.get('/benim', authMiddleware, async (req, res) => {
  try {
    // Fix 13: Kontingent auch in der Link-Sitzung zeigen (Einlösen kostet kein Geld, wie die 0-TL-Aktion)
    res.json(await SI.benim(req.user.id));
  } catch (e) { hataYanit(res, e, 'benim'); }
});

router.get('/onizleme', authMiddleware, async (req, res) => {
  try {
    const kurumsal = String(req.query.kod || '').startsWith('kurumsal_');
    const kupon_kodu = req.query.kupon_kodu;
    const h = kurumsal ? await SI.hesaplaKurumsal(pool, req.user, { kod: req.query.kod, kupon_kodu }, { req })
      : await SI.hesaplaSuper(pool, req.user, { kod: req.query.kod, ilan_id: req.query.ilan_id, kupon_kodu }, { req });
    res.json({ urun_adi: h.urun_adi, kalem_tipi: h.kalem_tipi, liste_fiyati: h.liste_fiyati, indirim: h.indirim, ara_toplam: h.ara_toplam,
      netto_toplam: h.netto_toplam, indirim_netto: h.indirim_netto, kupon: h.kupon_gorunum || null,
      kdv_orani: h.kdv_orani, kdv_tutari: h.kdv_tutari, toplam: h.toplam, gun: h.snapshot.gun, birim: h.snapshot.birim ?? null,
      faktor: h.snapshot.faktor ?? 1, uzatma: !!h.snapshot.uzatma, kampanya: !!h.kampanya, mevcut_bitis: h.ilan?.super_aktif ? h.ilan.boost_bitis : null });
  } catch (e) { hataYanit(res, e, 'onizleme'); }
});

// Vorab prüfen (Eigentum, Status, Stufe), damit fachliche Fehler vor „Ödeme kullanılamıyor“ kommen
router.post('/siparis', authMiddleware, async (req, res) => {
  try { await SI.hesaplaSuper(pool, req.user, req.body || {}); } catch (e) { return hataYanit(res, e, 'siparis'); }
  return odemeBaslat(req, res, (db, user, b) => SI.hesaplaSuper(db, user, b));
});

router.post('/kurumsal-siparis', authMiddleware, async (req, res) => {
  try { await SI.hesaplaKurumsal(pool, req.user, req.body || {}); } catch (e) { return hataYanit(res, e, 'kurumsal'); }
  return odemeBaslat(req, res, (db, user, b) => SI.hesaplaKurumsal(db, user, b));
});

const sepetGorunum = (h) => ({
  kalemler: h.kalemler.map((k) => ({ sira: k.sira, ilan_id: k.ilan_id, ilan_uuid: k.snapshot.ilan_uuid, baslik: k.snapshot.baslik, kod: k.snapshot.fiyat_kod,
    gun: k.gun, ad: k.ad, netto: k.netto_kurus / 100, kdv: k.kdv_kurus / 100, tutar: k.tutar_kurus / 100 })),
  kupon_kodu: h.kupon?.kod || null, kupon: h.kupon_gorunum || null, netto_toplam: h.netto_toplam, indirim_netto: h.indirim_netto, ara_toplam: h.matrah,
  kdv_orani: h.kdv_orani, kdv_tutari: h.kdv_tutari, toplam: h.toplam, kampanya: !!h.kampanya, liste_fiyati: h.liste_fiyati,
});

router.post('/sepet-onizleme', authMiddleware, async (req, res) => {
  try { res.json(sepetGorunum(await SI.hesaplaSepet(pool, req.user, req.body || {}, { req }))); } catch (e) { hataYanit(res, e, 'sepet-onizleme'); }
});

router.post('/sepet-siparis', authMiddleware, async (req, res) => {
  try { await SI.hesaplaSepet(pool, req.user, req.body || {}); } catch (e) { return hataYanit(res, e, 'sepet-siparis'); }
  return odemeBaslat(req, res, (db, user, b) => SI.hesaplaSepet(db, user, b));
});

// App (Direkt-APK): statt Kasse eine Mail mit Login-Link an die Konto-E-Mail (gleiche Vorlage wie „İlanınız yayında“)
router.post('/baglanti-iste', authMiddleware, async (req, res) => {
  const GB = require('../lib/girisBaglantisi');
  const { istemciIp } = require('../lib/olay');
  const ip = istemciIp(req);
  try {
    if (req.girisKapsam) return res.status(403).json({ hata: 'Bu işlem için e-posta ve şifrenizle giriş yapmanız gerekir.', giris_gerekli: true });
    const u = req.user;
    const ilan = await SI.ilanKontrol(pool, u, (req.body || {}).ilan_id);
    if (await GB.appLimitAsildi(u.id)) {
      await GB.log('limit', { userId: u.id, ip, ua: req.headers['user-agent'] });
      return res.status(429).json({ hata: 'Çok fazla istek. Lütfen bir saat sonra tekrar deneyin.' });
    }
    if (!u.email || /\.invalid$/i.test(u.email)) return res.status(409).json({ hata: 'Hesabınızda e-posta adresi yok.' });
    require('../lib/ilanYayindaMail').dilKaydet(req).catch(() => {});
    const b = await GB.olustur(u.id, { kaynak: 'app', ilanId: ilan.id, ip });
    const M = require('../lib/ilanYayindaMail');
    const foto = (await pool.query('SELECT url FROM ilan_fotograflar WHERE ilan_id=$1 ORDER BY ana_foto DESC, sira ASC LIMIT 1', [ilan.id])).rows[0]?.url || null;
    const dil = require('../lib/mailMetin').dilKod(req.get('x-kb-dil')) || u.dil || 'tr';
    const mail = M.olustur({ ilan: { uuid: String(ilan.uuid), baslik: ilan.baslik, foto_url: foto }, ad: M.anredeAd(u), dil,
      superButon: true, metinAnahtar: 'super_baglanti', girisToken: b.token });
    let kanal = 'test';
    // Testkonten (test_verisi): keine echte Mail an @test-Adressen – nur protokollieren
    if (!u.test_verisi && !require('../lib/bilgiMail').TEST_ADRES.test(String(u.email))) {   // Fix-Paket 2: auch Testadressen
      const s = await require('../utils/mailer').sendMail({ to: u.email, subject: mail.konu, html: mail.html, text: mail.text });
      kanal = s.gonderildi ? (s.kanal || 'mail') : (s.kanal === 'log' ? 'log' : 'hata');
      if (!s.gonderildi && s.kanal !== 'log') {
        await GB.log('hata', { baglantiId: b.id, userId: u.id, ip, detay: { kanal } });
        return res.status(502).json({ hata: 'E-posta şu an gönderilemedi. Lütfen daha sonra tekrar deneyin.' });
      }
    }
    await GB.log('gonderildi', { baglantiId: b.id, userId: u.id, ip, ua: req.headers['user-agent'], detay: { kanal, dil: mail.dil, ilan_id: ilan.id } });
    res.json({ ok: true, eposta: GB.epostaMaske(u.email), gecerlilik_dk: GB.GECERLILIK_DK });
  } catch (e) { hataYanit(res, e, 'baglanti-iste'); }
});

// Fix 13 (10.12.2026, Burak „Ja, Fix 13“): Einlösen ist ein Vorgang ohne Geldfluss → auch in der App und in der
// Link-Sitzung aus der Mail erlaubt (gleich wie die 0-TL-Aktion über /siparis). Unverändert streng: Kimlik-Pflicht
// (lib/kimlikZorunlu.js), Eigentümer und Status der İlan, Restguthaben und Ablauf (SI.kontingentKullan, mit Sperre).
router.post('/kontingent-kullan', authMiddleware, async (req, res) => {
  try { res.json({ ok: true, ...(await SI.kontingentKullan(req.user, (req.body || {}).ilan_id)) }); }
  catch (e) { hataYanit(res, e, 'kontingent'); }
});

module.exports = router;
