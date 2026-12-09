// Turnstile (v1.20): Standard test (blockiert nichts), live mit falschem Schluessel
// blockiert Kunden- und Admin-Login, disabled zeigt nichts. Zustand am Ende wie vorher.
// Die API liest die Einstellung mit 10 s Zwischenspeicher -> Wartezeiten.
const test = require('node:test');
const assert = require('node:assert');
const { api, adminApi, adminGiris, q, pool, TEST_ADMIN_EMAIL, TURNSTILE_TEST_TOKEN } = require('./_hilfe');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
test.after(() => pool.end());

test('Turnstile: test / live / disabled', async (t) => {
  const vorher = (await q("SELECT 1 FROM entegrasyon_ayarlari WHERE provider='turnstile'")).rows.length;
  if (vorher) return t.skip('Turnstile ist konfiguriert — Test aendert nichts');
  const token = await adminGiris();
  try {
    let r = await api('GET', '/auth/yapilandirma');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.turnstile, { aktif: true, mod: 'test', siteKey: '1x00000000000000000000AA' });
    assert.strictEqual(r.body.google.aktif, false);
    // Testmodus: ohne Token kein Block (falsches Passwort -> 401, nicht 400)
    r = await api('POST', '/auth/giris', { body: { email: 'niemand@test.kapbeni.com', password: 'x' } });
    assert.strictEqual(r.status, 401);

    // live mit ungueltigem Schluessel
    r = await adminApi('POST', '/entegrasyonlar/turnstile', { token, body: { mod: 'live', degerler: { siteKey: '0x4AAAAAAATESTONLYSITE', secretKey: '0x4AAAAAAATESTONLYSECRETxxxx' } } });
    assert.strictEqual(r.status, 200);
    await warte(11000);
    r = await api('GET', '/auth/yapilandirma');
    assert.strictEqual(r.body.turnstile.mod, 'live'); assert.strictEqual(r.body.turnstile.siteKey, '0x4AAAAAAATESTONLYSITE');
    assert.ok(!JSON.stringify(r.body).includes('SECRET'), 'Secret nie oeffentlich');
    r = await api('POST', '/auth/giris', { body: { email: 'niemand@test.kapbeni.com', password: 'x' } });
    assert.strictEqual(r.status, 400, 'live ohne Token -> 400'); assert.strictEqual(r.body.alan, 'turnstile');
    r = await api('POST', '/auth/kayit', { body: { email: 'x@test.kapbeni.com', phone: '05551112233', password: 'x', turnstile: 'XXXX.DUMMY.TOKEN.XXXX' } });
    assert.strictEqual(r.status, 400, 'live mit abgelehntem Token -> 400');
    r = await adminApi('POST', '/giris', { body: { email: TEST_ADMIN_EMAIL, password: 'egal' } });
    assert.strictEqual(r.status, 400, 'Admin-Login live ohne Token -> 400');
    r = await adminApi('POST', '/sifre-unuttum', { body: { email: TEST_ADMIN_EMAIL } });
    assert.strictEqual(r.status, 400, 'Şifremi unuttum live ohne Token -> 400');

    // disabled
    r = await adminApi('POST', '/entegrasyonlar/turnstile', { token, body: { mod: 'disabled', degerler: {} } });
    await warte(11000);
    r = await api('GET', '/auth/yapilandirma');
    assert.strictEqual(r.body.turnstile.aktif, false);
    r = await adminApi('GET', '/giris-yapilandirma');
    assert.strictEqual(r.body.turnstile.aktif, false);
  } finally {
    await q("DELETE FROM entegrasyon_ayarlari WHERE provider='turnstile'");
    await warte(11000); // API-Zwischenspeicher leeren lassen: danach wieder Standard „test“
  }
});

// Fix 3 (09.12.2026): Turnstile live (Staging) – Live-Prüfung auf dem normalen Host, Testschlüssel nur über
// test.kapbeni.com (lib/host.js; Admin zusätzlich nur von 127.0.0.1). Ändert keine Einstellung.
test('Turnstile live: normaler Host prüft, Testhost nimmt Testschlüssel', async (t) => {
  const a = (await q("SELECT mod FROM entegrasyon_ayarlari WHERE provider='turnstile'")).rows[0];
  if (!a || a.mod !== 'live') return t.skip('Turnstile nicht live — nichts zu prüfen');
  let r = await api('GET', '/auth/yapilandirma');
  assert.strictEqual(r.body.turnstile.mod, 'live');
  r = await api('GET', '/auth/yapilandirma', { testHost: true });
  assert.deepStrictEqual(r.body.turnstile, { aktif: true, mod: 'test', siteKey: '1x00000000000000000000AA' });
  // Kunden-Login: normal ohne Token 400, Testhost ohne Token kommt bis zur Passwortprüfung (401)
  r = await api('POST', '/auth/giris', { body: { email: 'niemand@test.kapbeni.com', password: 'x' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'turnstile');
  r = await api('POST', '/auth/giris', { testHost: true, body: { email: 'niemand@test.kapbeni.com', password: 'x' } });
  assert.strictEqual(r.status, 401);
  // Admin-Login: normal ohne Token 400; Testhost ohne Token ebenfalls 400 (Token Pflicht), mit Dummy-Token 401
  r = await adminApi('POST', '/giris', { body: { email: TEST_ADMIN_EMAIL, password: 'egal' } });
  assert.strictEqual(r.status, 400);
  r = await adminApi('POST', '/giris', { testHost: true, body: { email: TEST_ADMIN_EMAIL, password: 'egal' } });
  assert.strictEqual(r.status, 400, 'Testhost: Token bleibt Pflicht');
  r = await adminApi('POST', '/giris', { testHost: true, body: { email: TEST_ADMIN_EMAIL, password: 'egal-' + Date.now(), turnstile: TURNSTILE_TEST_TOKEN } });
  assert.strictEqual(r.status, 401, 'Testhost: Dummy-Token besteht, falsches Passwort');
  r = await adminApi('GET', '/giris-yapilandirma', { testHost: true });
  assert.strictEqual(r.body.turnstile.mod, 'test');
});
