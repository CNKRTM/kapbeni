// ════════════════════════════════════════════════════════════════════════════
//  /api/banka — Hesabım › Banka bilgilerim (Paket B, Sammelliste 4 Punkt 5, 07.12.2026)
//  GET    → { uygun, kayitli, iban, hesap_sahibi, aciklama, kurumsal }
//  PUT    { iban, aciklama? } → speichern (TR-Prüfziffer, nur mit geprüfter Kimlik)
//  DELETE → jederzeit löschen
//  Regeln und Verschlüsselung: lib/banka.js. Hesap sahibi ist fest (Kimlik-Name bzw. Firma).
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const banka = require('../lib/banka');

async function ben(id) {
  const { rows } = await query('SELECT id, ad, soyad, hesap_tipi, firma_adi, tc_dogrulama_durumu FROM users WHERE id=$1 AND silindi_at IS NULL', [id]);
  return rows[0] || null;
}

router.get('/', authMiddleware, async (req, res) => {
  try {
    const u = await ben(req.user.id);
    if (!u) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    const b = await banka.oku(req.user.id);
    res.json({ uygun: banka.uygunMu(u), kayitli: !!b, iban: b ? banka.ibanGoster(b.iban) : '', aciklama: b ? b.aciklama : '',
      hesap_sahibi: banka.hesapSahibi(u), kurumsal: u.hesap_tipi === 'kurumsal', guncelleme: b ? b.updated_at : null });
  } catch (e) { console.error('[banka] GET', e.message); res.status(500).json({ hata: 'Banka bilgileri yüklenemedi.' }); }
});

router.put('/', authMiddleware, async (req, res) => {
  try {
    const u = await ben(req.user.id);
    if (!u) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    if (!banka.uygunMu(u)) return res.status(403).json({ hata: 'Banka bilgilerini kaydetmek için önce kimliğini Kap Beni uygulamasında doğrulamalısın.', kimlik_gerekli: true });
    if (!banka.hesapSahibi(u)) return res.status(400).json({ hata: 'Hesap sahibi adı bulunamadı.' });
    const iban = banka.ibanTemiz(req.body && req.body.iban);
    if (!banka.ibanGecerli(iban)) return res.status(400).json({ hata: 'Geçerli bir TR IBAN girin (TR ile başlayan 26 karakter).', alan: 'iban' });
    const aciklama = String((req.body && req.body.aciklama) || '').trim();
    if (aciklama.length > 140) return res.status(400).json({ hata: 'Açıklama en fazla 140 karakter olabilir.', alan: 'aciklama' });
    await banka.kaydet(req.user.id, { iban, aciklama });
    // Protokoll ohne IBAN (nur die letzten 4 Ziffern)
    await auditLog('banka.kaydet', 'api', { userId: req.user.id, detay: { iban_son4: iban.slice(-4) } });
    res.json({ ok: true, iban: banka.ibanGoster(iban) });
  } catch (e) { console.error('[banka] PUT', e.message); res.status(500).json({ hata: 'Banka bilgileri kaydedilemedi.' }); }
});

router.delete('/', authMiddleware, async (req, res) => {
  try {
    const silindi = await banka.sil(req.user.id);
    if (silindi) await auditLog('banka.sil', 'api', { userId: req.user.id });
    res.json({ ok: true, silindi });
  } catch (e) { console.error('[banka] DELETE', e.message); res.status(500).json({ hata: 'Banka bilgileri silinemedi.' }); }
});

module.exports = router;
