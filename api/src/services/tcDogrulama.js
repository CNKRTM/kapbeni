// ════════════════════════════════════════════════════════════════════════════
//  T.C.-Prüfmodul (Stufe D1, 02.12.2026) — einzige Prüfung der Plattform ist die
//  T.C. kimlik no des Verkäufers (Kurumsal: die des Yetkili).
//
//  Schalter TC_DOGRULAMA_MODU in /etc/kapbeni.env (Wert wird nie ausgegeben):
//    algoritma (Standard, auch wenn die Variable fehlt)
//        Prüfziffern (10./11. Stelle) offline, Status 'bekliyor' — KEIN Abgleich mit dem Amt.
//    kps   Kimlik Paylaşım Sistemi (NVI, kostenpflichtig, Antrag nötig) — Stub, nicht angebunden.
//    kyc   externer KYC-Anbieter (z. B. NFC-Chip) — Stub, nicht angebunden.
//    kapali  T.C. ist keine Pflicht (Notschalter); wird sie angegeben, gilt dieselbe
//            Prüfziffernprüfung wie bei 'algoritma'.
//  Der kostenlose Dienst KPSPublic ist seit 30.09.2025 abgeschaltet und vom Server nicht
//  erreichbar (07-nvi-recherche.md) — deshalb wird er bewusst nicht eingebaut.
//
//  Speicherung: nie der Klartext. tc_hmac = HMAC-SHA256(TC_HMAC_KEY, tc) für die
//  Dublettenprüfung, tc_maske = nur die letzten 2 Ziffern. Fehlt TC_HMAC_KEY, wird ein
//  Schlüssel aus JWT_SECRET abgeleitet (nie ausgegeben, nie geloggt).
//  Altbestand: tc_no_hash = sha256(tc + JWT_SECRET) (vor D1). Er lässt sich ohne Klartext
//  nicht umrechnen, wird für die Dublettenprüfung weiter verglichen und beim nächsten
//  Speichern der Nummer durch tc_hmac ersetzt.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
require('dotenv').config({ path: '/etc/kapbeni.env' });
const { tcknGecerli } = require('../lib/dogrula');

const MODI = ['algoritma', 'kps', 'kyc', 'kapali'];
const DURUMLAR = ['yok', 'bekliyor', 'dogrulandi', 'hatali'];

/** Aktiver Modus (unbekannter oder fehlender Wert → 'algoritma'). */
function modu() {
  const m = String(process.env.TC_DOGRULAMA_MODU || '').trim().toLowerCase();
  return MODI.includes(m) ? m : 'algoritma';
}

/** Ist die T.C. Pflicht (für Kayıt und İlan ver)? Nur im Notschalter 'kapali' nicht. */
function zorunlu() { return modu() !== 'kapali'; }

let _schluessel = null;
function schluessel() {
  if (_schluessel) return _schluessel;
  const k = process.env.TC_HMAC_KEY;
  if (k && k.length >= 16) _schluessel = Buffer.from(k, 'utf8');
  else {
    const basis = process.env.JWT_SECRET;
    if (!basis) throw new Error('TC_HMAC_KEY/JWT_SECRET fehlt');
    // abgeleiteter Schlüssel, getrennt vom JWT-Zweck
    _schluessel = crypto.createHmac('sha256', basis).update('kapbeni:tc-hmac:v1').digest();
  }
  return _schluessel;
}

const temiz = (roh) => String(roh || '').replace(/\D/g, '');
const hmac = (tc) => crypto.createHmac('sha256', schluessel()).update(temiz(tc)).digest('hex');
/** Alter Hash (vor D1), nur für die Dublettenprüfung gegen den Altbestand. */
const eskiHash = (tc) => crypto.createHash('sha256').update(temiz(tc) + (process.env.JWT_SECRET || 'sg_salt')).digest('hex');
const maske = (tc) => '*********' + temiz(tc).slice(-2);

/**
 * Prüft eine T.C. nach dem aktiven Modus.
 * Rückgabe { ok:true, kayit:{tc_hmac,tc_maske,tc_dogrulama_durumu,...}, eski_hash }
 *       oder { ok:false, status, hata, alan }.
 * Der Klartext verlässt diese Funktion nicht (nur HMAC + Maske).
 */
async function dogrula(tcRoh /* , { ad, soyad, dogumYili } — für kps/kyc vorgesehen */) {
  const tc = temiz(tcRoh);
  if (!tcknGecerli(tc)) return { ok: false, status: 400, alan: 'tc_no', hata: 'T.C. kimlik numarası geçerli değil. Lütfen numaranızı kontrol edin.' };
  const m = modu();
  if (m === 'kps' || m === 'kyc') {
    // Stub: Anbieter ist nicht angebunden. Klare Meldung statt stiller Annahme.
    console.error(`[tcDogrulama] Modus ${m} ist nicht angebunden`);
    return { ok: false, status: 503, alan: 'tc_no', hata: 'T.C. kimlik doğrulama servisi şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.' };
  }
  return {
    ok: true,
    eski_hash: eskiHash(tc),
    kayit: {
      tc_hmac: hmac(tc),
      tc_maske: maske(tc),
      tc_dogrulama_durumu: 'bekliyor',
      tc_dogrulama_yontemi: m === 'kapali' ? 'kapali' : 'algoritma',
      tc_dogrulama_referans: null,
      tc_dogrulandi: false,
    },
  };
}

/**
 * Dublette: dieselbe T.C. in einem anderen Bireysel-Konto (Kurumsal-Konten des Yetkili zählen
 * nicht mit, gelöschte auch nicht). Ausnahme (Burak 23.12.2026): aus Privat umgestellte Firmenkonten zählen mit,
 * sonst gäbe es nach dem Wechsel ein neues Privatkonto derselben Person. Vergleicht HMAC und den Alt-Hash.
 */
async function dubletteVar(query, sonuc, { haricId = null } = {}) {
  const { rows } = await query(
    `SELECT 1 FROM users WHERE (tc_hmac=$1 OR tc_no_hash=$2) AND ($3::int IS NULL OR id<>$3)
       AND (COALESCE(hesap_tipi,'bireysel')<>'kurumsal' OR kurumsal_gecis_at IS NOT NULL) AND COALESCE(durum,'aktif')<>'silindi' LIMIT 1`,
    [sonuc.kayit.tc_hmac, sonuc.eski_hash, haricId]);
  return !!rows[0];
}

/** Spalten für INSERT/UPDATE (inkl. Zeitpunkt; tc_no_hash wird durch tc_hmac ersetzt). */
function spalten(sonuc) {
  return { ...sonuc.kayit, tc_no_hash: null, tc_dogrulama_zamani: new Date() };
}

/** Öffentliche Statusangabe (ohne Hash/Referenz) aus einer users-Zeile. */
function durumu(u) {
  const d = u?.tc_dogrulama_durumu;
  if (DURUMLAR.includes(d)) return d;
  return (u?.tc_hmac || u?.tc_no_hash) ? 'bekliyor' : 'yok';
}

// hmac/eskiHash auch für die App-Kimlik-Kontrolle (routes/kimlikApp.js), Klartext bleibt dort im Speicher
module.exports = { modu, zorunlu, dogrula, dubletteVar, spalten, durumu, maske, hmac, eskiHash, MODI, DURUMLAR };
