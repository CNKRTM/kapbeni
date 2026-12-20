// ════════════════════════════════════════════════════════════════════════════
//  Web-Push: Browser-Benachrichtigungen für die Website (Fix 16, 11.12.2026, E2E3 „Web-Push fehlt“).
//
//  - Parallel zu FCM (lib/push.js gonderDetay ruft gonder() hier auf): dieselben Ereignisse, dieselben
//    Schalter je Art (users.push_*), Texte in der Sprache des Abos (pushMetin/pushCeviri wie bei der App).
//  - Ohne Abhängigkeiten, nur node:crypto:
//     · VAPID (RFC 8292): JWT ES256, Schlüssel aus /etc/kapbeni.env (KAPBENI_VAPID_PUBLIC = öffentlicher
//       Punkt 65 Byte, KAPBENI_VAPID_PRIVATE = d 32 Byte, beides base64url; KAPBENI_VAPID_SUBJECT optional).
//       Ohne Schlüssel ist Web-Push aus (durum 'yapilandirilmamis'), alles andere läuft weiter.
//     · Verschlüsselung aes128gcm (RFC 8291 + RFC 8188): ECDH P-256 + HKDF-SHA-256, ein Datensatz.
//  - Sicherheit: Endpoints nur https und nur bei bekannten Push-Diensten (Google/FCM, Mozilla, Microsoft,
//    Apple), sonst wäre das Abo ein Weg, den Server beliebige Adressen aufrufen zu lassen (SSRF).
//    Die Testinstanz (KAPBENI_TEST_INSTANZ=1) erlaubt zusätzlich http://127.0.0.1 (Attrappe im Test).
//  - Abgelaufene Abos (404/410) werden gelöscht. Dedupe je Ereignis (olay) und Abo über push_log.
//  - Nutzlast klein (< 4 KB): Titel, Text, Link, Vorschaubild (eigene Datei _sm, relativ – der Service
//    Worker liegt auf derselben Herkunft), Art, olay. Wirft nie.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { query } = require('../db/pool');

const ZEITLIMIT_MS = 8000;
const TTL_S = 24 * 3600;
const ERLAUBTE_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/];

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const b64uDec = (s) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** VAPID-Schlüssel aus der Umgebung (oder null). */
function anahtar() {
  const pub = process.env.KAPBENI_VAPID_PUBLIC, priv = process.env.KAPBENI_VAPID_PRIVATE;
  if (!pub || !priv) return null;
  const p = b64uDec(pub), d = b64uDec(priv);
  if (p.length !== 65 || p[0] !== 4 || d.length !== 32) return null;
  return { pub, p, d, sub: process.env.KAPBENI_VAPID_SUBJECT || 'https://kapbeni.com' };
}
const aktifMi = () => !!anahtar();

/** Endpoint erlaubt? (https + bekannter Push-Dienst; Testinstanz zusätzlich http://127.0.0.1) */
function endpointGecerli(ep) {
  let u;
  try { u = new URL(String(ep || '')); } catch { return false; }
  if (String(ep).length > 1000) return false;
  if (process.env.KAPBENI_TEST_INSTANZ === '1' && u.protocol === 'http:' && u.hostname === '127.0.0.1') return true;
  return u.protocol === 'https:' && !u.username && !u.password && ERLAUBTE_HOSTS.some((re) => re.test(u.hostname));
}

/** VAPID-JWT (ES256) für die Herkunft des Endpoints. */
function vapidKopf(endpoint, k = anahtar(), simdi = Math.floor(Date.now() / 1000)) {
  const aud = new URL(endpoint).origin;
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(k.p.subarray(1, 33)), y: b64u(k.p.subarray(33, 65)), d: b64u(k.d) };
  const key = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const kopf = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const govde = b64u(JSON.stringify({ aud, exp: simdi + 12 * 3600, sub: k.sub }));
  const imza = crypto.sign('sha256', Buffer.from(`${kopf}.${govde}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${kopf}.${govde}.${b64u(imza)}, k=${k.pub}`;
}

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/** Nutzlast verschlüsseln (aes128gcm). o.salt/o.ecdh nur für Tests. Rückgabe: Buffer (Kopf + Chiffrat). */
function sifrele(payload, p256dh, authSecret, o = {}) {
  const ua = b64uDec(p256dh), auth = b64uDec(authSecret);
  if (ua.length !== 65 || auth.length < 16) throw new Error('abonelik anahtarı geçersiz');
  const ecdh = o.ecdh || crypto.createECDH('prime256v1');
  if (!o.ecdh) ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const geheim = ecdh.computeSecret(ua);
  const salt = o.salt || crypto.randomBytes(16);
  // RFC 8291 §3.4: IKM aus ECDH-Geheimnis und auth
  const prkKey = hmac(auth, geheim);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub, Buffer.from([1])]));
  // RFC 8188: Inhaltsschlüssel und Nonce
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const klar = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);   // 0x02 = letzter Datensatz, ohne Polster
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const chiffre = Buffer.concat([c.update(klar), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, chiffre]);
}

