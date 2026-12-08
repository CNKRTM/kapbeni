// ════════════════════════════════════════════════════════════════════════════
//  /api/gsm — Handynummer per SMS-Code bestätigen (NetGSM OTP Stufe 2, 08.12.2026).
//  Vorher: fester MVP-Code 123456 (jede Nummer galt als bestätigt). Jetzt: echter 6-stelliger Code
//  über lib/sms/otp.js (nur HMAC gespeichert, 3 Min., max. 5 Versuche, Rate-Limits aus Stufe 1,
//  Sperre nach wiederholtem Missbrauch). Nur türkische Mobilnummern (+90 5xx), NetGSM-Bedingung.
//  Erfolgreich → users.telefon_dogrulanan = Nummer, telefon_dogrulama_zamani = now() (Pflicht vor der
//  Kimlik-Prüfung, routes/kimlikApp.js POST /kod). Kein Prüfversprechen: die Nummer ist nur bestätigt.
//  Log: nie Code, nur maskierte Nummer.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const { telefonNormalize, TELEFON_HATA } = require('../lib/dogrula');
const otp = require('../lib/sms/otp');
const netgsm = require('../lib/sms/netgsm');
const olay = require('../lib/olay');

const AMAC = 'telefon_dogrulama';
const ipSchluessel = (req) => olay.istemciIp(req) || 'unbekannt';
// Zusätzlich zu den NetGSM-Limits (je Nummer/IP/gesamt): Anfragen je IP an diese Routen
const gonderSinir = rateLimit({ windowMs: 10 * 60 * 1000, limit: 6, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false,
  message: { hata: 'Çok fazla istek. Lütfen birkaç dakika sonra tekrar deneyin.' } });
const dogrulaSinir = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, keyGenerator: ipSchluessel, standardHeaders: true, legacyHeaders: false,
  message: { hata: 'Çok fazla deneme. Lütfen birkaç dakika sonra tekrar deneyin.' } });

/** Ist die aktuelle Nummer per SMS-Code bestätigt? (alte Festcode-Bestätigungen zählen nicht) */
const smsDogrulandi = (u) => !!(u && u.phone && u.telefon_dogrulanan === u.phone && u.telefon_dogrulama_zamani);

// Texte für Nutzer (Schlüssel = türkischer Text, das Frontend übersetzt über t())
const SEBEP = {
  hatali: 'Kod hatalı. Lütfen tekrar deneyin.',
  suresi_doldu: 'Kodun süresi doldu. Lütfen yeni kod iste.',
  kilitli: 'Çok fazla hatalı deneme. Lütfen yeni kod iste.',
  yok: 'Geçerli bir kod yok. Lütfen yeni kod iste.',
};
const GONDER_HATA = {
  LIMIT: 'Çok fazla kod istendi. Lütfen daha sonra tekrar deneyin.',
  KILIT: 'Bu numara için çok fazla hatalı deneme yapıldı. Lütfen 24 saat sonra tekrar deneyin.',
  NUMARA: 'SMS ile doğrulama yalnızca Türkiye cep telefonu numaralarında (+90 5xx) yapılabilir.',
};

router.get('/durum', authMiddleware, async (req, res) => {
  const { rows } = await query('SELECT phone, phone_verified, telefon_dogrulanan, telefon_dogrulama_zamani FROM users WHERE id=$1', [req.user.id]);
  const u = rows[0] || {};
  const ok = smsDogrulandi(u);
  res.json({ phone: u.phone || null, phone_verified: ok, telefon_dogrulandi: ok, telefon_dogrulama_zamani: ok ? u.telefon_dogrulama_zamani : null,
    tr_mobil: !!netgsm.trNummer(u.phone), maske: netgsm.trNummer(u.phone) ? '+90 ' + netgsm.maske(netgsm.trNummer(u.phone)) : null });
});

