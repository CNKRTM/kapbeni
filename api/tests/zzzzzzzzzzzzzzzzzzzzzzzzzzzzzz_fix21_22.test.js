// ════════════════════════════════════════════════════════════════════════════
//  Fix 21 + Fix 22 (13.12.2026, GO Burak)
//   Fix 21: Firmendaten Compendus in site_ayarlari, sirket.ts (Rückfall), Footer, Künye, Hakkımızda.
//           Oda unbekannt → leer und Künye-Zeile ausgeblendet. Support-Telefon 0(324) 606 05 23,
//           keine Handynummer, keine 0850-Nummer.
//   Fix 22: „İlanlarımı indir“ – ZIP (ilanlar.json, ilanlar.csv mit BOM, Ordner je İlan mit Fotos),
//           nur eigene Daten, nur angemeldet, 3 je 24 h, kurzlebiger Link, Datei danach gelöscht,
//           admin_log ohne Inhalt, Texte in 7 Sprachen.
//  Schreibt nur für das Testkonto 641 (test_verisi) und räumt alles wieder ab.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { q, pool, api, tokenFuer, bekle } = require('./_hilfe');
const { ZipYazici, zipOku, crc32 } = require('../src/lib/zipYaz');
const DA = require('../src/lib/ilanDisaAktarim');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const BASIS = process.env.TEST_API || 'http://127.0.0.1:3001/api';
const UPLOAD = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const NUTZER = 641;
const FREMD = 642;
const MARKE = `TEST Fix22 Export ${crypto.randomBytes(3).toString('hex')}`;
let ilanId = null; let dateien = []; let tok = null; let tokFremd = null;

async function warteBisFertig(id, token) {
  for (let i = 0; i < 60; i++) {
    const r = await api('GET', `/ilan-disa-aktarim/${id}`, { token });
    if (r.body.durum !== 'hazirlaniyor') return r;
    await bekle(500);
  }
  throw new Error('Export wurde nicht fertig');
}
async function holen(url) {
  const r = await fetch(BASIS.replace(/\/api$/, '') + url);
  return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
}
async function aufraeumenExporte() {
  const { rows } = await q('SELECT dosya FROM ilan_disa_aktarim WHERE user_id = ANY($1)', [[NUTZER, FREMD]]);
  for (const r of rows) if (r.dosya) { try { fs.unlinkSync(path.join(DA.DIZIN(), path.basename(r.dosya))); } catch { /* weg */ } }
  await q('DELETE FROM ilan_disa_aktarim WHERE user_id = ANY($1)', [[NUTZER, FREMD]]);
}

