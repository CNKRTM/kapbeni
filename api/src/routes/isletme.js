// ════════════════════════════════════════════════════════════════════════════
//  İşletme bilgilerini tamamla (v1.60, Burak 03.12.2026) — nur für Kurumsal-Konten.
//
//  Nach dem ersten Kurumsal-Login (und später aus Hesabım) ergänzt der Kunde:
//   - İl / İlçe aus der Liste (Tabellen iller/ilceler, freie Eingabe wird abgelehnt),
//   - Straße/Hausnummer komplett → users.ticari_adres = „<sokak>, <ilçe> / <il>“,
//   - MERSİS no (16 Ziffern, über lib/kurumsal.js),
//   - Belgen İmza sirküleri und Ticaret Sicil Gazetesi (PDF/JPG/PNG/WebP, ≤ 10 MB),
//   - Logo/Profilbild über POST /api/users/avatar (Zuschnitt im Browser).
//  Die Belgen werden nur abgelegt (Tabelle musteri_belgeleri, Status „bekliyor“). Kap Beni prüft
//  ihren Inhalt nicht und zeigt sie nirgends öffentlich; die Dateien liegen außerhalb von
//  /uploads (BELGE_DIR), nur der Admin öffnet sie über einen kurzlebigen signierten Link.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const sharp = require('sharp');
const { query, pool, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const kurumsal = require('../lib/kurumsal');
const olay = require('../lib/olay');
const meiliSync = require('../lib/meiliSync');

const BELGE_DIR = process.env.BELGE_DIR || '/var/www/kapbeni/belgeler';
const BELGE_TUR = { imza_sirkuleri: 'İmza sirküleri', ticaret_sicil: 'Ticaret Sicil Gazetesi' };
const MAX_MB = 10;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 1 } });

// Türkisch-bewusster Vergleich (İ/I/ı, ş, ç …) für İl/İlçe
const falten = (s) => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();

/** Was fehlt noch? (für Erinnerungskarte und Schritt). Pflicht je İşletme türü, alles überspringbar.
 *  Fix 11: auch die Kimlik des Yetkili ('kimlik', N1 – Belge/Logo-Upload ist ohne sie gesperrt) und
 *  Sicil/Oda (N3, Pflicht für „Kayıtlı satıcı“), damit „Tüm bilgiler tamam“ nicht zu früh erscheint. */
function eksikler(u, belgeler) {
  const hat = (t) => belgeler.some((b) => b.tur === t && b.durum !== 'reddedildi');
  const e = [];
  if (u.tc_dogrulama_durumu !== 'dogrulandi') e.push('kimlik');
  if (!String(u.ticaret_sicil_no || '').trim()) e.push('ticaret_sicil_no');
  if (u.isletme_turu === 'esnaf' && !String(u.oda_adi || '').trim()) e.push('oda_adi');
  if (!u.sehir || !u.ilce) e.push('il_ilce');
  if (!String(u.ticari_adres || '').trim()) e.push('adres');
  if (!u.avatar_url) e.push('logo');
  if (u.isletme_turu === 'sirket') {
    if (!u.mersis_no) e.push('mersis_no');
    if (!hat('imza_sirkuleri')) e.push('imza_sirkuleri');
    if (!hat('ticaret_sicil')) e.push('ticaret_sicil');
  }
  return e;
}

/** Straße aus ticari_adres zurückgewinnen, wenn sie mit „, <ilçe> / <il>“ endet. */
function sokakAus(u) {
  const a = String(u.ticari_adres || '');
  if (u.sehir && u.ilce) {
    const ende = `, ${u.ilce} / ${u.sehir}`;
    if (a.endsWith(ende)) return a.slice(0, -ende.length);
  }
  return a;
}

async function kunde(req, res) {
  const { rows } = await query(
    `SELECT id, hesap_tipi, isletme_turu, firma_adi, sehir, ilce, ticari_adres, mersis_no, avatar_url, ticaret_sicil_no, oda_adi,
            tc_dogrulama_durumu FROM users WHERE id=$1`, [req.user.id]);
  const u = rows[0];
  if (!u || u.hesap_tipi !== 'kurumsal') { res.status(403).json({ hata: 'Bu bölüm yalnızca kurumsal hesaplar içindir.' }); return null; }
  return u;
}
const belgeListe = async (uid) => (await query(
  `SELECT id, tur, dosya_adi, durum, red_sebebi, created_at FROM musteri_belgeleri
    WHERE user_id=$1 AND tur = ANY($2) AND dosya_url IS NOT NULL ORDER BY id DESC`, [uid, Object.keys(BELGE_TUR)])).rows;

