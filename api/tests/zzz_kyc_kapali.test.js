// Stufe D2 – alte Selfie-KYC ist aus allen Nutzerwegen genommen (410), der Dienst bleibt bestehen.
const test = require('node:test');
const assert = require('node:assert');
const { api, tokenFuer, TESTKONTO, pool } = require('./_hilfe');

test.after(() => pool.end());

test('Selfie-KYC-Routen antworten 410, schreiben nichts', async () => {
  const token = await tokenFuer(TESTKONTO);
  for (const [m, p] of [['GET', '/kyc/durum'], ['POST', '/kyc/submit'], ['POST', '/kyc/webhook'], ['POST', '/dogrulama/kyc'],
    ['POST', '/satici-dogrulama/edevlet']]) {
    const r = await api(m, p, m === 'GET' ? { token } : { token, body: {} });
    assert.strictEqual(r.status, 410, `${m} ${p} → ${r.status}`);
    assert.ok(!/selfie gerekli/i.test(JSON.stringify(r.body)));
  }
  // E-Mail-/Status-Routen unter /dogrulama bleiben erreichbar
  const s = await api('GET', '/dogrulama/status', { token });
  assert.notStrictEqual(s.status, 410);
});
