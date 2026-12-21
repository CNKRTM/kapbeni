// v1.64 E2E: Medien wie bei großen Plattformen — WebP, Cache-Header, Spiegel nach R2,
// Fallback aus R2, Löschen überall (İlan, Avatar, 3-Monats-Regel, „Hemen sil“ nach KVKK).
//
// R2 wird durch einen Fake-S3 auf Port 3919 ersetzt, der jede Signatur (SigV4) nachrechnet.
// Der Test-API-Prozess UND dieser Prozess laufen mit MEDYA_R2_TEST (nur Testport, nie live).
// Eigenes Testkonto (test_verisi), räumt Dateien, Zeilen und medya_r2 wieder ab.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { api, tokenFuer, q, pool, BASIS, tcSicher, kimlikSicher } = require('./_hilfe');

const PORT = 3919;
const CFG = { accountId: 'test', accessKeyId: 'AKIDTEST', secretAccessKey: 'geheim-test', bucket: 'kapbeni-medya', endpoint: `http://127.0.0.1:${PORT}` };
process.env.MEDYA_R2_TEST = process.env.MEDYA_R2_TEST || JSON.stringify(CFG);
const medya = require('../src/lib/medyaDepo');
const hesapSilme = require('../src/lib/hesapSilme');
const UP = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const KOK = BASIS.replace(/\/api$/, '');
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');

// ── Fake-S3 ─────────────────────────────────────────────────────────────────
const depo = new Map();   // key -> { body, typ, cache }
let deleteFehler = 0, imzaHatasi = 0;
const server = http.createServer((req, res) => {
  const teile = []; req.on('data', (c) => teile.push(c)); req.on('end', () => {
    const body = Buffer.concat(teile);
    // Signatur nachrechnen
    const auth = req.headers.authorization || '';
    const m = auth.match(/Credential=([^/]+)\/(\d{8})\/auto\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})/);
    const ad = req.headers['x-amz-date'] || '';
    const zaman = new Date(`${ad.slice(0, 4)}-${ad.slice(4, 6)}-${ad.slice(6, 8)}T${ad.slice(9, 11)}:${ad.slice(11, 13)}:${ad.slice(13, 15)}Z`);
    const basliklar = {};
    if (m) for (const h of m[3].split(';')) if (!['host', 'x-amz-date', 'x-amz-content-sha256'].includes(h)) basliklar[h] = req.headers[h];
    const soll = m && medya.imzala({ method: req.method, host: req.headers.host, yol: req.url, erisim: CFG.accessKeyId, gizli: CFG.secretAccessKey,
      zaman, basliklar, govdeHash: sha(body) }).authorization;
    if (!m || m[1] !== CFG.accessKeyId || soll !== auth || req.headers['x-amz-content-sha256'] !== sha(body)) { imzaHatasi++; res.writeHead(403); return res.end('SignatureDoesNotMatch'); }
    const key = decodeURIComponent(req.url.replace(`/${CFG.bucket}/`, ''));
    if (req.method === 'PUT') { depo.set(key, { body, typ: req.headers['content-type'], cache: req.headers['cache-control'] }); res.writeHead(200); return res.end(); }
    if (req.method === 'GET') { const o = depo.get(key); if (!o) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': o.typ }); return res.end(o.body); }
    if (req.method === 'DELETE') { if (deleteFehler > 0) { deleteFehler--; res.writeHead(500); return res.end(); } depo.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(405); res.end();
  });
});