router.get('/', authMiddleware, async (req, res) => {
  try {
    const u = await kunde(req, res); if (!u) return;
    const belgeler = await belgeListe(u.id);
    res.json({
      isletme_turu: u.isletme_turu, firma_adi: u.firma_adi, il: u.sehir || '', ilce: u.ilce || '',
      sokak: sokakAus(u), ticari_adres: u.ticari_adres || '', mersis_no: u.mersis_no || '', avatar_url: u.avatar_url || null,
      ticaret_sicil_no: u.ticaret_sicil_no || '', oda_adi: u.oda_adi || '',
      // Fix 11 (N1): Uploads (Belge, Logo) brauchen die geprüfte Kimlik (lib/kimlikZorunlu) – der Wizard zeigt das vorab
      kimlik_tamam: u.tc_dogrulama_durumu === 'dogrulandi',
      belgeler: belgeler.map((b) => ({ ...b, etiket: BELGE_TUR[b.tur] })), eksik: eksikler(u, belgeler),
      belge_turleri: BELGE_TUR, max_mb: MAX_MB,
    });
  } catch (e) { console.error('[isletme] GET', e.message); res.status(500).json({ hata: 'İşletme bilgileri yüklenemedi.' }); }
});

// İl/İlçe aus der Liste + Straße + MERSİS
router.put('/adres', authMiddleware, async (req, res) => {
  try {
    const u = await kunde(req, res); if (!u) return;
    const b = req.body || {};
    const il = (await query('SELECT id, ad FROM iller')).rows.find((x) => falten(x.ad) === falten(b.il));
    if (!il) return res.status(400).json({ hata: 'İli listeden seçin.', alan: 'il' });
    const ilce = (await query('SELECT ad FROM ilceler WHERE il_id=$1', [il.id])).rows.find((x) => falten(x.ad) === falten(b.ilce));
    if (!ilce) return res.status(400).json({ hata: 'İlçeyi listeden seçin.', alan: 'ilce' });
    const sokak = String(b.sokak || '').replace(/\s+/g, ' ').trim();
    if (sokak.length < 8 || sokak.split(' ').length < 2 || !/\d/.test(sokak))
      return res.status(400).json({ hata: 'Mahalle, cadde/sokak ve kapı numarasını eksiksiz girin (ör. Moda Mah. Bahariye Cad. No: 12 D: 3).', alan: 'sokak' });
    if (sokak.length > 500) return res.status(400).json({ hata: 'Adres en fazla 500 karakter olabilir.', alan: 'sokak' });
    const eingabe = { ticari_adres: `${sokak}, ${ilce.ad} / ${il.ad}` };
    if (b.mersis_no !== undefined) eingabe.mersis_no = b.mersis_no;
    // Fix 11 (N3): Sicil und Oda im selben Schritt (Pflicht für „Kayıtlı satıcı“)
    if (b.ticaret_sicil_no !== undefined) eingabe.ticaret_sicil_no = b.ticaret_sicil_no;
    if (b.oda_adi !== undefined) eingabe.oda_adi = b.oda_adi;
    const r = kurumsal.dogrula(eingabe, { tur: u.isletme_turu });
    if (r.hata) return res.status(400).json({ hata: r.hata, alan: r.alan === 'ticari_adres' ? 'sokak' : r.alan });
    await query('UPDATE users SET sehir=$1, ilce=$2 WHERE id=$3', [il.ad, ilce.ad, u.id]);
    const erg = await kurumsal.kaydet(pool, u.id, r.werte, { ip: olay.istemciIp(req) });
    if (erg.degisen.length) meiliSync.syncNutzer(u.id).catch(() => {});
    res.json({ ok: true, il: il.ad, ilce: ilce.ad, ticari_adres: r.werte.ticari_adres, kayitli_satici: erg.kayitli_satici });
  } catch (e) { console.error('[isletme] adres', e.message); res.status(500).json({ hata: 'Adres kaydedilemedi.' }); }
});

