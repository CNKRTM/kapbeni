// Google-Login für Kunden (v1.21): ohne aktive Integration 404; mit (falschen) Testwerten leitet
// /baslat zu Google weiter. Keine echten Google-Daten. Der Admin hat seit 03.12.2026 kein Google-Login mehr.
const test = require('node:test');
const assert = require('node:assert');
const { api, adminApi, adminGiris, q, pool, BASIS } = require('./_hilfe');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
test.after(() => pool.end());

test('Admin: kein Google-Login (Routen weg, Login-Konfiguration ohne google)', async () => {
  for (const p of ['/google/baslat', '/google/callback?code=x&state=y']) {
    const r = await adminApi('GET', p);
    assert.notStrictEqual(r.status, 302, p); assert.ok(r.status >= 400, p + ' → ' + r.status);
  }
  const c = await adminApi('GET', '/giris-yapilandirma');
  assert.strictEqual(c.status, 200); assert.ok(!('google' in c.body), 'giris-yapilandirma ohne google');
  assert.strictEqual(require('../src/lib/entegrasyon').tanim('google_admin'), undefined);
});

test('Google-Login (Kunden): gesperrt ohne Integration, Weiterleitung mit Konfiguration', async (t) => {
  const vorher = (await q("SELECT provider FROM entegrasyon_ayarlari WHERE provider='google_musteri'")).rows.length;
  if (vorher) return t.skip('Google ist bereits konfiguriert — Test aendert nichts');
  let r = await api('GET', '/auth/google/baslat');
  assert.strictEqual(r.status, 404);
  r = await api('GET', '/auth/google/callback?code=x&state=y');
  assert.strictEqual(r.status, 404);

  const token = await adminGiris();
  const werte = { clientId: 'kp-test.apps.googleusercontent.com', clientSecret: 'kp-test-secret' };
  try {
    r = await adminApi('POST', '/entegrasyonlar/google_musteri', { token, body: { mod: 'live', degerler: { ...werte, redirectUris: 'https://kapbeni.com/api/auth/google/callback' } } });
    assert.strictEqual(r.status, 200);
    await warte(11000);
    const k = await fetch(BASIS + '/auth/google/baslat', { redirect: 'manual' });
    assert.strictEqual(k.status, 302); assert.match(k.headers.get('location'), /^https:\/\/accounts\.google\.com\//);
    const ziel = new URL(k.headers.get('location'));
    assert.strictEqual(ziel.searchParams.get('client_id'), werte.clientId); assert.ok(ziel.searchParams.get('state'));
    assert.strictEqual((await api('GET', '/auth/yapilandirma')).body.google.aktif, true);
  } finally {
    await q("DELETE FROM entegrasyon_ayarlari WHERE provider='google_musteri'");
    await warte(11000);
  }
  r = await api('GET', '/auth/google/baslat');
  assert.strictEqual(r.status, 404, 'nach dem Test wieder gesperrt');
});
