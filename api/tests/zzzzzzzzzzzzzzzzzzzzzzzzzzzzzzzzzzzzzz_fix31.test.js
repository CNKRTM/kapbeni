// ════════════════════════════════════════════════════════════════════════════
//  Fix 31 (Burak 20.12.2026, „Ja, alles beheben“): Befunde aus dem Dreiertest.
//   1 Anfragelimit je Nutzer bzw. IP, Lesen großzügig, 429 mit kod COK_FAZLA_ISTEK + Meldung in 7 Sprachen
//   2 Suite-Daten (suite_verisi) öffentlich nie sichtbar (Listen, Kategorien, Meili-Filter)
//   3 Satıldı-Text, 4 Fehler-Toast, 5 Örnek nur über ornek_vitrin, 6 kein Favori auf Örnek-Detail
//   7 Cloudflare-Purge beim Löschen (nur mit Token), 8 Zustimmung Schritt 5 mit Overlay, 9 AR-Slider, 10 Chat sofort
//  Eigene Daten: Konto 72 (Testkonto), Titel „TEST fix31 …“, Kategorie-Slug „test-fix31-…“; alles wird entfernt.
//  Nie id 1, keine echten Kunden, keine Muster-İlanlar verändert.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { Client } = require('pg');
const { q, pool, api, tokenFuer } = require('./_hilfe');
const o = require('../src/lib/oeffentlich');
const sinir = require('../src/lib/istekSiniri');

const SATICI = 72;
const ROOT = path.join(__dirname, '..', '..');
const SPA = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SPA, ...p), 'utf8');
const ilanIds = [];
const katIds = [];

/** Funktion mit vorübergehend „öffentlicher“ Umgebung (wie pm2, ohne KAPBENI_TEST_INSTANZ) ausführen. */
function oeffentlich(fn) {
  const alt = process.env.KAPBENI_TEST_INSTANZ;
  delete process.env.KAPBENI_TEST_INSTANZ;
  try { return fn(); } finally { if (alt !== undefined) process.env.KAPBENI_TEST_INSTANZ = alt; }
}

test.after(async () => {
  if (ilanIds.length) await q("DELETE FROM ilanlar WHERE id = ANY($1) AND baslik LIKE 'TEST fix31 %'", [ilanIds]);
  if (katIds.length) await q("DELETE FROM kategoriler WHERE id = ANY($1) AND slug LIKE 'test-fix31-%'", [katIds]);
  await pool.end();
});

// ── Punkt 1 ─────────────────────────────────────────────────────────────────
test('Punkt 1: Limit-Schlüssel – angemeldet je Nutzer-Id, sonst IP, ungültiges Token zählt als IP', async () => {
  const token = await tokenFuer(SATICI);
  const ip = () => '203.0.113.7';
  const req = (h = {}) => ({ headers: h });
  oeffentlich(() => {
    assert.strictEqual(sinir.sinirSchluessel(req({ authorization: 'Bearer ' + token }), ip), 'u:' + SATICI);
    assert.strictEqual(sinir.sinirSchluessel(req({ authorization: 'Bearer kaputt.token.x' }), ip), 'ip:203.0.113.7');
    assert.strictEqual(sinir.sinirSchluessel(req(), ip), 'ip:203.0.113.7');
  });
  // Testinstanz: Nutzer + Test-IP (jede Testdatei hat ihre eigene IP)
  const alt = process.env.KAPBENI_TEST_INSTANZ;
  process.env.KAPBENI_TEST_INSTANZ = '1';
  try { assert.strictEqual(sinir.sinirSchluessel(req({ authorization: 'Bearer ' + token }), ip), `u:${SATICI}|203.0.113.7`); }
  finally { if (alt === undefined) delete process.env.KAPBENI_TEST_INSTANZ; else process.env.KAPBENI_TEST_INSTANZ = alt; }
});

