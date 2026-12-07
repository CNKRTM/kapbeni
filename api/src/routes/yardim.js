// Yardım / FAQ (P2, 07.12.2026): Inhalte je Sprache in yardim_makaleleri (slug + dil eindeutig, sira = Reihenfolge).
// Sprache aus ?dil=, sonst Header X-Kb-Dil, sonst Türkisch; fehlt ein Artikel in der Sprache, kommt der türkische.
// Admin-Pflege folgt in P10 (schreibt in dieselbe Tabelle).
const router = require('express').Router();
const { query } = require('../db/pool');

const DILLER = new Set(['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az']);
function dilAl(req) {
  const d = String(req.query.dil || req.headers['x-kb-dil'] || 'tr').toLowerCase().slice(0, 5);
  return DILLER.has(d) ? d : 'tr';
}
// Je slug die Zeile der gewünschten Sprache, sonst die türkische
const SECIM = `SELECT DISTINCT ON (slug) slug, dil, kategori, baslik, icerik, sira
                 FROM yardim_makaleleri WHERE aktif=true AND dil IN ($1,'tr')`;
const SIRALI = (ek = '') => `SELECT * FROM (${SECIM} ORDER BY slug, (dil=$1) DESC) x ${ek} ORDER BY sira, slug`;

router.get('/kategoriler', async (req, res) => {
  try {
    const { rows } = await query(`SELECT kategori, MIN(sira) s FROM (${SECIM} ORDER BY slug, (dil=$1) DESC) x GROUP BY kategori ORDER BY s`, [dilAl(req)]);
    res.json(rows.map((r) => r.kategori));
  } catch (e) { res.status(500).json({ hata: 'Sorular yüklenemedi.' }); }
});
router.get('/ara', async (req, res) => {
  try {
    const q = `%${String(req.query.q || '').slice(0, 100)}%`;
    const { rows } = await query(SIRALI('WHERE baslik ILIKE $2 OR icerik ILIKE $2'), [dilAl(req), q]);
    res.json(rows.slice(0, 20));
  } catch (e) { res.status(500).json({ hata: 'Sorular yüklenemedi.' }); }
});
router.get('/:slug', async (req, res) => {
  try {
    const { rows } = await query(SIRALI('WHERE slug=$2'), [dilAl(req), String(req.params.slug).slice(0, 100)]);
    if (!rows[0]) return res.status(404).json({ hata: 'Makale bulunamadı' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ hata: 'Sorular yüklenemedi.' }); }
});
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(SIRALI(), [dilAl(req)]);
    res.json(rows);
  } catch (e) { res.status(500).json({ hata: 'Sorular yüklenemedi.' }); }
});
module.exports = router;
