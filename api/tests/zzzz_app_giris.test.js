// Android-App (App-Vertrag 2, Sitzung 17): Turnstile-Ausnahme mit X-Kapbeni-Istemci und engeren Limits,
// CORS für https://localhost, Google/Apple mit istemci=app → kapbeni://giris?tek=…|hata=…,
// POST /auth/app/tek-kod (gleiche JSON-Form wie /auth/giris), laienverständliche KYC-Texte.
// Läuft gegen die laufende API. Rate-Limits mit eigenen Test-IPs (X-Real-IP aus 198.51.100.0/24,
// zählt nur bei Anfragen von 127.0.0.1), damit echte Besucher nicht betroffen sind.
// Nur eigene Testkonten (@test.kapbeni.com, test_verisi=true); alles wird wieder entfernt.
const test = require('node:test');
const assert = require('node:assert');
const { q, pool, BASIS } = require('./_hilfe');
const authModul = require('../src/routes/auth');
const { _test: K } = require('../src/routes/kimlikApp');

const APP = 'android/0.3.0';
const ipNeu = () => `198.51.100.${10 + Math.floor(Math.random() * 240)}`;
async function rufe(methode, pfad, { body, headers = {}, redirect = 'follow' } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(BASIS + pfad, { method: methode, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
}
const angelegt = [];
let turnstileLive = false, cfg = {};
test.before(async () => {
  cfg = (await rufe('GET', '/auth/yapilandirma')).body || {};
  turnstileLive = cfg.turnstile?.mod === 'live';
});
test.after(async () => {
  for (const id of angelegt) {
    await q('DELETE FROM app_giris_kodlari WHERE user_id=$1', [id]).catch(() => {});
    await q('DELETE FROM audit_log WHERE user_id=$1', [id]).catch(() => {});
    await q('DELETE FROM users WHERE id=$1 AND test_verisi AND email LIKE $2', [id, '%@test.kapbeni.com']);
  }
  await require('../src/db/pool').pool.end().catch(() => {});
  await pool.end();
});

test('Turnstile: Web ohne Header unverändert, App-Header überspringt', async (t) => {
  const body = { email: `kimse-${Date.now()}@test.kapbeni.com`, password: 'x' };
  const ip = ipNeu();
  const web = await rufe('POST', '/auth/giris', { body, headers: { 'X-Real-IP': ip } });
  if (turnstileLive) { assert.strictEqual(web.status, 400); assert.strictEqual(web.body.alan, 'turnstile'); }
  else t.diagnostic('Turnstile nicht live – Web-Fall nur 401 prüfbar');
  const app = await rufe('POST', '/auth/giris', { body, headers: { 'X-Real-IP': ip, 'X-Kapbeni-Istemci': APP } });
  assert.strictEqual(app.status, 401, JSON.stringify(app.body));
  // Falsches Format zählt nicht als App
  const fremd = await rufe('POST', '/auth/giris', { body, headers: { 'X-Real-IP': ip, 'X-Kapbeni-Istemci': 'ios/1.0' } });
  if (turnstileLive) assert.strictEqual(fremd.status, 400);
  // Kayıt mit App-Header: Turnstile übersprungen → Pflichtfeld-Fehler statt Turnstile
  const k = await rufe('POST', '/auth/kayit', { body: { email: 'x@test.kapbeni.com', password: 'abcdefgh' }, headers: { 'X-Real-IP': ipNeu(), 'X-Kapbeni-Istemci': APP } });
  assert.strictEqual(k.status, 400); assert.notStrictEqual(k.body.alan, 'turnstile');
});

test('App-Limits: Giriş 5 Fehlversuche je IP+E-Posta, Kayıt 3/Std je IP', async () => {
  const ip = ipNeu();
  const h = { 'X-Real-IP': ip, 'X-Kapbeni-Istemci': APP };
  const mail = `limit-${Date.now()}@test.kapbeni.com`;
  for (let i = 0; i < 5; i++) assert.strictEqual((await rufe('POST', '/auth/giris', { body: { email: mail, password: 'x' }, headers: h })).status, 401);
  assert.strictEqual((await rufe('POST', '/auth/giris', { body: { email: mail, password: 'x' }, headers: h })).status, 429, '6. Fehlversuch gesperrt');
  // andere E-Posta, gleiche IP: eigener Zähler
  assert.strictEqual((await rufe('POST', '/auth/giris', { body: { email: 'b' + mail, password: 'x' }, headers: h })).status, 401);
  const ip2 = ipNeu();
  const h2 = { 'X-Real-IP': ip2, 'X-Kapbeni-Istemci': APP };
  for (let i = 0; i < 3; i++) assert.strictEqual((await rufe('POST', '/auth/kayit', { body: { email: 'y@test.kapbeni.com' }, headers: h2 })).status, 400);
  assert.strictEqual((await rufe('POST', '/auth/kayit', { body: { email: 'y@test.kapbeni.com' }, headers: h2 })).status, 429, '4. Kayıt gesperrt');
  // Web (ohne Header) von derselben IP ist von den App-Limits nicht betroffen
  const web = await rufe('POST', '/auth/kayit', { body: { email: 'y@test.kapbeni.com' }, headers: { 'X-Real-IP': ip2 } });
  assert.notStrictEqual(web.status, 429);
});

test('CORS: https://localhost gespiegelt mit Credentials, sonst wie bisher *', async () => {
  const pre = await fetch(BASIS + '/auth/giris', { method: 'OPTIONS', headers: { Origin: 'https://localhost',
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type,x-kapbeni-istemci' } });
  assert.ok(pre.status === 204 || pre.status === 200);
  assert.strictEqual(pre.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.strictEqual(pre.headers.get('access-control-allow-credentials'), 'true');
  assert.match(pre.headers.get('access-control-allow-headers') || '', /x-kapbeni-istemci/i);
  const get = await fetch(BASIS + '/health', { headers: { Origin: 'https://localhost' } });
  assert.strictEqual(get.headers.get('access-control-allow-origin'), 'https://localhost');
  const fremd = await fetch(BASIS + '/health', { headers: { Origin: 'https://beispiel.example' } });
  assert.strictEqual(fremd.headers.get('access-control-allow-origin'), '*');
  assert.strictEqual(fremd.headers.get('access-control-allow-credentials'), null);
});

test('tek-kod: gleiche JSON-Form wie /auth/giris, einmalig, abgelaufen ungültig', async () => {
  const mail = `app-giris-${Date.now()}@test.kapbeni.com`;
  const { rows } = await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi) VALUES($1,'!','App','Testoğlu',true) RETURNING id`, [mail]);
  const id = rows[0].id; angelegt.push(id);
  const h = { 'X-Real-IP': ipNeu(), 'X-Kapbeni-Istemci': APP };

  const tek = await authModul._test.tekKodOlustur(id, 'google');
  assert.match(tek, /^[A-Za-z0-9_-]{43}$/);
  const roh = (await q('SELECT kod_hash FROM app_giris_kodlari WHERE user_id=$1', [id])).rows;
  assert.strictEqual(roh.length, 1); assert.notStrictEqual(roh[0].kod_hash.trim(), tek, 'nur Hash gespeichert');

  const r = await rufe('POST', '/auth/app/tek-kod', { body: { tek }, headers: h });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(Object.keys(r.body).sort(), ['bilgi', 'silme_iptal', 'token', 'user']);
  assert.deepStrictEqual(Object.keys(r.body.user).sort(), ['ad', 'email', 'id', 'musteri_no']);
  assert.strictEqual(r.body.user.id, id); assert.strictEqual(r.body.bilgi, null); assert.strictEqual(r.body.silme_iptal, false);
  const ben = await fetch(BASIS + '/auth/ben', { headers: { Authorization: 'Bearer ' + r.body.token } });
  assert.strictEqual(ben.status, 200); assert.strictEqual((await ben.json()).id, id);

  assert.strictEqual((await rufe('POST', '/auth/app/tek-kod', { body: { tek }, headers: h })).status, 400, 'zweites Einlösen');
  // abgelaufen
  const tek2 = await authModul._test.tekKodOlustur(id, 'apple', 'Hinweis');
  await q(`UPDATE app_giris_kodlari SET son=NOW() - INTERVAL '1 second' WHERE kod_hash=$1`, [authModul._test.tekHash(tek2)]);
  assert.strictEqual((await rufe('POST', '/auth/app/tek-kod', { body: { tek: tek2 }, headers: h })).status, 400, 'abgelaufen');
  // bilgi wird durchgereicht
  const tek3 = await authModul._test.tekKodOlustur(id, 'apple', 'Hesap silme talebiniz iptal edildi.');
  const r3 = await rufe('POST', '/auth/app/tek-kod', { body: { tek: tek3 }, headers: h });
  assert.strictEqual(r3.status, 200); assert.strictEqual(r3.body.silme_iptal, true);
  assert.strictEqual((await rufe('POST', '/auth/app/tek-kod', { body: { tek: 'kurz' }, headers: h })).status, 400);
});

const statePayload = (url) => {
  const st = new URL(url).searchParams.get('state');
  return JSON.parse(Buffer.from(st.split('.')[1], 'base64url').toString());
};
test('Google: istemci=app im state, Abbruch/Fehler → kapbeni://giris?hata=…', async (t) => {
  if (!cfg.google?.aktif) return t.skip('Google-Login nicht aktiv');
  const app = await fetch(BASIS + '/auth/google/baslat?istemci=app', { redirect: 'manual' });
  assert.strictEqual(app.status, 302);
  const appLoc = app.headers.get('location');
  assert.strictEqual(statePayload(appLoc).i, 'app');
  const web = await fetch(BASIS + '/auth/google/baslat', { redirect: 'manual' });
  assert.strictEqual(statePayload(web.headers.get('location')).i, undefined, 'Web-state unverändert');
  const appState = new URL(appLoc).searchParams.get('state');
  const webState = new URL(web.headers.get('location')).searchParams.get('state');

  let r = await fetch(BASIS + `/auth/google/callback?error=access_denied&state=${encodeURIComponent(appState)}`, { redirect: 'manual' });
  assert.strictEqual(r.headers.get('location'), 'kapbeni://giris?hata=iptal');
  r = await fetch(BASIS + `/auth/google/callback?code=x&state=${encodeURIComponent(appState)}`, { redirect: 'manual' });
  assert.strictEqual(r.headers.get('location'), 'kapbeni://giris?hata=google', 'ohne Nonce-Cookie → Fehler');
  r = await fetch(BASIS + `/auth/google/callback?error=access_denied&state=${encodeURIComponent(webState)}`, { redirect: 'manual' });
  assert.strictEqual(r.headers.get('location'), '/#/', 'Web wie bisher');
});

test('Apple: istemci=app, Abbruch → 303 kapbeni://giris?hata=iptal', async (t) => {
  if (!cfg.apple?.aktif) return t.skip('Apple-Login nicht aktiv');
  const app = await fetch(BASIS + '/auth/apple/baslat?istemci=app', { redirect: 'manual' });
  assert.strictEqual(app.status, 302);
  const st = new URL(app.headers.get('location')).searchParams.get('state');
  assert.strictEqual(statePayload(app.headers.get('location')).i, 'app');
  const r = await fetch(BASIS + '/auth/apple/callback', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ state: st, error: 'user_cancelled_authorize' }) });
  assert.strictEqual(r.status, 303); assert.strictEqual(r.headers.get('location'), 'kapbeni://giris?hata=iptal');
});

test('KYC-Texte (Punkt 9): keine Fachbegriffe nach außen', () => {
  const technisch = [
    { ad: 'Çip verisi değişmemiş', ok: true, aciklama: 'DG1, DG15 özetleri çipteki imzalı listeyle aynı (SHA256)' },
    { ad: 'Çip verisi değişmemiş', ok: false, aciklama: 'DG1 özeti eşleşmiyor' },
    { ad: 'Çip imzası', ok: true, aciklama: 'Çip verisi belge sertifikasıyla (DSC) imzalanmış' },
    { ad: 'Ülke kök sertifikası', ok: true, aciklama: 'Türkiye kök sertifikasına (CSCA) bağlı, süresi geçerli; iptal listesi (CRL) yüklü değil' },
    { ad: 'Ülke kök sertifikası', ok: false, aciklama: 'Türkiye kök sertifikası yüklü değil' },
    { ad: 'Klon koruması', ok: true, aciklama: 'Aktif kimlik doğrulama (AA) sunucunun tek seferlik koduyla başarılı' },
    { ad: 'Klon koruması', ok: null, aciklama: 'Çip kimlik doğrulaması (CA) cihazda bildirildi' },
    { ad: 'Unbekannt', ok: false, aciklama: 'PACE fehlgeschlagen' },
    { ad: 'T.C. hesapla eşleşiyor', ok: false, aciklama: 'Kimlikteki T.C. kimlik numarası hesaptakiyle eşleşmiyor' },
  ];
  const sade = K.sadeKontroller(technisch);
  for (const k of sade) {
    assert.ok(!K.FACH_RE.test(k.aciklama), `${k.ad}: ${k.aciklama}`);
    assert.ok(!/özet|sertifika|imzalı liste|iptal listesi/i.test(k.aciklama), `${k.ad}: ${k.aciklama}`);
    assert.ok(!('detay' in k));
  }
  assert.match(sade[4].aciklama, /daha sonra tekrar/);
  assert.strictEqual(sade[6].aciklama, '');
  assert.strictEqual(sade[7].aciklama, '');
  assert.match(sade[8].aciklama, /eşleşmiyor/);
});
