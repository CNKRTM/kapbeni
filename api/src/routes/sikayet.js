const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { authMiddleware: authenticateToken } = require('../middleware/auth');
const { sendMail } = require('../utils/mailer');
const { sendWhatsApp } = require('../utils/whatsapp');

// Şikayet oluştur
// G3: Meldung aus dem Chat: konusma_id statt ilan_uuid → gemeldet wird das Gegenüber (sikayet_edilen_id).
// Dann zählt die Meldung nicht gegen das İlan des Verkäufers, wenn der Käufer gemeldet wird.
const SIKAYET_TIPLERI = ['platformda_olmamali', 'yasa_disi', 'dolandiricilik', 'yaniltici_ilan', 'spam', 'diger', 'taciz', 'sahte_hesap', 'mukerrer', 'yaniltici', 'sahte_ilan', 'yanlis_kategori', 'ticari_satis'];
router.post('/', authenticateToken, async (req, res) => {
  const { sikayet_tipi } = req.body || {};
  let ilan_uuid = req.body?.ilan_uuid;
  const aciklama = req.body?.aciklama == null ? null : String(req.body.aciklama).slice(0, 2000);
  try {
    if (sikayet_tipi && !SIKAYET_TIPLERI.includes(String(sikayet_tipi))) return res.status(400).json({ hata: 'Geçersiz şikayet nedeni.' });
    let konusmaId = null, edilen = null;
    if (req.body?.konusma_id != null) {
      if (!/^\d+$/.test(String(req.body.konusma_id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
      const { rows: [k] } = await pool.query(`SELECT k.*, i.uuid AS ilan_uuid FROM konusmalar k JOIN ilanlar i ON i.id=k.ilan_id WHERE k.id=$1`, [Number(req.body.konusma_id)]);
      if (!k || (k.alici_id !== req.user.id && k.satici_id !== req.user.id)) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
      konusmaId = k.id; ilan_uuid = k.ilan_uuid; edilen = k.alici_id === req.user.id ? k.satici_id : k.alici_id;
      const dup = await pool.query('SELECT id FROM sikayet WHERE konusma_id=$1 AND sikayet_eden=$2', [konusmaId, req.user.id]);
      if (dup.rows.length > 0) return res.json({ ok: true, mesaj: 'Zaten şikayet edilmiş.' });
    } else {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(ilan_uuid || ''))) return res.status(404).json({ hata: 'İlan bulunamadı' });
      const dup = await pool.query('SELECT id FROM sikayet WHERE ilan_uuid=$1 AND sikayet_eden=$2 AND konusma_id IS NULL', [ilan_uuid, req.user.id]);
      if (dup.rows.length > 0) return res.json({ ok: true, mesaj: 'Zaten şikayet edilmiş.' });
    }
    const { rows: [sahip] } = await pool.query('SELECT user_id FROM ilanlar WHERE uuid=$1', [ilan_uuid]);
    if (!edilen) edilen = sahip?.user_id || null;
    await pool.query('INSERT INTO sikayet (ilan_uuid,sikayet_eden,sikayet_tipi,aciklama,konusma_id,sikayet_edilen_id) VALUES ($1,$2,$3,$4,$5,$6)',
      [ilan_uuid, req.user.id, sikayet_tipi, aciklama, konusmaId, edilen]);
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'sikayet', hedefTip: konusmaId ? 'konusma' : 'ilan', hedefId: konusmaId || ilan_uuid, detay: { sikayet_tipi } });
    // Nur Meldungen gegen den İlan-Inhaber zählen am İlan
    if (sahip && edilen === sahip.user_id) {
      const result = await pool.query(
        'UPDATE ilanlar SET sikayet_sayisi=COALESCE(sikayet_sayisi,0)+1 WHERE uuid=$1 RETURNING sikayet_sayisi, user_id, baslik',
        [ilan_uuid]);
      const ilan = result.rows[0];
      // Stufe C2: keine Automatik (ab 3 Şikayet nur Priorität im Admin + interner Hinweis).
      if (ilan && ilan.sikayet_sayisi === 3) {
        try { await sendWhatsApp(`Ilan 3 sikayete ulasti, inceleyin: "${ilan.baslik}"`); } catch {}
      }
    }
    if (sikayet_tipi === 'ticari_satis' && edilen) {   // Händler-Erkennung (lib/ticari.js)
      const { rows: [eu] } = await pool.query('SELECT id, hesap_tipi, rol FROM users WHERE id=$1', [edilen]);
      if (eu) require('../lib/ticari').degerlendir(eu);
    }
    res.json({ ok: true });
  } catch (err) { console.error('[sikayet]', err.message); res.status(500).json({ hata: 'Şikayet kaydedilemedi.' }); }
});

// P4-Nebenbefund (08.12.2026): alte Admin-Routen mit requireAdmin (nur users.rol='admin',
// ohne admin_roller und admin_log) abgeschaltet -> 410. Kein Aufrufer in SPA/App/Admin;
// die Verwaltung läuft über den Admin (admin/server.js, :3002) mit Rollen und admin_log.
// Früher: GET /admin (alle Şikayetler), PATCH /:id (Status) -> Admin › Şikayetler (kontrol.js, ilan-sikayet).
router.all('/admin', (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));
router.patch('/:id', (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));

// GET /api/sikayet/benim — eigene Beschwerden des eingeloggten Nutzers
// (an echtes Schema angepasst: Tabelle `sikayet`, Spalten sikayet_eden/sikayet_tipi/ilan_uuid/created_at)
router.get('/benim', authenticateToken, async (req, res) => {
  try {
    const uid = req.user.id;
    const { rows } = await pool.query(
      `SELECT s.id, s.sikayet_tipi AS sikayet_turu, s.aciklama, s.durum, s.created_at,
              i.baslik AS ilan_baslik
       FROM sikayet s
       LEFT JOIN ilanlar i ON i.uuid = s.ilan_uuid
       WHERE s.sikayet_eden = $1
       ORDER BY s.created_at DESC
       LIMIT 50`,
      [uid]
    );
    res.json(rows);
  } catch (err) {
    console.error('[sikayet/benim]', err.message);
    res.status(500).json({ message: 'Hata' });
  }
});

module.exports = router;
