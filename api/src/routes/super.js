// ════════════════════════════════════════════════════════════════════════════
//  /api/super — Süper İlan (Sitzung 21, 07.12.2026). Logik in lib/superIlan.js.
//
//  GET  /fiyatlar            öffentlich: Preisliste bireysel/kurumsal + Kategorie-Faktor
//  GET  /benim               (auth) eigene İlanlar mit Süper-Status + Kontingent
//  GET  /onizleme            (auth) ?kod=&ilan_id=  Beträge (wie /odeme/paket/onizleme)
//  POST /siparis             (auth) {ilan_id, kod, onaylar, fatura} → iyzico wie /odeme/paket/baslat
//  POST /kurumsal-siparis    (auth, nur kurumsal) {kod, onaylar, fatura} → wie oben
//  POST /kontingent-kullan   (auth) {ilan_id} → 1 Einheit, 7 Tage Süper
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
  try { res.set('Cache-Control', 'public, max-age=60'); res.json(await SI.fiyatListesi()); }
  catch (e) { hataYanit(res, e, 'fiyatlar'); }
});

router.get('/benim', authMiddleware, async (req, res) => {
  try { res.json(await SI.benim(req.user.id)); } catch (e) { hataYanit(res, e, 'benim'); }
});

router.get('/onizleme', authMiddleware, async (req, res) => {
  try {
    const kurumsal = String(req.query.kod || '').startsWith('kurumsal_');
    const h = kurumsal ? await SI.hesaplaKurumsal(pool, req.user, { kod: req.query.kod })
      : await SI.hesaplaSuper(pool, req.user, { kod: req.query.kod, ilan_id: req.query.ilan_id });
    res.json({ urun_adi: h.urun_adi, kalem_tipi: h.kalem_tipi, liste_fiyati: h.liste_fiyati, indirim: h.indirim, ara_toplam: h.ara_toplam,
      kdv_orani: h.kdv_orani, kdv_tutari: h.kdv_tutari, toplam: h.toplam, gun: h.snapshot.gun, birim: h.snapshot.birim ?? null,
      faktor: h.snapshot.faktor ?? 1, uzatma: !!h.snapshot.uzatma, mevcut_bitis: h.ilan?.super_aktif ? h.ilan.boost_bitis : null });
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

router.post('/kontingent-kullan', authMiddleware, async (req, res) => {
  try { res.json({ ok: true, ...(await SI.kontingentKullan(req.user, (req.body || {}).ilan_id)) }); }
  catch (e) { hataYanit(res, e, 'kontingent'); }
});

module.exports = router;
