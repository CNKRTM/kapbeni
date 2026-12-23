const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { authMiddleware: authenticateToken } = require('../middleware/auth');
const { telefonNormalize, TELEFON_HATA } = require('../lib/dogrula');
const meiliSync = require('../lib/meiliSync');

const kurumsal = require('../lib/kurumsal');
const olay = require('../lib/olay');

// G2: Kurumsal-Felder und hesap_tipi laufen über lib/kurumsal.js (Prüfung + Änderungsverlauf),
// nicht mehr als freie Spalten.
const ALLOWED = ['telefon_aranabilir','ad','soyad','phone','hakkinda','sehir','ilce','takma_ad','takma_ad_aktif',
  'bildirim_mesaj','bildirim_teklif','bildirim_ilan','bildirim_email','bildirim_sms',
  'bildirim_promosyon',   // P6: Werbe-E-Mails (İYS), eigener Schlüssel, Standard aus; Zeitpunkt in bildirim_promosyon_at
  'ad_goster'];   // P3: voller Name für andere sichtbar (Standard aus = maskiert)
// Felder, die den öffentlichen Namen (kb_gorunen_ad) ändern → Suchindex nachziehen
const NAME_FELDER = ['ad', 'soyad', 'takma_ad', 'takma_ad_aktif', 'ad_goster'];
// Nie an den Browser: Hashes, Token-Version, interne Prüfreferenzen, T.C. (P14: auch nicht maskiert)
const GEHEIM = ['password_hash','tc_no_hash','tc_hmac','tc_maske','tc_dogrulama_referans','token_version','google_id','iban'];

router.get('/', authenticateToken, async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM users WHERE id=$1', [req.user.id]);
    const u = r.rows[0];
    if (!u) return res.json({});
    const eksik = kurumsal.eksikler(u);
    const aus = {};
    for (const k of Object.keys(u)) if (!GEHEIM.includes(k)) aus[k] = u[k];
    aus.kurumsal_eksikler = eksik;
    res.json(aus);
  } catch (err) { console.error('[ayarlar] GET:', err.message); res.status(500).json({ hata: 'Ayarlar yüklenemedi.' }); }
});

