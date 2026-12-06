// ════════════════════════════════════════════════════════════════════════════
//  Push-Nachrichten an die App über Firebase Cloud Messaging (HTTP v1).
//  Sammelliste 2, Punkt 19 (05.12.2026). Ohne Abhängigkeiten: JWT (RS256) mit
//  node:crypto, Zugriffstoken von oauth2.googleapis.com, Versand je Gerät.
//  Aktiv nur, wenn der Anbieter 'fcm' in entegrasyon_ayarlari auf 'live' steht
//  und ein Service-Account-JSON hinterlegt ist (trägt Burak im Admin ein).
//  Wirft nie: Fehler werden geloggt, die Nachricht im Konto bleibt bestehen.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const { query } = require('../db/pool');
const entegrasyon = require('./entegrasyon');

let _token = null; // { wert, bis, email }
const KANALLAR = new Set(['mesajlar', 'teklifler']); // Android-Kanäle (Paket B)

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function hesapOku(a) {
  let sa;
  try { sa = JSON.parse(a.degerler.serviceAccount || ''); } catch { throw new Error('Service Account JSON okunamadı'); }
  if (!sa.client_email || !sa.private_key) throw new Error('Service Account JSON eksik (client_email/private_key)');
  return { email: sa.client_email, key: sa.private_key, projectId: a.degerler.projectId || sa.project_id };
}

async function erisimTokeni(a) {
  const sa = hesapOku(a);
  if (_token && _token.email === sa.email && Date.now() < _token.bis) return { token: _token.wert, projectId: sa.projectId };
  const simdi = Math.floor(Date.now() / 1000);
  const kopf = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const govde = b64u(JSON.stringify({ iss: sa.email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: simdi, exp: simdi + 3600 }));
  const imza = b64u(crypto.sign('RSA-SHA256', Buffer.from(`${kopf}.${govde}`), sa.key));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${kopf}.${govde}.${imza}` }) });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error('FCM token alınamadı: ' + (d.error_description || d.error || r.status));
  _token = { wert: d.access_token, bis: Date.now() + (Number(d.expires_in || 3600) - 120) * 1000, email: sa.email };
  return { token: d.access_token, projectId: sa.projectId };
}

async function aktifMi() {
  try { const a = await entegrasyon.ayar('fcm'); return a.mod === 'live' && !!a.degerler.serviceAccount ? a : null; }
  catch { return null; }
}

/** Push an alle Geräte eines Benutzers. link = SPA-Pfad (z.B. /#/mesajlar/12).
 *  kanal = Android-Benachrichtigungskanal: 'mesajlar' (Standard) | 'teklifler' (Paket B; Kanäle mit Ton legt die App an, Paket D). */
async function gonder(userId, { baslik, icerik, link, kanal }) {
  try {
    const a = await aktifMi(); if (!a) return 0;
    const { rows } = await query('SELECT id, token FROM push_cihazlari WHERE user_id=$1', [userId]);
    if (!rows.length) return 0;
    const { token, projectId } = await erisimTokeni(a);
    let n = 0;
    for (const c of rows) {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: { token: c.token,
          notification: { title: String(baslik).slice(0, 120), body: String(icerik || '').slice(0, 240) },
          data: { link: String(link || '/'), kanal: KANALLAR.has(kanal) ? kanal : 'mesajlar' },
          android: { priority: 'high', notification: { channel_id: KANALLAR.has(kanal) ? kanal : 'mesajlar' } } } }) });
      if (r.ok) { n++; continue; }
      const d = await r.json().catch(() => ({}));
      const kod = d?.error?.details?.find?.((x) => x.errorCode)?.errorCode || d?.error?.status;
      // Abgemeldete oder ungültige Geräte entfernen
      if (kod === 'UNREGISTERED' || kod === 'INVALID_ARGUMENT' || r.status === 404) await query('DELETE FROM push_cihazlari WHERE id=$1', [c.id]);
      else console.warn('[push] FCM', r.status, kod || '');
    }
    return n;
  } catch (e) { console.warn('[push] nicht gesendet:', e.message); return 0; }
}

/** Verbindungstest für das Admin-Panel (nur Token holen, nichts senden). */
async function test(a) { const { projectId } = await erisimTokeni(a); return `Erişim tokeni alındı (proje ${projectId})`; }

module.exports = { gonder, aktifMi, test };
