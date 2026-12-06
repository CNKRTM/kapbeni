// ════════════════════════════════════════════════════════════════════════════
//  /api/degerlendirme — Bewertungen Käufer <-> Verkäufer (Stufe G1, 09, 02.12.2026)
//  Regeln und Berechtigung: lib/degerlendirme.js. Admin-Seite: admin/guven.js.
//  Öffentlich nur 'yayinda', Namen nur gekürzt („Elif K.“).
// ════════════════════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const dg = require('../lib/degerlendirme');
const bildirim = require('../lib/bildirim');
const olay = require('../lib/olay');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIKAYET_NEDEN = ['hakaret', 'yanlis_bilgi', 'alakasiz', 'kisisel_veri', 'sahte', 'diger'];

/** Nutzer über uuid oder numerische id finden. */
async function nutzerBul(kennung) {
  const k = String(kennung || '');
  if (UUID_RE.test(k)) return (await query('SELECT * FROM users WHERE uuid=$1', [k])).rows[0] || null;
  if (/^\d+$/.test(k)) return (await query('SELECT * FROM users WHERE id=$1', [Number(k)])).rows[0] || null;
  return null;
}
async function ilanBul(kennung) {
  const k = String(kennung || '');
  if (UUID_RE.test(k)) return (await query('SELECT id, uuid, user_id, baslik FROM ilanlar WHERE uuid=$1', [k])).rows[0] || null;
  if (/^\d+$/.test(k)) return (await query('SELECT id, uuid, user_id, baslik FROM ilanlar WHERE id=$1', [Number(k)])).rows[0] || null;
  return null;
}

// Zeile -> öffentliche Form (ohne interne ids des Bewertenden)
const LISTE_SQL = `
  SELECT d.id, d.puan, d.yorum, d.rol, d.created_at, d.cevap, d.cevap_at, d.durum,
         i.uuid AS ilan_uuid, i.baslik AS ilan_baslik,
         v.uuid AS veren_uuid, v.ad AS v_ad, v.soyad AS v_soyad, v.takma_ad AS v_takma, v.takma_ad_aktif AS v_takma_aktif,
         v.hesap_tipi AS v_tip, v.firma_adi AS v_firma, v.ad_goster AS v_goster, v.silindi_at AS v_sil,
         a.uuid AS alan_uuid, a.ad AS a_ad, a.soyad AS a_soyad, a.takma_ad AS a_takma, a.takma_ad_aktif AS a_takma_aktif,
         a.hesap_tipi AS a_tip, a.firma_adi AS a_firma, a.ad_goster AS a_goster, a.silindi_at AS a_sil
    FROM degerlendirmeler d
    LEFT JOIN ilanlar i ON i.id=d.ilan_id
    JOIN users v ON v.id=d.degerlendiren
    JOIN users a ON a.id=d.degerlendirilen`;
const zeile = (r) => ({
  id: r.id, puan: r.puan, yorum: r.yorum, rol: r.rol, created_at: r.created_at, durum: r.durum,
  cevap: r.cevap, cevap_at: r.cevap_at, ilan_uuid: r.ilan_uuid, ilan_baslik: r.ilan_baslik,
  degerlendiren_id: r.veren_uuid,
  degerlendiren_ad: dg.kisaAd({ ad: r.v_ad, soyad: r.v_soyad, takma_ad: r.v_takma, takma_ad_aktif: r.v_takma_aktif, hesap_tipi: r.v_tip, firma_adi: r.v_firma, ad_goster: r.v_goster, silindi_at: r.v_sil }),
  degerlendirilen_id: r.alan_uuid,
  degerlendirilen_ad: dg.kisaAd({ ad: r.a_ad, soyad: r.a_soyad, takma_ad: r.a_takma, takma_ad_aktif: r.a_takma_aktif, hesap_tipi: r.a_tip, firma_adi: r.a_firma, ad_goster: r.a_goster, silindi_at: r.a_sil }),
});