/** Eine Nachricht an ein Abo senden. Rückgabe { ok, status, kod } */
async function aboyaGonder(abo, nutzlast, { aciliyet = 'high' } = {}) {
  const k = anahtar();
  if (!k) return { ok: false, status: 0, kod: 'YAPILANDIRILMAMIS' };
  if (!endpointGecerli(abo.endpoint)) return { ok: false, status: 0, kod: 'ENDPOINT_GECERSIZ' };
  try {
    const govde = sifrele(JSON.stringify(nutzlast), abo.p256dh, abo.auth);
    const r = await fetch(abo.endpoint, {
      method: 'POST', signal: AbortSignal.timeout(ZEITLIMIT_MS), redirect: 'error',
      headers: { Authorization: vapidKopf(abo.endpoint, k), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        TTL: String(TTL_S), Urgency: aciliyet },
      body: govde,
    });
    return { ok: r.status >= 200 && r.status < 300, status: r.status, kod: r.status >= 200 && r.status < 300 ? null : String(r.status) };
  } catch (e) {
    return { ok: false, status: 0, kod: e.name === 'TimeoutError' ? 'ZAMAN_ASIMI' : 'AG_HATASI' };
  }
}

/** Vorschaubild (relativ, _sm) zur Quelle einer Benachrichtigung. Nur öffentliche/eigene Dateien. */
async function ilanResmi(o) {
  return vorschau(await ilanFoto(o));
}
/** Fix 27 (4a): gespeichertes Titelfoto (ilan_fotograflar.url, i. d. R. _lg) zur Quelle einer Benachrichtigung
 *  (o.ilanId oder o.kaynak {tip,id}). Gelöschtes İlan / kein Foto → null. Wirft nie. */
