// ════════════════════════════════════════════════════════════════════════════
//  Push-Nachrichten an die App über Firebase Cloud Messaging (HTTP v1).
//  Sammelliste 2, Punkt 19 (05.12.2026); ausgebaut in Paket D1 (Sammelliste 4, P16/P25/P26, 07.12.2026).
//
//  - Ohne Abhängigkeiten: JWT (RS256) mit node:crypto, Zugriffstoken von oauth2.googleapis.com.
//  - Aktiv nur, wenn der Anbieter 'fcm' in entegrasyon_ayarlari auf 'live' steht und ein
//    Service-Account-JSON hinterlegt ist (trägt NUR Burak im Admin ein). Sonst: „nicht konfiguriert“.
//  - Art (tur) je Push: mesajlar | teklifler | fiyat | hesap | degerlendirme. Der Nutzer schaltet je Art
//    unter Hesabım › Bildirimler ab (users.push_*), Standard alles an.
//  - Ton (users.push_ses): kapbeni = Kanal je Art mit eigenem Ton kb_msg; telefon = Kanal kb_telefon_v1
//    (Systemton); sessiz = Kanal kb_sessiz_v1 (ohne Ton). Android merkt sich den Ton beim Anlegen des
//    Kanals → IDs sind versioniert (_v1). Bei einem Tonwechsel neue ID (_v2) und hier eintragen.
//    iOS: apns.payload.aps.sound = "kb_msg.wav" (Datei im Xcode-Bundle) | "default" | ohne.
//  - priority high, Zeitlimit 8 s je Anfrage, bis zu 2 Wiederholungen bei Netzfehler/5xx/429.
//  - Dedupe: je Ereignis (olay) und Gerät höchstens ein Versand (push_log, eindeutiger Index).
//  - Jeder Versuch steht in push_log (Admin › Uygulama › Push tanılama).
//  - Wirft nie: eine Push darf keine Nachricht und kein Angebot kosten.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { query } = require('../db/pool');
const entegrasyon = require('./entegrasyon');
const pushMetin = require('./pushMetin');

const _token = new Map(); // email|scope → { wert, bis }

/** Art → Schalterspalte in users und Android-Kanal mit Kap-Beni-Ton. */
const TURLER = {
  mesajlar:      { kolon: 'push_mesaj',         kanal: 'kb_mesajlar_v1' },
  teklifler:     { kolon: 'push_teklif',        kanal: 'kb_teklifler_v1' },
  fiyat:         { kolon: 'push_fiyat',         kanal: 'kb_fiyat_v1' },
  hesap:         { kolon: 'push_hesap',         kanal: 'kb_hesap_v1' },
  degerlendirme: { kolon: 'push_degerlendirme', kanal: 'kb_degerlendirme_v1' },
  // Fix 6: „Favorilerime benzer Süper İlanlar“ – Zustimmung Standard AUS (users.push_benzer_super).
  // Fix 16 (E2E3): eigener Kanal kb_oneri_v1 „Öneriler“ (Ton kb_msg, Importance 4) statt „Fiyat düşüşü“.
  // Den Kanal legt erst App 0.21.0 (vc 51) an → ältere Apps bekommen weiter kb_fiyat_v1 (kanalFuerGeraet).
  oneri:         { kolon: 'push_benzer_super',  kanal: 'kb_oneri_v1', eskiKanal: 'kb_fiyat_v1', abKod: 51 },
};
const KANAL_TELEFON = 'kb_telefon_v1';
const KANAL_SESSIZ = 'kb_sessiz_v1';
const IOS_SES = 'kb_msg.wav';
const SESLER = new Set(['kapbeni', 'telefon', 'sessiz']);
// Alte Aufrufe übergaben kanal 'mesajlar' | 'teklifler'
const turBul = (o) => (TURLER[o.tur] ? o.tur : TURLER[o.kanal] ? o.kanal : 'mesajlar');
const kanalBul = (tur, ses) => (ses === 'telefon' ? KANAL_TELEFON : ses === 'sessiz' ? KANAL_SESSIZ : TURLER[tur].kanal);
/** Fix 16: Kanal für ein bestimmtes Gerät – neue Kanäle erst ab der App-Version, die sie anlegt
 *  (unbekannter Kanal → Android nähme den Standardkanal bzw. „Sonstige“). surum_kodu fehlt → alter Kanal. */
function kanalFuerGeraet(tur, ses, surumKodu) {
  const k = kanalBul(tur, ses);
  const T = TURLER[tur];
  if (T && T.eskiKanal && k === T.kanal && !(Number(surumKodu) >= T.abKod)) return T.eskiKanal;
  return k;
}