// G2: eigener Änderungsverlauf der Kurumsal-Angaben (neueste zuerst)
router.get('/kurumsal-gecmis', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT alan, eski, yeni, degistiren, created_at FROM kurumsal_bilgi_gecmisi WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT 100`, [req.user.id]);
    res.json({ gecmis: rows.map((r) => ({ ...r, etiket: r.alan === 'kayitli_satici' ? 'Kayıtlı satıcı durumu' : (kurumsal.ETIKET[r.alan] || r.alan),
      degistiren: r.degistiren.startsWith('admin') ? 'Kap Beni ekibi' : r.degistiren === 'kayit' ? 'Kayıt' : r.degistiren === 'sistem' ? 'Otomatik' : 'Siz' })) });
  } catch (err) { console.error('[ayarlar] gecmis:', err.message); res.status(500).json({ hata: 'Geçmiş yüklenemedi.' }); }
});

router.patch('/', authenticateToken, async (req, res) => {
  const body = { ...req.body };
  // ── Pruefungen (Auftragssammlung F) — Fehlertexte tuerkisch im Feld `hata` ──
  if (body.phone !== undefined) {
    if (body.phone === null || String(body.phone).trim() === '') delete body.phone;   // phone ist NOT NULL
    else {
      const np = telefonNormalize(body.phone);
      if (!np) return res.status(400).json({ hata: TELEFON_HATA, alan: 'phone' });
      body.phone = np;
    }
  }
  if (body.ad_goster !== undefined) body.ad_goster = body.ad_goster === true || body.ad_goster === 'true';
  // P6: Schalter nur als echtes boolean speichern
  for (const k of ['bildirim_mesaj', 'bildirim_teklif', 'bildirim_ilan', 'bildirim_email', 'bildirim_sms', 'bildirim_promosyon'])
    if (body[k] !== undefined) body[k] = body[k] === true || body[k] === 'true';
  if (body.hesap_tipi !== undefined && !['bireysel', 'kurumsal'].includes(body.hesap_tipi))
    return res.status(400).json({ hata: 'Geçersiz hesap türü.', alan: 'hesap_tipi' });
  // Burak 23.12.2026: Kontoart nie nebenbei ändern. Zum Firmenkonto nur mit Warnung und Zustimmung (POST /api/firma/gecis), zurück gar nicht.
  if (body.hesap_tipi !== undefined) {
    const jetzt = req.user.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel';
    if (body.hesap_tipi !== jetzt) return res.status(409).json(jetzt === 'kurumsal'
      ? { hata: 'Kurumsal hesap bireysel hesaba geri çevrilemez.', alan: 'hesap_tipi', kod: 'FIRMA_GERI_YOK' }
      : { hata: 'Kurumsal hesaba Hesabım › Ayarlar bölümündeki “Kurumsal hesaba geç” adımından geçebilirsin. Uygulamada görünmüyorsa uygulamayı güncelle.', alan: 'hesap_tipi', kod: 'FIRMA_GECIS', firma_oneri: true });
    delete body.hesap_tipi;
  }
  const kEingabe = {};
  for (const k of kurumsal.ALANLAR) if (body[k] !== undefined) kEingabe[k] = body[k];
  let kWerte = null;
  if (Object.keys(kEingabe).length) {
    const { rows: [alt] } = await pool.query('SELECT hesap_tipi, isletme_turu FROM users WHERE id=$1', [req.user.id]);
    if (alt?.hesap_tipi === 'kurumsal') {
      const r = kurumsal.dogrula(kEingabe, { tur: alt?.isletme_turu });
      if (r.hata) return res.status(400).json({ hata: r.hata, alan: r.alan });
      kWerte = { werte: r.werte };
    }
  }

  const fields = Object.keys(body).filter(k => ALLOWED.includes(k));
  if (fields.length === 0 && !kWerte) return res.json({ ok: true });
  // Eine geaenderte Nummer ist nicht mehr bestaetigt.
  let telefonNeu = false;
  if (body.phone) {
    const { rows } = await pool.query('SELECT phone FROM users WHERE id=$1', [req.user.id]);
    telefonNeu = !!rows[0] && rows[0].phone !== body.phone;
  }
  const sets = fields.map((f, i) => `${f}=$${i + 1}`);
  if (telefonNeu) sets.push('phone_verified=false', 'telefon_dogrulandi=false'); // SMS-Bestätigung gilt nur für die alte Nummer
  // P6 (İYS-Nachweis): Zeitpunkt nur setzen, wenn sich die Zustimmung wirklich ändert (im SET gilt der alte Spaltenwert)
  const pi = fields.indexOf('bildirim_promosyon');
  if (pi >= 0) sets.push(`bildirim_promosyon_at = CASE WHEN bildirim_promosyon IS DISTINCT FROM $${pi + 1} THEN now() ELSE bildirim_promosyon_at END`);
  const vals = fields.map(f => body[f]);
  try {
    if (fields.length) await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id=$${fields.length + 1}`, [...vals, req.user.id]);
    let kErg = null, neuIndex = fields.some((f) => NAME_FELDER.includes(f));
    if (kWerte) {
      kErg = await kurumsal.kaydet(pool, req.user.id, kWerte.werte, { ip: olay.istemciIp(req) });
      if (kErg.degisen.length) neuIndex = true;
    }
    if (neuIndex) meiliSync.syncNutzer(req.user.id).catch(() => {});
    res.json({ ok: true, phone: body.phone, phone_verified_reset: telefonNeu, kayitli_satici: kErg?.kayitli_satici });
  } catch (err) {
    if (String(err.message).includes('users_phone_key'))
      return res.status(409).json({ hata: 'Bu telefon numarası zaten kullanılıyor', alan: 'phone' });
    console.error('[ayarlar] PATCH:', err.message);
    res.status(500).json({ hata: 'Ayarlar kaydedilemedi.' });
  }
});
module.exports = router;
