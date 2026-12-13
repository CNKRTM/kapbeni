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

// ── Testhost-Weg für Turnstile (Fix 3, 09.12.2026) ─────────────────────────
// API und Admin behandeln Anfragen mit Host-Header test.kapbeni.com als Testhost (lib/host.js):
// Turnstile läuft dort mit den offiziellen Cloudflare-Testschlüsseln (Kunden-API: keine Prüfung,
// Admin-Login: Token Pflicht, wird gegen das Test-Secret geprüft, das immer besteht). Der Admin nimmt
// den Testhost nur bei Verbindungen von 127.0.0.1 an. Kein Laufzeitcode dafür nötig; auf kapbeni.com
// bleibt die Live-Prüfung unverändert. fetch (undici) überschreibt den Host-Header immer, darum hier
// node:http. TURNSTILE_TEST_TOKEN = Cloudflares Dummy-Token zu den Testschlüsseln.
const TEST_HOST = 'test.kapbeni.com';
const TURNSTILE_TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
function hostIstek(url, { method = 'GET', headers = {}, body, host = TEST_HOST } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const h = { ...headers, Host: host };
    if (body != null) h['Content-Length'] = Buffer.byteLength(body);
    const req = require(u.protocol === 'https:' ? 'https' : 'http').request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h }, (res) => {
        const teile = [];
        res.on('data', (c) => teile.push(c));
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(teile).toString('utf8'),
          headers: { get: (n) => { const v = res.headers[String(n).toLowerCase()]; return v == null ? null : [].concat(v).join(', '); } } }));
      });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}
/** fetch oder (testHost) node:http mit Host test.kapbeni.com; liefert { status, text, headers }. */
async function rufeRoh(url, { method = 'GET', headers = {}, body, testHost = false } = {}) {
  if (testHost) {
    if (body != null && typeof body !== 'string') throw new Error('testHost: nur JSON-/Text-Body');
    return hostIstek(url, { method, headers, body });
  }
  const r = await fetch(url, { method, headers, body, redirect: 'manual' });
  return { status: r.status, text: await r.text(), headers: r.headers };
}

/** Anfrage gegen die lokale API; liefert { status, body }. testHost: über test.kapbeni.com (siehe oben). */
// Fix 16: In der Testinstanz (KAPBENI_TEST_INSTANZ=1) bekommt jede Testdatei (eigener Prozess bei node --test)
// eine eigene Test-IP aus 198.18.0.0/15 (RFC 2544, nie im Netz). X-Real-IP gilt nur von 127.0.0.1 (lib/olay.js).
// Sonst teilen sich alle Dateien des Laufs das Limit „/api 120 je Minute“ von 127.0.0.1 und spätere Dateien
// scheitern mit 429, obwohl sie einzeln grün sind. Tests mit eigener X-Real-IP behalten ihre.
const TEST_IP = `198.18.${(process.pid >> 8) & 255}.${(process.pid & 255) || 1}`;
async function api(methode, pfad, { token, body, form, headers: extra = {}, testHost = false } = {}) {
  // Fix 26: Bereichs-Sicht des Testprozesses (bereicheAc/bereichSicht) mitschicken, eigene Angabe geht vor
  // (Wert null = ausdrücklich ohne Kopf, d. h. globale Schalter)
  const headers = { ...(Object.keys(extra).some((k) => k.toLowerCase() === 'x-kb-test-bereich') ? {} : bereichKopf()), ...extra };
  for (const k of Object.keys(headers)) if (headers[k] == null) delete headers[k];
  if (process.env.KAPBENI_TEST_INSTANZ === "1" && !Object.keys(headers).some((k) => k.toLowerCase() === "x-real-ip")) headers["X-Real-IP"] = TEST_IP;
  if (token) headers.Authorization = `Bearer ${token}`;
  let daten;
  if (form) daten = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; daten = JSON.stringify(body); }
  const r = await rufeRoh(BASIS + pfad, { method: methode, headers, body: daten, testHost });
  let json; try { json = JSON.parse(r.text); } catch { json = r.text; }
  return { status: r.status, body: json };
}

const q = (sql, p) => pool.query(sql, p);