test.before(async () => {
  await aufraeumenExporte();
  tok = await tokenFuer(NUTZER); tokFremd = await tokenFuer(FREMD);
  // Kategorie mit Eigenschaft (Ebene ≥ 2), außerhalb der ausgeblendeten Bereiche
  const { rows: [k] } = await q(`SELECT k.id, t.id tanim_id, t.etiket FROM kategoriler k JOIN kategori_ozellik_tanimlari t ON t.kategori_id=k.id
     WHERE k.aktif AND k.level >= 2 AND NOT (k.yol && (SELECT array_agg(id) FROM kategoriler WHERE slug IN ('araba','motosiklet','diger-araclar','emlak','kiralama')))
     ORDER BY k.id LIMIT 1`);
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, aciklama, fiyat, durum, ilan_durum, sehir, ilce, test_verisi)
     VALUES($1,$2,$3,$4,1234.50,'yeni_gibi','pasif','Mersin','Mezitli',true) RETURNING id`,
    [NUTZER, k.id, MARKE, 'Açıklama; "tırnak" ve\nyeni satır – =1+1']);
  ilanId = i.id;
  await q('INSERT INTO ilan_ozellik_degerleri(ilan_id, tanim_id, deger) VALUES($1,$2,$3)', [ilanId, k.tanim_id, 'Deneme Marka']);
  // zwei Fotos: _lg (mit „Zeichen“ = rot) und _sm (ohne = blau)
  const dir = path.join(UPLOAD, 'ilanlar');
  for (let n = 1; n <= 2; n++) {
    const basis = `f22test-${crypto.randomBytes(6).toString('hex')}`;
    const lg = path.join(dir, `${basis}_lg.webp`); const sm = path.join(dir, `${basis}_sm.webp`);
    await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#cc2222' } }).webp().toFile(lg);
    await sharp({ create: { width: 480, height: 360, channels: 3, background: '#2222cc' } }).webp().toFile(sm);
    dateien.push(lg, sm);
    await q('INSERT INTO ilan_fotograflar(ilan_id, url, sira, ana_foto) VALUES($1,$2,$3,$4)', [ilanId, `/uploads/ilanlar/${basis}_lg.webp`, n, n === 1]);
  }
});

test.after(async () => {
  try {
    await aufraeumenExporte();
    if (ilanId) await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2 AND test_verisi', [ilanId, NUTZER]);
    for (const d of dateien) { try { fs.unlinkSync(d); } catch { /* weg */ } }
  } finally {
    await pool.end();
    await require('../src/db/pool').pool.end().catch(() => {});
  }
});

// ── Fix 21 ──────────────────────────────────────────────────────────────────
test('Fix 21: Firmendaten in site_ayarlari und /api/site/genel, Oda (seit 24.12.2026 bekannt)', async () => {
  const soll = {
    unvan: 'COMPENDUS BİLİŞİM TEKNOLOJİLERİ İTHALAT VE İHRACAT LTD. ŞTİ.', adres: 'Akdeniz Konutları 7, C-Blok, Kat 3, Daire 5',
    postaKodu: '33210', ilce: 'Mezitli', il: 'Mersin', mersis: '0211109430300001', vkn: '2111094303', vergiDairesi: 'İstiklal',
    ticaretSicilNo: '51048', kep: 'compendusbilisimteknolojileri@hs01.kep.tr', eposta: 'info@compendus.com', telefon: '0(324) 606 05 23', odaAdi: 'Mersin Ticaret ve Sanayi Odası',
  };
  const r = await api('GET', '/site/genel');
  assert.strictEqual(r.status, 200);
  for (const [k, v] of Object.entries(soll)) assert.strictEqual(r.body.sirket[k] ?? '', v, k);
  const log = await q(`SELECT 1 FROM admin_log WHERE yol='sistem:migration 20270104_01_fix21_firmendaten'`);
  assert.ok(log.rows.length >= 1, 'admin_log der Migration');
});

test('Fix 21: Rückfall sirket.ts, Footer, Hakkımızda, Künye – keine Handynummer, keine 0850', () => {
  const s = lies('data', 'sirket.ts');
  for (const w of ['2111094303', 'İstiklal', '0211109430300001', '51048', '33210', "0(324) 606 05 23", 'C-Blok, Kat 3, Daire 5', "odaAdi: 'Mersin Ticaret ve Sanayi Odası'"]) assert.ok(s.includes(w), 'sirket.ts: ' + w);
  assert.match(s, /export function telHref/);
  const f = lies('components', 'Footer.tsx');
  for (const w of ['SIRKET.ticaretSicilNo', 'SIRKET.kep', 'SIRKET.mersis', "t('Vergi dairesi')"]) assert.ok(f.includes(w), 'Footer: ' + w);
  assert.match(lies('pages', 'legal', 'hukukMetinleri.ts'), /if \(!SIRKET\.odaAdi\) html = html\.replace/);
  assert.match(lies('pages', 'legal', 'Hakkimizda.tsx'), /SIRKET\.ticaretSicilNo/);
  // Künye-Zeile der Kammer wird ausgeblendet (Muster passt auf kunye.html)
  const kunye = lies('pages', 'legal', 'metinler', 'kunye.html');
  assert.match(kunye, /<tr><th>[^<]*<\/th><td>\{\{odaAdi\}\}<\/td><\/tr>/);
  // nirgends Buraks Handynummer oder eine 0850-Nummer
  const alle = [];
  const lauf = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) lauf(p); else if (/\.(tsx?|html|json)$/.test(e.name)) alle.push(p); } };
  lauf(SRC);
  for (const p of alle) {
    const t = fs.readFileSync(p, 'utf8');
    assert.ok(!/531\s?941\s?48\s?03/.test(t), 'Handynummer in ' + p);
    assert.ok(!/0\s?850\s?\d/.test(t), '0850 in ' + p);
  }
});

test('Fix 21: tel-Link international', () => {
  // Logik von telHref (sirket.ts) nachgebaut geprüft: 0(324) 606 05 23 → tel:+903246060523
  const s = lies('data', 'sirket.ts');
  const body = s.slice(s.indexOf('export function telHref'), s.indexOf('}', s.indexOf('export function telHref')) + 1)
    .replace('export function telHref(tel: string): string', 'function telHref(tel)');
  const f = new Function(body + '; return telHref;')();
  assert.strictEqual(f('0(324) 606 05 23'), 'tel:+903246060523');
  assert.strictEqual(f('+90 324 606 05 23'), 'tel:+903246060523');
});

// ── Fix 22: Bausteine ────────────────────────────────────────────────────────
test('Fix 22: ZIP-Schreiber – UTF-8-Namen, Deflate, CRC, CSV-Schutz', () => {
  const tmp = path.join(require('os').tmpdir(), `f22-${process.pid}.zip`);
  const z = new ZipYazici(tmp);
  z.ekle('ilanlar/1-Çay Bardağı ğüşiöç/foto-01.jpg', Buffer.from([0xff, 0xd8, 1, 2, 3]));
  z.ekle('a.json', JSON.stringify({ x: 'ş'.repeat(500) }), { sikistir: true });
  z.bitir();
  const l = zipOku(fs.readFileSync(tmp)); fs.unlinkSync(tmp);
  assert.deepStrictEqual(l.map((e) => e.ad), ['ilanlar/1-Çay Bardağı ğüşiöç/foto-01.jpg', 'a.json']);
  assert.ok(l.every((e) => e.utf8));
  assert.strictEqual(l[1].yontem, 8);
  assert.strictEqual(JSON.parse(l[1].veri.toString()).x.length, 500);
  assert.strictEqual(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.strictEqual(DA.csvAlan('=SUM(A1)'), "'=SUM(A1)");
  assert.strictEqual(DA.csvAlan('a;b'), '"a;b"');
  assert.strictEqual(DA.dosyaAdi('12-a/b\\c:*?"<>|'), '12-a b c');
});

// ── Fix 22: API ─────────────────────────────────────────────────────────────
test('Fix 22: ohne Anmeldung 401, falscher Token 410', async () => {
  assert.strictEqual((await api('POST', '/ilan-disa-aktarim', { body: {} })).status, 401);
  assert.strictEqual((await api('GET', '/ilan-disa-aktarim/1')).status, 401);
  assert.strictEqual((await holen('/api/ilan-disa-aktarim/indir/' + 'x'.repeat(43))).status, 410);
});

test('Fix 22: Export als ZIP – nur eigene İlanlar, JSON/CSV/Fotos, admin_log ohne Inhalt', async () => {
  const r = await api('POST', '/ilan-disa-aktarim', { token: tok, body: { dil: 'de' } });
  assert.strictEqual(r.status, 202, JSON.stringify(r.body));
  assert.match(r.body.url, /^\/api\/ilan-disa-aktarim\/indir\/[A-Za-z0-9_-]{43}$/);
  // Fremder sieht den Auftrag nicht
  assert.strictEqual((await api('GET', `/ilan-disa-aktarim/${r.body.id}`, { token: tokFremd })).status, 404);
  const d = await warteBisFertig(r.body.id, tok);
  assert.strictEqual(d.body.durum, 'hazir', JSON.stringify(d.body));
  assert.ok(!('url' in d.body), 'Status ohne Token');
  const { rows: [eig] } = await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1', [NUTZER]);
  assert.strictEqual(d.body.ilan_sayisi, eig.n);
  // Token steht nur gehasht in der DB
  const { rows: [z] } = await q('SELECT token_hash, dosya FROM ilan_disa_aktarim WHERE id=$1', [r.body.id]);
  assert.strictEqual(z.token_hash, crypto.createHash('sha256').update(r.body.url.split('/').pop()).digest('hex'));
  assert.ok(fs.existsSync(path.join(DA.DIZIN(), z.dosya)));
  assert.strictEqual((fs.statSync(DA.DIZIN()).mode & 0o077), 0, 'Ordner nur für root');

  const h = await holen(r.body.url);
  assert.strictEqual(h.status, 200);
  assert.strictEqual(h.headers.get('content-type'), 'application/zip');
  assert.match(h.headers.get('content-disposition'), /attachment; filename="kapbeni-ilanlarim-\d{8}\.zip"/);
  assert.match(h.headers.get('cache-control'), /no-store/);
  const l = zipOku(h.buf);
  const namen = l.map((e) => e.ad);
  assert.ok(namen.includes('ilanlar.json') && namen.includes('ilanlar.csv'));
  const json = JSON.parse(l.find((e) => e.ad === 'ilanlar.json').veri.toString('utf8'));
  assert.strictEqual(json.ilan_sayisi, eig.n);
  const mein = json.ilanlar.find((x) => x.baslik === MARKE);
  assert.ok(mein, 'Test-İlan fehlt');
  assert.strictEqual(mein.fiyat, 1234.5); assert.strictEqual(mein.para_birimi, 'TRY');
  assert.strictEqual(mein.urun_durumu, 'Yeni gibi'); assert.strictEqual(mein.il, 'Mersin'); assert.strictEqual(mein.ilce, 'Mezitli');
  assert.strictEqual(mein.durum, 'Yayında değil');
  assert.ok(Array.isArray(mein.kategori_yolu) && mein.kategori_yolu.length >= 2, 'Kategoriepfad');
  assert.ok(Array.isArray(mein.kategori_yolu_dil), 'Kategoriepfad in der Sprache (de)');
  assert.deepStrictEqual(mein.ozellikler.map((o) => o.deger), ['Deneme Marka']);
  assert.strictEqual(mein.aciklama, 'Açıklama; "tırnak" ve\nyeni satır – =1+1');
  assert.ok(mein.olusturma_tarihi && mein.guncelleme_tarihi);
  assert.strictEqual(mein.fotograflar.length, 2);
  for (const f of mein.fotograflar) {
    const gross = l.find((e) => e.ad === f.dosya); const klein = l.find((e) => e.ad === f.filigransiz_dosya);
    assert.ok(gross && klein, 'Fotodateien im ZIP');
    assert.strictEqual(gross.veri[0], 0xff); assert.strictEqual(gross.veri[1], 0xd8);   // JPEG
    assert.strictEqual((await sharp(gross.veri).metadata()).width, 1200);
    assert.strictEqual((await sharp(klein.veri).metadata()).width, 480);
  }
  assert.ok(mein.klasor.startsWith('ilanlar/') && mein.klasor.includes('TEST Fix22 Export'));
  for (const x of json.ilanlar) if (!x.fotograflar.length) assert.strictEqual(x.klasor, null, 'Ordner ohne Fotos');
  // Download wird gezählt (Fix 22.1: auch wenn 'finish' hinter einem Proxy ausbleibt)
  await bekle(300);
  assert.ok((await q('SELECT indirildi_at FROM ilan_disa_aktarim WHERE id=$1', [r.body.id])).rows[0].indirildi_at, 'indirildi_at');
  // keine Fremddaten: keine Felder zu Nachrichten/Teklif/Bewertung/Käufer, keine interne ID
  const roh = JSON.stringify(json);
  for (const verboten of ['"mesaj', '"teklif', '"degerlendirme', '"alici', '"user_id', '"_id', '"_fotolar', '"uuid']) assert.ok(!roh.includes(verboten), verboten);
  const nummern = json.ilanlar.map((x) => x.ilan_no);
  const { rows: fremd } = await q(`SELECT count(*)::int n FROM ilanlar WHERE user_id <> $1 AND (ilan_numarasi::text = ANY($2) OR ilan_no::text = ANY($2))`, [NUTZER, nummern]);
  assert.strictEqual(fremd[0].n, 0, 'fremde İlanlar im Export');
  // CSV: UTF-8 mit BOM, „;“, Kopfzeile, Formelschutz
  const csv = l.find((e) => e.ad === 'ilanlar.csv').veri;
  assert.deepStrictEqual([...csv.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const csvT = csv.toString('utf8');
  assert.ok(csvT.startsWith('\ufeffilan_no;baslik;aciklama;fiyat;para_birimi;kategori_yolu;ozellikler;urun_durumu;il;ilce;olusturma_tarihi;guncelleme_tarihi;durum;foto_sayisi;klasor\r\n'));
  assert.ok(csvT.includes('"Açıklama; ""tırnak"" ve\nyeni satır – =1+1"'));
  assert.ok(csvT.includes(';1234.50;TRY;'));
  // admin_log: nur Zähler, kein Inhalt
  await bekle(300);
  const { rows: log } = await q(`SELECT sonraki::text s, yontem FROM admin_log WHERE olay='ilan.disa_aktarim' AND hedef_id=$1 ORDER BY id DESC LIMIT 1`, [String(NUTZER)]);
  assert.ok(log[0], 'admin_log fehlt'); assert.strictEqual(log[0].yontem, 'MUSTERI');
  assert.ok(!log[0].s.includes('TEST Fix22') && !log[0].s.includes('Açıklama'), 'Inhalt im admin_log');
  const { rows: log2 } = await q(`SELECT sonraki::text s FROM admin_log WHERE olay='ilan.disa_aktarim_indir' AND hedef_id=$1 ORDER BY id DESC LIMIT 1`, [String(NUTZER)]);
  assert.ok(log2[0], 'admin_log Download fehlt');

  // abgelaufen → 410, Aufräumen löscht die Datei
  await q(`UPDATE ilan_disa_aktarim SET son_gecerlilik = now() - interval '1 second' WHERE id=$1`, [r.body.id]);
  assert.strictEqual((await holen(r.body.url)).status, 410);
  await DA.temizle();
  assert.ok(!fs.existsSync(path.join(DA.DIZIN(), z.dosya)), 'Datei nicht gelöscht');
  const { rows: [nach] } = await q('SELECT durum, token_hash, silindi_at FROM ilan_disa_aktarim WHERE id=$1', [r.body.id]);
  assert.strictEqual(nach.durum, 'silindi'); assert.strictEqual(nach.token_hash, null); assert.ok(nach.silindi_at);
  assert.strictEqual((await api('GET', `/ilan-disa-aktarim/${r.body.id}`, { token: tok })).body.durum, 'silindi');
});

test('Fix 22: Rate-Limit 3 je 24 h', async () => {
  await aufraeumenExporte();
  for (let i = 0; i < 3; i++) {
    const r = await api('POST', '/ilan-disa-aktarim', { token: tok, body: {} });
    assert.strictEqual(r.status, 202, `Lauf ${i + 1}: ${JSON.stringify(r.body)}`);
    assert.strictEqual((await warteBisFertig(r.body.id, tok)).body.durum, 'hazir');
  }
  const r4 = await api('POST', '/ilan-disa-aktarim', { token: tok, body: {} });
  assert.strictEqual(r4.status, 429);
  assert.strictEqual(r4.body.kod, 'disa_aktarim_limit');
  assert.ok(r4.body.hata && r4.body.tekrar);
  // anderes Konto ist nicht betroffen
  const f = await api('POST', '/ilan-disa-aktarim', { token: tokFremd, body: {} });
  assert.strictEqual(f.status, 202);
  await warteBisFertig(f.body.id, tokFremd);
  await aufraeumenExporte();
});

test('Fix 22: Mail-Link-Sitzung, Kimlik-Schranke und Oberfläche', () => {
  const gb = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'girisBaglantisi.js'), 'utf8');
  assert.ok(!gb.includes('ilan-disa-aktarim'), 'Link-Sitzung darf nicht exportieren');
  const kz = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'kimlikZorunlu.js'), 'utf8');
  assert.ok(!kz.includes('ilan-disa-aktarim'), 'Export für alle, ohne Kimlik-Pflicht');
  const k = lies('components', 'kb', 'IlanDisaAktar.tsx');
  assert.match(lies('pages', 'Dashboard.tsx'), /<IlanDisaAktar \/>/);
  assert.match(lies('pages', 'Settings.tsx'), /<IlanDisaAktar kompakt \/>/);
  const route = require('../src/routes/ilanDisaAktarim');
  const schluessel = [...k.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]).concat(Object.values(route.METINLER));
  assert.ok(schluessel.includes('İlanlarınızı istediğiniz zaman ücretsiz indirebilir ve başka platformlarda kullanabilirsiniz.'));
  for (const dil of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = fs.readFileSync(path.join(SRC, 'i18n', dil, 'fix22.ts'), 'utf8');
    for (const key of schluessel) assert.ok(s.includes(JSON.stringify(key)), `${dil}: ${key}`);
  }
  const alles = k + Object.values(route.METINLER).join(' ');
  for (const w of ['güvence', 'güvenli ödeme', 'Treuhand', 'Kargo takibi', 'ilan incelenir']) assert.ok(!alles.toLowerCase().includes(w.toLowerCase()), w);
});
