// ════════════════════════════════════════════════════════════════════════════
//  Engelle (Stufe G3, 09, 02.12.2026): eigene Blockliste.
//  Wirkung (lib/dolandiricilik.engelliMi, beide Richtungen): keine neue Konversation,
//  keine Nachricht, kein Teklif. Der Blockierte erfährt nur „iletişim kurulamıyor“.
//  GET /api/engel · POST /api/engel {kullanici_id: uuid} · DELETE /api/engel/:uuid
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const kisaAd = (u) => require('../lib/degerlendirme').kisaAd(u);

router.get('/', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(`SELECT u.uuid, u.ad, u.soyad, u.takma_ad, u.takma_ad_aktif, u.hesap_tipi, u.firma_adi, u.ad_goster, u.silindi_at, e.created_at
      FROM kullanici_engeller e JOIN users u ON u.id=e.engellenen WHERE e.engelleyen=$1 ORDER BY e.created_at DESC`, [req.user.id]);
    res.json({ engellenenler: rows.map((r) => ({ id: r.uuid, ad: kisaAd(r), created_at: r.created_at })) });
  } catch (e) { console.error('[engel] GET', e.message); res.status(500).json({ hata: 'Liste yüklenemedi.' }); }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const id = String(req.body?.kullanici_id || '');
    if (!UUID.test(id)) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    const { rows: [u] } = await query('SELECT id FROM users WHERE uuid=$1 AND silindi_at IS NULL', [id]);
    if (!u) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    if (u.id === req.user.id) return res.status(400).json({ hata: 'Kendinizi engelleyemezsiniz.' });
    await query('INSERT INTO kullanici_engeller(engelleyen, engellenen) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, u.id]);
    await auditLog('kullanici.engelle', 'api', { userId: req.user.id, hedefTip: 'user', hedefId: u.id });
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'engelle', hedefTip: 'user', hedefId: u.id });
    res.status(201).json({ ok: true });
  } catch (e) { console.error('[engel] POST', e.message); res.status(500).json({ hata: 'Engellenemedi.' }); }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    if (!UUID.test(req.params.id)) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    const r = await query('DELETE FROM kullanici_engeller e USING users u WHERE u.id=e.engellenen AND u.uuid=$2 AND e.engelleyen=$1', [req.user.id, req.params.id]);
    if (r.rowCount) await auditLog('kullanici.engel_kaldir', 'api', { userId: req.user.id, hedefTip: 'user' });
    res.json({ ok: true, kaldirildi: r.rowCount > 0 });
  } catch (e) { console.error('[engel] DELETE', e.message); res.status(500).json({ hata: 'Engel kaldırılamadı.' }); }
});

module.exports = router;