const ZEITLIMIT_MS = 8000;
const WARTEN_MS = [1000, 3000];

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function hesapOku(a) {
  let sa;
  try { sa = JSON.parse(a.degerler.serviceAccount || ''); } catch { throw new Error('Service Account JSON okunamadı'); }
  if (!sa.client_email || !sa.private_key) throw new Error('Service Account JSON eksik (client_email/private_key)');
  return { email: sa.client_email, key: sa.private_key, projectId: a.degerler.projectId || sa.project_id };
}

async function erisimTokeni(a, scope = 'https://www.googleapis.com/auth/firebase.messaging') {
  const sa = hesapOku(a);
  const schluessel = `${sa.email}|${scope}`, alt = _token.get(schluessel);
  if (alt && Date.now() < alt.bis) return { token: alt.wert, projectId: sa.projectId };
  const simdi = Math.floor(Date.now() / 1000);
  const kopf = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const govde = b64u(JSON.stringify({ iss: sa.email, scope,
    aud: 'https://oauth2.googleapis.com/token', iat: simdi, exp: simdi + 3600 }));
  const imza = b64u(crypto.sign('RSA-SHA256', Buffer.from(`${kopf}.${govde}`), sa.key));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(ZEITLIMIT_MS),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${kopf}.${govde}.${imza}` }) });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error('FCM token alınamadı: ' + (d.error_description || d.error || r.status));
  _token.set(schluessel, { wert: d.access_token, bis: Date.now() + (Number(d.expires_in || 3600) - 120) * 1000 });
  return { token: d.access_token, projectId: sa.projectId };
}

async function aktifMi() {
  try { const a = await entegrasyon.ayar('fcm'); return a.mod === 'live' && !!a.degerler.serviceAccount ? a : null; }
  catch { return null; }
}

/** Zustand für Admin und Hesabım: yapilandirilmamis | kapali | hazir */
async function durum() {
  try {
    const a = await entegrasyon.ayar('fcm');
    if (!a.degerler.serviceAccount) return { durum: 'yapilandirilmamis', mod: a.mod };
    return { durum: a.mod === 'live' ? 'hazir' : 'kapali', mod: a.mod };
  } catch { return { durum: 'yapilandirilmamis', mod: null }; }
}

async function logYaz(z) {
  try {
    await query(`INSERT INTO push_log(user_id, cihaz_id, platform, olay, tur, kanal, dil, durum, hata, deneme, sure_ms)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [z.userId || null, z.cihazId || null, z.platform || null, z.olay ? String(z.olay).slice(0, 80) : null, z.tur || null,
        z.kanal || null, z.dil || null, z.durum, z.hata ? String(z.hata).slice(0, 200) : null, z.deneme || 1, z.sure ?? null]);
  } catch (e) { console.warn('[push] log:', e.message); }
}

/** Eine Nachricht an ein Gerät, mit Zeitlimit und Wiederholung. Rückgabe { ok, kod, status, deneme } */
async function cihazaGonder(projectId, token, mesaj) {
  let son = { ok: false, kod: 'AG_HATASI', status: 0, deneme: 0 };
  for (let i = 0; i <= WARTEN_MS.length; i++) {
    son.deneme = i + 1;
    try {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: 'POST', signal: AbortSignal.timeout(ZEITLIMIT_MS),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: mesaj }) });
      if (r.ok) return { ok: true, status: r.status, deneme: i + 1 };
      const d = await r.json().catch(() => ({}));
      const kod = d?.error?.details?.find?.((x) => x.errorCode)?.errorCode || d?.error?.status || String(r.status);
      son = { ok: false, kod, status: r.status, deneme: i + 1 };
      // Nur vorübergehende Fehler wiederholen
      if (!(r.status >= 500 || r.status === 429 || kod === 'UNAVAILABLE' || kod === 'INTERNAL')) return son;
    } catch (e) {
      son = { ok: false, kod: e.name === 'TimeoutError' ? 'ZAMAN_ASIMI' : 'AG_HATASI', status: 0, deneme: i + 1 };
    }
    if (i < WARTEN_MS.length) await bekle(WARTEN_MS[i]);
  }
  return son;
}