// Plattformweite Kennzahl (Altbestand, öffentlich)
router.get('/istatistik', async (req, res) => {
  try {
    const r = await query(`SELECT ROUND(AVG(puan)::numeric,1) AS ortalama, COUNT(*)::int AS toplam FROM degerlendirmeler WHERE durum='yayinda'`);
    const dgl = await query(`SELECT puan, COUNT(*)::int AS cnt FROM degerlendirmeler WHERE durum='yayinda' GROUP BY puan`);
    const dagilim = {}; dgl.rows.forEach((x) => { dagilim[x.puan] = x.cnt; });
    res.json({ ortalama: Number(r.rows[0]?.ortalama) || 0, toplam: r.rows[0]?.toplam || 0, dagilim });
  } catch (e) { console.error('[degerlendirme/istatistik]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

// Öffentlich: Bewertungen eines Nutzers (?rol=satici|alici, sonst beide) + Zusammenfassung
router.get('/kullanici/:id', async (req, res) => {
  try {
    const u = await nutzerBul(req.params.id);
    if (!u || u.silindi_at) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    const rol = ['satici', 'alici'].includes(req.query.rol) ? req.query.rol : null;
    const limit = Math.min(Math.max(+req.query.limit || 30, 1), 100);
    const p = [u.id]; let w = `d.degerlendirilen=$1 AND d.durum='yayinda'`;
    if (rol) { p.push(rol); w += ` AND d.rol=$2`; }
    const { rows } = await query(`${LISTE_SQL} WHERE ${w} ORDER BY d.created_at DESC LIMIT ${limit}`, p);
    res.json({ ozet: dg.ozet(u), degerlendirmeler: rows.map(zeile) });
  } catch (e) { console.error('[degerlendirme/kullanici]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

// Eigene: ?tur=aldiklarim (Standard) | verdiklerim
router.get('/benim', authMiddleware, async (req, res) => {
  try {
    const verdik = req.query.tur === 'verdiklerim';
    const { rows } = await query(
      `${LISTE_SQL} WHERE ${verdik ? 'd.degerlendiren=$1' : "d.degerlendirilen=$1 AND d.durum='yayinda'"} ORDER BY d.created_at DESC LIMIT 100`,
      [req.user.id]);
    const { rows: ben } = await query('SELECT satici_puan_ort, satici_puan_say, alici_puan_ort, alici_puan_say FROM users WHERE id=$1', [req.user.id]);
    res.json({ ozet: dg.ozet(ben[0]), degerlendirmeler: rows.map(zeile) });
  } catch (e) { console.error('[degerlendirme/benim]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

// Offene Bewertungen (zu bewerten)
router.get('/bekleyen', authMiddleware, async (req, res) => {
  try { res.json({ bekleyen: await dg.bekleyenler(req.user.id) }); }
  catch (e) { console.error('[degerlendirme/bekleyen]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

// Bewertung abgeben: { ilan_id|ilan_uuid, degerlendirilen_id (uuid|id), puan 1–5, yorum? }
router.post('/', authMiddleware, async (req, res) => {
  try {
    const b = req.body || {};
    const puan = Number(b.puan);
    if (!Number.isInteger(puan) || puan < 1 || puan > 5) return res.status(400).json({ hata: 'Lütfen 1 ile 5 arasında puan verin.', alan: 'puan' });
    const yorum = String(b.yorum || '').replace(/\s+/g, ' ').trim();
    if (yorum.length > 500) return res.status(400).json({ hata: 'Yorum en fazla 500 karakter olabilir.', alan: 'yorum' });
    const ilan = await ilanBul(b.ilan_uuid || b.ilan_id);
    if (!ilan) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const hedef = await nutzerBul(b.degerlendirilen_id);
    if (!hedef || hedef.silindi_at) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    if (hedef.id === req.user.id) return res.status(400).json({ hata: 'Kendinizi değerlendiremezsiniz.' });
    // Missbrauchsbremse: höchstens 20 Bewertungen in 24 Stunden je Konto
    const { rows: sayi } = await query(`SELECT count(*)::int c FROM degerlendirmeler WHERE degerlendiren=$1 AND created_at > NOW()-INTERVAL '24 hours'`, [req.user.id]);
    if (sayi[0].c >= 20) return res.status(429).json({ hata: 'Bugün çok fazla değerlendirme yaptınız. Lütfen yarın tekrar deneyin.' });
    const uygun = await dg.uygunMu(req.user.id, ilan.id, hedef.id);
    if (!uygun) return res.status(403).json({ hata: 'Bu kişiyi yalnızca bu ilan için mesajlaştıktan, teklifiniz kabul edildikten veya satış işaretlendikten sonra değerlendirebilirsiniz.', uygun_degil: true });
    let row;
    try {
      ({ rows: [row] } = await query(
        `INSERT INTO degerlendirmeler (ilan_id, ilan_uuid, degerlendiren, degerlendirilen, rol, puan, yorum, durum, test_verisi)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'yayinda',
           (SELECT test_verisi FROM users WHERE id=$3) AND (SELECT test_verisi FROM users WHERE id=$4)) RETURNING id`,
        [ilan.id, ilan.uuid, req.user.id, hedef.id, uygun.karsi_rol, puan, yorum || null]));
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ hata: 'Bu ilan için bu kişiyi zaten değerlendirdiniz.' });
      throw e;
    }
    await dg.puanGuncelle(hedef.id);
    await auditLog('degerlendirme.olustur', 'api', { userId: req.user.id, hedefTip: 'degerlendirme', hedefId: row.id, detay: { puan, rol: uygun.karsi_rol, ilan: ilan.id } });
    olay.kaydet(req, { userId: req.user.id, olay: 'degerlendirme', hedefTip: 'degerlendirme', hedefId: row.id, detay: { puan, rol: uygun.karsi_rol, ilan: ilan.uuid } });
    await bildirim.gonder({ userId: hedef.id, tip: 'degerlendirme', kaynakTip: 'degerlendirme', kaynakId: row.id,
      baslik: `Yeni değerlendirme: ${'★'.repeat(puan)}${'☆'.repeat(5 - puan)}`,
      icerik: `"${bildirim.kisalt(ilan.baslik, 60)}" için ${uygun.karsi_rol === 'satici' ? 'satıcı' : 'alıcı'} olarak değerlendirildiniz.`,
      link: '/#/panel/degerlendirmeler' });
    res.status(201).json({ ok: true, id: row.id });
  } catch (e) { console.error('[degerlendirme/post]', e.message); res.status(500).json({ hata: 'Değerlendirme kaydedilemedi.' }); }
});

// Antwort des Bewerteten (einmal)
router.post('/:id/cevap', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
    const cevap = String(req.body?.cevap || '').replace(/\s+/g, ' ').trim();
    if (!cevap) return res.status(400).json({ hata: 'Yanıt boş olamaz.', alan: 'cevap' });
    if (cevap.length > 500) return res.status(400).json({ hata: 'Yanıt en fazla 500 karakter olabilir.', alan: 'cevap' });
    const { rows } = await query(
      `UPDATE degerlendirmeler SET cevap=$1, cevap_at=NOW() WHERE id=$2 AND degerlendirilen=$3 AND cevap IS NULL RETURNING id, degerlendiren`,
      [cevap, Number(req.params.id), req.user.id]);
    if (!rows[0]) return res.status(409).json({ hata: 'Bu değerlendirmeye yanıt verilemez (zaten yanıtlandı veya size ait değil).' });
    await auditLog('degerlendirme.cevap', 'api', { userId: req.user.id, hedefTip: 'degerlendirme', hedefId: rows[0].id });
    await bildirim.gonder({ userId: rows[0].degerlendiren, tip: 'degerlendirme', kaynakTip: 'degerlendirme', kaynakId: rows[0].id,
      baslik: 'Değerlendirmenize yanıt verildi', icerik: bildirim.kisalt(cevap, 120), link: '/#/panel/degerlendirmeler' });
    res.json({ ok: true });
  } catch (e) { console.error('[degerlendirme/cevap]', e.message); res.status(500).json({ hata: 'Yanıt kaydedilemedi.' }); }
});

// Şikayet auf eine Bewertung (je Nutzer einmal; markiert nur, ein Mensch entscheidet im Admin)
router.post('/:id/sikayet', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
    const neden = String(req.body?.neden || '');
    if (!SIKAYET_NEDEN.includes(neden)) return res.status(400).json({ hata: 'Lütfen bir şikayet nedeni seçin.', alan: 'neden' });
    const aciklama = String(req.body?.aciklama || '').trim().slice(0, 1000) || null;
    const { rows: d } = await query(`SELECT id, degerlendiren FROM degerlendirmeler WHERE id=$1 AND durum='yayinda'`, [Number(req.params.id)]);
    if (!d[0]) return res.status(404).json({ hata: 'Değerlendirme bulunamadı' });
    if (d[0].degerlendiren === req.user.id) return res.status(400).json({ hata: 'Kendi değerlendirmenizi şikayet edemezsiniz.' });
    try {
      await query(`INSERT INTO degerlendirme_sikayetleri (degerlendirme_id, sikayet_eden, neden, aciklama) VALUES ($1,$2,$3,$4)`,
        [d[0].id, req.user.id, neden, aciklama]);
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ hata: 'Bu değerlendirmeyi zaten şikayet ettiniz.' });
      throw e;
    }
    await query(`UPDATE degerlendirmeler SET sikayet_sayisi=(SELECT count(*) FROM degerlendirme_sikayetleri WHERE degerlendirme_id=$1) WHERE id=$1`, [d[0].id]);
    await auditLog('degerlendirme.sikayet', 'api', { userId: req.user.id, hedefTip: 'degerlendirme', hedefId: d[0].id, detay: { neden } });
    res.status(201).json({ ok: true });
  } catch (e) { console.error('[degerlendirme/sikayet]', e.message); res.status(500).json({ hata: 'Şikayet kaydedilemedi.' }); }
});

module.exports = router;
