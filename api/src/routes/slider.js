const router = require('express').Router();
const { query } = require('../db/pool');
const { yasakliBul } = require('../lib/yasakliIfadeler');

// Stufe C3: nur aktive Slides im Zeitraum (baslangic/bitis), interne Felder nicht öffentlich,
// Slides mit verbotenen Begriffen werden serverseitig nicht ausgeliefert (doppelt zum Admin-Filter).
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(`SELECT id, baslik, alt_baslik, cta_text, cta_link, bg_renk_1, bg_renk_2, gorsel_url, sira, ornek
      FROM hero_slider
      WHERE aktif=true AND (baslangic_tarihi IS NULL OR baslangic_tarihi <= NOW()) AND (bitis_tarihi IS NULL OR bitis_tarihi >= NOW())
      ORDER BY sira, id`);
    res.set('Cache-Control', 'public, max-age=60');
    res.json(rows.filter((s) => !yasakliBul(s.baslik, s.alt_baslik, s.cta_text).length));
  } catch (e) { console.error('[slider]', e.message); res.status(500).json({ hata: 'Slider yüklenemedi' }); }
});
router.get('/trend', async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM trend_kategoriler WHERE aktif=true ORDER BY sira");
    res.json(rows);
  } catch (e) { console.error('[slider/trend]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});
module.exports = router;
