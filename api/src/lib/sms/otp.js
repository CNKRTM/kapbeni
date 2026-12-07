// ════════════════════════════════════════════════════════════════════════════
//  SMS-OTP-Grundlage (Stufe 1, 08.12.2026) — NOCH NIRGENDS EINGEHÄNGT.
//  Stufe 2 (nach Buraks Testbestätigung): Handynummer-Doğrulama und Şifremi unuttum,
//  Maske nach Vorbild der NetGSM-Seite (6 Ziffernfelder, Countdown, maskierte Nummer,
//  „Tekrar Gönder“ erst nach Ablauf).
//
//  - 6-stelliger Code (crypto.randomInt), gespeichert nur als HMAC-SHA256.
//  - 3 Minuten gültig (= maximale Zustellzeit der NetGSM-OTP-SMS), max. 5 Versuche.
//  - Neuer Code macht ältere offene Codes derselben Nummer/desselben Zwecks ungültig.
//  - SMS-Text nur ASCII (NetGSM-OTP: keine türkischen Sonderzeichen). AR/RU/UK
//    lassen sich in ASCII nicht schreiben → Englisch.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { Pool } = require('pg');
const netgsm = require('./netgsm');

let _pool = null;
const pool = () => (_pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 2 }));

const GUELTIG_SN = 180;
const MAX_DENEME = 5;

// SMS-Texte (ASCII, ≤ 155 Zeichen). {kod} wird ersetzt.
const SMS_METIN = {
  tr: 'Kap Beni dogrulama kodunuz: {kod}. Kod 3 dakika gecerlidir. Bu kodu kimseyle paylasmayin.',
  de: 'Kap Beni Bestaetigungscode: {kod}. Der Code ist 3 Minuten gueltig. Bitte an niemanden weitergeben.',
  en: 'Kap Beni verification code: {kod}. Valid for 3 minutes. Do not share this code with anyone.',
  az: 'Kap Beni tesdiq kodunuz: {kod}. Kod 3 deqiqe etibarlidir. Bu kodu hec kimle paylasmayin.',
  ar: null, ru: null, uk: null,   // nicht in ASCII darstellbar → en
};
const metinFuer = (dil, kod) => (SMS_METIN[dil] || SMS_METIN.en).replace('{kod}', kod);

function kodHash(telHash, amac, kod) {
  const hex = process.env.INTEGRATION_ENCRYPTION_KEY || '';
  return crypto.createHmac('sha256', Buffer.from(hex, 'hex')).update(`otp:${telHash}:${amac}:${kod}`).digest('hex');
}

/**
 * Code erzeugen, speichern und per SMS senden.
 * @returns {{ok, sure?, maske?, kod?(nur Fehlercode), aciklama?}}
 */
async function olustur({ telefon, amac, dil = 'tr', ip = null, userId = null }) {
  if (!/^[a-z_]{3,30}$/.test(String(amac || ''))) throw new Error('Geçersiz OTP amacı');
  const no = netgsm.trNummer(telefon);
  if (!no) return { ok: false, kod: 'NUMARA', aciklama: 'Yalnız Türkiye cep telefonu numarası kabul edilir' };
  const telHash = netgsm.telefonHash(no);
  const kod = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const c = await pool().connect();
  let otpId;
  try {
    await c.query('BEGIN');
    await c.query(`UPDATE sms_otp SET durum='iptal' WHERE telefon_hash=$1 AND amac=$2 AND durum='acik'`, [telHash, amac]);
    const { rows: [r] } = await c.query(
      `INSERT INTO sms_otp(amac,telefon_hash,user_id,kod_hash,max_deneme,son_gecerlilik,ip)
       VALUES($1,$2,$3,$4,$5, now() + make_interval(secs => $6), $7) RETURNING id`,
      [amac, telHash, userId, kodHash(telHash, amac, kod), MAX_DENEME, GUELTIG_SN, ip]);
    otpId = r.id;
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }

  const s = await netgsm.gonder({ telefon: '+90' + no, metin: metinFuer(dil, kod), amac: 'otp_' + amac, ip, userId });
  await pool().query(`UPDATE sms_otp SET gonderim_id=$2, durum=CASE WHEN $3 THEN durum ELSE 'gonderilemedi' END WHERE id=$1`,
    [otpId, s.gonderimId || null, !!s.ok]);
  if (!s.ok) return { ok: false, kod: s.kod, aciklama: s.aciklama };
  return { ok: true, sure: GUELTIG_SN, maske: s.maske };
}

/**
 * Code prüfen. Zählt jeden Versuch; nach max_deneme ist der Code gesperrt.
 * @returns {{ok:true} | {ok:false, sebep:'yok'|'suresi_doldu'|'hatali'|'kilitli', kalan?}}
 */
async function dogrula({ telefon, amac, kod }) {
  const no = netgsm.trNummer(telefon);
  if (!no || !/^\d{6}$/.test(String(kod || ''))) return { ok: false, sebep: 'hatali' };
  const telHash = netgsm.telefonHash(no);
  // Versuch atomar hochzählen (nur offener, jüngster Code)
  const { rows: [r] } = await pool().query(
    `UPDATE sms_otp SET deneme = deneme + 1
      WHERE id = (SELECT id FROM sms_otp WHERE telefon_hash=$1 AND amac=$2 AND durum='acik' ORDER BY created_at DESC LIMIT 1)
      RETURNING id, kod_hash, deneme, max_deneme, son_gecerlilik < now() AS abgelaufen`, [telHash, amac]);
  if (!r) return { ok: false, sebep: 'yok' };
  if (r.abgelaufen) { await pool().query(`UPDATE sms_otp SET durum='iptal' WHERE id=$1`, [r.id]); return { ok: false, sebep: 'suresi_doldu' }; }
  if (r.deneme > r.max_deneme) { await pool().query(`UPDATE sms_otp SET durum='kilitli' WHERE id=$1`, [r.id]); return { ok: false, sebep: 'kilitli' }; }
  const soll = Buffer.from(r.kod_hash, 'hex');
  const ist = Buffer.from(kodHash(telHash, amac, String(kod)), 'hex');
  if (soll.length === ist.length && crypto.timingSafeEqual(soll, ist)) {
    const { rowCount } = await pool().query(`UPDATE sms_otp SET durum='kullanildi', kullanildi_at=now() WHERE id=$1 AND durum='acik'`, [r.id]);
    return rowCount ? { ok: true } : { ok: false, sebep: 'yok' };
  }
  if (r.deneme >= r.max_deneme) { await pool().query(`UPDATE sms_otp SET durum='kilitli' WHERE id=$1`, [r.id]); return { ok: false, sebep: 'kilitli' }; }
  return { ok: false, sebep: 'hatali', kalan: r.max_deneme - r.deneme };
}

module.exports = { olustur, dogrula, metinFuer, SMS_METIN, GUELTIG_SN, MAX_DENEME };