const MAIL = `medya-${Date.now()}@test.kapbeni.com`;
let uid, tok, tcZurueck;
const uuids = [];
async function bekle(fn, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; }
async function foto(farbe) {
  return sharp({ create: { width: 4000, height: 3000, channels: 3, background: farbe } }).jpeg({ quality: 92 }).toBuffer();
}
async function ilanVer(n = 1) {
  const kat = (await q("SELECT id FROM kategoriler WHERE slug='antika'")).rows[0].id;
  const f = new FormData();
  for (const [k, v] of Object.entries({ baslik: 'TEST-MEDYA-R2 bitte ignorieren', aciklama: 'Automatischer Medientest, wird sofort gelöscht.', fiyat: '100',
    kategori_id: String(kat), sehir: 'Aksaray', ilce: 'Merkez', durum: 'kullanilmis' })) f.append(k, v);
  for (let i = 0; i < n; i++) f.append('fotograflar', new Blob([await foto(['#2d6a4f', '#e76f51', '#264653'][i % 3])], { type: 'image/jpeg' }), `handy${i}.jpg`);
  const r = await api('POST', '/ilanlar', { token: tok, form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  uuids.push(r.body.ilan.uuid);
  return r.body.ilan;
}
const dateienVon = (uuid) => fs.readdirSync(path.join(UP, 'ilanlar')).filter((n) => n.startsWith(uuid + '_'));
const r2Von = (uuid) => [...depo.keys()].filter((k) => k.startsWith(`ilanlar/${uuid}_`));

test.before(async () => {
  await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));
  uid = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi) VALUES($1,'!','Medya','Test',true) RETURNING id`, [MAIL])).rows[0].id;
  tcZurueck = await tcSicher(uid);
  await kimlikSicher(uid);   // Kimlik-Pflicht (Paket 26-K); eigenes Konto, wird am Ende gelöscht
  tok = await tokenFuer(uid);
});
test.after(async () => {
  for (const u of uuids) {
    for (const n of dateienVon(u)) fs.rmSync(path.join(UP, 'ilanlar', n), { force: true });
    const a = (await q('DELETE FROM ilan_arsiv WHERE ilan_uuid=$1 RETURNING musteri_no', [u])).rows;
    for (const x of a) if (x.musteri_no) fs.rmSync(path.join(UP, 'archiv', x.musteri_no, u), { recursive: true, force: true });
    await q('DELETE FROM medya_isleri WHERE ilan_uuid=$1', [u]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE uuid=$1', [u]);
  }
  fs.rmSync(path.join(UP, 'avatars', `u${uid}.webp`), { force: true });
  await q('DELETE FROM musteri_olaylari WHERE user_id=$1', [uid]).catch(() => {});
  await tcZurueck?.();
  await q('DELETE FROM users WHERE id=$1 AND test_verisi', [uid]);
  await q('DELETE FROM medya_r2');   // nur Testinhalt (live ist R2 noch aus)
  server.close(); await pool.end();
});

test('SigV4 = offizielles AWS-Beispiel (GET Object)', () => {
  const h = medya.imzala({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', yol: '/test.txt', region: 'us-east-1',
    erisim: 'AKIAIOSFODNN7EXAMPLE', gizli: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', zaman: new Date('2013-05-24T00:00:00Z'),
    basliklar: { range: 'bytes=0-9' }, govdeHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' });
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test('Private Ordner gehen nie nach R2', () => {
  assert.strictEqual(medya.anahtar('/uploads/ilanlar/a_0_lg.webp?v=1'), 'ilanlar/a_0_lg.webp');
  assert.strictEqual(medya.anahtar('/uploads/avatars/u5.webp?v=9'), 'avatars/u5.webp');
  for (const p of ['/uploads/archiv/1/x.webp', '/uploads/belgeler/1/x.pdf', '/uploads/kyc_temp/x.jpg', '/uploads/tmp/x', '/uploads/ilanlar/../belgeler/x', 'https://x.com/y.webp'])
    assert.strictEqual(medya.anahtar(p), null, p);
});

test('İlan ver: Handyfoto 4000×3000 → WebP 1200/480, beide Größen in R2, Cache 1 Jahr / Rand 1 Stunde', async () => {
  const ilan = await ilanVer(2);
  const lokal = dateienVon(ilan.uuid);
  assert.strictEqual(lokal.length, 4, lokal.join());
  assert.ok(await bekle(() => r2Von(ilan.uuid).length === 4), 'alle 4 Dateien in R2: ' + r2Von(ilan.uuid).join());
  for (const k of r2Von(ilan.uuid)) {
    const o = depo.get(k);
    assert.strictEqual(o.typ, 'image/webp'); assert.strictEqual(o.cache, medya.CACHE);
    assert.ok(Buffer.compare(o.body, fs.readFileSync(path.join(UP, k))) === 0, 'R2 = lokale Datei');
  }
  const m = await sharp(path.join(UP, 'ilanlar', lokal.find((n) => n.endsWith('_lg.webp')))).metadata();
  assert.strictEqual(m.format, 'webp'); assert.strictEqual(Math.max(m.width, m.height), 1200);
  assert.ok(fs.statSync(path.join(UP, 'ilanlar', lokal[0])).size < 200 * 1024, 'aus ~MB wird < 200 KB');
  const r = await fetch(`${KOK}/uploads/ilanlar/${lokal[0]}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=31536000, s-maxage=3600, immutable');
  assert.strictEqual(imzaHatasi, 0, 'jede Anfrage korrekt signiert');
  assert.strictEqual((await q("SELECT count(*)::int c FROM medya_r2 WHERE key LIKE $1 AND durum='yuklendi'", [`ilanlar/${ilan.uuid}_%`])).rows[0].c, 4);
});