test('Punkt 1: Lesen großzügig (mehr als 120 GET je Minute), Schreiben streng mit 429 kod COK_FAZLA_ISTEK', async () => {
  // eigene Test-IP nur für diesen Test (RFC 2544), damit andere Tests nicht mitzählen
  const ipL = `198.19.31.${(process.pid % 200) + 1}`;
  for (let i = 0; i < 130; i++) {
    const r = await api('GET', '/health', { headers: { 'X-Real-IP': ipL } });
    assert.strictEqual(r.status, 200, `GET ${i + 1} ohne 429`);
  }
  const ipS = `198.19.32.${(process.pid % 200) + 1}`;
  let erste429 = null;
  for (let i = 0; i < 125 && !erste429; i++) {
    const r = await api('POST', '/fix31-gibt-es-nicht', { headers: { 'X-Real-IP': ipS }, body: {} });
    if (r.status === 429) erste429 = { n: i + 1, body: r.body };
  }
  assert.ok(erste429, 'schreibend nach 120 gesperrt');
  assert.strictEqual(erste429.n, 121);
  assert.strictEqual(erste429.body.kod, 'COK_FAZLA_ISTEK');
  assert.strictEqual(erste429.body.hata, 'Çok fazla istek, birazdan tekrar dene.');
  // Login & Co. behalten ihre engen Grenzen (Quelltext)
  const idx = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(idx, /'\/api\/auth\/giris', '\/api\/auth\/kayit', '\/api\/auth\/kurumsal-kayit'\][\s\S]{0,80}max: 20/);
  assert.match(idx, /max: 600[\s\S]{0,120}skip: \(req\) => !okuma\(req\)/);
  assert.match(idx, /max: 120[\s\S]{0,120}skip: okuma/);
});

test('Punkt 1: SPA zeigt bei 429 „Çok fazla istek“ mit Tekrar dene, nicht „İlan bulunamadı“', () => {
  const apiTs = lies('api', 'index.ts');
  assert.match(apiTs, /res\.status === 429/);
  assert.match(apiTs, /kb-cok-istek/);
  assert.match(lies('components', 'kb', 'CokIstekUyari.tsx'), /Tekrar dene/);
  assert.match(lies('App.tsx'), /<CokIstekUyari \/>/);
  assert.match(lies('App.tsx'), /cokIstekMi\(e\)\) \{ setIlanCokIstekId\(ziel\)/);
  assert.match(lies('pages', 'Details.tsx'), /if \(cokIstekMi\(e\)\) \{ setCokIstek\(true\); return \}/);
  assert.match(lies('components', 'kb', 'BulunamadiSayfa.tsx'), /tur === 'cok_istek'/);
});

// ── Punkt 2 ─────────────────────────────────────────────────────────────────
test('Punkt 2: Suite-İlanlar und -Kategorien tragen suite_verisi und sind öffentlich nie sichtbar', async () => {
  const { rows: [el] } = await q("SELECT id FROM kategoriler WHERE slug='elektronik'");
  // über die Test-Verbindung (application_name kapbeni-suite) angelegt
  const { rows: [an] } = await q('SHOW application_name');
  assert.match(an.application_name, /^kapbeni-suite/, 'Suite-Verbindung');
  const { rows: [k] } = await q(`INSERT INTO kategoriler(ad, slug, ust_id, parent_id, level, aktif) VALUES('TEST fix31 Kategori', $1, $2, $2, 2, true)
    RETURNING id, suite_verisi`, ['test-fix31-' + Date.now(), el.id]);
  katIds.push(k.id);
  assert.strictEqual(k.suite_verisi, true);
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, aciklama, fiyat, sehir, ilan_durum, yayin_durum, test_verisi)
    VALUES($1,$2,'TEST fix31 suite','TEST fix31',1000,'Ankara','aktif','canli',true) RETURNING id, suite_verisi`, [SATICI, k.id]);
  ilanIds.push(i.id);
  assert.strictEqual(i.suite_verisi, true);
  await q("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/fix31.jpg',0,true)", [i.id]);

  // Testinstanz sieht die Suite-İlan in Listen, die öffentliche Abfrage nicht
  const inListe = async (sql) => (await q(`SELECT 1 FROM ilanlar i WHERE i.id=$1 ${sql}`, [i.id])).rows.length === 1;
  assert.strictEqual(await inListe(o.listeSql('i')), true, 'Testinstanz');
  assert.strictEqual(await inListe(oeffentlich(() => o.listeSql('i'))), false, 'öffentlich ausgeblendet');
  assert.strictEqual(await inListe(oeffentlich(() => o.listeSql('i', { suite: false }))), true, 'Meili-Index führt sie mit Feld suite');

  // Meili-Filter der öffentlichen Suche
  const { filterAus } = require('../src/routes/arama')._intern;
  assert.match(oeffentlich(() => filterAus({})), /suite != true/);
  assert.doesNotMatch(filterAus({}), /suite != true/);
  assert.strictEqual(require('../src/lib/meiliSync').toDoc({ uuid: 'x', suite_verisi: true, kette: [] }).suite, true);

  // Kategorien: Testinstanz (:3911) zeigt sie, die öffentliche API (pm2 :3001) nicht
  const flatTest = await api('GET', `/kategoriler/flat?parent=${el.id}`);
  assert.ok(flatTest.body.some((x) => x.id === k.id), 'Testinstanz sieht Suite-Kategorie');
  const r = await fetch(`http://127.0.0.1:3001/api/kategoriler/flat?parent=${el.id}`);
  const flatOeff = await r.json();
  assert.ok(Array.isArray(flatOeff) && flatOeff.length > 0);
  assert.ok(!flatOeff.some((x) => x.id === k.id), 'öffentliche API blendet Suite-Kategorie aus');
  const baum = await (await fetch('http://127.0.0.1:3001/api/kategoriler')).json();
  assert.ok(!JSON.stringify(baum).includes('"test-fix31-'), 'Kategorie-Baum ohne Suite-Kategorie');
});

