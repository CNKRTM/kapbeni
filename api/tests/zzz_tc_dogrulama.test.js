// Stufe D1 – T.C.-Prüfmodul (services/tcDogrulama.js). NUR Negativfälle und Dubletten mit eigenen
// Testkonten (@test.kapbeni.com). Die verwendeten Nummern sind per testTc() aus einem Zeitstempel
// gerechnet (gültige Prüfziffer, Präfix 9) – reine Prüfziffer-Tests, keine echte Person.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { api, q, pool, testTc } = require('./_hilfe');
const modul = require('../src/services/tcDogrulama');

const angelegt = [];
const kayit = (mail, tc, extra = {}) => api('POST', '/auth/kayit', { body: {
  email: mail, password: 'Test-1234!', ad: 'TC', soyad: 'Test', tc_no: tc, dogum_yili: 1990, ...extra } });

test.after(async () => {
  for (const id of angelegt) {
    await q('DELETE FROM musteri_olaylari WHERE user_id=$1', [id]).catch(() => {});
    await q('DELETE FROM kullanici_girisler WHERE user_id=$1', [id]).catch(() => {});
    await q('DELETE FROM users WHERE id=$1 AND (test_verisi OR email LIKE $2)', [id, '%@test.kapbeni.com']);
  }
  await pool.end();
});

test('Modul: Modus, Prüfziffer, HMAC, Maske', async () => {
  assert.ok(modul.MODI.includes(modul.modu()));
  const tc = testTc(Date.now());
  const ok = await modul.dogrula(tc);
  assert.strictEqual(ok.ok, true);
  assert.match(ok.kayit.tc_hmac, /^[0-9a-f]{64}$/);
  assert.strictEqual(ok.kayit.tc_maske, '*********' + tc.slice(-2));
  assert.strictEqual(ok.kayit.tc_dogrulama_durumu, 'bekliyor');
  assert.strictEqual(ok.kayit.tc_dogrulandi, false);
  // HMAC ist kein einfacher SHA-256 der Nummer
  assert.notStrictEqual(ok.kayit.tc_hmac, crypto.createHash('sha256').update(tc).digest('hex'));
  // falsche Prüfziffer
  const falsch = tc.slice(0, 10) + String((Number(tc[10]) + 1) % 10);
  const r = await modul.dogrula(falsch);
  assert.strictEqual(r.ok, false); assert.strictEqual(r.status, 400);
  assert.strictEqual((await modul.dogrula('12345')).ok, false);
  assert.strictEqual((await modul.dogrula('01234567890')).ok, false);
});

test('Kayıt: falsche Prüfziffer → 400, gültig → bekliyor, Dublette → 409, /ben ohne Hash', async () => {
  const z = Date.now();
  const tc = testTc(z + 11);
  const falsch = tc.slice(0, 10) + String((Number(tc[10]) + 1) % 10);
  let r = await kayit(`tc-neg-${z}@test.kapbeni.com`, falsch);
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.alan, 'tc_no');
  assert.match(r.body.hata, /geçerli değil/);

  r = await kayit(`tc-a-${z}@test.kapbeni.com`, tc);
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const idA = r.body.user.id; angelegt.push(idA);
  await q('UPDATE users SET test_verisi=true WHERE id=$1', [idA]);
  const u = (await q('SELECT tc_hmac, tc_no_hash, tc_maske, tc_dogrulama_durumu, tc_dogrulama_yontemi, tc_dogrulandi FROM users WHERE id=$1', [idA])).rows[0];
  assert.match(u.tc_hmac, /^[0-9a-f]{64}$/);
  assert.strictEqual(u.tc_no_hash, null);
  assert.strictEqual(u.tc_dogrulama_durumu, 'bekliyor');
  assert.strictEqual(u.tc_dogrulama_yontemi, 'algoritma');
  assert.strictEqual(u.tc_dogrulandi, false);

  const ben = await api('GET', '/auth/ben', { token: r.body.token });
  assert.strictEqual(ben.status, 200);
  assert.strictEqual(ben.body.tc_dogrulama_durumu, 'bekliyor');
  assert.strictEqual(ben.body.tc_kayitli, true);
  assert.strictEqual(ben.body.tc_dogrulandi, false);
  assert.ok(!('tc_hmac' in ben.body) && !('tc_no_hash' in ben.body) && !('tc_dogrulama_referans' in ben.body));
  assert.ok(!/[0-9a-f]{64}/.test(JSON.stringify(ben.body)), 'kein Hash in /ben');

  // Dublette (zweites Bireysel-Konto mit derselben Nummer)
  r = await kayit(`tc-b-${z}@test.kapbeni.com`, tc);
  assert.strictEqual(r.status, 409, JSON.stringify(r.body));
  assert.strictEqual(r.body.alan, 'tc_no');
});

test('Dublette gegen Alt-Hash (vor D1) und PUT /auth/tc', async () => {
  const z = Date.now();
  const tcAlt = testTc(z + 23), tcNeu = testTc(z + 37);
  // Konto mit Alt-Hash direkt in der DB (wie Bestand vor D1)
  const alt = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,tc_no_hash,tc_maske,tc_dogrulama_durumu)
      VALUES($1,'!','Alt','Test',true,$2,'*********00','bekliyor') RETURNING id`,
    [`tc-alt-${z}@test.kapbeni.com`, crypto.createHash('sha256').update(tcAlt + (process.env.JWT_SECRET || 'sg_salt')).digest('hex')])).rows[0].id;
  angelegt.push(alt);
  let r = await kayit(`tc-c-${z}@test.kapbeni.com`, tcAlt);
  assert.strictEqual(r.status, 409, 'Alt-Hash muss als Dublette erkannt werden: ' + JSON.stringify(r.body));

  // Konto ohne T.C. (direkt in der DB), Nachtragen per PUT
  const ohne = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi) VALUES($1,'!','Ohne','Test',true) RETURNING id, uuid, rol`,
    [`tc-d-${z}@test.kapbeni.com`])).rows[0];
  angelegt.push(ohne.id);
  const token = await require('./_hilfe').tokenFuer(ohne.id);
  const falsch = tcNeu.slice(0, 10) + String((Number(tcNeu[10]) + 1) % 10);
  r = await api('PUT', '/auth/tc', { token, body: { tc_no: falsch, dogum_yili: 1990 } });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  r = await api('PUT', '/auth/tc', { token, body: { tc_no: tcAlt, dogum_yili: 1990 } });
  assert.strictEqual(r.status, 409, 'Dublette beim Nachtragen: ' + JSON.stringify(r.body));
  r = await api('PUT', '/auth/tc', { token, body: { tc_no: tcNeu, dogum_yili: 1990 } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.tc_dogrulama_durumu, 'bekliyor');
  r = await api('PUT', '/auth/tc', { token, body: { tc_no: tcNeu, dogum_yili: 1990 } });
  assert.strictEqual(r.status, 409, 'kein Überschreiben');

  // alte simulierte e-Devlet-OTP ist abgeschaltet
  r = await api('POST', '/satici-dogrulama/otp', { token, body: { kod: '123456' } });
  assert.strictEqual(r.status, 410);
  const d = (await q('SELECT e_devlet_dogrulandi, tc_dogrulandi FROM users WHERE id=$1', [ohne.id])).rows[0];
  assert.strictEqual(d.tc_dogrulandi, false);
});