// ── Express-Admin (:3002) ────────────────────────────────────────────────
// Nur das Test-Admin-Konto (admin_users.test_verisi=true). Passwort aus
// /root/kp-admin-test.pw (0600), wird nie ausgegeben.
const ADMIN_BASIS = process.env.TEST_ADMIN || 'http://127.0.0.1:3002/admin/api';
const TEST_ADMIN_EMAIL = 'ui-test-admin@test.kapbeni.com';
const testAdminPw = () => require('fs').readFileSync('/root/kp-admin-test.pw', 'utf8').trim();
async function adminApi(methode, pfad, { token, body, headers = {}, testHost = false } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await rufeRoh(ADMIN_BASIS + pfad, { method: methode, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, testHost });
  let json; try { json = JSON.parse(r.text); } catch { json = r.text; }
  // Sitzungen aus echten Anmeldungen dieses Laufs merken (testAdminAufraeumen schließt nur diese)
  if (/^\/giris\/?$/.test(pfad) && r.status === 200 && json && json.token) { const d = jwt.decode(json.token); if (d && d.sid) EIGENE_SIDS.add(String(d.sid)); }
  return { status: r.status, body: json, headers: r.headers };
}

// ── Test-Admins: Vorher-Zustand sichern, nur eigene Sitzungen schließen (Fix 3, 09.12.2026) ──
// Vorfall 09.12.: Tests schalteten am Ende pauschal ALLE Test-Admins aus (auch e2e-admin id 7) und
// schlossen ALLE offenen Sitzungen aller Test-Admins – auch die Browser-Sitzung eines anderen Agenten.
// Jetzt: Ein Lauf merkt sich, welche Konten er aktiviert hat (mit Vorher-Wert) und welche Sitzungen er
// angelegt hat. testAdminAufraeumen() schließt nur diese Sitzungen und stellt nur diese Konten zurück.
// pool.end() ruft es automatisch auf (alle Testdateien beenden damit den Pool).
const EIGENE_SIDS = new Set();
const ADMIN_VORHER = new Map();   // admin_users.id → aktif vor dem Lauf
async function testAdminAktiv(email) {
  const a = (await pool.query('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [String(email).toLowerCase()])).rows[0];
  if (!a) throw new Error('Test-Admin fehlt oder ist kein Testkonto: ' + email + ' (node api/scripts/seed-test-admin.js)');
  if (!ADMIN_VORHER.has(a.id)) ADMIN_VORHER.set(a.id, a.aktif);
  if (!a.aktif) await pool.query('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  return a;
}
/** Kurze Sitzung für einen Test-Admin direkt anlegen (ohne Passwort/Turnstile); { id, sid, token }. */
async function testAdminOturum(email, { minuten = 20, ua = 'test' } = {}) {
  const a = await testAdminAktiv(email);
  const sid = require('crypto').randomUUID();
  await pool.query(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1',$3,NOW()+($4||' minutes')::interval)`,
    [sid, a.id, ua, String(minuten)]);
  EIGENE_SIDS.add(sid);
  return { id: a.id, rolId: a.rol_id, sid, token: jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: minuten + 'm' }) };
}
/** Nur die Sitzungen dieses Laufs schließen und nur die von ihm aktivierten Konten zurück auf aktif=false. */
async function testAdminAufraeumen() {
  if (EIGENE_SIDS.size) await pool.query('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE id::text = ANY($1::text[]) AND kapandi_at IS NULL', [[...EIGENE_SIDS]]);
  EIGENE_SIDS.clear();
  for (const [id, aktif] of ADMIN_VORHER) if (aktif === false) await pool.query('UPDATE admin_users SET aktif=false WHERE id=$1 AND test_verisi AND aktif', [id]);
  ADMIN_VORHER.clear();
}
const poolEnde = pool.end.bind(pool);
pool.end = async (...a) => { try { await testAdminAufraeumen(); } catch (e) { console.error('[testAdminAufraeumen]', e.message); } return poolEnde(...a); };

async function adminGiris() {
  // Konto für den Lauf aktivieren (vorher meist aktif=false); zurück über testAdminAufraeumen/pool.end
  await testAdminAktiv(TEST_ADMIN_EMAIL);
  // Echte Anmeldung über den Testhost-Weg (Turnstile-Testschlüssel, siehe oben)
  const r = await adminApi('POST', '/giris', { testHost: true, body: { email: TEST_ADMIN_EMAIL, password: testAdminPw(), turnstile: TURNSTILE_TEST_TOKEN } });
  if (r.status === 200) return r.body.token;
  // Rückfall (Login-Limit 429 oder Turnstile nicht erreichbar): Sitzung direkt anlegen, wird wie jede andere geschlossen
  if (r.status === 429 || (r.status === 400 && /doğrulama/i.test(String(r.body && r.body.hata)))) return (await testAdminOturum(TEST_ADMIN_EMAIL)).token;
  throw new Error('Test-Admin-Anmeldung fehlgeschlagen: ' + r.status + ' ' + JSON.stringify(r.body));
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

/**
 * Fix 12 (10.12.2026): Die alten İlan-hakkı-Pakete (paketler 2–6) sind seit dem Preisplan aktif=false.
 * Tests des bestehenden Paket-Zahlwegs (Etappe 1, Kupon, Muhasebe, Fix 2) schalten sie für ihre Dauer ein und
 * stellen danach den vorherigen Zustand je Zeile wieder her. Rückgabe: Funktion zum Zurücksetzen.
 */
async function altPaketlerAc() {
  const vorher = (await q('SELECT id, aktif FROM paketler WHERE id BETWEEN 2 AND 6')).rows;
  await q('UPDATE paketler SET aktif=true WHERE id BETWEEN 2 AND 6');
  return async () => { for (const r of vorher) await q('UPDATE paketler SET aktif=$2 WHERE id=$1', [r.id, r.aktif]); };
}

/**
 * Fix 20 (12.12.2026): Die Bereiche Araç, Emlak und Kiralama sind standardmäßig ausgeblendet (site_ayarlari
 * bereich_<kod>_goster = 0, api/src/lib/bereich.js). Tests, die dort İlanlar anlegen, suchen oder Kategorien
 * erwarten, brauchen sie sichtbar.
 * Fix 26 (13.12.2026): NICHT mehr über die globalen Schalter (die waren während der Suite für echte Besucher von
 * Staging sichtbar). Stattdessen nur im Testkontext:
 *  - jede api()-Anfrage dieses Testprozesses trägt den Kopf „X-KB-Test-Bereich“ (wirkt nur in der Testinstanz,
 *    KAPBENI_TEST_INSTANZ=1, von 127.0.0.1; die öffentliche API ignoriert ihn),
 *  - direkt aufgerufene Bibliotheken im Testprozess sehen dieselbe Sicht (bereich._test.lokal).
 * site_ayarlari wird nicht geschrieben. Rückgabe: Funktion, die die vorherige Sicht wiederherstellt.
 */
const BEREICH_ANAHTAR = ["bereich_arac_goster", "bereich_emlak_goster", "bereich_kiralama_goster"];
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
let BEREICH_SICHT = null;   // null = kein Kopf (globale Schalter gelten); [] = keiner sichtbar; ['arac', …]
/** Kopf für die Testinstanz oder {} */
function bereichKopf() {
  return BEREICH_SICHT == null ? {} : { 'X-KB-Test-Bereich': BEREICH_SICHT.length ? BEREICH_SICHT.join(',') : 'yok' };
}
/** Sicht für diesen Testprozess setzen (kods: ['arac','emlak','kiralama'], [] = keiner, null = global). */
async function bereichSicht(kods) {
  BEREICH_SICHT = kods == null ? null : [...kods];
  const b = require('../src/lib/bereich');
  b._test.lokal(BEREICH_SICHT);
  await b.yenile();   // Kategorien der Bereiche im Testprozess laden
}
async function bereicheAc(anahtarlar = BEREICH_ANAHTAR) {
  const b = require('../src/lib/bereich');
  const kods = b.BEREICHE.filter((x) => anahtarlar.includes(x.anahtar)).map((x) => x.kod);
  const vorher = BEREICH_SICHT;
  await bereichSicht(kods);
  return async () => { BEREICH_SICHT = vorher; b._test.lokal(vorher); };
}

module.exports = { bereicheAc, bereichSicht, bereichKopf, BEREICH_ANAHTAR, bekle, NUR_TESTLAUF_SQL, kimlikSicher, tcSicher, testTc, api, tokenFuer, q, pool, TESTKONTO, BASIS, adminApi, adminGiris, testAdminPw, TEST_ADMIN_EMAIL, ADMIN_BASIS,
  TEST_HOST, TURNSTILE_TEST_TOKEN, rufeRoh, testAdminAktiv, testAdminOturum, testAdminAufraeumen, altPaketlerAc };