test('Punkt 2: normale Verbindungen (pm2) markieren nichts', async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL, application_name: 'kapbeni-api' });
  await c.connect();
  try {
    const { rows: [i] } = await c.query(`INSERT INTO ilanlar(user_id, baslik, fiyat, ilan_durum, test_verisi)
      VALUES($1,'TEST fix31 normal',1,'pasif',true) RETURNING id, suite_verisi`, [SATICI]);
    ilanIds.push(i.id);
    assert.strictEqual(i.suite_verisi, false);
  } finally { await c.end(); }
});

// ── Punkt 3–6, 8–10 (Oberfläche, Quelltext) ─────────────────────────────────
test('Punkt 3: Satıldı-Text überall „bleibt sichtbar, niemand kann schreiben“', () => {
  const neu = 'İlan "Satıldı" etiketiyle görünür kalır; artık kimse bu ilan için mesaj veya teklif gönderemez.';
  assert.ok(lies('pages', 'Dashboard.tsx').includes(neu));
  assert.ok(lies('components', 'kb', 'SatildiSoruKutu.tsx').includes(neu));
  for (const f of ['pages/Dashboard.tsx', 'components/kb/SatildiSoruKutu.tsx', 'components/TeklifAksiyon.tsx', 'pages/Details.tsx'])
    assert.ok(!lies(f).includes('aramalarda görünmez'), f);
});

