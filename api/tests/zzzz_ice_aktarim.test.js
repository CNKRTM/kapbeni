// Burak 23.12.2026: Händler-Import (CSV/XLSX/XML/ZIP), Händler-API (Schlüssel), Hilfe-Ticket. Eigene Testkonten, alles wird gelöscht.
const test = require('node:test'); const assert = require('node:assert'); const zlib = require('zlib'); const fs = require('fs'); const sharp = require('sharp');
const { q, pool, tokenFuer, kimlikSicher, BASIS } = require('./_hilfe');
const { oku } = require('../src/lib/iceAktarim/oku'); const E = require('../src/lib/iceAktarim/esle'); const { ipErlaubt, bildHolen } = require('../src/lib/iceAktarim/indir');
const { crc32 } = require('../src/lib/zipYaz');
const K = {}, tok = {}; let zurueck, kat;
function zip(d) { const l = [], z = []; let o = 0; for (const [n, i] of Object.entries(d)) { const b = Buffer.from(i), c = zlib.deflateRawSync(b), nb = Buffer.from(n), h = Buffer.alloc(30), e = Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(b), 14); h.writeUInt32LE(c.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(nb.length, 26);
  e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(8, 10); e.writeUInt32LE(crc32(b), 16); e.writeUInt32LE(c.length, 20); e.writeUInt32LE(b.length, 24); e.writeUInt16LE(nb.length, 28); e.writeUInt32LE(o, 42);
  l.push(h, nb, c); z.push(e, nb); o += 30 + nb.length + c.length; } const cd = Buffer.concat(z), n = Buffer.alloc(22); n.writeUInt32LE(0x06054b50, 0); n.writeUInt16LE(z.length / 2, 8); n.writeUInt16LE(z.length / 2, 10); n.writeUInt32LE(cd.length, 12); n.writeUInt32LE(o, 16); return Buffer.concat([...l, cd, n]); }
