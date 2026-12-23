// Fix 29 (Burak 20.12.2026): Rückfrage „Ürününü sattın mı? / Ürünü aldın mı?“ (lib/satildiSoru.js)
//   GET  /api/satildi-soru/ilan/:uuid   offene Fragen des angemeldeten Nutzers zu diesem İlan
//   POST /api/satildi-soru/:id/cevap    { cevap: 'evet' | 'hayir' | 'satista' | 'vazgecti' }
const router = require('express').Router();
const { authMiddleware } = require('../middleware/auth');
const lib = require('../lib/satildiSoru');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/ilan/:uuid', authMiddleware, async (req, res) => {
  try {
    if (!UUID_RE.test(String(req.params.uuid))) return res.json({ sorular: [] });
    res.json({ sorular: await lib.acikSorular(req.params.uuid, req.user.id) });
  } catch (e) { console.error('[satildi-soru]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

router.post('/:id/cevap', authMiddleware, async (req, res) => {
  try {
    if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Soru bulunamadı.' });
    const r = await lib.cevapla(Number(req.params.id), req.user.id, String((req.body && req.body.cevap) || ''));
    if (r.hata) return res.status(r.status || 400).json({ hata: r.hata });
    res.json(r);
  } catch (e) { console.error('[satildi-soru/cevap]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı.' }); }
});

module.exports = router;
