// ════════════════════════════════════════════════════════════════════════════
//  /api/yz — YZ-Erkennung und lebende Kategorie-Liste (Paket E, Sammelliste 4 P17/P18)
//
//  GET  /taksonomi   kompakte Liste (Pfad, Slug, Live-ID, Merkmale, Synonyme) für KI und alle Geräte; ETag, 5 min Cache
//  GET  /durum       Zustand der Cloud-Stufe (+ Tageskontingent/Einwilligung, wenn angemeldet)
//  POST /eslestir    Handy-Ergebnis (ML-Kit-Begriffe, Fototext, Marke/Modell) → Live-Kategorie (gratis, Stufe 1/2)
//  POST /ogren       bestätigte Zuordnung lernen (nach dem Veröffentlichen), nur angemeldet
//  POST /onay        Einwilligung Cloud-Stufe speichern, nur angemeldet
//  POST /tanimla     Text-Erkennung (Fix 8b K5): Titel/Beschreibung/Fototext → Produkt → Kategorie, nur angemeldet
//  POST /tani        Cloud-Stufe (Foto → Claude), nur angemeldet, Einwilligung, Tageslimit; Foto wird nicht gespeichert
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const yz = require('../lib/yzTaksonomi');
const bulut = require('../lib/yzBulut');
const { istemciIp } = require('../lib/olay');

// Angemeldeten Nutzer lesen, ohne 401 (für /eslestir und /durum)
async function optionalNutzer(req) {
  const t = req.headers.authorization?.split(' ')[1];
  if (!t) return null;
  try {
    const d = jwt.verify(t, process.env.JWT_SECRET);
    if (d.kaynak !== 'api') return null;
    const { rows } = await query("SELECT id, token_version FROM users WHERE id=$1 AND durum='aktif'", [d.id]);
    if (!rows[0] || (d.tv || 0) !== (rows[0].token_version || 0)) return null;
    return rows[0];
  } catch { return null; }
}
const ipKey = (req) => istemciIp(req) || req.ip;
const eslestirLimit = rateLimit({ windowMs: 60_000, limit: 30, keyGenerator: ipKey, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } });
const taniLimit = rateLimit({ windowMs: 60_000, limit: 6, keyGenerator: ipKey, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } });

router.get('/taksonomi', async (req, res) => {
  try {
    const ex = await yz.exportListe();
    res.set('Cache-Control', 'public, max-age=300');
    res.set('ETag', ex.etag);
    if (req.headers['if-none-match'] === ex.etag) return res.status(304).end();
    res.type('json').send(ex.json);
  } catch (e) { console.error('[yz/taksonomi]', e.message); res.status(500).json({ hata: 'Liste yüklenemedi' }); }
});

router.get('/durum', async (req, res) => {
  try {
    const u = await optionalNutzer(req);
    res.set('Cache-Control', 'no-store');
    res.json(await bulut.durum(u ? u.id : null));
  } catch (e) { console.error('[yz/durum]', e.message); res.status(500).json({ hata: 'Durum alınamadı' }); }
});

// Eingaben säubern (nur Wörter, keine Bilder)
function girdi(b) {
  const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    etiketler: Array.isArray(b.etiketler) ? b.etiketler.slice(0, 15).map((e) => ({ ad: s(e && e.ad, 60), guven: Number(e && e.guven) || 0 })).filter((e) => e.ad) : [],
    metin: s(b.metin, 2000), baslik: s(b.baslik, 120), marka: s(b.marka, 60), model: s(b.model, 60),
  };
}

router.post('/eslestir', eslestirLimit, async (req, res) => {
  try {
    const u = await optionalNutzer(req);
    const g = girdi(req.body || {});
    const r = await yz.eslestir({ ...g, userId: u ? u.id : null, kaynak: 'cihaz' });
    // Betriebsprotokoll: nur Bildbegriffe des Geräts und Ergebnis (kein Fototext, keine Nutzerdaten)
    console.info('[yz/eslestir] etiketler=%s -> %s %s', (g.etiketler || []).slice(0, 6).map((e) => e && e.ad + ':' + e.guven).join(','), r.kategori ? r.kategori.id : '-', r.guven || '');
    res.json(r);
  } catch (e) { console.error('[yz/eslestir]', e.message); res.status(500).json({ hata: 'Eşleştirme yapılamadı' }); }
});

