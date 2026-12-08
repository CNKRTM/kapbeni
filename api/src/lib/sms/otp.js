// ════════════════════════════════════════════════════════════════════════════
//  SMS-OTP-Grundlage (Stufe 1, 08.12.2026), eingehängt in Stufe 2 (08.12.2026):
//   - amac 'telefon_dogrulama' → routes/gsm.js (Handynummer bestätigen, Pflicht vor der Kimlik-Prüfung)
//   - amac 'sifre_sifirlama'   → routes/auth.js (Şifremi unuttum per SMS-Code)
//  Maske im Frontend: components/kb/OtpGiris.tsx (6 Ziffernfelder, Countdown, maskierte Nummer,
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
const entegrasyon = require('../entegrasyon');

let _pool = null;
const pool = () => (_pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 2 }));

const GUELTIG_SN = 180;
const MAX_DENEME = 5;
// Missbrauchssperre: Nach so vielen gesperrten Codes (je 5 Fehlversuche) in 24 h bekommt die Nummer
// 24 h lang keinen neuen Code mehr (über alle Zwecke).
const SPERRE_KILITLI_24H = 3;
const SPERRE_ACIKLAMA = 'Bu numara için çok fazla hatalı deneme yapıldı. Lütfen 24 saat sonra tekrar deneyin.';

/** Sprache für den SMS-Text: Header X-Kb-Dil (Oberfläche), sonst users.dil, sonst tr. */
function dilSec(req, userDil) {
  const d = String(req?.headers?.['x-kb-dil'] || userDil || 'tr').toLowerCase().slice(0, 2);
  return ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'].includes(d) ? d : 'tr';
}

// SMS-Texte (ASCII, ≤ 155 Zeichen). {kod} wird ersetzt.
const SMS_METIN = {
  tr: 'Kap Beni dogrulama kodunuz: {kod}. Kod 3 dakika gecerlidir. Kodu kimseyle paylasmayin.',
  de: 'Kap Beni Bestaetigungscode: {kod}. Der Code ist 3 Minuten gueltig. Bitte an niemanden weitergeben.',
  en: 'Kap Beni verification code: {kod}. Valid for 3 minutes. Do not share this code with anyone.',
  az: 'Kap Beni tesdiq kodunuz: {kod}. Kod 3 deqiqe etibarlidir. Kodu hec kimle paylasmayin.',
  ar: null, ru: null, uk: null,   // nicht in ASCII darstellbar → en
};
const metinFuer = (dil, kod) => (SMS_METIN[dil] || SMS_METIN.en).replace('{kod}', kod);

// ── Automatische Code-Übernahme (App 0.7.1 / v1.98, 08.12.2026) ──────────────
// Letzte Zeile der SMS: „@kapbeni.com #123456 DHhGDVkw55o“
//  - „@<alan> #<kod>“ = WebOTP (Chrome Android, navigator.credentials.get({otp}))
//  - 11-stelliger App-Hash = Android SMS Retriever (vollautomatisch, ohne Berechtigung)
//  - der Grundtext enthält „kod“/„code“ (iOS-Tastatur schlägt den Code vor)
// Konfiguration: Admin › Entegrasyonlar › NetGSM (otpOtomatik, appHashTest, appHashPlay, webotpAlan).
const HASH_RE = /^[A-Za-z0-9+/]{11}$/;
const hashListe = (v) => String(v || '').split(/[\s,;]+/).filter((h) => HASH_RE.test(h));

