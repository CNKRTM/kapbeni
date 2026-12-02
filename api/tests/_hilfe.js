// ════════════════════════════════════════════════════════════════════════════
//  Hilfen fuer die API-Tests (node --test). Laufen NUR auf dem Server:
//    cd /opt/kapbeni/api && node --test tests/
//
//  Regeln (Kapbeni-Agentenregeln):
//  - Fuer users.id=1 (Betreiber) wird nie ein Token erzeugt.
//  - Geschrieben wird nur mit Testkonten (users.test_verisi=true).
//  - Was ein Test anlegt, raeumt er selbst wieder weg.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const BASIS = process.env.TEST_API || 'http://127.0.0.1:3001/api';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const TESTKONTO = 15;

async function tokenFuer(userId) {
  if (Number(userId) === 1) throw new Error('Fuer users.id=1 wird kein Token erzeugt.');
  const { rows } = await pool.query('SELECT id, uuid, rol, test_verisi, token_version FROM users WHERE id=$1', [userId]);
  if (!rows[0]) throw new Error(`users.id=${userId} fehlt`);
  if (!rows[0].test_verisi) throw new Error(`users.id=${userId} ist kein Testkonto (test_verisi=false)`);
  return jwt.sign({ id: rows[0].id, uuid: rows[0].uuid, rol: rows[0].rol, kaynak: 'api', tv: rows[0].token_version || 0 },
    process.env.JWT_SECRET, { expiresIn: '15m' });
}

/** fetch gegen die lokale API; liefert { status, body }. */
async function api(methode, pfad, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let daten;
  if (form) daten = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; daten = JSON.stringify(body); }
  const r = await fetch(BASIS + pfad, { method: methode, headers, body: daten });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}

const q = (sql, p) => pool.query(sql, p);

// ── Express-Admin (:3002) ────────────────────────────────────────────────
// Nur das Test-Admin-Konto (admin_users.test_verisi=true). Passwort aus
// /root/kp-admin-test.pw (0600), wird nie ausgegeben.
const ADMIN_BASIS = process.env.TEST_ADMIN || 'http://127.0.0.1:3002/admin/api';
const TEST_ADMIN_EMAIL = 'ui-test-admin@test.kapbeni.com';
const testAdminPw = () => require('fs').readFileSync('/root/kp-admin-test.pw', 'utf8').trim();
async function adminApi(methode, pfad, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(ADMIN_BASIS + pfad, { method: methode, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
}
async function adminGiris() {
  const { rows } = await pool.query('SELECT test_verisi FROM admin_users WHERE email=$1', [TEST_ADMIN_EMAIL]);
  if (!rows[0]?.test_verisi) throw new Error('Test-Admin fehlt oder ist nicht als Test markiert');
  const r = await adminApi('POST', '/giris', { body: { email: TEST_ADMIN_EMAIL, password: testAdminPw() } });
  if (r.status !== 200) throw new Error('Test-Admin-Anmeldung fehlgeschlagen: ' + r.status + ' ' + JSON.stringify(r.body));
  return r.body.token;
}

/** Pruefziffer-gueltige Test-T.C. (beginnt mit 9, Rest aus dem Seed). Nur fuer lokale Tests der
 *  Registrierung (wird nur gehasht, geht an keinen fremden Dienst). Stufe B, 07. */
function testTc(seed) {
  const d = ('9' + String(Math.abs(Math.floor(Number(seed) || Date.now()))).padStart(8, '0').slice(-8)).split('').map(Number);
  const d10 = ((((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10) + 10) % 10;
  d.push(d10); d.push(d.reduce((x, y) => x + y, 0) % 10);
  return d.join('');
}

/**
 * Seit Stufe 3 braucht İlan-Anlegen eine hinterlegte T.C. (tcGerekli). Testkonto ohne T.C.
 * bekommt einen Platzhalter-Hash (kein T.C.-Klartext, keine NVI); die Rückgabe stellt den
 * vorigen Zustand wieder her. Nur für test_verisi-Konten, nie für id=1.
 */
async function tcSicher(userId) {
  if (Number(userId) === 1) throw new Error('id=1 wird nicht angefasst.');
  // D1: Status 'bekliyor' zaehlt fuer tcGerekli; Platzhalter in tc_hmac (kein echter HMAC).
  const r = await pool.query(`UPDATE users SET tc_hmac='test-platzhalter-'||id, tc_maske='*********00', tc_dogrulama_durumu='bekliyor', tc_dogrulama_yontemi='test'
    WHERE id=$1 AND test_verisi AND tc_dogrulama_durumu NOT IN ('bekliyor','dogrulandi') RETURNING id`, [userId]);
  return async () => { if (r.rowCount) await pool.query(`UPDATE users SET tc_hmac=NULL, tc_maske=NULL, tc_dogrulama_durumu='yok', tc_dogrulama_yontemi=NULL
    WHERE id=$1 AND tc_hmac='test-platzhalter-'||id`, [userId]); };
}

module.exports = { tcSicher, testTc, api, tokenFuer, q, pool, TESTKONTO, BASIS, adminApi, adminGiris, testAdminPw, TEST_ADMIN_EMAIL, ADMIN_BASIS };