// Code senden. Optional {phone}: neue Nummer speichern (dann gilt sie als unbestätigt).
router.post('/gonder', gonderSinir, authMiddleware, async (req, res) => {
  try {
    const { phone } = req.body || {};
    let np = null;
    if (phone) {
      np = telefonNormalize(phone);
      if (!np) return res.status(400).json({ hata: TELEFON_HATA });
      try {
        await query(`UPDATE users SET phone=$1::varchar,
            phone_verified = (phone_verified AND phone=$1::varchar), telefon_dogrulandi = (telefon_dogrulandi AND phone=$1::varchar)
          WHERE id=$2`, [np, req.user.id]);
      } catch (e) {
        if (String(e.message).includes('users_phone_key')) return res.status(409).json({ hata: 'Bu telefon numarası zaten kullanılıyor' });
        throw e;
      }
    }
    const { rows } = await query('SELECT phone, dil FROM users WHERE id=$1', [req.user.id]);
    const tel = np || rows[0]?.phone;
    if (!tel) return res.status(400).json({ hata: 'Önce cep telefonu numaranı gir.' });
    if (!netgsm.trNummer(tel)) return res.status(400).json({ hata: GONDER_HATA.NUMARA, kod: 'NUMARA' });
    const r = await otp.olustur({ telefon: tel, amac: AMAC, dil: otp.dilSec(req, rows[0]?.dil), ip: olay.istemciIp(req) || null, userId: req.user.id });
    if (!r.ok) {
      // NetGSM-Interna (Zugang, Paket, Başlık) nicht an Nutzer – nur ins Log/Admin (sms_gonderimleri)
      const hata = GONDER_HATA[r.kod] || 'Kod gönderilemedi. Lütfen daha sonra tekrar deneyin.';
      return res.status(r.kod === 'LIMIT' || r.kod === 'KILIT' ? 429 : 503).json({ hata, kod: r.kod });
    }
    await auditLog('gsm.kod_gonderildi', 'api', { userId: req.user.id, ip: req.ip }).catch(() => {});
    res.json({ ok: true, sure: r.sure, maske: '+90 ' + r.maske, mesaj: 'Doğrulama kodu telefonuna gönderildi.' });
  } catch (e) { console.error('[gsm/gonder]', e.message); res.status(500).json({ hata: 'Kod gönderilemedi. Lütfen tekrar deneyin.' }); }
});

router.post('/dogrula', dogrulaSinir, authMiddleware, async (req, res) => {
  try {
    // Frontend sendete früher `code`, die API las `kod` — beide Namen annehmen (UI A Stufe 2)
    const kod = String((req.body || {}).kod ?? (req.body || {}).code ?? '').trim();
    const { rows } = await query('SELECT phone FROM users WHERE id=$1', [req.user.id]);
    const tel = rows[0]?.phone;
    if (!tel || !netgsm.trNummer(tel)) return res.status(400).json({ hata: SEBEP.yok, sebep: 'yok' });
    const r = await otp.dogrula({ telefon: tel, amac: AMAC, kod, userId: req.user.id });
    if (!r.ok) return res.status(400).json({ hata: SEBEP[r.sebep] || SEBEP.hatali, sebep: r.sebep, kalan: r.kalan ?? null });
    // Nur bestätigen, wenn die Nummer seit dem Versand nicht geändert wurde
    const { rows: [u] } = await query(
      `UPDATE users SET phone_verified=true, telefon_dogrulandi=true, telefon_dogrulanan=phone, telefon_dogrulama_zamani=now()
        WHERE id=$1 AND phone=$2 RETURNING telefon_dogrulama_zamani`, [req.user.id, tel]);
    if (!u) return res.status(409).json({ hata: SEBEP.yok, sebep: 'yok' });
    await auditLog('gsm.dogrulandi', 'api', { userId: req.user.id, ip: req.ip }).catch(() => {});
    olay.kaydet(req, { userId: req.user.id, olay: 'telefon_dogrulandi' });
    res.json({ ok: true, phone_verified: true, telefon_dogrulandi: true, telefon_dogrulama_zamani: u.telefon_dogrulama_zamani });
  } catch (e) { console.error('[gsm/dogrula]', e.message); res.status(500).json({ hata: 'Doğrulanamadı. Lütfen tekrar deneyin.' }); }
});

module.exports = router;
module.exports.smsDogrulandi = smsDogrulandi;
