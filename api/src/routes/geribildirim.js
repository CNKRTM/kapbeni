// ════════════════════════════════════════════════════════════════════════════
//  /api/geri-bildirim — Rückmeldung an das Kap-Beni-Team.
//  Paket B (Sammelliste 4, Punkt 13, 07.12.2026): aus einem İlan oder Chat heraus wird das İlan
//  angehängt (ilan_uuid, konusma_id); Konu kommt von der Oberfläche vorbelegt (Titel + İlan-Nr.).
//  GET /oneriler (angemeldet): letzte Artikel/Unterhaltungen als Konu-Vorschläge.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const { query } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KATEGORI = ['oneri', 'hata', 'tesekkur', 'sikayet', 'soru', 'diger', 'ilan', 'mesaj'];

router.get('/oneriler', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(`SELECT DISTINCT ON (i.id) i.uuid AS ilan_uuid, i.baslik, COALESCE(i.ilan_no, i.ilan_numarasi) AS ilan_numarasi, k.id AS konusma_id,   -- E2 (Fix 8a): einheitlich ilan_no
        GREATEST(k.created_at, (SELECT MAX(m.created_at) FROM mesajlar m WHERE m.konusma_id=k.id)) AS zaman
      FROM konusmalar k JOIN ilanlar i ON i.id=k.ilan_id
      WHERE k.alici_id=$1 OR k.satici_id=$1 ORDER BY i.id, zaman DESC NULLS LAST`, [req.user.id]);
    rows.sort((a, b) => new Date(b.zaman || 0) - new Date(a.zaman || 0));
    res.json({ oneriler: rows.slice(0, 10).map((r) => ({ ilan_uuid: r.ilan_uuid, konusma_id: r.konusma_id,
      konu: `${String(r.baslik || '').slice(0, 70)}${r.ilan_numarasi ? ' (İlan no ' + r.ilan_numarasi + ')' : ''}` })) });
  } catch (e) { console.error('[geri-bildirim/oneriler]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

router.post('/', async (req, res) => {
  try {
    const b = req.body || {};
    const metin = String(b.metin || '').trim();
    if (!metin) return res.status(400).json({ hata: 'Mesaj boş olamaz.', alan: 'metin' });
    let uid = null;
    try { const jwt = require('jsonwebtoken'); const t = req.headers.authorization?.split(' ')[1]; if (t) { uid = jwt.verify(t, process.env.JWT_SECRET).id; } } catch { /* anonym */ }
    let ilanId = null, konusmaId = null;
    if (b.ilan_uuid && UUID_RE.test(String(b.ilan_uuid))) {
      const { rows } = await query('SELECT id FROM ilanlar WHERE uuid=$1', [b.ilan_uuid]);
      ilanId = rows[0] ? rows[0].id : null;
    }
    // Konversation nur anhängen, wenn sie dem Absender gehört
    if (uid && /^\d{1,10}$/.test(String(b.konusma_id || ''))) {
      const { rows } = await query('SELECT id, ilan_id FROM konusmalar WHERE id=$1 AND (alici_id=$2 OR satici_id=$2)', [Number(b.konusma_id), uid]);
      if (rows[0]) { konusmaId = rows[0].id; ilanId = ilanId || rows[0].ilan_id; }
    }
    const kategori = KATEGORI.includes(b.kategori) ? b.kategori : 'diger';
    const { rows } = await query(`INSERT INTO geri_bildirimler(user_id,kategori,konu,metin,email,ilan_id,konusma_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [uid, kategori, String(b.konu || '').slice(0, 100) || null, metin.slice(0, 5000), b.email ? String(b.email).slice(0, 255) : null, ilanId, konusmaId]);
    res.status(201).json({ ok: true, id: rows[0].id });
  } catch (e) { console.error('[geri-bildirim]', e.message); res.status(500).json({ hata: 'Geri bildirim gönderilemedi.' }); }
});
module.exports = router;
