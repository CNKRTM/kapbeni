// ════════════════════════════════════════════════════════════════════════════
//  Fix 35 (Burak 22.12.2026): echte App-Prüfung über Google Play Integrity.
//  Der Header X-Kapbeni-Istemci (App, ohne Turnstile) ist fälschbar. Mit dieser Prüfung bestätigt Google,
//  dass die Anfrage aus der unveränderten, über Google Play installierten App kommt.
//  Ablauf: GET /api/app-kanit/nonce → App holt bei Google ein Token dazu → POST /api/app-kanit { token }
//  → Server lässt es von Google entschlüsseln → Kanıt (JWT, 12 Std.) → Header X-Kapbeni-App-Kanit.
//  Schalter: Admin › Sistem Ayarları › app_kanit_mod: 0 aus, 1 nur beobachten (Log), 2 Pflicht.
//  Pflicht erst einschalten, wenn die App im Play Store liegt: Eine direkt installierte APK
//  (kapbeni.com/indir) meldet Google als UNRECOGNIZED_VERSION und wäre sonst ausgesperrt.
//  Voraussetzung: Play Integrity API im Google-Cloud-Projekt aktiv und im Play Console verknüpft.
//  Dienstkonto = das von Firebase (Entegrasyonlar › fcm). test.kapbeni.com (eigener Zugriffsschutz) ist ausgenommen.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const PAKET = 'com.kapbeni.app';
const NONCE_MS = 5 * 60 * 1000;
const KANIT_SURE = '12h';
const RED = { hata: 'Uygulama doğrulanamadı. Lütfen Kap Beni uygulamasını Google Play’den güncelleyip tekrar dene.', kod: 'APP_KANIT_GEREKLI' };
const benutzt = new Map();   // Nonce → Ablauf (einmalig verwendbar)

const istTestInstanz = () => process.env.KAPBENI_TEST_INSTANZ === '1';
async function mod(query, req) {
  if (istTestInstanz()) return req?.headers?.['x-kapbeni-kanit-test'] === '1' ? 2 : 0;
  return require('./siteAyar').ilanSinirAyar(query).then((a) => a.appKanitMod).catch(() => 0);
}

const mac = (s) => crypto.createHmac('sha256', process.env.JWT_SECRET).update('app-kanit|' + s).digest('base64url').slice(0, 32);
function nonceNeu(simdi = Date.now()) {
  const s = `${simdi.toString(36)}_${crypto.randomBytes(18).toString('hex')}`;
  return Buffer.from(`${s}.${mac(s)}`).toString('base64url');
}
/** gültig, frisch und noch nicht verwendet? (verbraucht die Nonce) */
function nonceVerbrauche(n, simdi = Date.now()) {
  const [s, m] = Buffer.from(String(n || ''), 'base64url').toString().split('.');
  if (!s || !m || m !== mac(s)) return false;
  const zeit = parseInt(s.split('_')[0], 36);
  if (!(simdi - zeit < NONCE_MS && simdi >= zeit)) return false;
  for (const [k, bis] of benutzt) if (bis < simdi) benutzt.delete(k);
  if (benutzt.has(s)) return false;
  benutzt.set(s, zeit + NONCE_MS);
  return true;
}

/** Googles Urteil bewerten → null (gut) oder Grund */
function urteil(p) {
  if (!p) return 'leer';
  if (p.requestDetails?.requestPackageName !== PAKET) return 'paket';
  if (p.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED') return 'app:' + (p.appIntegrity?.appRecognitionVerdict || '-');
  if (!(p.deviceIntegrity?.deviceRecognitionVerdict || []).includes('MEETS_DEVICE_INTEGRITY')) return 'cihaz';
  return null;
}

async function entschluesseln(token) {
  const push = require('./push');
  const a = await push.aktifMi();
  if (!a) throw new Error('Google-Dienstkonto fehlt (Entegrasyonlar › fcm)');
  const { token: t } = await push.erisimTokeni(a, 'https://www.googleapis.com/auth/playintegrity');
  const r = await fetch(`https://playintegrity.googleapis.com/v1/${PAKET}:decodeIntegrityToken`, { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ integrity_token: token }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Play Integrity ${r.status}: ${d.error?.status || ''}`);
  return d.tokenPayloadExternal;
}

/** Google-Token prüfen → { kanit } oder { grund } */
async function kanitAl(token, coz = entschluesseln) {
  const p = await coz(token);
  if (!nonceVerbrauche(p?.requestDetails?.nonce)) return { grund: 'nonce' };
  const grund = urteil(p);
  return grund ? { grund } : { kanit: jwt.sign({ typ: 'app-kanit' }, process.env.JWT_SECRET, { expiresIn: KANIT_SURE }) };
}
function kanitGueltig(req) {
  try { return jwt.verify(String(req.headers['x-kapbeni-app-kanit'] || ''), process.env.JWT_SECRET).typ === 'app-kanit'; } catch { return false; }
}

/** Für Anfragen, die sich als App ausgeben: true = weiter, false = 403 ist gesendet. */
async function izin(query, req, res) {
  const m = await mod(query, req);
  if (!m || kanitGueltig(req) || require('./host').testHostMu(req)) return true;
  console.warn(`[appKanit] ohne Beweis: ${req.method} ${req.baseUrl}${req.path} (${m === 2 ? 'abgelehnt' : 'beobachtet'})`);
  if (m !== 2) return true;
  res.status(403).json(RED);
  return false;
}
module.exports = { mod, nonceNeu, nonceVerbrauche, urteil, kanitAl, kanitGueltig, izin, PAKET };