test('Fehlt die Datei lokal, liefert /uploads sie aus R2', async () => {
  const uuid = uuids[0];
  const name = dateienVon(uuid).find((n) => n.endsWith('_sm.webp'));
  const p = path.join(UP, 'ilanlar', name), weg = p + '.weg';
  const original = fs.readFileSync(p);
  fs.renameSync(p, weg);
  try {
    const r = await fetch(`${KOK}/uploads/ilanlar/${name}`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('x-medya'), 'r2');
    assert.strictEqual(r.headers.get('content-type'), 'image/webp');
    assert.ok(Buffer.compare(Buffer.from(await r.arrayBuffer()), original) === 0);
    assert.strictEqual((await fetch(`${KOK}/uploads/ilanlar/gibt-es-nicht_0_lg.webp`)).status, 404);
    assert.notStrictEqual((await fetch(`${KOK}/uploads/archiv/x/y.webp`)).status, 200);
  } finally { fs.renameSync(weg, p); }
});

test('Profilbild: WebP 400×400 lokal und in R2', async () => {
  const f = new FormData(); f.append('avatar', new Blob([await foto('#8338ec')], { type: 'image/jpeg' }), 'ben.jpg');
  const r = await api('POST', '/users/avatar', { token: tok, form: f });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.avatar_url, new RegExp(`^/uploads/avatars/u${uid}\\.webp\\?v=\\d+$`));
  const m = await sharp(path.join(UP, 'avatars', `u${uid}.webp`)).metadata();
  assert.deepStrictEqual([m.format, m.width, m.height], ['webp', 400, 400]);
  assert.ok(await bekle(() => depo.has(`avatars/u${uid}.webp`)), 'Avatar in R2');
});

test('İlan löschen: Dateien ins private Archiv, aus R2 und /uploads verschwunden', async () => {
  const uuid = uuids[0];
  const r = await api('DELETE', `/ilanlar/${uuid}`, { token: tok });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(dateienVon(uuid).length, 0, 'nicht mehr öffentlich');
  assert.ok(await bekle(() => r2Von(uuid).length === 0), 'aus R2 gelöscht: ' + r2Von(uuid).join());
  const a = (await q('SELECT musteri_no, bilder FROM ilan_arsiv WHERE ilan_uuid=$1', [uuid])).rows[0];
  assert.ok(a && a.bilder.length === 2 && fs.existsSync(path.join(UP, 'archiv', a.bilder[0].arsiv)), 'Archiv (privat, 2 Jahre) hat die Bilder');
  assert.strictEqual((await q('SELECT count(*)::int c FROM medya_r2 WHERE key LIKE $1', [`ilanlar/${uuid}_%`])).rows[0].c, 0);
});

test('3 Monate nicht angemeldet: Bilder BEENDETER İlanlar weg (lokal + R2), laufende bleiben', async () => {
  const beendet = await ilanVer(1), laeuft = await ilanVer(1);
  await bekle(() => r2Von(beendet.uuid).length === 2 && r2Von(laeuft.uuid).length === 2);
  await q("UPDATE ilanlar SET ilan_durum='pasif' WHERE uuid=$1", [beendet.uuid]);
  await q("UPDATE ilanlar SET ilan_durum='aktif' WHERE uuid=$1", [laeuft.uuid]);
  // 89 Tage: noch nichts
  await q("UPDATE users SET son_giris_at=NOW()-INTERVAL '89 days' WHERE id=$1", [uid]);
  assert.strictEqual((await hesapSilme.inaktifMedyaSil({ nurIds: [uid] })).ilanlar, 0);
  await q("UPDATE users SET son_giris_at=NOW()-INTERVAL '100 days' WHERE id=$1", [uid]);
  const s = await hesapSilme.inaktifMedyaSil({ nurIds: [uid] });
  assert.strictEqual(s.ilanlar, 1);
  assert.strictEqual(dateienVon(beendet.uuid).length, 0);
  assert.strictEqual(r2Von(beendet.uuid).length, 0, 'auch aus R2');
  assert.strictEqual((await q('SELECT count(*)::int c FROM ilan_fotograflar f JOIN ilanlar i ON i.id=f.ilan_id WHERE i.uuid=$1', [beendet.uuid])).rows[0].c, 0);
  assert.strictEqual(dateienVon(laeuft.uuid).length, 2, 'laufendes İlan unberührt');
  assert.strictEqual(r2Von(laeuft.uuid).length, 2);
  // Anmeldung setzt die Uhr zurück (authMiddleware, höchstens stündlich)
  await api('GET', '/users/me', { token: tok });
  assert.ok(await bekle(async () => (await q("SELECT son_giris_at > NOW()-INTERVAL '1 minute' AS ok FROM users WHERE id=$1", [uid])).rows[0].ok));
});

