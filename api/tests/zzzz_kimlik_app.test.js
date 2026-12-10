// Kimlik-Kontrolle mit der Android-App (Sitzung 17): Prüfer (SOD, DG-Hashes, CSCA-Kette, CRL, AA)
// mit selbst erzeugter Test-PKI (RSA, RSA-PSS, ECDSA brainpoolP256r1) und der Ablauf kod → baslat →
// dogrula → durum. Der Erfolgsfall läuft über einen eigenen Express-Server im Testprozess mit einem
// Temp-CSCA-Ordner (KIMLIK_CSCA_DIZIN) – die laufende API und api/data/csca bleiben unberührt.
// Nur eigene Testkonten (@test.kapbeni.com, test_verisi=true), Test-TCKN aus testTc().
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-csca-test-'));
process.env.KIMLIK_CSCA_DIZIN = tmp; // vor dem Laden von pki.js setzen
// Sitzung 26: eigener Masterlisten-Ordner (die echte BSI-Liste unter /var/lib bleibt unberührt)
const tmpMl = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-csca-ml-test-'));
process.env.KIMLIK_ML_DIZIN = tmpMl;

const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const T = require('./kimlik_cip/testPki');
const D = require('../src/lib/kimlikCip/dogrulayici');
const P = require('../src/lib/kimlikCip/pki');
const { api, q, pool, testTc, tokenFuer } = require('./_hilfe');

const angelegt = [];
let server, basis;
test.before(async () => {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/kimlik/app', require('../src/routes/kimlikApp'));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  basis = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  for (const id of angelegt) {
    await q('DELETE FROM audit_log WHERE user_id=$1 AND olay LIKE $2', [id, 'kimlik.%']).catch(() => {});
    await q('DELETE FROM users WHERE id=$1 AND test_verisi AND email LIKE $2', [id, '%@test.kapbeni.com']);
  }
  server && server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(tmpMl, { recursive: true, force: true });
  await require('../src/db/pool').pool.end().catch(() => {});
  await pool.end();
});

const depoMit = (...z) => ({ zertifikate: z.map((x) => P.zertifikatLies(x.der)), crls: [] });
const b64 = (b) => (b ? Buffer.from(b).toString('base64') : null);
const kontrolle = (sonuc) => sonuc.kontroller;

test('MRZ: TCKN aus TD1 Zeile 1, Name', () => {
  const tc = testTc(Date.now());
  const m = D.mrzZerlege(D.mrzLies(T.dg1Von(T.mrzTd1(tc))));
  assert.strictEqual(m.tur, 'TD1'); assert.strictEqual(m.tc, tc); assert.strictEqual(m.ulke, 'TUR');
  assert.strictEqual(m.soyad, 'TESTOGLU'); assert.strictEqual(m.adlar, 'AYSE');
  // ungültige Prüfziffer → keine TCKN
  const falsch = tc.slice(0, 10) + String((Number(tc[10]) + 1) % 10);
  assert.strictEqual(D.mrzZerlege(T.mrzTd1(falsch)).tc, null);
});

for (const art of ['rsa', 'pss', 'ec']) {
  test(`Prüfer ${art.toUpperCase()}: alles gültig, AA ${art === 'ec' ? 'ECDSA' : 'RSA'}`, () => {
    const s = T.szenario({ art, aaArt: art === 'ec' ? 'ec' : 'rsa', tc: testTc(Date.now() + 3) });
    const nonce = crypto.randomBytes(8);
    const r = D.cipPruefen({ sod: s.sod, dg1: s.dg1, dg14: s.dg14, dg15: s.dg15, aa_imza: s.aaImza(nonce) }, { nonce, depo: depoMit(s.cscaZ) });
    const k = kontrolle(r);
    assert.strictEqual(k.hash.ok, true, k.hash.aciklama);
    assert.strictEqual(k.sod.ok, true, k.sod.aciklama);
    assert.strictEqual(k.csca.ok, true, k.csca.aciklama);
    assert.match(k.csca.aciklama, /CRL\) yüklü değil/);
    assert.strictEqual(k.klon.ok, true, k.klon.aciklama);
    assert.strictEqual(r.aaTuru, art === 'ec' ? 'aa_ecdsa' : 'aa_rsa');
    assert.match(r.dsc.fingerprint, /^[0-9a-f]{64}$/);
    // AA mit anderem Nonce (Wiederholung) → Klonschutz false
    const r2 = D.cipPruefen({ sod: s.sod, dg1: s.dg1, dg14: s.dg14, dg15: s.dg15, aa_imza: s.aaImza(crypto.randomBytes(8)) }, { nonce, depo: depoMit(s.cscaZ) });
    assert.strictEqual(kontrolle(r2).klon.ok, false);
  });
}

