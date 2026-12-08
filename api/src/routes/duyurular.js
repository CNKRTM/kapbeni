// P10 (08.12.2026): öffentliche Inhalte aus Admin › İçerik.
// GET /api/duyurular?hedef=web|app → { duyurular, laufband, nasil }
//  - duyurular: aktive Hinweise im Zeitraum für das Ziel (hepsi + web bzw. app), alle Sprachen;
//    v = Stand (Epoch) → „Kapat“ merkt sich die Website je id+v, eine geänderte Duyuru erscheint wieder.
//  - laufband / nasil: null = die Website nutzt ihre eingebauten Texte.
// Keine personenbezogenen Daten, Cache 60 s.
const router = require('express').Router();
const { query } = require('../db/pool');
const icerik = require('../lib/icerik');

router.get('/', async (req, res) => {
  const hedef = req.query.hedef === 'app' ? 'app' : 'web';
  try {
    const o = await icerik.oeffentlich(query);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      duyurular: o.duyurular.filter((d) => d.hedef === 'hepsi' || d.hedef === hedef)
        .map(({ hedef: _h, ...d }) => ({ ...d, v: Number(d.v) })),
      laufband: o.laufband,
      nasil: o.nasil,
    });
  } catch (e) {
    console.error('[duyurular]', e.message);
    // Ohne DB: leere Antwort, die Website zeigt ihre festen Texte und kein Band
    res.json({ duyurular: [], laufband: null, nasil: null });
  }
});

module.exports = router;
