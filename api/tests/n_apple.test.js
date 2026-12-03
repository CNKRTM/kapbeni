// Apple-Login (v1.60): Client-Secret (ES256), id_token-Prüfung gegen JWKS (mit eigenem Testschlüssel,
// fetch umgeleitet), Routen gesperrt ohne vollständige Live-Integration, Weiterleitung mit Konfiguration.
// Keine echten Apple-Daten: ein vorhandener Eintrag apple_musteri wird gesichert und unverändert zurückgeschrieben.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { api, adminApi, adminGiris, q, pool, BASIS } = require('./_hilfe');
const ent = require('../src/lib/entegrasyon');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
test.after(async () => { await pool.end(); await ent.kapat(); });

const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const p8 = ec.privateKey.export({ type: 'pkcs8', format: 'pem' });
const cfg = { teamId: 'TEAMTEST01', servicesId: 'com.kapbeni.test', keyId: 'KEYTEST001', privateKey: p8, redirectUris: ['https://kapbeni.com/api/auth/apple/callback'] };

test('Client-Secret: ES256 mit kid/iss/sub/aud, auch aus einem Passwortfeld ohne Zeilenumbrüche', () => {
  for (const key of [p8, p8.replace(/\n/g, ''), p8.replace(/\n/g, ' ')]) {
    const t = ent.appleClientSecret({ ...cfg, privateKey: key });
    const k = jwt.decode(t, { complete: true });
    assert.strictEqual(k.header.alg, 'ES256'); assert.strictEqual(k.header.kid, cfg.keyId);
    const d = jwt.verify(t, ec.publicKey, { algorithms: ['ES256'], audience: 'https://appleid.apple.com', issuer: cfg.teamId });
    assert.strictEqual(d.sub, cfg.servicesId);
    assert.ok(d.exp - d.iat <= 600);
  }
  assert.throws(() => ent.appleClientSecret({ ...cfg, privateKey: 'kaputt' }), /Private Key/);
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.throws(() => ent.appleClientSecret({ ...cfg, privateKey: rsa }), /EC P-256/);
});

test('id_token: Signatur gegen JWKS, aud, iss, nonce, E-Mail-Bestätigung', async () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'kp-test-kid', alg: 'RS256', use: 'sig' };
  const fremd = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const echtesFetch = global.fetch;
  global.fetch = async (url, o) => (String(url) === 'https://appleid.apple.com/auth/keys'
    ? { json: async () => ({ keys: [jwk] }) } : echtesFetch(url, o));
  const tok = (claims, key = rsa.privateKey, opt = {}) => jwt.sign({ iss: 'https://appleid.apple.com', aud: cfg.servicesId, sub: '000123.abc',
    nonce: 'n1', email: 'X@privaterelay.appleid.com', email_verified: 'true', is_private_email: 'true', ...claims }, key,
  { algorithm: 'RS256', keyid: 'kp-test-kid', expiresIn: '5m', ...opt });
  try {
    const a = await ent.appleIdTokenPruefen(cfg, tok({}), 'n1');
    assert.deepStrictEqual(a, { sub: '000123.abc', email: 'x@privaterelay.appleid.com', emailDogrulandi: true, gizli: true });
    await assert.rejects(ent.appleIdTokenPruefen(cfg, tok({}), 'n2'), /nonce/);
    await assert.rejects(ent.appleIdTokenPruefen(cfg, tok({ aud: 'com.fremd' }), 'n1'), /audience/);
    await assert.rejects(ent.appleIdTokenPruefen(cfg, tok({ iss: 'https://evil.example' }), 'n1'), /issuer/);
    await assert.rejects(ent.appleIdTokenPruefen(cfg, tok({}, fremd.privateKey), 'n1'), /signature/);
    await assert.rejects(ent.appleIdTokenPruefen(cfg, tok({}, rsa.privateKey, { expiresIn: '-1m' }), 'n1'), /expired/);
    assert.strictEqual((await ent.appleIdTokenPruefen(cfg, tok({ email_verified: false }), 'n1')).emailDogrulandi, false);
  } finally { global.fetch = echtesFetch; }
});

test('Routen: ohne Live-Integration 404; mit Testkonfiguration Weiterleitung zu Apple, falscher state → Fehler', async (t) => {
  const alt = (await q("SELECT * FROM entegrasyon_ayarlari WHERE provider='apple_musteri'")).rows[0];
  const yapilandirma = (await api('GET', '/auth/yapilandirma')).body;
  assert.ok('apple' in yapilandirma, '/auth/yapilandirma liefert apple');
  if (yapilandirma.apple.aktif) return t.skip('Apple ist live konfiguriert — Test ändert nichts');
  let r = await api('GET', '/auth/apple/baslat');
  assert.strictEqual(r.status, 404);
  const cb = await fetch(BASIS + '/auth/apple/callback', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'state=x&code=y' });
  assert.strictEqual(cb.status, 404);

  const token = await adminGiris();
  try {
    r = await adminApi('POST', '/entegrasyonlar/apple_musteri', { token, body: { mod: 'live', degerler: {
      teamId: cfg.teamId, servicesId: cfg.servicesId, keyId: cfg.keyId, privateKey: p8.replace(/\n/g, ''), redirectUris: cfg.redirectUris[0] } } });
    assert.strictEqual(r.status, 200);
    await warte(11000);   // Cache der API (10 s)
    const k = await fetch(BASIS + '/auth/apple/baslat', { redirect: 'manual' });
    assert.strictEqual(k.status, 302);
    const ziel = new URL(k.headers.get('location'));
    assert.strictEqual(ziel.host, 'appleid.apple.com');
    assert.strictEqual(ziel.searchParams.get('client_id'), cfg.servicesId);
    assert.strictEqual(ziel.searchParams.get('response_mode'), 'form_post');
    assert.ok(ziel.searchParams.get('nonce') && ziel.searchParams.get('state'));
    assert.match(k.headers.get('set-cookie') || '', /kb_a_st=[a-f0-9]{32}; Path=\/api\/auth\/apple;.*HttpOnly; Secure; SameSite=None/);
    // gefälschter state → 303 zurück mit giris_hata=apple, kein Konto
    const f = await fetch(BASIS + '/auth/apple/callback', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'state=falsch&code=y' });
    assert.strictEqual(f.status, 303); assert.match(f.headers.get('location'), /#\/\?giris_hata=apple$/);
    // Abbruch im Apple-Fenster → still zur Startseite
    const ab = await fetch(BASIS + '/auth/apple/callback', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'error=user_cancelled_authorize' });
    assert.strictEqual(ab.status, 303); assert.match(ab.headers.get('location'), /#\/$/);
    assert.strictEqual((await api('GET', '/auth/yapilandirma')).body.apple.aktif, true);
  } finally {
    // Vorherigen Zustand exakt zurückschreiben (oder Testeintrag entfernen)
    await q("DELETE FROM entegrasyon_ayarlari WHERE provider='apple_musteri'");
    if (alt) {
      const sp = Object.keys(alt);
      await q(`INSERT INTO entegrasyon_ayarlari(${sp.join(',')}) VALUES(${sp.map((_, i) => '$' + (i + 1)).join(',')})`, sp.map((k) => alt[k]));
    }
    await warte(11000);
  }
  r = await api('GET', '/auth/apple/baslat');
  assert.strictEqual(r.status, 404, 'nach dem Test wieder gesperrt');
});
