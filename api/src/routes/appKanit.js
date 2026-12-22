// Fix 35: App-Beweis über Google Play Integrity (lib/appKanit.js)
const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const { query } = require('../db/pool');
const K = require('../lib/appKanit');
const ip = (req) => require('../lib/olay').istemciIp(req) || 'unbekannt';
const grenze = (limit) => rateLimit({ windowMs: 15 * 60 * 1000, limit, keyGenerator: ip, standardHeaders: true, legacyHeaders: false,
  message: { hata: 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.' } });

router.get('/nonce', grenze(60), async (req, res) => {
  const m = await K.mod(query, req);
  res.set('Cache-Control', 'no-store').json(m ? { aktif: true, nonce: K.nonceNeu() } : { aktif: false });
});
router.post('/', grenze(20), async (req, res) => {
  try {
    if (!await K.mod(query, req)) return res.json({ aktif: false });
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length < 50 || token.length > 20000) return res.status(400).json({ hata: 'Geçersiz istek' });
    const r = await K.kanitAl(token);
    if (r.grund) { console.warn('[appKanit] Google-Urteil:', r.grund); return res.status(403).json({ hata: 'Uygulama doğrulanamadı.', kod: 'APP_KANIT_RED' }); }
    res.json({ aktif: true, kanit: r.kanit });
  } catch (e) { console.error('[appKanit]', e.message); res.status(503).json({ hata: 'Uygulama şu an doğrulanamıyor.' }); }
});
module.exports = router;
