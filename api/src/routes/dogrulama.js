// /api/satici-dogrulama — Stufe D1 (02.12.2026)
// Die alte „e-Devlet MVP“-Prüfung (feste OTP 123456, setzte e_devlet_dogrulandi=true ohne jede
// echte Prüfung) ist abgeschaltet: 410 Gone + Log. Die einzige Prüfung ist die T.C. kimlik no über
// services/tcDogrulama.js (PUT /api/auth/tc bzw. Kayıt). /durum liefert den neuen Status.
const router = require('express').Router();
const { query } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const tcModul = require('../services/tcDogrulama');

router.get('/durum', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query('SELECT tc_no_hash, tc_hmac, tc_dogrulama_durumu, tc_dogrulama_yontemi FROM users WHERE id=$1', [req.user.id]);
    const d = tcModul.durumu(rows[0]);
    res.json({ durum: d, tc_dogrulandi: d === 'dogrulandi', yontem: rows[0]?.tc_dogrulama_yontemi || null });
  } catch (e) { console.error('[satici-dogrulama/durum]', e.message); res.status(500).json({ hata: 'Durum alınamadı.' }); }
});

const kapali = (req, res) => {
  console.warn(`[satici-dogrulama] abgeschaltete Route ${req.method} ${req.originalUrl} aufgerufen`);
  res.status(410).json({ hata: 'Bu doğrulama yöntemi kullanılmıyor. T.C. kimlik numaranızı Hesabım › Kimlik bölümünden ekleyebilirsiniz.' });
};
router.post('/edevlet', kapali);
router.post('/otp', kapali);
module.exports = router;