test('R2 kurz weg: Löschen wird gemerkt und vom Abgleich nachgeholt; Altbestand wird nachgeladen', async () => {
  const name = `_test_${Date.now()}.webp`;
  fs.writeFileSync(path.join(UP, 'site', name), await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).webp().toBuffer());
  try {
    const e1 = await medya.esitle({ limit: 5000 });
    assert.ok(e1.aktif && depo.has(`site/${name}`), 'Abgleich lädt fehlende Datei hoch');
    deleteFehler = 1;
    await medya.sil(`site/${name}`);
    assert.strictEqual((await q('SELECT durum FROM medya_r2 WHERE key=$1', [`site/${name}`])).rows[0]?.durum, 'silinecek');
    assert.ok(depo.has(`site/${name}`));
    const e2 = await medya.esitle({ limit: 5000 });
    assert.ok(e2.silindi >= 1 && !depo.has(`site/${name}`), 'zweiter Versuch löscht');
    assert.strictEqual((await q('SELECT 1 FROM medya_r2 WHERE key=$1', [`site/${name}`])).rows.length, 0);
  } finally { fs.rmSync(path.join(UP, 'site', name), { force: true }); }
});

test('KVKK „Hemen sil“: falsche Bestätigung 400; sonst sofort anonym, alle Bilder lokal + R2 weg, Token tot', async () => {
  const laeuft = uuids[uuids.length - 1];
  let r = await api('DELETE', '/hesap/sil', { token: tok, body: { hemen: true, onay: 'evet' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'onay');
  assert.strictEqual(dateienVon(laeuft).length, 2, 'nichts gelöscht');
  r = await api('DELETE', '/hesap/sil', { token: tok, body: { hemen: true, onay: 'sil' } });   // klein geschrieben, tr-Großschreibung = SİL
  assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual(r.body.silindi, true);
  const u = (await q('SELECT durum, email, ad, avatar_url, tc_hmac FROM users WHERE id=$1', [uid])).rows[0];
  assert.strictEqual(u.durum, 'silindi'); assert.match(u.email, /@silindi\.kapbeni\.invalid$/);
  assert.strictEqual(u.avatar_url, null); assert.strictEqual(u.tc_hmac, null);
  for (const x of uuids.slice(1)) {
    assert.strictEqual(dateienVon(x).length, 0, 'İlan-Bilder lokal weg ' + x);
    assert.strictEqual(r2Von(x).length, 0, 'İlan-Bilder in R2 weg ' + x);
  }
  assert.ok(!fs.existsSync(path.join(UP, 'avatars', `u${uid}.webp`)), 'Avatar lokal weg');
  assert.ok(!depo.has(`avatars/u${uid}.webp`), 'Avatar in R2 weg');
  const a = (await q("SELECT bilder FROM ilan_arsiv WHERE user_id=$1 AND grund='hesap_kapatildi'", [uid])).rows;
  assert.ok(a.length >= 1 && a.every((x) => x.bilder.length === 0), 'Archiv nur Text, ohne Bilder (kein Beleggrund)');
  assert.strictEqual((await q("SELECT count(*)::int c FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif'", [uid])).rows[0].c, 0);
  assert.strictEqual((await q("SELECT count(*)::int c FROM audit_log WHERE user_id=$1 AND olay='hesap.anonimlestirildi'", [uid])).rows[0].c, 1);
  assert.strictEqual((await api('GET', '/users/me', { token: tok })).status, 401, 'Token ungültig');
  assert.strictEqual(imzaHatasi, 0);
});