async function ilanFoto(o) {
  try {
    let ilanId = Number(o.ilanId) || null;
    const k = o.kaynak || {};
    const { anaFotoSql, kaynakIlanSql } = require('./bild');
    if (!ilanId && k.tip && Number(k.id)) {
      const { rows } = await query(`SELECT ${kaynakIlanSql('$1::text', '$2::int')} AS ilan_id`, [String(k.tip), Number(k.id)]);
      ilanId = rows[0]?.ilan_id || null;
    }
    if (!ilanId) return null;
    const { rows } = await query(`SELECT ${anaFotoSql('i')} AS foto FROM ilanlar i WHERE i.id=$1`, [ilanId]);
    return rows[0]?.foto || null;
  } catch { return null; }
}
/** _sm-Variante eigener Bilder, sonst https-Adresse, sonst nichts. */
function vorschau(url) {
  if (!url) return null;
  const { kleinUrl } = require('./bild');
  const k = kleinUrl(url);
  if (k) return k;
  return /^(\/uploads\/|https:\/\/)[^\s"'<>]+$/.test(url) ? url : null;
}

async function logYaz(z) {
  try {
    await query(`INSERT INTO push_log(user_id, web_abo_id, platform, olay, tur, kanal, dil, durum, hata, deneme, sure_ms)
      VALUES($1,$2,'web',$3,$4,'web',$5,$6,$7,1,$8)`,
      [z.userId || null, z.aboId || null, z.olay ? String(z.olay).slice(0, 80) : null, z.tur || null, z.dil || null,
        z.durum, z.hata ? String(z.hata).slice(0, 200) : null, z.sure ?? null]);
  } catch (e) { console.warn('[webPush] log:', e.message); }
}

/** Push an alle Browser-Abos eines Benutzers. o wie bei push.gonderDetay (+ ilanId, kaynak:{tip,id}).
 *  Rückgabe { durum, gonderildi, hata, abonelik } – wirft nie. */
async function gonder(userId, o = {}) {
  const s = { durum: 'yapilandirilmamis', gonderildi: 0, hata: 0, abonelik: 0 };
  try {
    if (!anahtar()) return s;
    const push = require('./push');
    const tur = push.TURLER[o.tur] ? o.tur : push.TURLER[o.kanal] ? o.kanal : 'mesajlar';
    const { rows: aboListe } = await query('SELECT id, endpoint, p256dh, auth, dil FROM web_push_abonelik WHERE user_id=$1', [userId]);
    s.abonelik = aboListe.length;
    if (!aboListe.length) { s.durum = 'abonelik_yok'; return s; }
    const { rows: u } = await query(`SELECT ${push.TURLER[tur].kolon} AS an FROM users WHERE id=$1 AND silindi_at IS NULL`, [userId]);
    if (!u[0]) { s.durum = 'kullanici_yok'; return s; }
    if (u[0].an === false && !o.zorla) { s.durum = 'kapali'; return s; }
    const resim = o.webResim !== undefined ? o.webResim : (o.resim ? vorschau(o.resim) || o.resim : await ilanResmi(o));
    await Promise.all(aboListe.map(async (a) => {
      let logId = null;
      if (o.olay) {
        const r = await query(`INSERT INTO push_log(user_id, web_abo_id, platform, olay, tur, kanal, dil, durum)
          VALUES($1,$2,'web',$3,$4,'web',$5,'gonderiliyor') ON CONFLICT DO NOTHING RETURNING id`,
          [userId, a.id, String(o.olay).slice(0, 80), tur, a.dil]);
        if (!r.rows[0]) return;   // schon gesendet
        logId = r.rows[0].id;
      }
      const { baslik, icerik } = push.metinSec(o, a.dil);
      const nutzlast = { baslik, icerik, link: String(o.link || '/'), tur, olay: String(o.olay || ''),
        ...(resim ? { resim } : {}), etiket: o.olay ? String(o.olay).slice(0, 60) : undefined };
      const t0 = Date.now();
      const r = await aboyaGonder(a, nutzlast);
      const z = { userId, aboId: a.id, olay: o.olay, tur, dil: a.dil, sure: Date.now() - t0 };
      if (r.ok) {
        s.gonderildi++; z.durum = 'gonderildi';
        query('UPDATE web_push_abonelik SET son_basari=now(), hata_sayisi=0 WHERE id=$1', [a.id]).catch(() => {});
      } else {
        s.hata++; z.hata = r.kod;
        if (r.status === 404 || r.status === 410 || r.kod === 'ENDPOINT_GECERSIZ') {
          z.durum = 'gecersiz'; await query('DELETE FROM web_push_abonelik WHERE id=$1', [a.id]).catch(() => {});
        } else {
          z.durum = 'hata';
          query('UPDATE web_push_abonelik SET hata_sayisi=LEAST(hata_sayisi+1, 32000) WHERE id=$1', [a.id]).catch(() => {});
        }
      }
      if (logId) await query('UPDATE push_log SET durum=$1, hata=$2, sure_ms=$3 WHERE id=$4', [z.durum, z.hata || null, z.sure, logId]).catch(() => {});
      else await logYaz(z);
    }));
    s.durum = s.gonderildi ? 'gonderildi' : s.hata ? 'hata' : 'zaten';
    return s;
  } catch (e) {
    console.warn('[webPush] nicht gesendet:', e.message);
    s.durum = 'hata';
    return s;
  }
}

/** Abo speichern (POST /bildirimler/web-push). Rückgabe { ok } oder { hata, status } */
async function kaydet(userId, b = {}, ua = '') {
  const ep = String(b.endpoint || '').trim();
  const p256dh = String(b.keys?.p256dh || b.p256dh || '').trim();
  const auth = String(b.keys?.auth || b.auth || '').trim();
  if (!endpointGecerli(ep)) return { status: 400, hata: 'Geçersiz bildirim aboneliği.' };
  if (b64uDec(p256dh).length !== 65 || b64uDec(auth).length < 16 || p256dh.length > 200 || auth.length > 64)
    return { status: 400, hata: 'Geçersiz bildirim aboneliği.' };
  const dil = require('./pushMetin').dilNorm(b.dil);
  await query(`INSERT INTO web_push_abonelik(user_id, endpoint, p256dh, auth, dil, ua) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth,
      dil=EXCLUDED.dil, ua=EXCLUDED.ua, son_gorulme=now(), hata_sayisi=0`,
    [userId, ep, p256dh, auth, dil, String(ua || '').slice(0, 160) || null]);
  // höchstens 10 Browser je Konto: älteste entfernen
  await query(`DELETE FROM web_push_abonelik WHERE user_id=$1 AND id NOT IN
    (SELECT id FROM web_push_abonelik WHERE user_id=$1 ORDER BY son_gorulme DESC LIMIT 10)`, [userId]).catch(() => {});
  return { ok: true };
}

/** Abo löschen (eigenes; ohne endpoint: alle des Kontos). */
async function sil(userId, endpoint) {
  if (endpoint) await query('DELETE FROM web_push_abonelik WHERE user_id=$1 AND endpoint=$2', [userId, String(endpoint)]);
  else await query('DELETE FROM web_push_abonelik WHERE user_id=$1', [userId]);
  return { ok: true };
}

module.exports = { gonder, kaydet, sil, aktifMi, anahtar, endpointGecerli, sifrele, vapidKopf, aboyaGonder, ilanResmi, ilanFoto, vorschau, ERLAUBTE_HOSTS };
