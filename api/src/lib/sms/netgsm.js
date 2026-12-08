// ════════════════════════════════════════════════════════════════════════════
//  NetGSM SMS (Stufe 1, 08.12.2026) — Versand über die offizielle OTP-API.
//
//  Doku (geprüft 08.12.2026, https://www.netgsm.com.tr/dokuman/ › OTP SMS):
//   - POST https://api.netgsm.com.tr/sms/rest/v2/otp, HTTP Basic Auth
//     (usercode = Abone-No, password = Passwort des „API Kullanıcısı“-Alt-Kullanıcı),
//     JSON {msgheader, msg, no, appname}; Erfolg {code:"00", jobid}.
//   - Bedingungen: Einzelversand, 1 SMS-Länge (mit alphanumerischem Başlık max. 155
//     Zeichen), keine türkischen Sonderzeichen, nur TR-Mobilnummern (5xxXXXxxxx),
//     Zustellung innerhalb 3 Min., OTP-Paket im Konto nötig, ggf. IP-Sperre im Portal.
//   - Bağlantı testi ohne Versand: GET https://api.netgsm.com.tr/sms/rest/v2/msgheader.
//
//  Zugangsdaten kommen zur Laufzeit aus Admin › Entegrasyonlar › NetGSM
//  (entegrasyon_ayarlari, verschlüsselt). Sie werden nie geloggt oder zurückgegeben.
//  Jeder Versuch landet in sms_gonderimleri (Nummer nur als HMAC + Maske).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const entegrasyon = require('../entegrasyon');
const { telefonNormalize } = require('../dogrula');
const { Pool } = require('pg');

let _pool = null;
const pool = () => (_pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 2 }));

const OTP_URL = 'https://api.netgsm.com.tr/sms/rest/v2/otp';
const BASLIK_URL = 'https://api.netgsm.com.tr/sms/rest/v2/msgheader';
const MAX_ZEICHEN = 155;          // NetGSM: alphanumerischer Başlık → max. 155 Zeichen (1 Boy)
const APPNAME = 'KapBeni';

// Rate-Limits (über alle Prozesse, aus sms_gonderimleri gezählt; abgelehnte Versuche zählen mit)
const LIMIT = {
  nummer10dk: 3,     // je Nummer in 10 Minuten
  nummerGun: 10,     // je Nummer in 24 Stunden
  ipSaat: 10,        // je IP in 1 Stunde
  gesamtGun: 300,    // alle Versände in 24 Stunden (schützt das OTP-Paket)
};

// Fehlercodes laut NetGSM-Doku (OTP SMS) — Klartext für Log und Admin
const HATA = {
  '20': 'Mesaj metni ya da mesaj boyu hatalı (en fazla 155 karakter, Türkçe karakter yok)',
  '30': 'Geçersiz kullanıcı adı/şifre, API erişim izni yok veya sunucu IP adresi NetGSM IP sınırlamasında değil',
  '40': 'Gönderici adı (Başlık) hatalı veya hesapta tanımlı değil',
  '41': 'Gönderici adı (Başlık) hatalı veya hesapta tanımlı değil',
  '50': 'Alıcı numarası hatalı',
  '51': 'Alıcı numarası hatalı',
  '52': 'Alıcı numarası hatalı',
  '60': 'Hesapta OTP SMS paketi tanımlı değil',
  '70': 'Giriş parametreleri hatalı veya eksik',
  '80': 'NetGSM sorgu/gönderim sınırı aşıldı',
  '100': 'NetGSM sistem hatası',
  '101': 'NetGSM sistem hatası',
};
const hataMetni = (kod) => HATA[String(kod)] || (kod ? `NetGSM hata kodu ${kod}` : 'Bilinmeyen NetGSM yanıtı');