// Belge hochladen (ersetzt einen noch nicht bearbeiteten Belge gleichen Typs)
router.post('/belge/:tur', authMiddleware, (req, res, next) => upload.single('dosya')(req, res, (err) => {
  if (err) return res.status(400).json({ hata: err.code === 'LIMIT_FILE_SIZE' ? `Dosya en fazla ${MAX_MB} MB olabilir.` : 'Dosya yüklenemedi.' });
  next();
}), async (req, res) => {
  try {
    const u = await kunde(req, res); if (!u) return;
    const tur = req.params.tur;
    if (!BELGE_TUR[tur]) return res.status(400).json({ hata: 'Geçersiz belge türü.' });
    if (!req.file?.buffer?.length) return res.status(400).json({ hata: 'Dosya seçin.' });
    // Inhalt prüfen, nicht den vom Browser gemeldeten MIME-Typ: PDF an der Signatur, Bilder durch sharp.
    // Bilder werden neu kodiert (EXIF/GPS weg), PDFs unverändert abgelegt.
    let daten, endung;
    if (req.file.buffer.subarray(0, 5).toString('latin1') === '%PDF-') { daten = req.file.buffer; endung = 'pdf'; }
    else {
      try {
        daten = await sharp(req.file.buffer).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();   // v1.64: WebP statt JPEG
        endung = 'webp';
      } catch { return res.status(400).json({ hata: 'Yalnızca PDF, JPG, PNG veya WebP yüklenebilir.' }); }
    }
    const dir = path.join(BELGE_DIR, String(u.id));
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o750 });
    const name = `${tur}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${endung}`;
    await fs.promises.writeFile(path.join(dir, name), daten, { mode: 0o640 });
    const dosyaAdi = String(req.file.originalname || name).replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200);
    // Alte, noch wartende Datei gleichen Typs ersetzen (bearbeitete bleiben als Verlauf)
    const alt = (await query(`DELETE FROM musteri_belgeleri WHERE user_id=$1 AND tur=$2 AND durum='bekliyor' AND dosya_url IS NOT NULL RETURNING dosya_url`, [u.id, tur])).rows;
    const { rows } = await query(
      `INSERT INTO musteri_belgeleri(user_id, tur, dosya_url, dosya_adi, durum) VALUES($1,$2,$3,$4,'bekliyor') RETURNING id, tur, dosya_adi, durum, created_at`,
      [u.id, tur, `${u.id}/${name}`, dosyaAdi]);
    for (const a of alt) fs.promises.unlink(path.join(BELGE_DIR, a.dosya_url)).catch(() => {});
    await auditLog('isletme.belge_yuklendi', 'api', { userId: u.id, ip: req.ip, detay: { tur, boyut: daten.length, endung } });
    olay.kaydet(req, { userId: u.id, olay: 'belge', detay: { tur } });
    res.status(201).json({ ok: true, belge: { ...rows[0], etiket: BELGE_TUR[tur] } });
  } catch (e) { console.error('[isletme] belge', e.message); res.status(500).json({ hata: 'Belge kaydedilemedi.' }); }
});

router.delete('/belge/:id(\\d+)', authMiddleware, async (req, res) => {
  try {
    const u = await kunde(req, res); if (!u) return;
    const { rows } = await query(`DELETE FROM musteri_belgeleri WHERE id=$1 AND user_id=$2 AND durum='bekliyor' RETURNING dosya_url, tur`, [req.params.id, u.id]);
    if (!rows[0]) return res.status(404).json({ hata: 'Belge bulunamadı veya artık silinemez.' });
    if (rows[0].dosya_url) fs.promises.unlink(path.join(BELGE_DIR, rows[0].dosya_url)).catch(() => {});
    await auditLog('isletme.belge_silindi', 'api', { userId: u.id, ip: req.ip, detay: { tur: rows[0].tur } });
    res.json({ ok: true });
  } catch (e) { console.error('[isletme] belge sil', e.message); res.status(500).json({ hata: 'Belge silinemedi.' }); }
});

module.exports = router;
module.exports.BELGE_DIR = BELGE_DIR;