test('Prüfer: Fehlerfälle (Hash, Signatur, fremde/abgelaufene Kette, leerer Speicher, CRL)', () => {
  const tc = testTc(Date.now() + 5);
  const s = T.szenario({ art: 'ec', aaArt: 'ec', tc });
  const nonce = crypto.randomBytes(8);
  const ein = (extra = {}, o = {}) => kontrolle(D.cipPruefen({ sod: s.sod, dg1: s.dg1, dg14: s.dg14, dg15: s.dg15, aa_imza: s.aaImza(nonce), ...extra },
    { nonce, depo: depoMit(s.cscaZ), ...o }));

  // falscher Hash: DG1 einer anderen Person
  let k = ein({ dg1: T.dg1Von(T.mrzTd1(testTc(Date.now() + 7))) });
  assert.strictEqual(k.hash.ok, false); assert.match(k.hash.aciklama, /DG1 özeti eşleşmiyor/);
  // DG15 ausgetauscht → Hash falsch, AA zählt nicht
  const fremdAa = crypto.generateKeyPairSync('ec', { namedCurve: 'brainpoolP256r1' });
  k = ein({ dg15: T.dg15Von(fremdAa.publicKey), aa_imza: T.aaEcImza(fremdAa.privateKey, nonce) });
  assert.strictEqual(k.hash.ok, false); assert.strictEqual(k.klon.ok, false);
  // manipulierte Signatur (letztes Byte der SOD = Ende der Signatur)
  const kaputt = Buffer.from(s.sod); kaputt[kaputt.length - 1] ^= 0x01;
  k = ein({ sod: kaputt });
  assert.strictEqual(k.sod.ok, false);
  // fremde Kette: CSCA im Speicher passt nicht
  const fremd = T.szenario({ art: 'ec', aaArt: null, tc });
  k = ein({}, { depo: depoMit(fremd.cscaZ) });
  assert.strictEqual(k.csca.ok, false); assert.match(k.csca.aciklama, /bağlanamadı/);
  // leerer Speicher → ehrlich „yüklü değil“
  k = ein({}, { depo: { zertifikate: [], crls: [] } });
  assert.strictEqual(k.csca.ok, false); assert.match(k.csca.aciklama, /kök sertifikası yüklü değil/);
  // abgelaufener DSC
  const alt = T.szenario({ art: 'rsa', aaArt: null, tc, dscAbgelaufen: true });
  k = kontrolle(D.cipPruefen({ sod: alt.sod, dg1: alt.dg1 }, { depo: depoMit(alt.cscaZ) }));
  assert.strictEqual(k.sod.ok, true); assert.strictEqual(k.csca.ok, false); assert.match(k.csca.aciklama, /geçerlilik süresi dışında/);
  // CRL: DSC gesperrt → Fehler; andere Seriennummer → „CRL'de değil“
  const d1 = depoMit(s.cscaZ); d1.crls.push(P.crlLies(s.crl([s.dscZ.serial])));
  k = ein({}, { depo: d1 });
  assert.strictEqual(k.csca.ok, false); assert.match(k.csca.aciklama, /iptal listesinde/);
  const d2 = depoMit(s.cscaZ); d2.crls.push(P.crlLies(s.crl([424242])));
  k = ein({}, { depo: d2 });
  assert.strictEqual(k.csca.ok, true); assert.match(k.csca.aciklama, /iptal listesinde \(CRL\) değil/);
  // Chip mit AA, aber keine AA-Signatur → null, aber Pflicht
  const r = D.cipPruefen({ sod: s.sod, dg1: s.dg1, dg14: s.dg14, dg15: s.dg15 }, { nonce, depo: depoMit(s.cscaZ) });
  assert.strictEqual(r.kontroller.klon.ok, null); assert.strictEqual(r.klonZorunlu, true);
  // kaputte SOD
  k = ein({ sod: Buffer.from([0x77, 0x03, 0x30, 0x01, 0x00]) });
  assert.strictEqual(k.sod.ok, false); assert.strictEqual(k.csca.ok, false);
});