router.post('/ogren', authMiddleware, async (req, res) => {
  try {
    const kid = parseInt(req.body?.kategori_id, 10);
    if (!kid) return res.status(400).json({ hata: 'kategori_id gerekli' });
    const { rows } = await query('SELECT id FROM kategoriler WHERE id=$1 AND aktif', [kid]);
    if (!rows[0]) return res.status(404).json({ hata: 'Kategori yok' });
    const marka = typeof req.body.marka === 'string' ? req.body.marka.slice(0, 60) : '';
    const model = typeof req.body.model === 'string' ? req.body.model.slice(0, 60) : '';
    const n = marka ? await yz.ogren({ kategoriId: kid, marka, model }) : 0;
    res.json({ ok: true, anahtar: n });
  } catch (e) { console.error('[yz/ogren]', e.message); res.status(500).json({ hata: 'Kaydedilemedi' }); }
});

router.post('/onay', authMiddleware, async (req, res) => {
  try {
    if (req.body?.surum !== bulut.ONAY_SURUM) return res.status(400).json({ hata: 'Metin sürümü güncel değil', surum: bulut.ONAY_SURUM });
    await bulut.onayKaydet(req.user.id);
    await auditLog('yz.bulut_onay', 'api', { userId: req.user.id, detay: { surum: bulut.ONAY_SURUM }, ip: istemciIp(req) });
    res.json({ ok: true });
  } catch (e) { console.error('[yz/onay]', e.message); res.status(500).json({ hata: 'Kaydedilemedi' }); }
});

const MEDYA = new Set(['image/jpeg', 'image/png', 'image/webp']);
router.post('/tani', taniLimit, authMiddleware, async (req, res) => {
  try {
    const d = await bulut.durum(req.user.id);
    if (!d.bulut) return res.status(503).json({ hata: 'Bulut tanıma şu anda kapalı', sebep: d.sebep, bulut: false });
    if (!d.onay) return res.status(403).json({ hata: 'Önce bilgilendirmeyi onayla', onay_gerekli: true, surum: d.onay_surum });
    const foto = typeof req.body?.foto === 'string' ? req.body.foto.replace(/^data:[^,]*,/, '') : '';
    const mediaType = MEDYA.has(req.body?.media_type) ? req.body.media_type : 'image/jpeg';
    if (!foto || foto.length > 2_800_000 || !/^[A-Za-z0-9+/=\s]+$/.test(foto.slice(0, 200))) return res.status(400).json({ hata: 'Fotoğraf geçersiz veya çok büyük (en çok ~2 MB)' });
    const k = await bulut.kontingentNehmen(req.user.id);
    if (!k.ok) return res.status(429).json({ hata: k.sebep === 'aylik_limit' ? 'Bu ay için bulut tanıma sınırına ulaşıldı' : 'Bugünkü bulut tanıma hakkın doldu', sebep: k.sebep });
    const ip = req.body?.ipuclari && typeof req.body.ipuclari === 'object' ? girdi(req.body.ipuclari) : {};
    const t0 = Date.now();
    let r;
    try {
      r = await bulut.tani({ foto: foto.replace(/\s+/g, ''), mediaType, ipuclari: { ...ip, barkod: req.body?.ipuclari?.barkod }, userId: req.user.id });
    } catch (e) {
      // Foto wird in keinem Fall gespeichert; Fehler nur als Text protokolliert
      await auditLog('yz.bulut_tani', 'api', { userId: req.user.id, detay: { ok: false, hata: e.kod || 'hata', ms: Date.now() - t0 } });
      console.warn('[yz/tani]', e.kod || '', e.message);
      return res.status(502).json({ hata: 'Bulut tanıma şu anda yapılamadı. Telefonundaki öneriyle devam edebilirsin.' });
    }
    await auditLog('yz.bulut_tani', 'api', { userId: req.user.id, detay: { ok: true, kategori: r.kategori?.id || null, yeni: !!r.yeni_kategori, oneri: (r.oneriler || []).length, yasakli: !!r.yasakli, ms: Date.now() - t0 } });
    res.json({ ...r, kalan: k.kalan });
  } catch (e) { console.error('[yz/tani]', e.message); res.status(500).json({ hata: 'Bulut tanıma yapılamadı' }); }
});