test('Punkt 4: Fehler-Toast mit Fehlerstil statt grünem Haken', () => {
  const app = lies('App.tsx');
  assert.match(app, /toastArt === 'hata'\s*\?\s*<AlertCircle/);
  assert.match(app, /hataToast\(e\?\.message && \(cokIstekMi\(e\) \|\| .*Sohbet açılamadı/);
  assert.ok(!/showToast\(e\?\.message && \/engellen/.test(app));
});

test('Punkt 5/6: Örnek nur über ornek_vitrin, Örnek-Detail ohne Favori, Şikayet bleibt', () => {
  assert.match(lies('api', 'index.ts'), /ornek: d\.ornek_vitrin === true,/);
  const det = lies('pages', 'Details.tsx');
  assert.match(det, /ornek: data\.ornek_vitrin === true,/);
  assert.ok(!/ornek: (d|data)\.test_verisi === true/.test(det + lies('api', 'index.ts')));
  assert.match(det, /\{!ornekV && \(\s*<button type="button" className=\{`kb-iconbtn/);
  assert.match(det, /İlanı şikayet et/);
});

test('Punkt 8: Zustimmung ohne Links im Label, Texte als Overlay', () => {
  const sell = lies('components', 'SellModal.tsx');
  const label = sell.slice(sell.indexOf('data-f="kural"'), sell.indexOf('</label>', sell.indexOf('data-f="kural"')));
  assert.ok(label.length > 0 && !label.includes('<a '), 'kein Link im Label');
  assert.match(sell, /<HukukOverlay slug=\{hukukSlug\}/);
  assert.match(lies('components', 'kb', 'HukukOverlay.tsx'), /useGeriKapat\(true, onClose/);
  assert.match(lies('pages', 'legal', 'HukukSayfasi.tsx'), /gomulu/);
});

test('Punkt 9: AR-Slider – Pfeile links, Punkte rechts', () => {
  const css = lies('styles', 'kb.css');
  assert.match(css, /\[dir="rtl"\] \.kb-arrows\{right:auto;left:16px\}/);
  assert.match(css, /\[dir="rtl"\] \.kb-dots\{left:auto;right:48px\}/);
});

test('Punkt 10: Chat zeigt die eigene Nachricht sofort, mit Fehlerzustand', () => {
  const m = lies('pages', 'Messages.tsx');
  assert.match(m, /_yerel: true, _bekliyor: true/);
  assert.match(m, /data-testid="mesaj-hata"/);
  assert.match(m, /data-testid="mesaj-gonderiliyor"/);
});

test('Fix 31: neue Texte in allen 6 Sprachdateien (TR = Schlüssel)', () => {
  const tr = Object.keys(require('fs').readFileSync(path.join(SPA, 'i18n', 'de', 'fix31.ts'), 'utf8')
    .match(/^\s+"[^"\\]*(?:\\.[^"\\]*)*":/gm).reduce((a, z) => (a[JSON.parse(z.trim().slice(0, -1))] = 1, a), {}));
  assert.ok(tr.length >= 9);
  for (const k of ['Çok fazla istek, birazdan tekrar dene.', 'Gönderilemedi', 'İlan verme kurallarını ve kullanım koşullarını okudum, kabul ediyorum.'])
    assert.ok(tr.includes(k), k);
  for (const dil of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const d = fs.readFileSync(path.join(SPA, 'i18n', dil, 'fix31.ts'), 'utf8');
    for (const k of tr) assert.ok(d.includes(JSON.stringify(k) + ':'), `${dil}: ${k}`);
    assert.ok(!/güvence|güvenli ödeme/i.test(d));
  }
});

// ── Punkt 7 ─────────────────────────────────────────────────────────────────
test('Punkt 7: Cloudflare-Purge nur mit Token, gezielt je Datei-Adresse', async () => {
  const cdn = require('../src/lib/cdnTemizle');
  const merk = { ...process.env };
  try {
    delete process.env.KAPBENI_CF_ZONE_ID; delete process.env.KAPBENI_CF_PURGE_TOKEN; delete process.env.KAPBENI_CF_API_BASE;
    assert.strictEqual(await cdn.temizle(['ilanlar/x_lg.webp']), 0, 'ohne Token nichts');
    const anfragen = [];
    const srv = http.createServer((req, res) => {
      let b = ''; req.on('data', (d) => { b += d; });
      req.on('end', () => { anfragen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.setHeader('Content-Type', 'application/json'); res.end('{"success":true}'); });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    process.env.KAPBENI_CF_ZONE_ID = 'zone-test';
    process.env.KAPBENI_CF_PURGE_TOKEN = 'token-test';
    process.env.KAPBENI_CF_API_BASE = `http://127.0.0.1:${srv.address().port}`;
    const n = await cdn.temizle(['ilanlar/a_lg.webp', 'ilanlar/a_sm.webp']);
    srv.close();
    assert.strictEqual(n, 6);
    assert.strictEqual(anfragen.length, 1);
    assert.strictEqual(anfragen[0].url, '/zones/zone-test/purge_cache');
    assert.strictEqual(anfragen[0].auth, 'Bearer token-test');
    assert.ok(anfragen[0].body.files.includes('https://kapbeni.com/uploads/ilanlar/a_lg.webp'));
    assert.ok(anfragen[0].body.files.includes('https://test.kapbeni.com/uploads/ilanlar/a_sm.webp'));
  } finally {
    for (const k of ['KAPBENI_CF_ZONE_ID', 'KAPBENI_CF_PURGE_TOKEN', 'KAPBENI_CF_API_BASE']) { if (merk[k] === undefined) delete process.env[k]; else process.env[k] = merk[k]; }
  }
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'medyaDepo.js'), 'utf8'), /require\('\.\/cdnTemizle'\)\.temizle\(liste\)/);
});