test('CSCA-Loader: nur TR, DER+PEM, CRL im Unterordner, kaputte Datei als Fehler gemeldet', () => {
  const s = T.szenario({ art: 'rsa', aaArt: null, tc: testTc(Date.now() + 9) });
  const de = T.szenario({ art: 'ec', aaArt: null, tc: testTc(Date.now() + 9) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-csca-lader-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.der'), s.cscaZ.der);
    fs.writeFileSync(path.join(dir, 'b.pem'), `-----BEGIN CERTIFICATE-----\n${s.cscaZ.der.toString('base64')}\n-----END CERTIFICATE-----\n`);
    // deutsches Zertifikat (anderes Land) wird ignoriert
    const deZ = T.zertifikat({ cn: 'Test CSCA DE', land: 'DE', art: 'ec', pub: de.csca.publicKey, ausstellerPriv: de.csca.privateKey, ca: true,
      nb: new Date(Date.now() - 1e9), na: new Date(Date.now() + 1e9) });
    fs.writeFileSync(path.join(dir, 'de.der'), deZ.der);
    fs.mkdirSync(path.join(dir, 'crl'));
    fs.writeFileSync(path.join(dir, 'crl', 'x.crl'), s.crl([]));
    fs.writeFileSync(path.join(dir, 'kaputt.cer'), Buffer.from('kein zertifikat'));
    const d = P.cscaYukle(dir);
    assert.strictEqual(d.zertifikate.length, 1, 'TR doppelt (DER+PEM) zählt einmal, DE nicht');
    assert.strictEqual(d.crls.length, 1);
    assert.strictEqual(d.hatalar.length, 1);
    assert.strictEqual(P.cscaYukle(path.join(dir, 'gibt-es-nicht')).zertifikate.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Schlüssel mit expliziten EC-Parametern (brainpoolP256r1) wird erkannt', () => {
  const A = require('../src/lib/kimlikCip/asn1');
  const params = require('child_process').execFileSync('openssl', ['ecparam', '-name', 'brainpoolP256r1', '-param_enc', 'explicit', '-outform', 'DER']);
  const k = crypto.generateKeyPairSync('ec', { namedCurve: 'brainpoolP256r1' });
  const benannt = A.liesGanz(k.publicKey.export({ format: 'der', type: 'spki' })).kinder();
  const explizit = A.seq(A.seq(A.oid('1.2.840.10045.2.1'), params), benannt[1].raw);
  const pub = P.oeffentlicherSchluessel(explizit);
  const sig = crypto.sign('sha256', Buffer.from('muster'), k.privateKey);
  assert.ok(P.signaturPruefen({ oid: '1.2.840.10045.4.3.2', params: null }, Buffer.from('muster'), sig, pub));
});

test('Namensabgleich (MRZ ↔ Konto)', () => {
  const { adEslesir, adMaske } = require('../src/routes/kimlikApp')._test;
  const mrz = { soyad: 'OZTURK', adlar: 'AYSE GUL' };
  assert.ok(adEslesir(mrz, ['Ayşe Gül Öztürk']));
  assert.ok(adEslesir(mrz, ['ayşe öztürk']));
  assert.ok(!adEslesir(mrz, ['Mehmet Öztürk']));
  assert.ok(!adEslesir(mrz, ['Ayşe Yılmaz', null]));
  assert.strictEqual(adMaske({ ad: 'burak', soyad: 'özarı' }), 'B*** Ö***');
});

// ── Ablauf über HTTP (eigener Server im Testprozess, Temp-CSCA) ───────────────
async function hesap({ tc = null, ad = 'Ayşe', soyad = 'Testoğlu' } = {}) {
  const z = Date.now() + Math.floor(Math.random() * 1e6);
  const { rows } = await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi) VALUES($1,'!',$2,$3,true) RETURNING id`,
    [`kimlik-app-${z}@test.kapbeni.com`, ad, soyad]);
  const id = rows[0].id; angelegt.push(id);
  // seit 08.12.2026 (NetGSM Stufe 2) verlangt POST /kod eine per SMS bestätigte Nummer → Testnummer als bestätigt markieren
  const tel = '+90559' + String(z).slice(-7);
  await q('UPDATE users SET phone=$2, telefon_dogrulanan=$2, telefon_dogrulama_zamani=NOW() WHERE id=$1', [id, tel]);
  if (tc) {
    const m = require('../src/services/tcDogrulama');
    await q(`UPDATE users SET tc_hmac=$2, tc_maske=$3, tc_dogrulama_durumu='bekliyor', tc_dogrulama_yontemi='algoritma' WHERE id=$1`, [id, m.hmac(tc), m.maske(tc)]);
  }
  return { id, token: await tokenFuer(id) };
}
// eigene Test-IP je Ablauf (X-Real-IP gilt nur von 127.0.0.1), damit die Rate-Limits sich nicht addieren
let testIp = '10.250.0.1';
const neueIp = () => { testIp = `10.250.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`; };
const yerel = async (m, p, o = {}) => {
  const headers = { 'Content-Type': 'application/json', 'X-Real-IP': testIp };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  const r = await fetch(basis + p, { method: m, headers, body: o.body ? JSON.stringify(o.body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test('Ablauf: kod → baslat → dogrula (Konto ohne T.C. → T.C. aus DG1, Name passt, nfc_yuz) → durum', async () => {
  const tc = testTc(Date.now() + 101);
  const s = T.szenario({ art: 'ec', aaArt: 'ec', tc });
  fs.writeFileSync(path.join(tmp, 'TR_test.der'), s.cscaZ.der);
  P.depoYenile();
  neueIp();
  const h = await hesap();

  let r = await yerel('POST', '/kimlik/app/kod', {});
  assert.strictEqual(r.status, 401);
  r = await yerel('POST', '/kimlik/app/kod', { token: h.token });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.kod, /^\d{6}$/);
  assert.ok(new Date(r.body.son) > new Date());
  const kod = r.body.kod;
  const db = (await q('SELECT kod_hash, durum FROM kimlik_app_kodlari WHERE user_id=$1', [h.id])).rows[0];
  assert.notStrictEqual(db.kod_hash, kod); assert.ok(!db.kod_hash.includes(kod)); assert.strictEqual(db.durum, 'acik');

  r = await yerel('GET', '/kimlik/app/durum', { token: h.token });
  assert.strictEqual(r.body.kod.durum, 'acik'); assert.strictEqual(r.body.kimlik_kontrol, null);

  r = await yerel('POST', '/kimlik/app/baslat', { body: { kod: 'abc' } });
  assert.strictEqual(r.status, 400);
  r = await yerel('POST', '/kimlik/app/baslat', { body: { kod } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.oturum, /^[0-9a-f-]{36}$/);
  assert.strictEqual(r.body.ad, 'A*** T***');
  const nonce = Buffer.from(r.body.nonce, 'base64'); assert.strictEqual(nonce.length, 8);
  // Code ist verbraucht
  assert.strictEqual((await yerel('POST', '/kimlik/app/baslat', { body: { kod } })).status, 404);

  const govde = { oturum: r.body.oturum, sod: b64(s.sod), dg1: b64(s.dg1), dg14: b64(s.dg14), dg15: b64(s.dg15),
    aa_imza: b64(s.aaImza(nonce)), ca_sonuc: null, yuz: { canlilik: true, eslesme: true, skor: 0.52, esik: 0.363 }, uygulama: '0.2.0' };
  assert.strictEqual((await yerel('POST', '/kimlik/app/dogrula', { body: { ...govde, sod: null } })).status, 400);
  r = await yerel('POST', '/kimlik/app/dogrula', { body: govde });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.durum, 'dogrulandi', JSON.stringify(r.body.kontroller));
  assert.strictEqual(r.body.rozet, 'Kimliği Doğrulanmış Satıcı');
  assert.deepStrictEqual(r.body.kontroller.map((k) => k.ad), ['Çip verisi değişmemiş', 'Çip imzası', 'Ülke kök sertifikası', 'Klon koruması',
    'Ad soyad hesapla eşleşiyor', 'Kimlik başka hesapta kayıtlı değil', 'Canlılık', 'Yüz eşleşmesi']);
  assert.ok(!JSON.stringify(r.body).includes(tc), 'keine T.C. in der Antwort');

  const u = (await q(`SELECT tc_hmac, tc_maske, tc_dogrulama_durumu, tc_dogrulandi, tc_dogrulama_yontemi, kimlik_kontrol_yontemi, kimlik_kontrol_zamani
    FROM users WHERE id=$1`, [h.id])).rows[0];
  assert.strictEqual(u.tc_dogrulama_durumu, 'dogrulandi'); assert.strictEqual(u.tc_dogrulandi, true);
  assert.strictEqual(u.tc_dogrulama_yontemi, 'nfc_yuz'); assert.strictEqual(u.kimlik_kontrol_yontemi, 'nfc_yuz');
  assert.strictEqual(u.tc_hmac, require('../src/services/tcDogrulama').hmac(tc)); assert.strictEqual(u.tc_maske, '*********' + tc.slice(-2));
  const son = (await q('SELECT * FROM kimlik_app_sonuclari WHERE user_id=$1', [h.id])).rows[0];
  assert.strictEqual(son.aa_turu, 'aa_ecdsa'); assert.strictEqual(son.dsc_sha256, P.zertifikatLies(s.dscZ.der).fingerprint);
  assert.ok(!JSON.stringify(son).includes(tc) && !JSON.stringify(son).includes('TESTOGLU') && !JSON.stringify(son).includes('0.52'), 'keine Rohdaten gespeichert');
  // Oturum ist abgeschlossen
  assert.strictEqual((await yerel('POST', '/kimlik/app/dogrula', { body: govde })).status, 404);

  r = await yerel('GET', '/kimlik/app/durum', { token: h.token });
  assert.strictEqual(r.body.tc_dogrulama_durumu, 'dogrulandi');
  assert.strictEqual(r.body.kimlik_kontrol.rozet, 'Kimliği Doğrulanmış Satıcı');
  assert.strictEqual(r.body.kod, null);
  assert.strictEqual(r.body.son_deneme.durum, 'dogrulandi');

  // öffentliche Felder der laufenden API (gleiche DB): satici-Profil zeigt tc_dogrulandi
  const pub = await api('GET', `/auth/ben`, { token: h.token });
  assert.strictEqual(pub.body.tc_dogrulandi, true);
});

// Fix 07.12.2026: kein Vergleich T.C. Chip ↔ Konto mehr; Pflicht sind Ad soyad und (bireysel) keine Dublette
test('Ablauf: fremde T.C. im Konto + Name passt → dogrulandi (T.C. ersetzt); falscher Name, Dublette, AA/Gesicht fehlt → hatali; Sperre', async () => {
  const H = require('../src/services/tcDogrulama');
  const tc = testTc(Date.now() + 211);
  const s = T.szenario({ art: 'rsa', aaArt: 'rsa', tc });
  fs.writeFileSync(path.join(tmp, 'TR_test2.der'), s.cscaZ.der);
  P.depoYenile();
  neueIp();
  const yuzOk = { canlilik: true, eslesme: true };
  const start = async (h) => {
    const k = await yerel('POST', '/kimlik/app/kod', { token: h.token });
    const b = await yerel('POST', '/kimlik/app/baslat', { body: { kod: k.body.kod } });
    return { oturum: b.body.oturum, nonce: Buffer.from(b.body.nonce, 'base64') };
  };
  const govde = (o, extra = {}) => ({ oturum: o.oturum, sod: b64(s.sod), dg1: b64(s.dg1), dg15: b64(s.dg15), aa_imza: b64(s.aaImza(o.nonce)), yuz: yuzOk, uygulama: '0.5.4', ...extra });
  const satir = async (id) => (await q('SELECT tc_hmac, tc_maske, tc_no_hash, tc_dogrulama_durumu, kimlik_kontrol_yontemi FROM users WHERE id=$1', [id])).rows[0];

  // 1) falscher Name (Konto „Mehmet Yılmaz“) → hatali, T.C. im Konto unverändert
  const andere = testTc(Date.now() + 223);
  const falsch = await hesap({ tc: andere, ad: 'Mehmet', soyad: 'Yılmaz' });
  let o = await start(falsch);
  let r = await yerel('POST', '/kimlik/app/dogrula', { body: govde(o) });
  assert.strictEqual(r.body.durum, 'hatali', JSON.stringify(r.body));
  assert.strictEqual(r.body.kontroller[4].ad, 'Ad soyad hesapla eşleşiyor'); assert.strictEqual(r.body.kontroller[4].ok, false);
  assert.match(r.body.kontroller[4].aciklama, /eşleşmiyor/); assert.match(r.body.hata, /Ad soyad hesapla eşleşiyor/);
  assert.strictEqual(r.body.rozet, null);
  let u = await satir(falsch.id);
  assert.strictEqual(u.tc_hmac, H.hmac(andere)); assert.strictEqual(u.tc_dogrulama_durumu, 'bekliyor');
  // weitere Fehlversuche bis zur Sperre (5): derselbe Oturum nimmt bis dahin erneute Versuche an (App „Tekrar dene“)
  for (let i = 0; i < 4; i++) assert.strictEqual((await yerel('POST', '/kimlik/app/dogrula', { body: govde(o) })).status, 200);
  assert.strictEqual((await yerel('POST', '/kimlik/app/dogrula', { body: govde(o) })).status, 404);
  assert.strictEqual((await q(`SELECT durum FROM kimlik_app_kodlari WHERE oturum=$1`, [o.oturum])).rows[0].durum, 'kilitli');

  // 2) Konto mit fremder T.C. + passender Name: AA fehlt → hatali (Klonschutz Pflicht), Gesicht fehlt → hatali,
  //    dann im selben Oturum mit allem → dogrulandi, T.C. aus dem Chip ersetzt die alte
  neueIp(); // Rate-Limit dogrula (10/10 Min je IP)
  const h = await hesap({ tc: andere });
  o = await start(h);
  r = await yerel('POST', '/kimlik/app/dogrula', { body: govde(o, { aa_imza: null }) });
  assert.strictEqual(r.body.durum, 'hatali'); assert.strictEqual(r.body.kontroller[3].ok, null); assert.match(r.body.hata, /Klon koruması/);
  r = await yerel('POST', '/kimlik/app/dogrula', { body: govde(o, { yuz: null }) });
  assert.strictEqual(r.body.durum, 'hatali'); assert.strictEqual(r.body.kontroller[6].ok, false); assert.match(r.body.hata, /Canlılık/);
  assert.strictEqual(r.body.kontroller[4].ok, true); assert.strictEqual(r.body.kontroller[5].ok, true);
  r = await yerel('POST', '/kimlik/app/dogrula', { body: govde(o) });
  assert.strictEqual(r.body.durum, 'dogrulandi', JSON.stringify(r.body.kontroller));
  assert.strictEqual(r.body.rozet, 'Kimliği Doğrulanmış Satıcı');
  assert.ok(!r.body.kontroller.some((k) => k.ad === 'T.C. hesapla eşleşiyor'));
  u = await satir(h.id);
  assert.strictEqual(u.tc_hmac, H.hmac(tc)); assert.strictEqual(u.tc_maske, H.maske(tc)); assert.strictEqual(u.tc_no_hash, null);
  assert.strictEqual(u.tc_dogrulama_durumu, 'dogrulandi'); assert.strictEqual(u.kimlik_kontrol_yontemi, 'nfc_yuz');

  // 3) Dublette: dieselbe Karte an einem zweiten (bireysel) Konto mit passendem Namen → hatali
  const zweit = await hesap();
  o = await start(zweit);
  r = await yerel('POST', '/kimlik/app/dogrula', { body: govde(o) });
  assert.strictEqual(r.body.durum, 'hatali', JSON.stringify(r.body));
  assert.strictEqual(r.body.kontroller[4].ok, true);
  assert.strictEqual(r.body.kontroller[5].ad, 'Kimlik başka hesapta kayıtlı değil'); assert.strictEqual(r.body.kontroller[5].ok, false);
  assert.match(r.body.hata, /Kimlik başka hesapta kayıtlı değil/);
  u = await satir(zweit.id);
  assert.strictEqual(u.tc_hmac, null); assert.strictEqual(u.kimlik_kontrol_yontemi, null);

  // neuer Code macht offenen ungültig
  const k1 = await yerel('POST', '/kimlik/app/kod', { token: h.token });
  await yerel('POST', '/kimlik/app/kod', { token: h.token });
  assert.strictEqual((await yerel('POST', '/kimlik/app/baslat', { body: { kod: k1.body.kod } })).status, 404);
});

test('Laufende API: Routen erreichbar, ohne CSCA-Test-Zertifikat ehrlich hatali', async () => {
  const h = await hesap();
  let r = await api('POST', '/kimlik/app/kod', { token: h.token });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const b = await api('POST', '/kimlik/app/baslat', { body: { kod: r.body.kod } });
  assert.strictEqual(b.status, 200, JSON.stringify(b.body));
  const tc = testTc(Date.now() + 307);
  const s = T.szenario({ art: 'ec', aaArt: 'ec', tc });
  const nonce = Buffer.from(b.body.nonce, 'base64');
  r = await api('POST', '/kimlik/app/dogrula', { body: { oturum: b.body.oturum, sod: b64(s.sod), dg1: b64(s.dg1), dg14: b64(s.dg14), dg15: b64(s.dg15), aa_imza: b64(s.aaImza(nonce)), yuz: null, uygulama: 'test' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.durum, 'hatali');
  assert.strictEqual(r.body.kontroller[2].ok, false); // Test-CSCA liegt nicht im produktiven Speicher
  assert.strictEqual(r.body.kontroller[0].ok, true); assert.strictEqual(r.body.kontroller[1].ok, true); assert.strictEqual(r.body.kontroller[3].ok, true);
  r = await api('GET', '/kimlik/app/durum', { token: h.token });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.son_deneme.durum, 'hatali');
  assert.strictEqual((await q('SELECT tc_dogrulama_durumu FROM users WHERE id=$1', [h.id])).rows[0].tc_dogrulama_durumu, 'yok');
});

// ════════════════════════════════════════════════════════════════════════════
//  Sitzung 26: alle eMRTD nach ICAO 9303 (TD1/TD2/TD3), Masterliste, fremde Staaten
//  MRZ-Beispiele aus ICAO Doc 9303 Teil 4–6 (Musterperson ERIKSSON ANNA MARIA, Staat UTO) – keine echten Daten.
// ════════════════════════════════════════════════════════════════════════════
const ICAO = {
  td1: 'I<UTOD231458907<<<<<<<<<<<<<<<' + '7408122F1204159UTO<<<<<<<<<<<6' + 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<',
  td2: 'I<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<' + 'D231458907UTO7408122F1204159<<<<<<<6',
  td3: 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<' + 'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
};

test('Sitzung 26 – MRZ TD1/TD2/TD3 (ICAO-Beispiele): Typ, Staat, Nummer, Daten, Name; keine TCKN bei fremden Dokumenten', () => {
  const m1 = D.mrzZerlege(ICAO.td1);
  assert.deepStrictEqual([m1.tur, m1.ulke, m1.kod, m1.belgeNo, m1.dogum, m1.son, m1.uyruk, m1.soyad, m1.adlar, m1.tc],
    ['TD1', 'UTO', 'I', 'D23145890', '740812', '120415', 'UTO', 'ERIKSSON', 'ANNA MARIA', null]);
  const m2 = D.mrzZerlege(ICAO.td2);
  assert.deepStrictEqual([m2.tur, m2.ulke, m2.belgeNo, m2.dogum, m2.son, m2.soyad], ['TD2', 'UTO', 'D23145890', '740812', '120415', 'ERIKSSON']);
  const m3 = D.mrzZerlege(ICAO.td3);
  assert.deepStrictEqual([m3.tur, m3.ulke, m3.kod, m3.belgeNo, m3.dogum, m3.son, m3.adlar, m3.tc], ['TD3', 'UTO', 'P', 'L898902C3', '740812', '120415', 'ANNA MARIA', null]);
  // verlängerte Dokumentnummer (TD1, ICAO Teil 5 Anm.): Prüfziffer „<“, Fortsetzung im optionalen Feld
  const lang = 'I<UTOD23145890<7349<<<<<<<<<<<' + ICAO.td1.slice(30);
  assert.strictEqual(D.mrzZerlege(lang).belgeNo, 'D23145890734');
  // fremde Personennummer mit zufällig gültiger TCKN-Prüfziffer wird nicht als TCKN genommen
  const tc = testTc(Date.now() + 801);
  const fremd = ('P<D<<MUSTERMANN<<ERIKA' + '<'.repeat(44)).slice(0, 44) + ('C01X00T478D<<6408125F2702283' + tc + '<<<40').slice(0, 44);
  assert.strictEqual(D.mrzZerlege(fremd).tc, null);
  assert.strictEqual(D.mrzZerlege(fremd).ulke, 'D');
  // türkischer Pass: TCKN aus der Personennummer
  const tr = ('P<TURTESTOGLU<<AYSE' + '<'.repeat(44)).slice(0, 44) + ('U000000000TUR9001011F3501012' + tc + '<<<00').slice(0, 44);
  assert.strictEqual(D.mrzZerlege(tr).tc, tc);
});

test('Sitzung 26 – Ländercodes MRZ → Zertifikat', () => {
  const U = require('../src/lib/kimlikCip/ulkeler');
  assert.strictEqual(U.a2('D<<'), 'DE'); assert.strictEqual(U.a2('DEU'), 'DE'); assert.strictEqual(U.a2('TUR'), 'TR');
  assert.strictEqual(U.a2('GBR'), 'GB'); assert.strictEqual(U.a2('RKS'), 'KS'); assert.strictEqual(U.a2('UTO'), null);
  assert.strictEqual(U.ulkeAdi('DE'), 'Almanya');
});

test('Sitzung 26 – Kette für fremde Staaten: DE-Ausweis mit DE-CSCA ok, falscher Staat, Staat fehlt → desteklenmiyor', () => {
  const mrz = 'IDD<<T220001293<<<<<<<<<<<<<<<' + '6408125<2702283D<<<<<<<<<<<<<4' + 'MUSTERMANN<<ERIKA<<<<<<<<<<<<<';
  const de = T.szenario({ art: 'ec', aaArt: 'ec', land: 'DE', mrz });
  const nonce = crypto.randomBytes(8);
  const ein = (depo, extra = {}) => D.cipPruefen({ sod: de.sod, dg1: de.dg1, dg14: de.dg14, dg15: de.dg15, aa_imza: de.aaImza(nonce), ...extra }, { nonce, depo });
  let r = ein(depoMit(de.cscaZ));
  assert.strictEqual(r.kontroller.hash.ok, true, r.kontroller.hash.aciklama);
  assert.strictEqual(r.kontroller.csca.ok, true, r.kontroller.csca.aciklama);
  assert.match(r.kontroller.csca.aciklama, /^DE kök sertifikasına/);
  assert.strictEqual(r.land, 'DE'); assert.strictEqual(r.mrz.ulke, 'D'); assert.strictEqual(r.mrz.tc, null);
  assert.strictEqual(r.kontroller.klon.ok, true);
  // nur TR im Speicher → Staat nicht unterstützt
  const tr = T.szenario({ art: 'ec', aaArt: null, tc: testTc(Date.now() + 803) });
  r = ein(depoMit(tr.cscaZ));
  assert.strictEqual(r.kontroller.csca.ok, false); assert.strictEqual(r.desteklenmiyor, true); assert.match(r.kontroller.csca.aciklama, /listede yok/);
  // DE-signiertes Dokument, das in der MRZ „TUR“ als Aussteller nennt → abgelehnt
  const falsch = T.szenario({ art: 'ec', aaArt: null, land: 'DE', tc: testTc(Date.now() + 805) });
  r = D.cipPruefen({ sod: falsch.sod, dg1: falsch.dg1 }, { depo: depoMit(falsch.cscaZ) });
  assert.strictEqual(r.kontroller.csca.ok, false); assert.match(r.kontroller.csca.aciklama, /uyuşmuyor/);
  // Nutzertext für „nicht unterstützt“
  const { sadeAciklama } = require('../src/routes/kimlikApp')._test;
  assert.strictEqual(sadeAciklama({ ad: 'Ülke kök sertifikası', ok: false, detay: 'Bu ülkenin kök sertifikası (CSCA XX) listede yok' }),
    'Bu belge desteklenmiyor, çipli bir kimlik kartı veya pasaport kullanın.');
  assert.strictEqual(sadeAciklama({ ad: 'Ülke kök sertifikası', ok: true }), 'Kimliği veren ülkenin imzası doğrulandı.');
});

test('Sitzung 26 – Masterliste: Signatur + Pin ok, falscher Pin, manipuliert, Loader übernimmt alle Länder', () => {
  const a = T.szenario({ art: 'ec', aaArt: null, land: 'FR', tc: testTc(Date.now() + 807) });
  const b = T.szenario({ art: 'rsa', aaArt: null, land: 'AT', tc: testTc(Date.now() + 809) });
  const ml = T.masterliste({ zertifikate: [a.cscaZ.der, b.cscaZ.der] });
  let r = P.masterlisteLies(ml.der, { pinler: [ml.cscaFp] });
  assert.strictEqual(r.ok, true, r.grund);
  assert.strictEqual(r.zertifikate.length, 3);
  assert.deepStrictEqual(r.ulkeler, { DE: 1, FR: 1, AT: 1 });
  r = P.masterlisteLies(ml.der, { pinler: ['00'.repeat(32)] });
  assert.strictEqual(r.ok, false); assert.match(r.grund, /parmak izleriyle eşleşmiyor/);
  const kaputt = Buffer.from(ml.der); kaputt[kaputt.length - 3] ^= 0x01;
  assert.strictEqual(P.masterlisteLies(kaputt, { pinler: [ml.cscaFp] }).ok, false);
  assert.strictEqual(P.masterlisteLies(Buffer.from('kein cms'), { pinler: [ml.cscaFp] }).ok, false);
  // Loader: Masterlisten-Ordner nimmt alle Länder, TR-Ordner bleibt nur TR
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-ml-lader-'));
  try {
    fs.writeFileSync(path.join(dir, 'FR_x.der'), a.cscaZ.der); fs.writeFileSync(path.join(dir, 'AT_x.der'), b.cscaZ.der);
    const d = P.depoBirlestir(path.join(dir, 'gibt-es-nicht'), dir);
    assert.deepStrictEqual(d.ulkeler, ['AT', 'FR']); assert.strictEqual(d.mlAdet, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Sitzung 26 – echte BSI-Masterliste (falls auf dem Server aktiviert): Prüfung und Umfang', { skip: !fs.existsSync('/var/lib/kapbeni/csca-ml/aktiv/masterliste.json') }, () => {
  const meta = JSON.parse(fs.readFileSync('/var/lib/kapbeni/csca-ml/aktiv/masterliste.json', 'utf8'));
  assert.strictEqual(meta.imza_gecerli, true);
  const d = P.cscaYukle('/var/lib/kapbeni/csca-ml/aktiv', { land: null });
  assert.strictEqual(d.zertifikate.length, meta.sertifika_adedi);
  const laender = new Set(d.zertifikate.map((z) => z.subject.land));
  for (const l of ['DE', 'TR', 'FR', 'AT', 'NL', 'GB', 'UA', 'AZ']) assert.ok(laender.has(l), `${l} fehlt`);
  // Rohdatei erneut prüfen (Signatur + BSI-Pin)
  const roh = fs.readdirSync('/var/lib/kapbeni/csca-ml/indir').sort().reverse()
    .map((t) => path.join('/var/lib/kapbeni/csca-ml/indir', t)).flatMap((t) => fs.readdirSync(t).filter((f) => f.endsWith('.ml')).map((f) => path.join(t, f)))[0];
  if (roh) {
    const r = P.masterlisteLies(fs.readFileSync(roh), { pinler: ['2084aed7a991b3158e63ad750d3dc38bc6c9dcf5958f28d1162f49884e91ada8', '5f28cb692fb346ba2d23674c8778f2810c24a35869e5b517de3abd67d5db20bd'] });
    assert.strictEqual(r.ok, true, r.grund);
  }
});

test('Sitzung 26 – Namensabgleich mit ausgeschriebenen Umlauten, YKN, Geburtsjahr', () => {
  const { adEslesir, yknGecerli, dogumYiliEslesir, belgeHmac, belgeBilgisi } = require('../src/routes/kimlikApp')._test;
  assert.ok(adEslesir({ soyad: 'MUELLER', adlar: 'JOERG' }, ['Jörg Müller']));
  assert.ok(adEslesir({ soyad: 'MULLER', adlar: 'JORG' }, ['Jörg Müller']));
  assert.ok(adEslesir({ soyad: 'STRASSE', adlar: 'ANNA' }, ['Anna Straße']));
  assert.ok(!adEslesir({ soyad: 'MUELLER', adlar: 'JOERG' }, ['Jörg Meier']));
  // YKN: beginnt mit 99, TCKN-Prüfziffern (aus testTc abgeleitet: Stellen 1–9 setzen, Prüfziffern rechnen)
  const pz = (n9) => { const d = n9.split('').map(Number); const t = (d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7]);
    const d10 = ((t % 10) + 10) % 10; const d11 = (d.reduce((x, y) => x + y, 0) + d10) % 10; return n9 + d10 + d11; };
  const ykn = pz('991234567');
  assert.ok(yknGecerli(ykn)); assert.ok(!yknGecerli(ykn.slice(0, 10) + ((Number(ykn[10]) + 1) % 10)));
  // Fix 11: Seed 10000000–89999999, sonst beginnt testTc gelegentlich mit 99 (wackeliger Test)
  assert.ok(!yknGecerli(testTc(10000000 + (Date.now() % 80000000))), 'TCKN ohne 99 ist keine YKN');
  assert.strictEqual(dogumYiliEslesir('740812', 1974), true); assert.strictEqual(dogumYiliEslesir('740812', 1975), false);
  assert.strictEqual(dogumYiliEslesir('740812', null), null);
  assert.match(belgeHmac('D', 'T22000129'), /^[0-9a-f]{64}$/); assert.strictEqual(belgeHmac('D', null), null);
  assert.deepStrictEqual(belgeBilgisi({ tur: 'TD3', ulke: 'D' }, ykn), { kimlik_belge_turu: 'pasaport', kimlik_belge_ulke: 'D', kimlik_no_turu: 'ykn' });
  assert.strictEqual(belgeBilgisi({ tur: 'TD1', ulke: 'D' }, null).kimlik_belge_turu, 'kimlik_karti');
});

test('Sitzung 26 – Ablauf mit deutschem Muster-Ausweis (ohne TCKN, mit YKN) → dogrulandi; Dublette über Dokument; ungültige YKN → hatali', async () => {
  const mrz = 'IDD<<T220001293<<<<<<<<<<<<<<<' + '6408125<2702283D<<<<<<<<<<<<<4' + 'MUSTERMANN<<ERIKA<<<<<<<<<<<<<';
  const de = T.szenario({ art: 'ec', aaArt: 'ec', land: 'DE', mrz });
  fs.writeFileSync(path.join(tmpMl, 'DE_test.der'), de.cscaZ.der);
  P.depoYenile();
  const pz = (n9) => { const d = n9.split('').map(Number); const t = (d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7]);
    const d10 = ((t % 10) + 10) % 10; const d11 = (d.reduce((x, y) => x + y, 0) + d10) % 10; return n9 + d10 + d11; };
  const ykn = pz('99' + String(Date.now()).slice(-7));
  const lauf = async (h, extra = {}) => {
    neueIp();
    let r = await yerel('POST', '/kimlik/app/kod', { token: h.token });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    r = await yerel('POST', '/kimlik/app/baslat', { body: { kod: r.body.kod } });
    const nonce = Buffer.from(r.body.nonce, 'base64');
    return yerel('POST', '/kimlik/app/dogrula', { body: { oturum: r.body.oturum, sod: b64(de.sod), dg1: b64(de.dg1), dg14: b64(de.dg14), dg15: b64(de.dg15),
      aa_imza: b64(de.aaImza(nonce)), yuz: { canlilik: true, eslesme: true, skor: 0.5, esik: 0.363 }, uygulama: '0.8.1', ...extra } });
  };
  // ungültige YKN → hatali
  const h0 = await hesap({ ad: 'Erika', soyad: 'Mustermann' });
  let r = await lauf(h0, { ykn: '99000000000' });
  assert.strictEqual(r.body.durum, 'hatali'); assert.ok(r.body.kontroller.some((k) => k.ad === 'Yabancı kimlik numarası (YKN)' && k.ok === false));
  // gültig mit YKN
  const h = await hesap({ ad: 'Erika', soyad: 'Mustermann' });
  await q('UPDATE users SET dogum_yili=1964 WHERE id=$1', [h.id]);
  r = await lauf(h, { ykn });
  assert.strictEqual(r.body.durum, 'dogrulandi', JSON.stringify(r.body.kontroller));
  assert.ok(r.body.kontroller.some((k) => k.ad === 'Doğum yılı hesapla eşleşiyor' && k.ok === true));
  assert.ok(!JSON.stringify(r.body).includes(ykn));
  const u = (await q('SELECT kimlik_belge_turu, kimlik_belge_ulke, kimlik_no_turu, kimlik_belge_hmac, tc_maske FROM users WHERE id=$1', [h.id])).rows[0];
  assert.deepStrictEqual([u.kimlik_belge_turu, u.kimlik_belge_ulke, u.kimlik_no_turu], ['kimlik_karti', 'D', 'ykn']);
  assert.match(u.kimlik_belge_hmac, /^[0-9a-f]{64}$/); assert.strictEqual(u.tc_maske, '*********' + ykn.slice(-2));
  // gleiches Dokument in einem zweiten Bireysel-Konto ohne YKN → Dublette
  const h2 = await hesap({ ad: 'Erika', soyad: 'Mustermann' });
  r = await lauf(h2);
  assert.strictEqual(r.body.durum, 'hatali'); assert.ok(r.body.kontroller.some((k) => k.ad === 'Kimlik başka hesapta kayıtlı değil' && k.ok === false));
  // falsches Geburtsjahr im Konto → hatali
  const h3 = await hesap({ ad: 'Erika', soyad: 'Mustermann' });
  await q('UPDATE users SET dogum_yili=1990 WHERE id=$1', [h3.id]);
  await q('UPDATE users SET kimlik_belge_hmac=NULL WHERE id=$1', [h.id]);
  r = await lauf(h3);
  assert.strictEqual(r.body.durum, 'hatali'); assert.ok(r.body.kontroller.some((k) => k.ad === 'Doğum yılı hesapla eşleşiyor' && k.ok === false));
  fs.rmSync(path.join(tmpMl, 'DE_test.der')); P.depoYenile();
});

test('Sitzung 27 – im Admin abgeschalteter Staat → desteklenmiyor; andere Staaten unberührt; Tabelle + Cache', async () => {
  const mrz = 'IDD<<T220001293<<<<<<<<<<<<<<<' + '6408125<2702283D<<<<<<<<<<<<<4' + 'MUSTERMANN<<ERIKA<<<<<<<<<<<<<';
  const de = T.szenario({ art: 'ec', aaArt: 'ec', land: 'DE', mrz });
  const nonce = crypto.randomBytes(8);
  const ein = (kapali) => D.cipPruefen({ sod: de.sod, dg1: de.dg1, dg14: de.dg14, dg15: de.dg15, aa_imza: de.aaImza(nonce) }, { nonce, depo: depoMit(de.cscaZ), kapali });
  assert.strictEqual(ein(null).kontroller.csca.ok, true);
  assert.strictEqual(ein(new Set(['FR'])).kontroller.csca.ok, true);
  const r = ein(new Set(['DE']));
  assert.strictEqual(r.kontroller.csca.ok, false); assert.strictEqual(r.desteklenmiyor, true);
  assert.match(r.kontroller.csca.aciklama, /yönetici tarafından kapatıldı/);
  const { sadeAciklama } = require('../src/routes/kimlikApp')._test;
  assert.strictEqual(sadeAciklama({ ad: 'Ülke kök sertifikası', ok: false, detay: r.kontroller.csca.aciklama }),
    'Bu belge desteklenmiyor, çipli bir kimlik kartı veya pasaport kullanın.');
  // Tabelle (Migration 20261224_01) mit einem Testcode, der in keiner Masterliste vorkommt
  const A = require('../src/lib/kimlikCip/ulkeAyar');
  await q("INSERT INTO kimlik_ulke_ayarlari(kod, aktif) VALUES('QQ', false) ON CONFLICT (kod) DO UPDATE SET aktif=false");
  try {
    A.cacheLeeren();
    assert.ok((await A.kapaliUlkeler(q)).has('QQ'));
    await q("UPDATE kimlik_ulke_ayarlari SET aktif=true WHERE kod='QQ'");
    assert.ok((await A.kapaliUlkeler(q)).has('QQ'), 'Cache hält 60 s');
    A.cacheLeeren();
    assert.ok(!(await A.kapaliUlkeler(q)).has('QQ'));
  } finally {
    await q("DELETE FROM kimlik_ulke_ayarlari WHERE kod='QQ'"); A.cacheLeeren();
  }
});