/** SMS-Text samt Erkennungszeile. Liefert { metin, tekSatir } (tekSatir = ohne Zeilenumbruch, Rückfall). */
async function smsMetni(dil, kod) {
  const temel = metinFuer(dil, kod);
  let a = {};
  try { a = (await entegrasyon.ayar('netgsm')).degerler || {}; } catch { a = {}; }
  if (String(a.otpOtomatik || 'evet') === 'hayir') return { metin: temel, tekSatir: temel };
  const alan = String(a.webotpAlan || '').trim().toLowerCase();
  const webotp = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(alan) ? `@${alan} #${kod}` : '';
  const hashler = [...new Set([...hashListe(a.appHashTest), ...hashListe(a.appHashPlay)])];
  // Längenbremse: 1 SMS-Boy (155). Erst überzählige Hashes, zuletzt die WebOTP-Zeile weglassen.
  const max = netgsm.MAX_ZEICHEN;
  const zeile = () => [webotp, ...hashler].filter(Boolean).join(' ');
  while (hashler.length > 1 && temel.length + 1 + zeile().length > max) hashler.pop();
  let son = zeile();
  if (son && temel.length + 1 + son.length > max) son = hashler.join(' ');
  if (!son || temel.length + 1 + son.length > max) return { metin: temel, tekSatir: temel };
  return { metin: `${temel}\n${son}`, tekSatir: `${temel} ${son}` };
}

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
  const { rows: [sp] } = await pool().query(
    `SELECT count(*)::int AS n FROM sms_otp WHERE telefon_hash=$1 AND durum='kilitli' AND created_at > now() - interval '24 hours'`, [telHash]);
  if (sp.n >= SPERRE_KILITLI_24H) {
    console.warn(`[otp] ${amac} no=${netgsm.maske(no)} gesperrt (${sp.n} gesperrte Codes in 24 h)`);
    return { ok: false, kod: 'KILIT', aciklama: SPERRE_ACIKLAMA, maske: netgsm.maske(no) };
  }
  const kod = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const c = await pool().connect();
  let otpId, iptalIds = [];
  try {
    await c.query('BEGIN');
    iptalIds = (await c.query(`UPDATE sms_otp SET durum='iptal' WHERE telefon_hash=$1 AND amac=$2 AND durum='acik' RETURNING id`, [telHash, amac])).rows.map((x) => x.id);
    const { rows: [r] } = await c.query(
      `INSERT INTO sms_otp(amac,telefon_hash,user_id,kod_hash,max_deneme,son_gecerlilik,ip)
       VALUES($1,$2,$3,$4,$5, now() + make_interval(secs => $6), $7) RETURNING id`,
      [amac, telHash, userId, kodHash(telHash, amac, kod), MAX_DENEME, GUELTIG_SN, ip]);
    otpId = r.id;
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }

  const m = await smsMetni(dil, kod);
  let s = await netgsm.gonder({ telefon: '+90' + no, metin: m.metin, amac: 'otp_' + amac, ip, userId, satirlar: true });
  // Lehnt NetGSM den Zeilenumbruch ab (Fehler 20 = Metin hatalı), einmal einzeilig senden (Hash + WebOTP-Muster bleiben)
  if (!s.ok && s.kod === '20' && m.metin !== m.tekSatir) {
    console.warn(`[otp] ${amac} no=${netgsm.maske(no)} NetGSM 20 mit Zeilenumbruch – einzeilig wiederholt`);
    s = await netgsm.gonder({ telefon: '+90' + no, metin: m.tekSatir, amac: 'otp_' + amac, ip, userId });
  }
  await pool().query(`UPDATE sms_otp SET gonderim_id=$2, durum=CASE WHEN $3 THEN durum ELSE 'gonderilemedi' END WHERE id=$1`,
    [otpId, s.gonderimId || null, !!s.ok]);
  if (!s.ok) {
    // Versand gescheitert (z. B. Rate-Limit): der vorige, noch gültige Code bleibt nutzbar
    if (iptalIds.length) await pool().query(`UPDATE sms_otp SET durum='acik' WHERE id = ANY($1) AND durum='iptal' AND son_gecerlilik > now()`, [iptalIds]).catch(() => {});
    return { ok: false, kod: s.kod, aciklama: s.aciklama, maske: s.maske };
  }
  return { ok: true, sure: GUELTIG_SN, maske: s.maske };
}

/**
 * Code prüfen. Zählt jeden Versuch; nach max_deneme ist der Code gesperrt.
 * @returns {{ok:true} | {ok:false, sebep:'yok'|'suresi_doldu'|'hatali'|'kilitli', kalan?}}
 */
async function dogrula({ telefon, amac, kod, userId = null }) {
  const no = netgsm.trNummer(telefon);
  if (!no || !/^\d{6}$/.test(String(kod || ''))) return { ok: false, sebep: 'hatali' };
  const telHash = netgsm.telefonHash(no);
  // Versuch atomar hochzählen (nur offener, jüngster Code)
  const { rows: [r] } = await pool().query(
    `UPDATE sms_otp SET deneme = deneme + 1
      WHERE id = (SELECT id FROM sms_otp WHERE telefon_hash=$1 AND amac=$2 AND durum='acik'
                   AND ($3::int IS NULL OR user_id=$3) ORDER BY created_at DESC LIMIT 1)
      RETURNING id, kod_hash, deneme, max_deneme, son_gecerlilik < now() AS abgelaufen`, [telHash, amac, userId]);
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

module.exports = { olustur, dogrula, metinFuer, smsMetni, hashListe, dilSec, SMS_METIN, GUELTIG_SN, MAX_DENEME, SPERRE_KILITLI_24H };
