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
  if (r.status === 200) return r.body.token;
  // Seit Turnstile am Admin-Login live ist („Güvenlik doğrulaması …“), kommt ein Skript ohne Widget nicht
  // durch. Dann wie in zzzzzz_muhasebe eine Sitzung für das Test-Admin-Konto direkt anlegen (nur aktiv +
  // test_verisi, 20 min); /cikis schließt sie wie eine normale Sitzung. Die Turnstile-Pflicht bleibt.
  if (r.status === 400 && /doğrulama/i.test(String(r.body && r.body.hata))) return adminSitzung(TEST_ADMIN_EMAIL);
  throw new Error('Test-Admin-Anmeldung fehlgeschlagen: ' + r.status + ' ' + JSON.stringify(r.body));
}
async function adminSitzung(email) {
  const { rows: [a] } = await pool.query('SELECT id, email, rol FROM admin_users WHERE lower(email)=$1 AND test_verisi AND aktif', [email]);
  if (!a) throw new Error('Test-Admin-Anmeldung fehlgeschlagen: Konto fehlt, ist nicht aktiv oder kein Testkonto');
  const sid = require('crypto').randomUUID();
  await pool.query(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
  return jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' });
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

/**
 * Kimlik-Pflicht (Paket 26-K, 08.12.2026): Mesaj, Teklif, Değerlendirme, Satıldı usw. brauchen
 * tc_dogrulama_durumu='dogrulandi'. Die Pflicht bleibt; die Testkonten werden für die Dauer des
 * Tests so markiert wie der Admin-Knopf „test-dogrula“ (yontem 'test'), danach exakt zurück.
 * Anders als der Admin-Knopf wird hier nichts veröffentlicht (kein kb.yayinla), damit wartende
 * İlanlar der Testkonten unberührt bleiben. Nur test_verisi-Konten, nie id=1.
 */
async function kimlikSicher(ids) {
  const liste = [].concat(ids).map(Number);
  if (liste.includes(1)) throw new Error('id=1 wird nicht angefasst.');
  const vorher = (await pool.query(
    // Zeit als Text, sonst verliert JS-Date die Mikrosekunden
    'SELECT id, tc_dogrulama_durumu, tc_dogrulandi, tc_dogrulama_yontemi, tc_dogrulama_zamani::text AS zeit FROM users WHERE id = ANY($1) AND test_verisi',
    [liste])).rows;
  if (vorher.length !== liste.length) throw new Error('kimlikSicher: nicht alle Konten sind Testkonten');
  await pool.query(`UPDATE users SET tc_dogrulama_durumu='dogrulandi', tc_dogrulandi=true, tc_dogrulama_yontemi='test', tc_dogrulama_zamani=NOW()
    WHERE id = ANY($1) AND test_verisi AND tc_dogrulama_durumu IS DISTINCT FROM 'dogrulandi'`, [liste]);
  return async () => {
    for (const v of vorher) {
      await pool.query(`UPDATE users SET tc_dogrulama_durumu=$2, tc_dogrulandi=$3, tc_dogrulama_yontemi=$4, tc_dogrulama_zamani=$5::timestamptz
        WHERE id=$1 AND test_verisi`, [v.id, v.tc_dogrulama_durumu, v.tc_dogrulandi, v.tc_dogrulama_yontemi, v.zeit]);
    }
  };
}

/**
 * Aufräumschranke für Bestellungen (paket_siparisleri): Ein Testlauf löscht nur Bestellungen, die
 * er selbst angelegt hat. Tests rufen API (Node-fetch, User-Agent „node“) oder Bibliotheken direkt
 * auf (kein User-Agent). Bestellungen aus Browser oder App (User-Agent „Mozilla/…“) – etwa
 * Beweisbestellungen anderer Agenten mit denselben Testkonten im selben Zeitfenster – bleiben
 * stehen. Vorfall: eine Suite löschte früher Beweisbestellungen über „user_id + created_at“.
 */
const NUR_TESTLAUF_SQL = "(user_agent IS NULL OR user_agent NOT ILIKE 'Mozilla/%')";

module.exports = { NUR_TESTLAUF_SQL, kimlikSicher, tcSicher, testTc, api, tokenFuer, q, pool, TESTKONTO, BASIS, adminApi, adminGiris, testAdminPw, TEST_ADMIN_EMAIL, ADMIN_BASIS };
