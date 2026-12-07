const router = require('express').Router();
const { pool } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');

// WhatsApp Ayar
router.get('/whatsapp-ayar', async (req, res) => {
  const r = await pool.query('SELECT aktif, telefon, durum FROM whatsapp_ayar LIMIT 1');
  res.json(r.rows[0] || {});
});
// P4 (07.12.2026): alte Admin-Routen abgeschaltet (nur users.rol='admin', kein admin_log).
// WhatsApp-Einstellung und Kurumsal-Onay pflegt der Admin (:3002) über eigene Routen mit Rollen und admin_log.
// Das öffentliche GET /whatsapp-ayar oben bleibt (SPA liest es).
router.all(['/admin/kurumsal-bekleyenler', '/admin/kurumsal-onayla/:id'], (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));
router.patch('/whatsapp-ayar', (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));

// Anlaşma Notu
router.post('/anlasma-notu', authMiddleware, async (req, res) => {
  const { konusma_id, fiyat, urun_adi, teslimat_yontemi } = req.body;
  const r = await pool.query(`INSERT INTO anlasma_notlari (konusma_id,olusturan_id,fiyat,urun_adi,teslimat_yontemi,olusturulma)
     VALUES ($1,$2,$3,$4,$5,NOW()) RETURNING *`, [konusma_id || null, req.user.id, fiyat, urun_adi, teslimat_yontemi]);
  res.json({ ok: true, not: r.rows[0] });
});
router.get('/anlasma-notu/:konusmaId', authMiddleware, async (req, res) => {
  const r = await pool.query('SELECT * FROM anlasma_notlari WHERE konusma_id=$1 ORDER BY olusturulma DESC', [req.params.konusmaId]);
  res.json(r.rows);
});

// Hesap Silme — einziger Weg (lib/hesapSilme.js, Auftragssammlung H):
// Status silme_bekliyor, 30 Tage Frist, Anmeldung widerruft, danach Cron-Anonymisierung.
const hesapSilme = require('../lib/hesapSilme');
async function hesapSilRoute(req, res) {
  try {
    // v1.64 „Hemen sil“: sofort anonymisieren + Bilder löschen (lokal + R2); Bestätigung „SİL“ nötig.
    if (req.body?.hemen === true) {
      if (String(req.body.onay || '').trim().toLocaleUpperCase('tr-TR') !== 'SİL')
        return res.status(400).json({ hata: 'Onaylamak için SİL yazın.', alan: 'onay' });
      require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'hesap_silme_hemen', hedefTip: 'user', hedefId: req.user.id });
      await hesapSilme.silmeTalebi(req.user.id, { ip: req.ip, hemen: true });
      return res.json({ ok: true, silindi: true,
        mesaj: 'Hesabınız silindi. Kişisel bilgileriniz anonimleştirildi, görselleriniz silindi. Yasal saklama süresi olan kayıtlar süre sonunda imha edilir.' });
    }
    const { silinecek_tarih } = await hesapSilme.silmeTalebi(req.user.id, { ip: req.ip });
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'hesap_silme_talebi', hedefTip: 'user', hedefId: req.user.id, detay: { silinecek_tarih } });
    res.json({ ok: true, silinecek_tarih,
      mesaj: `Hesabınız ${new Date(silinecek_tarih).toLocaleDateString('tr-TR')} tarihinde silinecek. Bu tarihe kadar giriş yaparak iptal edebilirsiniz.` });
  } catch (e) {
    console.error('[hesap/sil]', e.message);
    res.status(e.status || 500).json({ hata: e.status ? e.message : 'Hesap silme talebi alınamadı. Lütfen tekrar deneyin.' });
  }
}
router.delete('/hesap/sil', authMiddleware, hesapSilRoute);
router.hesapSilRoute = hesapSilRoute;
// Seit E2E 1 prüft die Middleware token_version (tv im Token) – erst damit wirkt dieser Aufruf.
router.post('/auth/cikis-tumcihaz', authMiddleware, async (req, res) => {
  await pool.query('UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=$1', [req.user.id]);
  res.json({ ok: true });
});
module.exports = router;