// ── Hilfen ──────────────────────────────────────────────────────────────────
/** Türkische (und sonstige) Sonderzeichen → ASCII; nur GSM-7-sichere Zeichen bleiben. */
function transliterate(metin, { satirlar = false } = {}) {
  const map = { ğ: 'g', Ğ: 'G', ş: 's', Ş: 'S', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ü: 'u', Ü: 'U', ç: 'c', Ç: 'C',
    â: 'a', Â: 'A', î: 'i', Î: 'I', û: 'u', Û: 'U', ä: 'ae', Ä: 'Ae', ß: 'ss', ə: 'e', Ə: 'E' };
  let s = String(metin || '').replace(/[ğĞşŞıİöÖüÜçÇâÂîÎûÛäÄßəƏ]/g, (c) => map[c]);
  s = s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  // satirlar=true (OTP mit WebOTP-Zeile, App 0.7.1): Zeilenumbruch LF bleibt (GSM-7-Grundzeichen), sonst Leerzeichen.
  // Vorher wurden Umbrüche immer entfernt – deshalb ging WebOTP („@kapbeni.com #123456“ als letzte Zeile) nicht.
  s = satirlar ? s.replace(/\r\n?/g, '\n').replace(/\t+/g, ' ') : s.replace(/[\r\n\t]+/g, ' ');
  // Nur Zeichen aus dem GSM-7-Grundzeichensatz, die in ASCII liegen (ohne Erweiterungszeichen [ ] { } \ ~ ^ | )
  s = s.replace(/[^A-Za-z0-9 .,:;!?'"()+\-=/%&*#@_<>$\n]/g, '');
  return s.replace(/ {2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Nur türkische Mobilnummern → '5XXXXXXXXX' (NetGSM-Format) bzw. null. */
function trNummer(roh) {
  const e = telefonNormalize(roh);
  return e ? e.slice(3) : null;
}
const maske = (no10) => (no10 ? `${no10.slice(0, 1)}** *** ** ${no10.slice(8)}` : null);

function telefonHash(no10) {
  const hex = process.env.INTEGRATION_ENCRYPTION_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('INTEGRATION_ENCRYPTION_KEY fehlt');
  return crypto.createHmac('sha256', Buffer.from(hex, 'hex')).update('tel:+90' + no10).digest('hex');
}

const basicAuth = (d) => 'Basic ' + Buffer.from(`${d.usercode}:${d.password}`).toString('base64');
const dolu = (v) => v != null && String(v).trim() !== '';

/** Konfiguration prüfen. Liefert {ok, degerler} oder {ok:false, kod, aciklama}. */
async function yapilandirma() {
  const a = await entegrasyon.ayar('netgsm');
  const eksik = [];
  if (!dolu(a.degerler.usercode)) eksik.push('Kullanıcı Adı (Abone No)');
  if (!dolu(a.degerler.password)) eksik.push('Şifre');
  if (!dolu(a.degerler.msgheader)) eksik.push('Başlık');
  if (eksik.length) return { ok: false, kod: 'EKSIK', aciklama: 'NetGSM bilgileri eksik: ' + eksik.join(', ') };
  if (a.mod !== 'live') return { ok: false, kod: 'KAPALI', aciklama: 'NetGSM entegrasyonu kapalı (Çalışma Modu: Devre dışı)' };
  return { ok: true, degerler: a.degerler };
}

async function protokoll(z) {
  try {
    const { rows: [r] } = await pool().query(
      `INSERT INTO sms_gonderimleri(amac,telefon_hash,telefon_maske,ip,admin_id,user_id,basarili,kod,aciklama,job_id,sure_ms)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [z.amac, z.hash, z.maske, z.ip || null, z.adminId || null, z.userId || null, !!z.basarili, z.kod || null,
        z.aciklama ? String(z.aciklama).slice(0, 500) : null, z.jobid || null, z.sureMs ?? null]);
    return r.id;
  } catch (e) { console.error('[netgsm] protokoll', e.message); return null; }
}

async function limitPruefen(hash, ip) {
  const { rows: [c] } = await pool().query(
    `SELECT count(*) FILTER (WHERE telefon_hash=$1 AND created_at > now() - interval '10 minutes')::int AS n10,
            count(*) FILTER (WHERE telefon_hash=$1)::int AS ngun,
            count(*) FILTER (WHERE $2::text IS NOT NULL AND ip=$2 AND created_at > now() - interval '1 hour')::int AS ip1,
            count(*) FILTER (WHERE basarili)::int AS gesamt
       FROM sms_gonderimleri WHERE created_at > now() - interval '24 hours'`, [hash, ip || null]);
  if (c.n10 >= LIMIT.nummer10dk) return 'Bu numaraya 10 dakika içinde en fazla ' + LIMIT.nummer10dk + ' SMS gönderilebilir';
  if (c.ngun >= LIMIT.nummerGun) return 'Bu numaraya 24 saat içinde en fazla ' + LIMIT.nummerGun + ' SMS gönderilebilir';
  if (ip && c.ip1 >= LIMIT.ipSaat) return 'Bu IP adresinden 1 saat içinde en fazla ' + LIMIT.ipSaat + ' SMS istenebilir';
  if (c.gesamt >= LIMIT.gesamtGun) return 'Günlük toplam SMS sınırına ulaşıldı (' + LIMIT.gesamtGun + ')';
  return null;
}

/** NetGSM-Antwort lesen: JSON {code, jobid, description} oder Klartext („30“ / „00 12345“). */
function antwortLesen(text) {
  const t = String(text || '').trim();
  try { const j = JSON.parse(t); return { kod: j.code != null ? String(j.code) : null, jobid: j.jobid || null, ham: j.description || null }; }
  catch { /* kein JSON */ }
  const m = t.match(/^(\d{2,3})(?:\s+(\S+))?/);
  if (m) return { kod: m[1], jobid: m[2] || null, ham: null };
  return { kod: null, jobid: null, ham: t.slice(0, 120) };
}

/**
 * Eine SMS über die NetGSM-OTP-API senden (nur Einzelversand).
 * @returns {Promise<{ok, kod, aciklama, jobid?, maske?, gonderimId?}>} — wirft nicht.
 */
async function gonder({ telefon, metin, amac = 'test', ip = null, adminId = null, userId = null, satirlar = false } = {}) {
  const no = trNummer(telefon);
  if (!no) return { ok: false, kod: 'NUMARA', aciklama: 'Yalnız Türkiye cep telefonu numarası (+90 5xx xxx xx xx) kabul edilir' };
  const msg = transliterate(metin, { satirlar });
  if (!msg) return { ok: false, kod: 'METIN', aciklama: 'Mesaj metni boş' };
  if (msg.length > MAX_ZEICHEN) return { ok: false, kod: 'METIN', aciklama: `Mesaj en fazla ${MAX_ZEICHEN} karakter olabilir (${msg.length})` };

  let hash;
  try { hash = telefonHash(no); } catch (e) { return { ok: false, kod: 'SUNUCU', aciklama: 'Sunucu anahtarı eksik' }; }
  const basis = { amac, hash, maske: maske(no), ip, adminId, userId };

  const cfg = await yapilandirma().catch((e) => ({ ok: false, kod: 'SUNUCU', aciklama: 'Ayar okunamadı: ' + e.message }));
  if (!cfg.ok) { await protokoll({ ...basis, kod: cfg.kod, aciklama: cfg.aciklama }); return { ok: false, kod: cfg.kod, aciklama: cfg.aciklama, maske: basis.maske }; }

  const limit = await limitPruefen(hash, ip).catch(() => null);
  if (limit) { await protokoll({ ...basis, kod: 'LIMIT', aciklama: limit }); return { ok: false, kod: 'LIMIT', aciklama: limit, maske: basis.maske }; }

  const d = cfg.degerler;
  const t0 = Date.now();
  let r, text;
  try {
    r = await fetch(OTP_URL, { method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: basicAuth(d), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ msgheader: d.msgheader, msg, no, appname: APPNAME }) });
    text = await r.text();
  } catch (e) {
    const aciklama = 'NetGSM’e ulaşılamadı: ' + (e.name === 'TimeoutError' ? 'zaman aşımı (15 sn)' : e.message);
    console.error(`[netgsm] ${amac} no=${basis.maske} ${aciklama}`);
    const gonderimId = await protokoll({ ...basis, kod: 'AG', aciklama, sureMs: Date.now() - t0 });
    return { ok: false, kod: 'AG', aciklama, maske: basis.maske, gonderimId };
  }
  const sureMs = Date.now() - t0;
  const a = antwortLesen(text);
  const ok = a.kod === '00' || a.kod === '0';
  const aciklama = ok ? 'Gönderildi (NetGSM kabul etti)' : (a.kod ? hataMetni(a.kod) : `Beklenmeyen yanıt (HTTP ${r.status})`) + (a.ham && !ok ? ` — ${a.ham}` : '');
  if (ok) console.log(`[netgsm] ${amac} no=${basis.maske} ok jobid=${a.jobid || '-'} ${sureMs}ms`);
  else console.error(`[netgsm] ${amac} no=${basis.maske} HTTP ${r.status} kod=${a.kod || '-'}: ${aciklama}`);
  const gonderimId = await protokoll({ ...basis, basarili: ok, kod: a.kod || ('HTTP' + r.status), aciklama, jobid: a.jobid, sureMs });
  return { ok, kod: a.kod || ('HTTP' + r.status), aciklama, jobid: a.jobid || null, maske: basis.maske, gonderimId };
}

/** Bağlantı testi für Entegrasyonlar: Başlık-Liste abrufen (es wird keine SMS gesendet). */
async function baglantiTesti(d) {
  const r = await fetch(BASLIK_URL, { headers: { Authorization: basicAuth(d), Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  const text = await r.text();
  const a = antwortLesen(text);
  if (a.kod !== '00') throw new Error(`${a.kod || 'HTTP ' + r.status}: ${a.kod ? hataMetni(a.kod) : 'beklenmeyen yanıt'}`);
  let liste = [];
  try { liste = (JSON.parse(text).msgheaders || []).map(String); } catch { liste = []; }
  const baslik = String(d.msgheader || '').trim();
  if (baslik && !liste.some((x) => x.toUpperCase() === baslik.toUpperCase())) {
    throw new Error(`Kullanıcı doğrulandı, ancak Başlık „${baslik}“ hesapta tanımlı değil. Tanımlı: ${liste.join(', ') || '—'}`);
  }
  return `Kullanıcı doğrulandı, Başlık „${baslik}“ tanımlı (${liste.length} başlık). SMS gönderilmedi.`;
}

module.exports = { gonder, baglantiTesti, transliterate, trNummer, telefonHash, maske, hataMetni, yapilandirma, LIMIT, MAX_ZEICHEN, HATA };
