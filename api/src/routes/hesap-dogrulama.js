// overnight5 Phase 3 — Hesap-Doğrulama (E-Mail neu; GSM/KYC redundant zu /api/gsm + /api/kyc,
// hier additiv als vereinheitlichtes /api/dogrulama). Spalten aus overnight4-Migration.
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');

// POST /api/dogrulama/email/gonder
router.post('/email/gonder', authMiddleware, async (req, res) => {
  try {
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query(`UPDATE users SET email_dogrulama_token=$1 WHERE id=$2`, [token, req.user.id]);
    const verifyUrl = `${require('../lib/host').siteKok(req)}/dogrula?token=${token}`;   // Testhost → test.kapbeni.com
    console.log(`[EMAIL-DOGR] ${req.user.email} → ${verifyUrl}`);
    res.json({ ok: true, message: 'Doğrulama linki e-postanıza gönderildi.' });
  } catch (err) {
    console.error('[dogrulama/email]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// GET /api/dogrulama/email/dogrula?token=xxx
router.get('/email/dogrula', async (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'Token eksik' });
  try {
    const { rows: [u] } = await pool.query(
      `UPDATE users SET email_dogrulandi=TRUE, email_dogrulama_token=NULL
       WHERE email_dogrulama_token=$1 RETURNING id, email`, [token]);
    if (!u) return res.status(400).json({ error: 'Geçersiz veya süresi dolmuş link' });
    res.json({ ok: true, message: 'E-posta adresiniz doğrulandı!' });
  } catch (err) {
    console.error('[dogrulama/email/dogrula]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// /api/dogrulama/gsm/* — abgeschaltet (NetGSM OTP Stufe 2, 08.12.2026): schrieb den Code ins Log und
// nutzte Math.random. Kein Frontend ruft sie auf. Einziger Weg ist /api/gsm (lib/sms/otp.js).
const gsmKapali = (req, res) => {
  console.warn(`[dogrulama/gsm] abgeschaltete Route ${req.method} ${req.originalUrl} aufgerufen`);
  res.status(410).json({ hata: 'Bu doğrulama yolu kullanılmıyor. Telefon doğrulaması /api/gsm üzerinden yapılır.' });
};
router.post('/gsm/gonder', gsmKapali);
router.post('/gsm/dogrula', gsmKapali);

// POST /api/dogrulama/kyc
router.post('/kyc', authMiddleware, async (req, res) => {
  const { kimlik_foto_url, selfie_foto_url } = req.body;
  try {
    const { rows: [k] } = await pool.query(
      `INSERT INTO kyc_dogrulama (user_id, kimlik_foto_url, selfie_foto_url, status)
       VALUES ($1,$2,$3,'bekliyor')
       ON CONFLICT (user_id) DO UPDATE SET kimlik_foto_url=$2, selfie_foto_url=$3, status='bekliyor', updated_at=NOW()
       RETURNING *`, [req.user.id, kimlik_foto_url, selfie_foto_url]);
    res.json(k);
  } catch (err) {
    console.error('[dogrulama/kyc]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// GET /api/dogrulama/status
router.get('/status', authMiddleware, async (req, res) => {
  try {
    const { rows: [u] } = await pool.query(
      `SELECT email_dogrulandi, telefon_dogrulandi, kyc_dogrulandi FROM users WHERE id=$1`, [req.user.id]);
    const { rows: [kyc] } = await pool.query(
      `SELECT status, admin_notu FROM kyc_dogrulama WHERE user_id=$1`, [req.user.id]);
    res.json({ ...u, kyc_basvuru: kyc || null });
  } catch (err) {
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

module.exports = router;
