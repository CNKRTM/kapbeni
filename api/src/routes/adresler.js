const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { authMiddleware: authenticateToken } = require('../middleware/auth');

// Fix 8b (offener Punkt 8a/E6): Adress-Typ wird gespeichert und zurückgegeben.
// Interne Werte: 'teslimat' (angezeigt „İletişim adresi“, Standard) | 'fatura' („Fatura adresi“), CHECK in der DB.
const TIPLER = ['teslimat', 'fatura'];
const tipAus = (v) => (TIPLER.includes(v) ? v : null);
const ID_RE = /^\d{1,9}$/;

/**
 * Fix 11 (N12): Kurumsal-Konten haben ihre Firmenadresse in users.ticari_adres (Satıcı bilgileri). Solange
 * keine eigene Fatura-Adresse gespeichert ist, erscheint sie hier als Fatura-Adresse (nur lesen, id=null,
 * kaynak='kurumsal'). Geändert wird sie in Hesabım › Satıcı bilgileri; keine Kopie in der Tabelle, damit es
 * nur eine Quelle gibt.
 */
function firmaAdresi(u) {
  if (!u || u.hesap_tipi !== 'kurumsal' || !String(u.ticari_adres || '').trim()) return null;
  let satir = String(u.ticari_adres).trim();
  const ende = u.sehir && u.ilce ? `, ${u.ilce} / ${u.sehir}` : null;
  if (ende && satir.endsWith(ende)) satir = satir.slice(0, -ende.length);
  return { id: null, kaynak: 'kurumsal', salt_okunur: true, tip: 'fatura', baslik: u.firma_adi || 'Firma adresi',
    adres_satiri: satir, ilce: ende ? u.ilce : null, il: ende ? u.sehir : null, posta_kodu: null, ulke: 'Türkiye' };
}

router.get('/', authenticateToken, async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM adresler WHERE kullanici_id=$1 ORDER BY id', [req.user.id]);
    const u = (await pool.query('SELECT hesap_tipi, firma_adi, ticari_adres, sehir, ilce FROM users WHERE id=$1', [req.user.id])).rows[0];
    const firma = r.rows.some((a) => a.tip === 'fatura') ? null : firmaAdresi(u);
    res.json(firma ? [firma, ...r.rows] : r.rows);
  } catch (e) { console.error('[adresler]', e.message); res.status(500).json({ hata: 'Adresler yüklenemedi.' }); }
});

router.post('/', authenticateToken, async (req, res) => {
  try {
    const { baslik, adres_satiri, ilce, il, posta_kodu, ulke, tip } = req.body || {};
    if (tip !== undefined && !tipAus(tip)) return res.status(400).json({ hata: 'Geçersiz adres türü.' });
    const r = await pool.query(`INSERT INTO adresler (kullanici_id,baslik,adres_satiri,ilce,il,posta_kodu,ulke,tip)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.user.id, baslik, adres_satiri, ilce, il, posta_kodu, ulke || 'Türkiye', tipAus(tip) || 'teslimat']);
    res.json(r.rows[0]);
  } catch (e) { console.error('[adresler]', e.message); res.status(500).json({ hata: 'Adres kaydedilemedi.' }); }
});

router.put('/:id', authenticateToken, async (req, res) => {
  try {
    if (!ID_RE.test(req.params.id)) return res.status(404).json({ hata: 'Adres bulunamadı.' });
    const { baslik, adres_satiri, ilce, il, posta_kodu, tip } = req.body || {};
    if (tip !== undefined && !tipAus(tip)) return res.status(400).json({ hata: 'Geçersiz adres türü.' });
    // tip fehlt (ältere Clients) → gespeicherten Typ behalten
    const r = await pool.query(`UPDATE adresler SET baslik=$1,adres_satiri=$2,ilce=$3,il=$4,posta_kodu=$5,tip=COALESCE($8,tip)
      WHERE id=$6 AND kullanici_id=$7 RETURNING *`,
    [baslik, adres_satiri, ilce, il, posta_kodu, req.params.id, req.user.id, tipAus(tip)]);
    if (!r.rows[0]) return res.status(404).json({ hata: 'Adres bulunamadı.' });
    res.json({ ok: true, adres: r.rows[0] });
  } catch (e) { console.error('[adresler]', e.message); res.status(500).json({ hata: 'Adres kaydedilemedi.' }); }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    if (!ID_RE.test(req.params.id)) return res.status(404).json({ hata: 'Adres bulunamadı.' });
    await pool.query('DELETE FROM adresler WHERE id=$1 AND kullanici_id=$2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (e) { console.error('[adresler]', e.message); res.status(500).json({ hata: 'Adres silinemedi.' }); }
});
module.exports = router;
module.exports.firmaAdresi = firmaAdresi;
