const router = require('express').Router();
const { query } = require('../db/pool');
const { yasakliBul } = require('../lib/yasakliIfadeler');

// Stufe C3: nur aktive Slides im Zeitraum (baslangic/bitis), interne Felder nicht öffentlich,
// Slides mit verbotenen Begriffen werden serverseitig nicht ausgeliefert (doppelt zum Admin-Filter).
// P1 (07.12.2026): hero_slider ist die einzige Quelle des Startseiten-Sliders. Neu ausgeliefert:
// kategori_slug, etiket, zweiter Knopf (cta2_*) und ceviri (Übersetzungen je Sprache, TR = Spalten).
const cevMetin = (c) => Object.values(c && typeof c === 'object' ? c : {}).flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : []));
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(`SELECT id, baslik, alt_baslik, cta_text, cta_link, bg_renk_1, bg_renk_2, gorsel_url, sira, ornek,
        kategori_slug, etiket, cta2_text, cta2_link, ceviri
      FROM hero_slider
      WHERE aktif=true AND (baslangic_tarihi IS NULL OR baslangic_tarihi <= NOW()) AND (bitis_tarihi IS NULL OR bitis_tarihi >= NOW())
      ORDER BY sira, id`);
    // Fix 20: Folien zu ausgeblendeten Bereichen (Kategorie oder /kategori/<slug>-Link in Araç, Emlak, Kiralama) weglassen
    const bereich = require('../lib/bereich');
    const linkSlug = (l) => { const m = /\/kategori\/([a-z0-9-]+)/.exec(String(l || '')); return m ? m[1] : null; };
    const gizli = (s) => [s.kategori_slug, linkSlug(s.cta_link), linkSlug(s.cta2_link)].some((x) => x && bereich.gizliSlug(x));
    res.set('Cache-Control', 'public, max-age=20');
    res.json(rows.filter((s) => !gizli(s) && !yasakliBul(s.baslik, s.alt_baslik, s.cta_text, s.cta2_text, s.etiket, ...cevMetin(s.ceviri)).length));
  } catch (e) { console.error('[slider]', e.message); res.status(500).json({ hata: 'Slider yüklenemedi' }); }
});
router.get('/trend', async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM trend_kategoriler WHERE aktif=true ORDER BY sira");
    res.json(rows);
  } catch (e) { console.error('[slider/trend]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});
module.exports = router;
