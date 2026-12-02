// Gespeicherte Suchen („Aramayı kaydet“), nur für angemeldete Nutzer.
// Stufe B (07, 02.12.2026): alle Filter in `filtreler` (JSON), Prüfung der Eingaben,
// höchstens 50 je Konto; Fehler als 4xx/500 statt unbehandelter Ausnahme.
const router = require('express').Router();
const { query } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');

const MAX_JE_KONTO = 50;
const zahlOderNull = (v) => { const n = Number(v); return v === null || v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? null : n; };

// Nur bekannte Schlüssel übernehmen, Werte kurz halten
function filtreTemizle(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const aus = {};
  const txt = (v, n = 80) => String(v).slice(0, n);
  if (f.kategori) aus.kategori = txt(f.kategori, 120);
  if (f.il) aus.il = txt(f.il, 60);
  if (f.ilce) aus.ilce = txt(f.ilce, 60);
  if (zahlOderNull(f.min) != null) aus.min = zahlOderNull(f.min);
  if (zahlOderNull(f.max) != null) aus.max = zahlOderNull(f.max);
  if (Array.isArray(f.durum)) aus.durum = f.durum.slice(0, 4).map((x) => txt(x, 20));
  if (f.videolu) aus.videolu = true;
  if (f.siralama) aus.siralama = txt(f.siralama, 20);
  if (f.oz && typeof f.oz === 'object') {
    aus.oz = {};
    for (const [k, v] of Object.entries(f.oz).slice(0, 20)) if (/^[a-z0-9_]{1,60}$/.test(k) && Array.isArray(v)) aus.oz[k] = v.slice(0, 20).map((x) => txt(x));
  }
  if (f.ozAralik && typeof f.ozAralik === 'object') {
    aus.ozAralik = {};
    for (const [k, v] of Object.entries(f.ozAralik).slice(0, 20)) if (/^[a-z0-9_]{1,60}$/.test(k) && v && typeof v === 'object')
      aus.ozAralik[k] = { min: zahlOderNull(v.min), max: zahlOderNull(v.max) };
  }
  return aus;
}

router.get('/', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(`SELECT a.*, k.slug AS kategori_slug, k.ad AS kategori_ad FROM kayitli_aramalar a
      LEFT JOIN kategoriler k ON k.id=a.kategori_id WHERE a.user_id=$1 ORDER BY a.id DESC`, [req.user.id]);
    res.json(rows);
  } catch (e) { console.error('[kayitli]', e.message); res.status(500).json({ hata: 'Kayıtlı aramalar yüklenemedi' }); }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const b = req.body || {};
    const terim = b.arama_terimi ? String(b.arama_terimi).trim().slice(0, 200) : null;
    const filtreler = filtreTemizle(b.filtreler);
    let kategoriId = Number.isInteger(Number(b.kategori_id)) && Number(b.kategori_id) > 0 ? Number(b.kategori_id) : null;
    if (!kategoriId && filtreler && filtreler.kategori) {
      const k = await query('SELECT id FROM kategoriler WHERE slug=$1', [filtreler.kategori]);
      kategoriId = k.rows[0] ? k.rows[0].id : null;
    }
    if (!terim && !kategoriId && !(filtreler && Object.keys(filtreler).length))
      return res.status(400).json({ hata: 'Kaydedilecek bir arama veya filtre yok.' });
    const { rows: c } = await query('SELECT count(*)::int n FROM kayitli_aramalar WHERE user_id=$1', [req.user.id]);
    if (c[0].n >= MAX_JE_KONTO) return res.status(400).json({ hata: `En fazla ${MAX_JE_KONTO} arama kaydedebilirsiniz.` });
    const fmin = zahlOderNull(b.fiyat_min ?? (filtreler && filtreler.min));
    const fmax = zahlOderNull(b.fiyat_max ?? (filtreler && filtreler.max));
    const { rows } = await query(`INSERT INTO kayitli_aramalar(user_id,arama_terimi,kategori_id,fiyat_min,fiyat_max,filtreler)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *`, [req.user.id, terim, kategoriId, fmin, fmax, filtreler ? JSON.stringify(filtreler) : null]);
    res.status(201).json(rows[0]);
  } catch (e) { console.error('[kayitli]', e.message); res.status(500).json({ hata: 'Arama kaydedilemedi' }); }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz kayıt' });
  try { await query('DELETE FROM kayitli_aramalar WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]); res.json({ ok: true }); }
  catch (e) { console.error('[kayitli]', e.message); res.status(500).json({ hata: 'Silinemedi' }); }
});

router.put('/:id/bildirim', authMiddleware, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz kayıt' });
  try {
    const { rows } = await query('UPDATE kayitli_aramalar SET bildirim_aktif=NOT bildirim_aktif WHERE id=$1 AND user_id=$2 RETURNING *', [req.params.id, req.user.id]);
    res.json(rows[0] || {});
  } catch (e) { console.error('[kayitli]', e.message); res.status(500).json({ hata: 'Kaydedilemedi' }); }
});

module.exports = router;
