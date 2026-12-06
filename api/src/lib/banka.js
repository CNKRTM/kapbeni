// ════════════════════════════════════════════════════════════════════════════
//  Bankdaten des Verkäufers (Paket B, Sammelliste 4 Punkt 5, 07.12.2026)
//
//  - Nur für Verkäufer mit geprüfter Kimlik (tc_dogrulama_durumu='dogrulandi').
//  - Hesap sahibi ist NICHT frei eintippbar: Bireysel = Ad Soyad aus der Kimlik,
//    Kurumsal = Firmenname (Firmen-IBAN). Türkische Bank-Apps zeigen vor dem Senden
//    den Empfängernamen – stimmt er mit dem geprüften Namen überein, schützt das
//    gegen fremde IBANs.
//  - IBAN: nur TR, 26 Zeichen, Prüfziffer nach ISO 13616 (mod 97).
//  - Gespeichert verschlüsselt (AES-256-GCM, Umschlag {v,iv,tag,ct}) in banka_bilgileri.
//    Schlüssel: BANKA_ENCRYPTION_KEY (64 Hex), Rückfall INTEGRATION_ENCRYPTION_KEY
//    (vorhandener Schlüssel; eigener Schlüssel empfohlen, siehe 19-paket-B.md „offen“).
//  - Kap Beni zieht von diesem Konto nichts ein, nimmt keine Zahlung an und ist nicht
//    Partei des Verkaufs – der Hinweis steht in Hesabım und auf der Karte im Chat.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { query } = require('../db/pool');

function anahtar() {
  const hex = process.env.BANKA_ENCRYPTION_KEY || process.env.INTEGRATION_ENCRYPTION_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('BANKA_ENCRYPTION_KEY fehlt oder ist ungültig');
  return Buffer.from(hex, 'hex');
}
function sifrele(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', anahtar(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj || {}), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function coz(zarf) {
  if (!zarf || !zarf.ct) return {};
  const d = crypto.createDecipheriv('aes-256-gcm', anahtar(), Buffer.from(zarf.iv, 'base64'));
  d.setAuthTag(Buffer.from(zarf.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(zarf.ct, 'base64')), d.final()]).toString('utf8'));
}

/** IBAN ohne Leerzeichen, Großbuchstaben. */
const ibanTemiz = (s) => String(s || '').replace(/[\s-]+/g, '').toUpperCase();

/** TR-IBAN prüfen: TR + 2 Prüfziffern + 5 Banka kodu + 1 Reserve (0) + 16 Konto = 26 Zeichen, mod 97 = 1. */
function ibanGecerli(s) {
  const i = ibanTemiz(s);
  if (!/^TR\d{24}$/.test(i)) return false;
  const umg = (i.slice(4) + i.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const z of umg) rest = (rest * 10 + Number(z)) % 97;
  return rest === 1;
}
/** Anzeige in 4er-Gruppen: TR12 0006 … */
const ibanGoster = (s) => ibanTemiz(s).replace(/(.{4})/g, '$1 ').trim();

/** Darf der Nutzer Bankdaten hinterlegen? (Kimlik geprüft; Notschalter TC_DOGRULAMA_MODU=kapali → ja) */
function uygunMu(u) {
  try { if (!require('../services/tcDogrulama').zorunlu()) return true; } catch { /* Standard: Pflicht */ }
  return !!u && u.tc_dogrulama_durumu === 'dogrulandi';
}

/** Hesap sahibi: Kurumsal = Firmenname, sonst Vor- und Nachname (aus der Kimlik, fest). */
function hesapSahibi(u) {
  if (!u) return '';
  if (u.hesap_tipi === 'kurumsal' && u.firma_adi) return String(u.firma_adi).trim();
  return [u.ad, u.soyad].filter(Boolean).join(' ').trim();
}

/** Eigene Bankdaten (entschlüsselt) oder null. */
async function oku(userId) {
  const { rows } = await query('SELECT zarf, iban_son4, updated_at FROM banka_bilgileri WHERE user_id=$1', [userId]);
  if (!rows[0]) return null;
  const d = coz(rows[0].zarf);
  return { iban: d.iban || '', aciklama: d.aciklama || '', iban_son4: rows[0].iban_son4, updated_at: rows[0].updated_at };
}

async function kaydet(userId, { iban, aciklama }) {
  const i = ibanTemiz(iban);
  const zarf = sifrele({ iban: i, aciklama: String(aciklama || '').replace(/\s+/g, ' ').trim().slice(0, 140) });
  await query(`INSERT INTO banka_bilgileri(user_id, zarf, iban_son4) VALUES($1,$2,$3)
    ON CONFLICT (user_id) DO UPDATE SET zarf=EXCLUDED.zarf, iban_son4=EXCLUDED.iban_son4, updated_at=now()`,
  [userId, JSON.stringify(zarf), i.slice(-4)]);
}

async function sil(userId) {
  const r = await query('DELETE FROM banka_bilgileri WHERE user_id=$1', [userId]);
  return r.rowCount > 0;
}

/** Açıklama-Vorlage je İlan: {ilan} wird durch den Titel ersetzt. */
function aciklamaDoldur(sablon, ilanBaslik) {
  const s = String(sablon || '').trim() || 'Kap Beni – {ilan}';
  return s.split('{ilan}').join(String(ilanBaslik || '').slice(0, 80)).slice(0, 140);
}

module.exports = { ibanTemiz, ibanGecerli, ibanGoster, uygunMu, hesapSahibi, oku, kaydet, sil, aciklamaDoldur, sifrele, coz };