const foto = async () => sharp(Buffer.from(Array.from({ length: 8 * 8 * 3 }, () => Math.floor(Math.random() * 256))), { raw: { width: 8, height: 8, channels: 3 } }).resize(640, 480, { kernel: 'cubic' }).jpeg().toBuffer();
const ruf = async (t, m, p, body, roh) => { const r = await fetch(BASIS + p, { method: m, headers: { ...(t ? { Authorization: 'Bearer ' + t } : {}), ...(body && !roh ? { 'Content-Type': 'application/json' } : {}), ...(roh === 'bild' ? { 'Content-Type': 'image/jpeg' } : {}) }, body: roh ? body : body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* CSV */ } return { status: r.status, body: j, text }; };
const datei = (wer, b, n) => { const f = new FormData(); f.append('dosya', new Blob([b]), n); return ruf(tok[wer], 'POST', '/magaza/aktarim', f, true); };
const warte = async (id, soll = ['bitti']) => { for (let i = 0; i < 90; i++) { const { rows: [a] } = await q('SELECT durum, mesaj FROM ice_aktarim WHERE id=$1', [id]); if (soll.includes(a.durum) || (soll.includes('warten') && a.mesaj)) return a; await new Promise((r) => setTimeout(r, 1000)); } throw new Error('Import hängt: ' + JSON.stringify((await q('SELECT durum,kod,hata FROM ice_aktarim_satir WHERE aktarim_id=$1', [id])).rows)); };
const zeilen = async (id) => (await q('SELECT * FROM ice_aktarim_satir WHERE aktarim_id=$1 ORDER BY sira', [id])).rows;

test.before(async () => {
  kat = (await q("SELECT id FROM kategoriler WHERE slug='basili-kitap'")).rows[0].id;
  for (const [w, t] of [['f', 'kurumsal'], ['g', 'kurumsal'], ['p', 'bireysel']]) K[w] = (await q(`INSERT INTO users(email,password_hash,ad,soyad,phone,test_verisi,hesap_tipi,firma_adi,created_at) VALUES($1,'!','Test',$2,NULL,true,$3,'TEST İçe Aktarım Ltd.',now()-interval '60 days') RETURNING id`, [`akt-${w}-${Date.now()}@test.kapbeni.com`, 'Akt' + w, t])).rows[0].id;
  zurueck = await kimlikSicher(Object.values(K)); for (const w of Object.keys(K)) tok[w] = await tokenFuer(K[w]);
});
test.after(async () => {
  const l = Object.values(K); const il = (await q('SELECT id, uuid::text u FROM ilanlar WHERE user_id=ANY($1)', [l])).rows;
  for (const { id } of (await q('SELECT id FROM ice_aktarim WHERE user_id=ANY($1)', [l])).rows) fs.rmSync('/var/lib/kapbeni/aktarim/' + id, { recursive: true, force: true });
  for (const id of l) fs.rmSync('/var/lib/kapbeni/aktarim/g' + id, { recursive: true, force: true });
  for (const x of il) { for (const f of fs.readdirSync('/var/www/kapbeni/uploads/ilanlar').filter((n) => n.startsWith(x.u))) fs.rmSync('/var/www/kapbeni/uploads/ilanlar/' + f, { force: true }); await require('../src/lib/meiliSync').deleteListing(x.u).catch(() => {}); }
  await q('DELETE FROM bildirimler WHERE user_id=ANY($1)', [l]); await q('DELETE FROM risk_bayraklari WHERE kullanici_id=ANY($1)', [l]); await q('DELETE FROM support_tickets WHERE user_id=ANY($1)', [l]);
  await q('DELETE FROM ilanlar WHERE user_id=ANY($1)', [l]); if (zurueck) await zurueck(); await q('DELETE FROM users WHERE id=ANY($1) AND test_verisi', [l]);
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

test('Dateien lesen: Trenner, Windows-1254, Varianten, XML-Feed, XLSX, Schutz', () => {
  const s = oku(Buffer.from('Handle,Title,Vendor,Type,Variant SKU,Variant Inventory Qty,Variant Price,Variant Compare At Price,Image Src\nk,Kupa,A,Bardak,K1,3,1299.90,1999,https://x.com/a.jpg\nk,,,,K2,2,1299.90,,https://x.com/b.jpg\n'));
  const m = E.erkenne(s.basliklar), g = E.gruppiere(s.satirlar, m); assert.strictEqual(g.length, 1); const a = E.artikel(g[0].ham, m); assert.strictEqual(a.adet, 5); assert.strictEqual(a.fiyat, 1299.9); assert.strictEqual(a.gorseller.length, 2); assert.deepStrictEqual(a.kategori, ['Bardak']);
  const w = oku(Buffer.from([0xdc, 0x72, 0xfc, 0x6e, 0x20, 0x41, 0x64, 0xfd, 0x3b, 0x46, 0x69, 0x79, 0x61, 0x74, 0x0a, 0x41, 0x3b, 0x35])); assert.deepStrictEqual(w.basliklar, ['Ürün Adı', 'Fiyat']);
  assert.deepStrictEqual(['1.299', '1.299,90', '1,299.90', '₺1.250.000', '49,5'].map((x) => E.preis(x).wert), [1299, 1299.9, 1299.9, 1250000, 49.5]);
  const x = oku(Buffer.from('<rss><channel><item><g:id>1</g:id><g:title>A &amp; B</g:title><g:price>20 TRY</g:price><g:sale_price>15 TRY</g:sale_price><g:condition>new</g:condition></item></channel></rss>')); const xa = E.artikel(x.satirlar[0], E.erkenne(x.basliklar)); assert.strictEqual(xa.baslik, 'A & B'); assert.strictEqual(xa.fiyat, 15); assert.strictEqual(xa.durum, 'sifir');
  const xl = oku(zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="a" sheetId="1" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/sharedStrings.xml': '<sst><si><t>Ürün Adı</t></si><si><t>Stok Kodu</t></si><si><r><t>Kır</t></r><r><t>mızı</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"/><c r="C2"><v>8.69000000001E+12</v></c></row></sheetData></worksheet>' })); assert.strictEqual(xl.satirlar[0]['Ürün Adı'], 'Kırmızı'); assert.strictEqual(xl.satirlar[0]['Stok Kodu'], '8690000000010');
  for (const [b, k] of [['<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><item><a>&x;</a></item>', 'BICIM_ODER_DTD'], ['', 'BOS'], ['%PDF-1.4', 'BICIM']]) assert.throws(() => oku(Buffer.from(b)), (e) => !!e.kod, k);
  assert.throws(() => oku(Buffer.from('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><item><a>&x;</a></item>')), (e) => e.kod === 'XML_DTD');
  assert.throws(() => oku(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), (e) => e.kod === 'XLS_ESKI');
});
test('Bild-Adressen: interne Ziele gesperrt', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '100.96.249.76', '169.254.169.254', '192.168.1.1', '::1', '::ffff:10.0.0.1', 'fd00::1', '64:ff9b::a00:1']) assert.strictEqual(ipErlaubt(ip), false, ip);
  assert.ok(ipErlaubt('8.8.8.8')); for (const u of ['http://localhost:3001/x', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'file:///etc/passwd', 'http://a:b@example.com/']) await assert.rejects(bildHolen(u), (e) => e.kod === 'GORSEL_ADRES', u);
});
test('Nur Firmenkonten; Vorlage offen', async () => {
  assert.strictEqual((await ruf(tok.p, 'GET', '/magaza/ozet')).status, 403); assert.strictEqual((await ruf(null, 'GET', '/magaza/ozet')).status, 401);
  assert.strictEqual((await ruf(tok.f, 'GET', '/magaza/ozet')).status, 200); assert.match((await ruf(null, 'GET', '/magaza/sablon.csv')).text, /sku;baslik/);
});
test('ZIP-Import: Vorschau, Zuordnung merken, Anzeigen, Fehlerliste, erneuter Import aktualisiert', async () => {
  const n = Date.now(); const bau = async (preis, stok) => zip({ 'urunler.csv': `sku;baslik;aciklama;fiyat;adet;durum;marka;gorseller\nA-${n};TEST-AKT Roman bir ${n};Güzel <b>kitap</b>;${preis};${stok};sıfır;;bir.jpg\nB-${n};TEST-AKT Defter iki ${n};Not defteri;50,00;1;sıfır;;iki.jpg\nC-${n};TEST-AKT Fotosuz ${n};x;50;1;sıfır;;\nD-${n};TEST-AKT Stoksuz ${n};x;50;0;sıfır;;bir.jpg\n`, 'foto/bir.jpg': await foto(), 'foto/iki.jpg': await foto() });
  const u = await datei('f', await bau('1.299,90', 7), 'ürünler.zip'); assert.strictEqual(u.status, 201, u.text); const id = u.body.id;
  assert.strictEqual((await ruf(tok.g, 'GET', `/magaza/aktarim/${id}`)).status, 404, 'fremder Import');
  const d = await ruf(tok.f, 'GET', `/magaza/aktarim/${id}`); assert.strictEqual(d.body.ad, 'ürünler.zip'); assert.strictEqual(d.body.onizleme.urun, 4); assert.strictEqual(d.body.onizleme.eksik.gorsel, 1); assert.strictEqual(d.body.onizleme.eksik.sehir, 4);
  assert.strictEqual((await ruf(tok.f, 'POST', `/magaza/aktarim/${id}/baslat`, {})).status, 400, 'Rechte nötig');
  const e = await ruf(tok.f, 'PUT', `/magaza/aktarim/${id}`, { ayar: { sehir: 'Ankara', kategori_map: { '': kat } } }); assert.strictEqual(e.body.onizleme.eksik.sehir, 0, e.text);
  await q(`UPDATE ice_aktarim SET ayar=ayar||'{"sinir_test":true}' WHERE id=$1`, [id]);
  assert.strictEqual((await ruf(tok.f, 'POST', `/magaza/aktarim/${id}/baslat`, { hak_onayi: true })).status, 200); await warte(id);
  const z = await zeilen(id); assert.deepStrictEqual(z.map((x) => [x.sira, x.durum, x.kod]), [[2, 'tamam', null], [3, 'tamam', null], [4, 'hata', 'GORSEL'], [5, 'atlandi', 'STOK_YOK']], JSON.stringify(z.map((x) => x.hata)));
  const il = (await q('SELECT * FROM ilanlar WHERE id=$1', [z[0].ilan_id])).rows[0]; assert.strictEqual(Number(il.fiyat), 1299.9); assert.strictEqual(il.stok_adet, 7); assert.strictEqual(il.sehir, 'Ankara'); assert.strictEqual(il.aciklama, 'Güzel kitap'); assert.strictEqual(il.kategori_id, kat);
  assert.strictEqual((await q('SELECT count(*)::int n FROM ilan_verme_kaydi WHERE user_id=$1 AND toplu', [K.f])).rows[0].n, 2);
  assert.strictEqual((await q("SELECT count(*)::int n FROM bildirimler WHERE user_id=$1 AND tip='ice_aktarim'", [K.f])).rows[0].n, 1);
  assert.match((await ruf(tok.f, 'GET', `/magaza/aktarim/${id}/sonuc.csv`)).text, /GORSEL/);
  const u2 = await datei('f', await bau('999', 3), 'ürünler.zip'); assert.strictEqual(u2.body.hatirlandi, true); await ruf(tok.f, 'POST', `/magaza/aktarim/${u2.body.id}/baslat`, { hak_onayi: true }); await warte(u2.body.id);
  assert.strictEqual((await zeilen(u2.body.id))[0].durum, 'guncellendi'); const n2 = (await q('SELECT fiyat, stok_adet FROM ilanlar WHERE id=$1', [il.id])).rows[0]; assert.strictEqual(Number(n2.fiyat), 999); assert.strictEqual(n2.stok_adet, 3);
  assert.strictEqual((await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1', [K.f])).rows[0].n, 2, 'keine Doppelten');
});
test('Große Fotos: Original wird gleich verkleinert und gelöscht; fertiger oder abgebrochener Import lässt nichts liegen', async () => {
  const n = Date.now(), gross = await sharp(await foto()).resize(4000, 3000).jpeg({ quality: 100 }).toBuffer(); assert.ok(gross.length > 1e6);
  const csv = `sku;baslik;fiyat;durum;sehir;gorseller\nG-${n};TEST-AKT Büyük fotoğraflı roman ${n};70;sıfır;Ankara;g.jpg\n`; const D = '/var/lib/kapbeni/aktarim/';
  const u = await datei('g', zip({ 'a.csv': csv, 'g.jpg': gross }), 'a.zip'); assert.strictEqual(u.status, 201, u.text); const v = D + u.body.id;
  let l = []; for (let i = 0; i < 40; i++) { l = fs.readdirSync(v); if (l.length === 1 && !/\./.test(l[0])) break; await new Promise((r) => setTimeout(r, 500)); }
  assert.strictEqual(l.length, 1); assert.doesNotMatch(l[0], /\./, 'Original noch da'); const m = await sharp(v + '/' + l[0]).metadata(); assert.ok(Math.max(m.width, m.height) <= 1200, `${m.width}`); assert.ok(fs.statSync(v + '/' + l[0]).size < gross.length / 3);
  assert.strictEqual((await ruf(tok.g, 'POST', `/magaza/aktarim/${u.body.id}/iptal`, {})).status, 200); assert.strictEqual(fs.existsSync(v), false);
  const u2 = await datei('g', zip({ 'a.csv': csv, 'g.jpg': gross }), 'a.zip'), id = u2.body.id; await ruf(tok.g, 'PUT', `/magaza/aktarim/${id}`, { ayar: { kategori_map: { '': kat } } }); await ruf(tok.g, 'POST', `/magaza/aktarim/${id}/baslat`, { hak_onayi: true }); await warte(id);
  const [z] = await zeilen(id); assert.strictEqual(z.durum, 'tamam', z.hata); for (let i = 0; i < 20 && fs.existsSync(D + id); i++) await new Promise((r) => setTimeout(r, 250)); assert.strictEqual(fs.existsSync(D + id), false);
  const { rows: [b] } = await q('SELECT url FROM ilan_fotograflar WHERE ilan_id=$1', [z.ilan_id]); const mm = await sharp('/var/www/kapbeni' + b.url).metadata(); assert.ok(mm.width <= 1200);
});
test('Stundengrenze: Import wartet und macht selbst weiter; keine Tempo-Bremse', async () => {
  const n = Date.now(); const { gunKurumsal, saatKurumsal } = await require('../src/lib/siteAyar').ilanSinirAyar(q); assert.ok(gunKurumsal > saatKurumsal);
  await q('INSERT INTO ilan_verme_kaydi(user_id, toplu, olusturma) SELECT $1, true, now()-interval \'2 minutes\' FROM generate_series(1,$2::int)', [K.p, 1]);
  const { rows: [z] } = await q('SELECT count(*)::int n FROM ilan_verme_kaydi WHERE user_id=$1', [K.f]);
  await q('INSERT INTO ilan_verme_kaydi(user_id, toplu, olusturma) SELECT $1, true, now()-interval \'2 minutes\' FROM generate_series(1,$2::int)', [K.f, saatKurumsal - z.n]);
  const u = await datei('f', zip({ 'a.csv': `sku;baslik;fiyat;durum;sehir;gorseller\nW-${n};TEST-AKT Bekleyen roman ${n};70;sıfır;Ankara;w.jpg\n`, 'w.jpg': await foto() }), 'a.zip'); const id = u.body.id;
  await ruf(tok.f, 'PUT', `/magaza/aktarim/${id}`, { ayar: { kategori_map: { '': kat } } }); await q(`UPDATE ice_aktarim SET ayar=ayar||'{"sinir_test":true}' WHERE id=$1`, [id]);
  await ruf(tok.f, 'POST', `/magaza/aktarim/${id}/baslat`, { hak_onayi: true }); const w = await warte(id, ['bitti', 'warten']); assert.strictEqual(w.mesaj, 'ILAN_SAAT_SINIRI'); assert.strictEqual((await zeilen(id))[0].durum, 'bekliyor');
  await q('DELETE FROM ilan_verme_kaydi WHERE user_id=$1', [K.f]); await q(`UPDATE ice_aktarim SET tekrar_at=now() WHERE id=$1`, [id]); await warte(id); assert.strictEqual((await zeilen(id))[0].durum, 'tamam');
});
test('Fehlende Kategorie wird angelegt, in 7 Sprachen, und nur einmal', async () => {
  const n = Array.from({ length: 6 }, () => 'abcdefghijklmnop'[Math.floor(Math.random() * 16)]).join(''), ad = 'Qxakt' + n, C = Object.fromEntries(['de', 'en', 'ar', 'ru', 'uk', 'az'].map((d) => [d, ad + ' ' + d])); const yzk = require('../src/lib/yzKategori'), motor = require('../src/lib/iceAktarim/motor');
  const ust = (await q('SELECT COALESCE(parent_id, ust_id) i FROM kategoriler WHERE id=$1', [kat])).rows[0].i; let rufe = 0;
  yzk.attrappeSetzen(async ({ asama }) => { rufe++; return asama === 1 ? { urun_turu: ad, urun_ceviri: C, kanit: 'başlık', urun_guven: 0.95, baslik: ad, marka: '', model: '', adaylar: [], eksik_ust_id: ust, eksik_ana_ad: '', eksik_alt_ad: ad, eksik_guven: 0.95, yasakli: false, yasakli_grup: '' }
    : { ana_ayni_id: 0, alt_ayni_id: 0, ana_uygun: true, alt_uygun: true, ana_ceviri: C, alt_ceviri: C }; });
  try {
    const { rows: [akt] } = await q(`INSERT INTO ice_aktarim(user_id, ad, kaynak, durum, basliklar, eslestirme, ayar, test_instanz) VALUES($1,'TEST-Kategorie','dosya','taslak','[]','{}','{}',true) RETURNING *`, [K.g]);
    const a = (i) => ({ baslik: `${ad} ürünü ${i}`, aciklama: ad, marka: '', model: '', kategori: ['Özel', ad] });
    const eins = await motor.kategori(a(1), akt), nach = rufe, zwei = await motor.kategori(a(2), akt); akt.ayar = {}; const drei = await motor.kategori(a(3), akt);
    assert.ok(eins); assert.strictEqual(zwei, eins); assert.strictEqual(drei, eins, 'vorhandener Name wird wiedergefunden'); assert.strictEqual(rufe, nach, 'keine weiteren KI-Aufrufe');
    const k = (await q('SELECT id, COALESCE(parent_id, ust_id) ust, ceviriler c FROM kategoriler WHERE ad=$1', [ad])).rows; assert.strictEqual(k.length, 1); assert.strictEqual(k[0].ust, ust); for (const d of Object.keys(C)) assert.ok(k[0].c[d], 'Übersetzung ' + d);
    assert.strictEqual((await q("SELECT count(*)::int n FROM yz_kategori_onerileri WHERE kategori_id=$1 AND kaynak='aktarim'", [eins])).rows[0].n, 1);
  } finally {
    yzk.attrappeSetzen(null); const i = (await q("SELECT id FROM kategoriler WHERE ad=$1 AND ad LIKE 'Qxakt%'", [ad])).rows.map((r) => r.id);
    await q("DELETE FROM yz_taksonomi WHERE kaynak='yz' AND canli_kategori_id=ANY($1)", [i]); await q('DELETE FROM yz_kategori_onerileri WHERE kategori_id=ANY($1) OR ad=$2', [i, ad]); await q('DELETE FROM kategoriler WHERE id=ANY($1)', [i]);
  }
});
test('Kategoriesuche der Händler-API: passende zuerst, gebeugte Wörter, Seiten', async () => {
  const k = await require('../src/lib/iceAktarim/anahtar').anlegen(K.g, 'TEST-Suche'); const h = { Authorization: 'Bearer ' + (k.anahtar || k) };
  const ara = async (x) => { const r = await fetch(`${BASIS}/magaza/v1/kategoriler?${new URLSearchParams(x)}`, { headers: h }); assert.strictEqual(r.status, 200); return r.json(); };
  assert.ok((await ara({ ara: 'çalışma masası' })).kategoriler.slice(0, 5).some((x) => /Masa/.test(x.yol))); assert.ok(/Perde/.test((await ara({ ara: 'perde' })).kategoriler[0].yol));
  assert.strictEqual((await ara({ ara: 'zzqqxx' })).toplam, 0); const a = await ara({ ara: 'aksesuar' }); assert.ok(a.toplam >= a.kategoriler.length && a.kategoriler.length <= 50);
});
test('Neustart mitten im Import: angefangene Zeile läuft weiter, keine doppelte Anzeige', async () => {
  const n = Date.now(), u = await datei('g', zip({ 'a.csv': `sku;baslik;fiyat;durum;sehir;gorseller\nN-${n};TEST-AKT Yarım kalan roman ${n};70;sıfır;Ankara;n.jpg\n`, 'n.jpg': await foto() }), 'a.zip'); const id = u.body.id;
  await ruf(tok.g, 'PUT', `/magaza/aktarim/${id}`, { ayar: { kategori_map: { '': kat } } }); await ruf(tok.g, 'POST', `/magaza/aktarim/${id}/baslat`, { hak_onayi: true }); await warte(id); assert.strictEqual((await zeilen(id))[0].durum, 'tamam');
  // Absturz nach dem Anlegen, vor dem Vermerk: Zeile noch einmal offen
  await q("UPDATE ice_aktarim_satir SET durum='bekliyor', ilan_id=NULL WHERE aktarim_id=$1", [id]); await q("UPDATE ice_aktarim SET durum='isleniyor', bitis_at=NULL WHERE id=$1", [id]); await warte(id);
  assert.strictEqual((await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2', [K.g, `%${n}%`])).rows[0].n, 1);
});
test('API mit Schlüssel: Agentenweg, Prüfung, Preis/Stok, Widerruf', async () => {
  const k = await ruf(tok.g, 'POST', '/magaza/anahtar', { ad: 'Test' }); assert.strictEqual(k.status, 201); const s = k.body.anahtar; assert.match(s, /^kbm_/);
  assert.strictEqual((await q('SELECT count(*)::int n FROM firma_api_anahtar WHERE hash=$1 OR onek=$1', [s])).rows[0].n, 0, 'nie im Klartext'); assert.ok(!(await ruf(tok.g, 'GET', '/magaza/anahtar')).text.includes(s));
  const spec = await ruf(null, 'GET', '/magaza/v1/openapi.json'); assert.strictEqual(spec.body.openapi, '3.1.0'); assert.strictEqual((await ruf(null, 'GET', '/magaza/v1/hesap')).status, 401); assert.strictEqual((await ruf(s, 'GET', '/magaza/v1/hesap')).body.magaza, 'TEST İçe Aktarım Ltd.');
  assert.strictEqual((await ruf(s, 'GET', '/ilanlar/benim')).status, 401, 'Schlüssel gilt nur für die Händler-API');
  const g = await ruf(s, 'POST', '/magaza/v1/gorseller', await foto(), 'bild'); assert.strictEqual(g.status, 201, g.text); assert.strictEqual((await ruf(s, 'POST', '/magaza/v1/gorseller', Buffer.from('kein bild, nur text'), 'bild')).status, 400);
  const sku = 'API-' + Date.now(); const f = await ruf(s, 'POST', '/magaza/v1/urunler', { hak_onayi: true, urunler: [{ sku, baslik: 'x' }] }); assert.strictEqual(f.status, 400); assert.ok(f.body.hatalar.length >= 4);
  const p = await ruf(s, 'POST', '/magaza/v1/urunler', { hak_onayi: true, varsayilan: { sehir: 'İzmir', durum: 'sifir' }, urunler: [{ sku, baslik: 'TEST-AKT API roman ' + sku, fiyat: 120.5, adet: 4, kategori_id: kat, gorseller: [g.body.gorsel] }, { sku: sku + 'x', baslik: 'TEST-AKT kaçak yol ' + sku, fiyat: 10, kategori_id: kat, gorseller: ['http://127.0.0.1:3911/api/health'] }] });
  assert.strictEqual(p.status, 202, p.text); await warte(p.body.aktarim_id); const r = await ruf(s, 'GET', '/magaza/v1/aktarim/' + p.body.aktarim_id); assert.strictEqual(r.body.satirlar[0].durum, 'tamam', r.text); assert.strictEqual(r.body.satirlar[1].kod, 'GORSEL_ADRES');
  const c = await ruf(s, 'PATCH', '/magaza/v1/urunler/' + sku, { adet: 0 }); assert.strictEqual(c.status, 202, c.text); await warte(c.body.aktarim_id); const l = await ruf(s, 'GET', '/magaza/v1/urunler'); assert.strictEqual(l.body.urunler[0].durum, 'pasif'); assert.strictEqual(l.body.urunler[0].fiyat, 120.5);
  assert.strictEqual((await ruf(tok.f, 'DELETE', '/magaza/anahtar/' + k.body.id)).status, 404); assert.strictEqual((await ruf(tok.g, 'DELETE', '/magaza/anahtar/' + k.body.id)).status, 200); assert.strictEqual((await ruf(s, 'GET', '/magaza/v1/hesap')).status, 401);
});
test('Hilfe-Ticket: gespeichert, Schlüssel geschwärzt, Mail enthält alles', async () => {
  const { rows: [a] } = await q('SELECT id FROM ice_aktarim WHERE user_id=$1 ORDER BY id LIMIT 1', [K.f]);
  assert.strictEqual((await ruf(tok.f, 'POST', '/magaza/destek', { mesaj: 'Yardım lazım', geri_arama: true })).status, 400);
  const r = await ruf(tok.f, 'POST', '/magaza/destek', { mesaj: 'Olmuyor, anahtar kbm_abcdefghijk1234567 şifre: gizli99', telefon: '0212 555 44 33', geri_arama: true, uzaktan: true, zaman: '10-12', aktarim_id: a.id }); assert.strictEqual(r.status, 201, r.text);
  const { rows: [t] } = await q('SELECT * FROM support_tickets WHERE ticket_no=$1', [r.body.ticket_no]); assert.ok(!/abcdefghijk|gizli99/.test(t.mesaj)); assert.strictEqual(t.telefon, '02125554433'); assert.strictEqual(t.ek.aktarim.id, a.id); assert.ok(t.ek.aktarim.hatalar.length >= 1);
  const M = require('../src/routes/magaza'); const h = M.postaYaz({ no: 'T1', firma: '<b>x', telefon: '0212', geri_arama: true, uzaktan: true, konu: 'k', mesaj: 'm', aktarim: { ...t.ek.aktarim } }); assert.ok(h.includes('&lt;b&gt;x') && h.includes('GORSEL') && h.includes('Evet, aranmak istiyor')); assert.strictEqual(M.DESTEK_POSTA, 'info@compendus.com');
});
