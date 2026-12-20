// overnight5 Phase 2 — additive Ilan-Routen (eigene Datei, VOR ilanlar.js gemountet,
// damit /boosted etc. nicht vom /:uuid-Detailhandler geschluckt werden).
// An echtes Schema angepasst: kein i.fotolar/i.il/u.ad_soyad — Foto via ilan_fotograflar-Subquery,
// Ort via sehir/ilce, Name aus ad/soyad.
const express = require('express');
const router = express.Router();
const pool = require('../db/pool'); // { query, pool, auditLog } → pool.query()
const { authMiddleware } = require('../middleware/auth');
const { oeffentlichSql } = require('../lib/oeffentlich');
const meiliSync = require('../lib/meiliSync');
const { superSql } = require('../lib/superIlan');

// ── Boosted İlanlar für Homepage ──────────────────────────────────────────
router.get('/boosted', async (req, res) => {
  try {
    // Stufe E: optional ?kategori=<slug> – nur Süper-İlanlar dieser Kategorie samt zwei Unterebenen
    // (vorher zeigte die Kategorieseite Süper-İlanlar aus allen Kategorien, z. B. Karavan auf Yapı Market)
    const slug = typeof req.query.kategori === 'string' && /^[a-z0-9-]{1,80}$/.test(req.query.kategori) ? req.query.kategori : null;
    // Fix 18: Teilbaum über kategoriler.yol (bis Ebene 4)
    const katSql = slug ? `AND k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug=$1)]` : '';
    const { rows } = await pool.query(`
      SELECT i.id, i.uuid, i.baslik, i.fiyat, i.sehir, i.ilce, i.boost_type, i.boost_bitis, true AS super, i.ilan_no, i.ilan_numarasi, i.views,
             kb_gorunen_ad(u) AS satici_ad,
             (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS ana_foto,
             i.created_at, i.durum, i.pazarlik, i.has_video, i.test_verisi, i.ornek_vitrin, ${require('../lib/degerlendirme').kartPuanSql('i')}, k.ad AS kategori_ad, k.slug AS kategori_slug,
             -- Stufe E: Merkmale mitliefern (z. B. fiyat_birimi → „/gün“ auch auf Süper-Karten)
             (SELECT json_object_agg(t.alan_adi, v.deger) FROM ilan_ozellik_degerleri v
                JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id) AS ozellik_degerleri
      FROM ilanlar i JOIN users u ON u.id = i.user_id LEFT JOIN kategoriler k ON k.id=i.kategori_id
      -- Stufe B: vorher ohne Statuspruefung (auch pasif/moderasyonda erschienen)
      -- Sitzung 21: nur echte, laufende Süper-İlanlar (vorher jeder boost_type, auch ohne Ablaufdatum)
      WHERE ${oeffentlichSql('i')}${require('../lib/oeffentlich').listeSql('i')} AND ${superSql('i')} ${katSql}
      ORDER BY COALESCE(i.ornek_vitrin,false) ASC, RANDOM() LIMIT 20   -- Fix 29: echte Süper vor Örnek-Süper
    `, slug ? [slug] : []);
    res.json(rows.map(require('../lib/oeffentlich').ornekMaske));
  } catch (err) {
    console.error('[ilanlar/boosted]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// ── Fix-Paket 8a (K3): Vorbelegung İl/İlçe im İlan-ver-Assistenten ─────────
// Zuletzt verwendeter Ort = neueste eigene Anzeige mit Ort (jeder Zustand, auch pasif);
// gibt es keine, İl/İlçe aus dem Profil (Hesabım). Nur für den eingeloggten Nutzer selbst.
// Muss vor ilanlar.js stehen, sonst schluckt der /:uuid-Detailhandler den Pfad.
router.get('/son-konum', authMiddleware, async (req, res) => {
  try {
    const { rows: [ilan] } = await pool.query(
      `SELECT sehir, ilce FROM ilanlar
        WHERE user_id=$1 AND COALESCE(TRIM(sehir),'')<>''
        ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 1`, [req.user.id]);
    if (ilan) return res.json({ il: ilan.sehir.trim(), ilce: (ilan.ilce || '').trim() || null, kaynak: 'ilan' });
    const { rows: [u] } = await pool.query('SELECT sehir, ilce FROM users WHERE id=$1', [req.user.id]);
    const il = (u?.sehir || '').trim();
    if (il) return res.json({ il, ilce: (u.ilce || '').trim() || null, kaynak: 'profil' });
    res.json({ il: null, ilce: null, kaynak: null });
  } catch (err) {
    console.error('[ilanlar/son-konum]', err.message);
    res.status(500).json({ hata: 'Sunucu hatası' });
  }
});

// ── İlan Takip Et / Bırak (toggle) ───────────────────────────────────────
router.post('/:id/takip', authMiddleware, async (req, res) => {
  const ilan_id = parseInt(req.params.id);
  const user_id = req.user.id;
  if (!ilan_id) return res.status(400).json({ error: 'Geçersiz ilan' });
  try {
    const { rows: [existing] } = await pool.query(
      `SELECT id FROM ilan_takipciler WHERE ilan_id=$1 AND user_id=$2`, [ilan_id, user_id]);
    if (existing) {
      await pool.query(`DELETE FROM ilan_takipciler WHERE ilan_id=$1 AND user_id=$2`, [ilan_id, user_id]);
      res.json({ takip: false });
    } else {
      // Fix 29: Örnek- und verkaufte İlanlar kann man nicht neu verfolgen (Beenden bleibt immer möglich)
      const { rows: [il] } = await pool.query('SELECT ornek_vitrin, ilan_durum FROM ilanlar WHERE id=$1', [ilan_id]);
      if (require('../lib/ornekVitrin').sperreYanit(res, il)) return;
      await pool.query(
        `INSERT INTO ilan_takipciler (ilan_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [ilan_id, user_id]);
      res.json({ takip: true });
    }
  } catch (err) {
    console.error('[ilanlar/takip]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// ── Takip durumu + Sayı ───────────────────────────────────────────────────
router.get('/:id/takip', authMiddleware, async (req, res) => {
  const ilan_id = parseInt(req.params.id);
  const user_id = req.user.id;
  try {
    const { rows: [existing] } = await pool.query(
      `SELECT id FROM ilan_takipciler WHERE ilan_id=$1 AND user_id=$2`, [ilan_id, user_id]);
    const { rows: [count] } = await pool.query(
      `SELECT COUNT(*) AS sayi FROM ilan_takipciler WHERE ilan_id=$1`, [ilan_id]);
    res.json({ takip: !!existing, sayi: parseInt(count.sayi) });
  } catch (err) {
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// ── Fiyat Güncelle + Takipçilere Mail (Stub) ─────────────────────────────
router.patch('/:id/fiyat', authMiddleware, async (req, res) => {
  const ilan_id = parseInt(req.params.id);
  const { fiyat } = req.body;
  const user_id = req.user.id;
  try {
    const { rows: [ilan] } = await pool.query(
      `SELECT fiyat, baslik, user_id FROM ilanlar WHERE id=$1`, [ilan_id]);
    if (!ilan || ilan.user_id !== user_id) return res.status(403).json({ error: 'Yetkisiz' });
    const eskiFiyat = parseFloat(ilan.fiyat);
    const yeniFiyat = parseFloat(fiyat);
    if (!(yeniFiyat > 0)) return res.status(400).json({ error: 'Geçersiz fiyat' });
    const { rows: [neu] } = await pool.query(`UPDATE ilanlar SET fiyat=$1 WHERE id=$2 RETURNING uuid`, [yeniFiyat, ilan_id]);
    if (neu) await meiliSync.syncListing(String(neu.uuid));
    require('../lib/olay').kaydet(req, { userId: user_id, olay: 'ilan_duzenle', hedefTip: 'ilan', hedefId: ilan_id,
      detay: { baslik: ilan.baslik, fiyat_eski: eskiFiyat, fiyat_yeni: yeniFiyat } });
    if (yeniFiyat < eskiFiyat) {
      const { rows: takipciler } = await pool.query(`
        SELECT u.email, (u.ad || ' ' || COALESCE(u.soyad,'')) AS ad_soyad
        FROM ilan_takipciler t JOIN users u ON u.id = t.user_id WHERE t.ilan_id = $1`, [ilan_id]);
      for (const t of takipciler) {
        console.log(`[MAIL] Fiyat düşüşü: ${t.email} | ${ilan.baslik} | ${eskiFiyat}→${yeniFiyat} TL`);
      }
    }
    res.json({ ok: true, fiyat: yeniFiyat });
  } catch (err) {
    console.error('[ilanlar/fiyat]', err.message);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// ── Views incrementieren ──────────────────────────────────────────────────
router.post('/:id/view', async (req, res) => {
  try {
    await pool.query(`UPDATE ilanlar SET views = COALESCE(views,0) + 1 WHERE id=$1`, [parseInt(req.params.id)]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

module.exports = router;