/** FCM-Nachricht für ein Gerät (exportiert für Tests). Fix 6: optional resim (https) → Produktbild. */
function mesajOlustur({ token, baslik, icerik, link, tur, kanal, olay, ses, resim }) {
  const aps = { 'mutable-content': 1 };
  if (ses === 'kapbeni') aps.sound = IOS_SES; else if (ses === 'telefon') aps.sound = 'default';
  const bild = typeof resim === 'string' && /^https:\/\/[^\s"'<>]+$/.test(resim) ? resim : null;
  return {
    token,
    notification: { title: baslik, body: icerik, ...(bild ? { image: bild } : {}) },
    data: { link: String(link || '/'), tur, kanal, olay: String(olay || '') },
    android: { priority: 'high', notification: { channel_id: kanal, notification_priority: 'PRIORITY_HIGH',
      visibility: 'PUBLIC', default_vibrate_timings: true, ...(ses === 'kapbeni' ? { sound: 'kb_msg' } : {}),
      ...(bild ? { image: bild } : {}) } },
    // iOS zeigt das Bild nur mit einer Notification Service Extension (kommt mit dem iPhone-Bau)
    apns: { headers: { 'apns-priority': '10', 'apns-push-type': 'alert' }, payload: { aps },
      ...(bild ? { fcm_options: { image: bild } } : {}) },
  };
}

/** Titel/Text für ein Gerät in dessen Sprache (push_cihazlari.dil = App-Sprache, Rückfall Türkisch).
 *  1. feste Vorlage aus pushMetin (o.metin), 2. Fix 9 (G7): sonst den türkischen Bildirim-Text über
 *  pushCeviri übersetzen (gleiche Vorlagen/Übersetzungen wie die Glocke in der SPA), 3. sonst Türkisch. */
function metinSec(o, dil) {
  const vorlage = o.metin && pushMetin.metin(o.metin.anahtar, o.metin.p, dil);
  if (vorlage) return { baslik: String(vorlage.baslik || o.baslik || 'Kap Beni').slice(0, 120), icerik: String(vorlage.icerik ?? o.icerik ?? '').slice(0, 240) };
  let b = o.baslik || 'Kap Beni', i = o.icerik ?? '';
  try { const pc = require('./pushCeviri'); b = pc.cevir(b, dil) || b; i = i ? pc.cevir(i, dil) : i; } catch { /* Türkisch lassen */ }
  return { baslik: String(b).slice(0, 120), icerik: String(i ?? '').slice(0, 240) };
}

/** Push an alle Geräte eines Benutzers.
 *  o = { baslik, icerik, link, tur, olay, metin:{anahtar,p}, zorla }
 *   - tur: Art (s. TURLER); alt: kanal 'mesajlar'|'teklifler'
 *   - olay: Dedupe-Schlüssel (z. B. 'mesaj:123'); ohne olay kein Dedupe
 *   - metin: feste Vorlage aus pushMetin → Text in der Gerätesprache, sonst baslik/icerik (TR)
 *   - zorla: Schalter der Art ignorieren (Testknopf)
 *   - resim: https-Adresse eines Bildes (Fix 6, Produktvorschau): Android zeigt es rechts klein und
 *     aufgeklappt groß; iOS nur mit Notification Service Extension (mutable-content ist gesetzt)
 *  Rückgabe: { durum, gonderildi, hata, cihaz } – wartet, aber wirft nie. */
async function gonderDetay(userId, o = {}) {
  // Fix 16: Web-Push (Browser-Abos) parallel zu FCM – gleiche Schalter, gleiche Texte, eigenes Protokoll
  const webP = (o.web === false ? Promise.resolve(null) : require('./webPush').gonder(userId, o)).catch(() => null);
  const sonuc = await fcmDetay(userId, o);
  sonuc.web = await webP;
  return sonuc;
}

/** Fix 27 (4a): Produktbild für FCM aus dem İlan-Bezug (o.ilanId bzw. o.kaynak, z. B. Mesaj, Teklif, Süper).
 *  Große Variante _lg (Großansicht), absolute https-Adresse. Ohne Bezug/Foto → null (Push ohne Bild). */
async function fcmResim(o) {
  try {
    if (!Number(o.ilanId) && !(o.kaynak && o.kaynak.tip && Number(o.kaynak.id))) return null;
    const { buyukUrl, mutlakUrl } = require('./bild');
    const foto = await require('./webPush').ilanFoto(o);
    return mutlakUrl(buyukUrl(foto) || foto);
  } catch { return null; }
}

/** FCM-Teil von gonderDetay (App-Geräte). */
async function fcmDetay(userId, o = {}) {
  const sonuc = { durum: 'yapilandirilmamis', gonderildi: 0, hata: 0, cihaz: 0, hatalar: [] };
  try {
    const tur = turBul(o);
    const { rows: u } = await query(`SELECT ${TURLER[tur].kolon} AS an, push_ses FROM users WHERE id=$1 AND silindi_at IS NULL`, [userId]);
    if (!u[0]) { sonuc.durum = 'kullanici_yok'; return sonuc; }
    if (u[0].an === false && !o.zorla) { sonuc.durum = 'kapali'; return sonuc; }
    const ses = SESLER.has(u[0].push_ses) ? u[0].push_ses : 'kapbeni';
    const kanal = kanalBul(tur, ses);
    const { rows } = await query('SELECT id, token, platform, dil, surum_kodu FROM push_cihazlari WHERE user_id=$1', [userId]);
    sonuc.cihaz = rows.length;
    const a = await aktifMi();
    if (!a) {
      // Ohne FCM-Schlüssel: nur der Testknopf protokolliert (sonst flutet jede Nachricht das Protokoll)
      sonuc.durum = 'yapilandirilmamis';
      if (o.zorla) await logYaz({ userId, olay: o.olay, tur, kanal, durum: 'yapilandirilmamis', hata: 'FCM anahtarı girilmemiş' });
      return sonuc;
    }
    if (!rows.length) {
      sonuc.durum = 'cihaz_yok';
      await logYaz({ userId, olay: o.olay, tur, kanal, durum: 'cihaz_yok' });
      return sonuc;
    }
    const { token, projectId } = await erisimTokeni(a);
    const resim = o.resim || await fcmResim(o);
    await Promise.all(rows.map(async (c) => {
      // Dedupe: Platz für dieses Ereignis/Gerät reservieren
      let logId = null;
      if (o.olay) {
        const r = await query(`INSERT INTO push_log(user_id, cihaz_id, platform, olay, tur, kanal, dil, durum)
          VALUES($1,$2,$3,$4,$5,$6,$7,'gonderiliyor') ON CONFLICT DO NOTHING RETURNING id`,
          [userId, c.id, c.platform, String(o.olay).slice(0, 80), tur, kanal, c.dil]);
        if (!r.rows[0]) return;   // schon gesendet
        logId = r.rows[0].id;
      }
      const { baslik, icerik } = metinSec(o, c.dil);
      const ck = kanalFuerGeraet(tur, ses, c.surum_kodu);
      const mesaj = mesajOlustur({ token: c.token, baslik, icerik, link: o.link, tur, kanal: ck, olay: o.olay, ses, resim });
      const t0 = Date.now();
      const r = await cihazaGonder(projectId, token, mesaj);
      const z = { userId, cihazId: c.id, platform: c.platform, olay: o.olay, tur, kanal: ck, dil: c.dil, deneme: r.deneme, sure: Date.now() - t0 };
      if (r.ok) { sonuc.gonderildi++; z.durum = 'gonderildi'; }
      else {
        sonuc.hata++; sonuc.hatalar.push(r.kod);
        // Abgemeldete oder ungültige Geräte entfernen
        if (r.kod === 'UNREGISTERED' || r.kod === 'INVALID_ARGUMENT' || r.status === 404) {
          z.durum = 'gecersiz'; await query('DELETE FROM push_cihazlari WHERE id=$1', [c.id]).catch(() => {});
        } else { z.durum = 'hata'; console.warn('[push] FCM', r.status, r.kod); }
        z.hata = r.kod;
      }
      if (logId) {
        await query('UPDATE push_log SET durum=$1, hata=$2, deneme=$3, sure_ms=$4 WHERE id=$5',
          [z.durum, z.hata || null, z.deneme, z.sure, logId]).catch(() => {});
      } else await logYaz(z);
    }));
    sonuc.durum = sonuc.gonderildi ? 'gonderildi' : 'hata';
    return sonuc;
  } catch (e) {
    console.warn('[push] nicht gesendet:', e.message);
    sonuc.durum = 'hata'; sonuc.hatalar.push(String(e.message).slice(0, 120));
    await logYaz({ userId, olay: o.olay, tur: turBul(o), durum: 'hata', hata: e.message });
    return sonuc;
  }
}

/** Wie gonderDetay, Rückgabe = Zahl der erreichten Geräte (alte Schnittstelle). */
async function gonder(userId, o = {}) { const s = await gonderDetay(userId, o); return s.gonderildi; }

/** Verbindungstest für das Admin-Panel (nur Token holen, nichts senden). */
async function test(a) { const { projectId } = await erisimTokeni(a); return `Erişim tokeni alındı (proje ${projectId})`; }

module.exports = { erisimTokeni, gonder, gonderDetay, fcmResim, mesajOlustur, metinSec, kanalBul, kanalFuerGeraet, aktifMi, durum, test, TURLER, KANAL_TELEFON, KANAL_SESSIZ, IOS_SES, SESLER };
