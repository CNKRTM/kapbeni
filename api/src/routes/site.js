// P8 (08.12.2026): öffentliche Site-Konfiguration aus Admin › Sistem Ayarları.
// Liefert nur freigegebene Schlüssel (Firmendaten, Footer-Text, SEO) – keine Stundenbremse,
// keine Integrationen. Fehlende Firmendaten-Schlüssel = Rückfall im Frontend (data/sirket.ts).
const router = require('express').Router();
const { query } = require('../db/pool');
const siteAyar = require('../lib/siteAyar');

router.get('/genel', async (req, res) => {
  try {
    const o = await siteAyar.oku(query);
    res.set('Cache-Control', 'public, max-age=60');
    res.json(siteAyar.genel(o));
  } catch (e) {
    console.error('[site/genel]', e.message);
    // Ohne DB: leere Antwort, die Website nutzt ihre eingebauten Werte
    res.json({ sirket: {}, footer: { slogan: {} }, seo: { baslik: {}, aciklama: {} } });
  }
});

module.exports = router;