// ── Fix 8b K5 (10.12.2026): Text-Erkennung ohne Foto ─────────────────────────
// Für alle YZ-Hilfen ohne Cloud-Foto: YZ-Beschreibung (Titel/Açıklama), Fotoğraftan doldur in der App
// (Fototext + Bildbegriffe des Geräts, das Foto selbst verlässt das Gerät nicht), Kategorievorschlag.
// Zweistufig wie /tani (Produkt → Kategorie, fehlende Kategorie anlegen). Nur angemeldet, Tageslimit.
const tanimlaLimit = rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: ipKey, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } });
router.post('/tanimla', tanimlaLimit, authMiddleware, async (req, res) => {
  try {
    const d = await bulut.metinDurum(req.user.id);
    if (!d.metin) return res.status(503).json({ hata: 'Yapay zekâ tanıma şu anda kapalı', sebep: d.metin_sebep, metin: false });
    const g = girdi(req.body || {});
    const aciklama = typeof req.body?.aciklama === 'string' ? req.body.aciklama.slice(0, 2000) : '';
    if (!g.baslik && !g.metin && !aciklama && !g.marka) return res.status(400).json({ hata: 'Başlık, açıklama veya fotoğraf yazısı gerekli' });
    const k = await bulut.metinKontingent(req.user.id);
    if (!k.ok) return res.status(429).json({ hata: 'Bugünkü yapay zekâ tanıma hakkın doldu', sebep: 'gunluk_limit' });
    const t0 = Date.now();
    let r;
    try {
      r = await require('../lib/yzKategori').tani({ metin: { ...g, aciklama }, userId: req.user.id, kaynak: 'metin' });
    } catch (e) {
      await auditLog('yz.metin_tani', 'api', { userId: req.user.id, detay: { ok: false, hata: e.kod || 'hata', ms: Date.now() - t0 } });
      console.warn('[yz/tanimla]', e.kod || '', e.message);
      return res.status(502).json({ hata: 'Yapay zekâ tanıma şu anda yapılamadı.' });
    }
    await auditLog('yz.metin_tani', 'api', { userId: req.user.id, detay: { ok: true, kategori: r.kategori?.id || null, yeni: !!r.yeni_kategori, oneri: (r.oneriler || []).length, yasakli: !!r.yasakli, ms: Date.now() - t0 } });
    res.json({ ...r, kalan: k.kalan });
  } catch (e) { console.error('[yz/tanimla]', e.message); res.status(500).json({ hata: 'Yapay zekâ tanıma yapılamadı' }); }
});

// ── YZ-Test Y3 (07.12.2026): Bildformat umwandeln, wenn das Gerät es nicht selbst öffnen kann ──
// (HEIC in der Android-WebView, AVIF in alten WebViews). Antwort ist ein JPEG; nichts wird gespeichert
// oder protokolliert außer Format/Größe/Dauer bei Fehlern. Nur angemeldet (İlan ver verlangt ohnehin Login).
const express = require('express');
const bildFormat = require('../lib/bildFormat');
const donusturLimit = rateLimit({ windowMs: 60_000, limit: 20, keyGenerator: ipKey, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek' } });
router.post('/donustur', donusturLimit, authMiddleware, express.raw({ type: () => true, limit: '25mb' }), async (req, res) => {
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  if (!buf || !buf.length) return res.status(400).json({ hata: 'Fotoğraf boş', kod: 'bos' });
  const format = bildFormat.formatErkennen(buf);
  if (!format) return res.status(415).json({ hata: 'Bu dosya desteklenen bir fotoğraf değil (JPEG, PNG, WebP, AVIF, HEIC).', kod: 'format' });
  const t0 = Date.now();
  try {
    const jpeg = await bildFormat.alsJpeg(buf);
    res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'no-store').set('X-Kp-Kaynak', format).send(jpeg);
  } catch (e) {
    console.warn('[yz/donustur]', format, buf.length, Date.now() - t0, 'ms', e.message);
    res.status(422).json({ hata: 'Fotoğraf dönüştürülemedi. Dosya bozuk olabilir.', kod: 'donusum' });
  }
});

module.exports = router;
