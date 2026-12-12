// ════════════════════════════════════════════════════════════════════════════
//  Fix 18 (12.12.2026): Kategoriebaum auf Basis der Google Product Taxonomy.
//  Prüft die Migration (Invarianten), 4 Ebenen (Trigger, API, Admin), Übersetzungen in 7 Sprachen,
//  ausgeschlossene Google-Knoten, Prüffälle (inaktiv), Suchwörter, YZ zweistufig (nur Attrappe,
//  keine echten Aufrufe), structured data und das Mode-Merkmal cinsiyet.
//  Testkategorien heißen fix18-test-* und werden weggeräumt.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const srcPool = require('../src/db/pool').pool;
const YK = require('../src/lib/yzKategori');

// Geschützte İlanlar und ihre Kategorie (Stand vor der Migration, 12.12.2026)
const GESCHUETZT = { 824: 15, 825: 15, 849: 137, 850: 143, 851: 263, 852: 137, 853: 681, 854: 321, 860: 138, 861: 138, 866: 141, 867: 281,
  868: 78, 869: 78, 870: 101, 883: 101, 1113: 138, 1114: 138, 1115: 101, 2090: 681, 2091: 322, 2092: 79, 2250: 91, 2251: 114, 2252: 91 };

test.after(async () => {
  YK.attrappeSetzen(null);
  await q("DELETE FROM kategoriler WHERE slug LIKE 'fix18-test-%' AND level = 4");
  await q("DELETE FROM kategoriler WHERE slug LIKE 'fix18-test-%'");
  const { rows: [r] } = await q("SELECT count(*)::int n FROM kategoriler WHERE slug LIKE 'fix18-test-%'");
  assert.strictEqual(r.n, 0, 'aufgeräumt');
  await pool.end(); await srcPool.end().catch(() => {});
});

test('Migration: Bestand unverändert, neue Äste, Zahlen je Ebene', async () => {
  const { rows: g } = await q(`SELECT id, kategori_id FROM ilanlar WHERE id = ANY($1::int[])`, [Object.keys(GESCHUETZT).map(Number)]);
  assert.strictEqual(g.length, 25, 'alle geschützten İlanlar vorhanden');
  for (const r of g) assert.strictEqual(r.kategori_id, GESCHUETZT[r.id], `İlan ${r.id} hat seine Kategorie behalten`);
  // Die 461 bestehenden Kategorien: IDs 1–681 der Altbestand behält Slug/Quelle, keine wurde zu 'google'
  const { rows: [alt] } = await q(`SELECT count(*)::int n, count(*) FILTER (WHERE kaynak='google')::int g FROM kategoriler WHERE id <= 681`);
  assert.strictEqual(alt.g, 0, 'kein Altbestand als google markiert');
  assert.ok(alt.n >= 461, 'Altbestand vollständig');
  const { rows: e } = await q(`SELECT level, count(*)::int n FROM kategoriler GROUP BY level ORDER BY level`);
  const je = Object.fromEntries(e.map((x) => [x.level, x.n]));
  assert.strictEqual(je[1], 20, '18 Hauptkategorien + İş Dünyası & Sanayi + Hizmetler');
  assert.ok(je[2] >= 303 && je[3] >= 1789, `Ebene 2/3: ${je[2]}/${je[3]}`);
  const { rows: neu } = await q(`SELECT slug, kaynak, google_id FROM kategoriler WHERE level=1 AND slug IN ('is-dunyasi-sanayi','hizmetler')`);
  assert.strictEqual(neu.length, 2);
  assert.strictEqual(neu.find((x) => x.slug === 'is-dunyasi-sanayi').google_id, 111);
  assert.strictEqual(neu.find((x) => x.slug === 'hizmetler').google_id, null);
  // Mode: Kadın/Erkek/Çocuk bleibt Ebene 2 unter Giyim
  const { rows: mode } = await q(`SELECT slug FROM kategoriler WHERE ust_id=6 AND slug IN ('kadin-giyim','erkek-giyim','kiz-cocuk','erkek-cocuk') AND aktif`);
  assert.strictEqual(mode.length, 4);
  // Keine İş İlanları / Sahiplendirme / lebende Tiere
  const { rows: [verb] } = await q(`SELECT count(*)::int n FROM kategoriler WHERE slug ~ '(is-ilan|sahiplendir)' OR google_id = 3237`);
  assert.strictEqual(verb.n, 0);
  // Pfad konsistent
  const { rows: [p] } = await q(`SELECT count(*)::int n FROM kategoriler WHERE yol IS NULL OR yol[array_length(yol,1)] <> id OR array_length(yol,1) <> level`);
  assert.strictEqual(p.n, 0, 'yol passt zu id und level');
  const { rows: [z] } = await q(`SELECT count(*)::int n FROM kategoriler k WHERE level > 1 AND yol[array_length(yol,1)-1] IS DISTINCT FROM COALESCE(parent_id, ust_id)`);
  assert.strictEqual(z.n, 0, 'yol passt zu den Eltern');
});

test('4 Ebenen: Trigger, Grenze, API-Baum und Teilbaum-Filter', async () => {
  const { rows: [e3] } = await q(`SELECT id, slug, yol FROM kategoriler WHERE level=3 AND aktif AND kaynak='google' ORDER BY id LIMIT 1`);
  assert.ok(e3, 'Ebene-3-Kategorie gefunden');
  const { rows: [k4] } = await q(`INSERT INTO kategoriler(slug, ad, ust_id, parent_id, aktif, ceviriler, es_anlamlar)
      VALUES('fix18-test-e4','Fix18 Test Ebene 4',$1,$1,true,'{"de":"T4","en":"T4","ar":"T4","ru":"T4","uk":"T4","az":"T4"}'::jsonb, ARRAY['fixonaltitest'])
      RETURNING id, level, yol`, [e3.id]);
  assert.strictEqual(k4.level, 4, 'Ebene vom Trigger gesetzt');
  assert.deepStrictEqual(k4.yol, [...e3.yol, k4.id]);
  await assert.rejects(q(`INSERT INTO kategoriler(slug, ad, ust_id, parent_id) VALUES('fix18-test-e5','x',$1,$1)`, [k4.id]), /4 seviye/);
  const r = await api('GET', '/kategoriler');
  assert.strictEqual(r.status, 200);
  const flach = [];
  for (const a of r.body) for (const b of a.altKategoriler) for (const c of b.detaylar) { if (c.cocuklar) for (const d of c.cocuklar) flach.push([c.slug, d]); }
  const t = flach.find(([, d]) => d.slug === 'fix18-test-e4');
  assert.ok(t, 'Ebene 4 als cocuklar im Baum');
  assert.strictEqual(t[0], e3.slug);
  assert.deepStrictEqual(t[1].es, ['fixonaltitest']);
  // Admin erlaubt Ebene 4 (Quelltext), Website kennt cocuklar
  assert.match(lies(ROOT, 'admin', 'kategori.js'), /level > 4/);
  assert.match(lies(SRC, 'data', 'kategoriAgac.ts'), /cocuklar/);
  assert.match(lies(SRC, 'components', 'SellModal.tsx'), /blick3/);
  assert.match(lies(SRC, 'pages', 'Discover.tsx'), /tief/);
  // Teilbaum-Filter über yol in ilanlar.js / arama.js / meiliSync.js (keine feste k3-Kette mehr)
  for (const f of ['routes/ilanlar.js', 'routes/arama.js', 'lib/meiliSync.js']) assert.match(lies(ROOT, 'api', 'src', f), /yol/);
  assert.doesNotMatch(lies(ROOT, 'api', 'src', 'routes', 'arama.js'), /k3\.slug/);
});

test('Übersetzungen: alle aktiven Kategorien in 7 Sprachen, neue Texte in 6 Sprachdateien', async () => {
  const { rows: [n] } = await q(`SELECT count(*)::int n FROM kategoriler WHERE slug NOT LIKE 'fix18-test-%' AND (ad IS NULL OR ad = '' OR ceviriler IS NULL
      OR NOT (ceviriler ?& ARRAY['de','en','ar','ru','uk','az']) OR EXISTS (SELECT 1 FROM jsonb_each_text(ceviriler) j WHERE j.value = ''))`);
  assert.strictEqual(n.n, 0, 'keine Kategorie ohne vollständige Übersetzung');
  const { rows: [k] } = await q(`SELECT ceviriler FROM kategoriler WHERE id = 165`);
  assert.strictEqual(k.ceviriler.uk, 'Kuba', 'Kuba nachgezogen');
  const tr = lies(SRC, 'components', 'kb', 'KategoriGezgini.tsx') + lies(SRC, 'components', 'SellModal.tsx');
  for (const key of ['+{n} daha', '‹ {kat}']) assert.ok(tr.includes(`'${key}'`), `Schlüssel im Code: ${key}`);
  for (const d of DILLER) {
    const s = lies(SRC, 'i18n', d, 'fix18.ts');
    for (const key of ['+{n} daha', '‹ {kat}']) assert.ok(s.includes(JSON.stringify(key)), `${d}: ${key}`);
  }
  // Eigene Namen: sichtbare Namen der Google-Kategorien sind nicht einfach die Google-Namen
  const { rows: [w] } = await q(`SELECT count(*)::int n, count(*) FILTER (WHERE lower(k.ad) = lower(g.ad->>'tr'))::int gleich
      FROM kategoriler k JOIN google_taksonomi g ON g.id = k.google_id WHERE k.kaynak = 'google'`);
  assert.ok(w.gleich / w.n < 0.05, `höchstens 5 % wortgleich (einfache Grundbegriffe): ${w.gleich}/${w.n}`);
});

test('Ausgeschlossene Google-Knoten fehlen, Prüffälle sind inaktiv', async () => {
  const { rows: [h] } = await q(`SELECT count(*)::int n FROM google_taksonomi WHERE durum = 'haric'`);
  assert.strictEqual(h.n, 81);
  const { rows: [x] } = await q(`SELECT count(*)::int n FROM kategoriler k JOIN google_taksonomi g ON g.id = k.google_id
      WHERE g.durum = 'haric' AND k.kaynak = 'google'`);
  assert.strictEqual(x.n, 0, 'kein ausgeschlossener Knoten angelegt');
  const { rows: kt } = await q(`SELECT id, slug, aktif FROM kategoriler WHERE kontrol`);
  assert.ok(kt.length >= 21, 'Prüffälle markiert');
  assert.ok(kt.every((r) => r.aktif === false), 'alle Prüffälle inaktiv');
  const r = await api('GET', '/kategoriler/flat');
  const sichtbar = new Set(r.body.map((x) => x.slug));
  assert.ok(kt.every((x) => !sichtbar.has(x.slug)), 'Prüffälle nicht in der öffentlichen Liste');
  // Admin protokolliert das Freischalten eines Prüffalls eigens
  assert.match(lies(ROOT, 'admin', 'kategori.js'), /kategori\.kontrol_aktif/);
});

test('Suchwörter mit ASCII-Varianten, Kategorievorschlag über Suchwörter', async () => {
  const { rows: [s] } = await q(`SELECT count(*)::int n, count(*) FILTER (WHERE cardinality(es_anlamlar) > 0)::int mit FROM kategoriler WHERE kaynak = 'google'`);
  assert.strictEqual(s.mit, s.n, 'jede neue Kategorie hat Suchwörter');
  const { rows: [a] } = await q(`SELECT count(*)::int n FROM kategoriler WHERE kaynak = 'google' AND EXISTS (SELECT 1 FROM unnest(es_anlamlar) w WHERE w ~ '[çğıöşü]')
      AND NOT EXISTS (SELECT 1 FROM unnest(es_anlamlar) w WHERE w = translate(w, 'çğıöşü', 'cgiosu') AND w ~ '[a-z]' AND w !~ '[çğıöşü]')`);
  assert.strictEqual(a.n, 0, 'zu jedem Suchwort mit türkischen Buchstaben gibt es eine ASCII-Variante');
  const r = await api('GET', '/arama/oneri?q=fixonaltitest');
  assert.strictEqual(r.status, 200);
  assert.ok((r.body.kategoriAdlari || []).some((k) => k.slug === 'fix18-test-e4'), 'Kategorie über Suchwort gefunden');
});

test('YZ zweistufig: Stufe 1 nur Ebene 1–2, Stufe 2 im Teilbaum; Rückfall auf Stufe 1', async () => {
  const { rows: [grp] } = await q(`SELECT id FROM kategoriler WHERE slug = 'el-aletleri'`);
  const { rows: [kind] } = await q(`SELECT k.id, k.ad FROM kategoriler k WHERE k.ust_id = $1 AND k.aktif ORDER BY k.id LIMIT 1`, [grp.id]);
  const { rows: teil } = await q(`SELECT id FROM kategoriler WHERE yol @> ARRAY[$1::int]`, [grp.id]);
  const teilIds = new Set(teil.map((x) => String(x.id)));
  const aufrufe = [];
  const s1 = { urun_turu: 'Matkap', urun_ceviri: Object.fromEntries(DILLER.map((d) => [d, 'Drill'])), kanit: 'test', urun_guven: 0.95, baslik: 'Matkap',
    marka: '', model: '', adaylar: [{ kategori_id: grp.id, guven: 0.9 }], eksik_ust_id: 0, eksik_ana_ad: '', eksik_alt_ad: '', eksik_guven: 0, yasakli: false, yasakli_grup: '' };
  YK.attrappeSetzen(({ asama, system, content }) => {
    aufrufe.push({ asama, system, text: (content || []).map((c) => c.text || '').join('\n') });
    if (asama === 1) return s1;
    if (asama === 3) return { adaylar: [{ kategori_id: kind.id, guven: 0.93 }], eksik_ust_id: 0, eksik_alt_ad: '', eksik_guven: 0 };
    throw new Error('unerwartet');
  });
  YK.invalidate();
  const r = await YK.tani({ metin: { baslik: 'Akülü matkap' } });
  assert.deepStrictEqual(aufrufe.map((a) => a.asama), [1, 3], 'zwei Stufen');
  const zeilen1 = aufrufe[0].system.split('Kategori listesi (id | yol):\n')[1].split('\n');
  assert.ok(zeilen1.every((z) => z.split(' › ').length <= 2), 'Stufe 1: höchstens Ebene 2');
  const zeilen3 = aufrufe[1].text.split('Kategori listesi (id | yol):\n')[1].split('\n');
  assert.ok(zeilen3.length > 1 && zeilen3.every((z) => teilIds.has(z.split(' | ')[0])), 'Stufe 2: nur der Teilbaum');
  assert.strictEqual(r.kategori && r.kategori.id, kind.id, 'feinste Kategorie aus Stufe 2');
  // Stufe 2 fällt aus → Ergebnis aus Stufe 1
  aufrufe.length = 0;
  YK.attrappeSetzen(({ asama }) => { aufrufe.push({ asama }); if (asama === 1) return s1; throw Object.assign(new Error('zeit'), { kod: 'zaman' }); });
  const r2 = await YK.tani({ metin: { baslik: 'Akülü matkap' } });
  assert.strictEqual(r2.kategori && r2.kategori.id, grp.id, 'Rückfall auf Stufe 1');
  // Stufe 2 nennt eine Kategorie außerhalb des Teilbaums → ignoriert
  YK.attrappeSetzen(({ asama }) => (asama === 1 ? s1 : { adaylar: [{ kategori_id: 1, guven: 0.99 }], eksik_ust_id: 0, eksik_alt_ad: '', eksik_guven: 0 }));
  const r3 = await YK.tani({ metin: { baslik: 'Akülü matkap' } });
  assert.strictEqual(r3.kategori && r3.kategori.id, grp.id, 'fremde Kategorie aus Stufe 2 verworfen');
  YK.attrappeSetzen(null);
});

test('Structured data: google_product_category, Mode-Merkmal cinsiyet', async () => {
  const og = require('../src/routes/og')._test;
  const s = og.jsonLd({ ad: 'Test </script><b>', aciklama: 'x', resim: null, url: 'https://kapbeni.com/ilan/1', fiyat: 100, google: 499 });
  assert.match(s, /"google_product_category","value":"499"/);
  assert.match(s, /"category":"499"/);
  assert.ok(!s.slice(35, -9).includes('<'), 'kein rohes < im JSON-LD');
  const html = og.etiketler({ baslik: 'b', aciklama: 'a', resim: null, url: 'u', tur: 'product', urun: { ad: 'b', url: 'u', fiyat: 0, google: 222 } });
  assert.match(html, /property="product:category" content="222"/);
  const { toDoc } = require('../src/lib/meiliSync');
  const dk = toDoc({ uuid: 'y', baslik: 'Mont', kette: [{ s: 'kiz-cocuk', a: 'Kız Çocuk' }, { s: 'giyim-aksesuar', a: 'Giyim' }], oz_liste: [] });
  assert.strictEqual(dk.oz.cinsiyet, 'Çocuk', 'Kız/Erkek Çocuk → Option Çocuk');
  const ds = toDoc({ uuid: 'z', baslik: 'Mont', kette: [{ s: 'kadin-giyim', a: 'Kadın Giyim' }], oz_liste: [{ a: 'cinsiyet', v: 'Unisex', t: 'secim' }] });
  assert.strictEqual(ds.oz.cinsiyet, 'Unisex', 'gesetztes Merkmal geht vor');
  const d = toDoc({ uuid: 'x', baslik: 'Elbise', kette: [{ s: 'elbise-x', a: 'Elbise' }, { s: 'kadin-giyim', a: 'Kadın Giyim' }, { s: 'giyim-aksesuar', a: 'Giyim' }], oz_liste: [] });
  assert.strictEqual(d.oz.cinsiyet, 'Kadın');
  assert.deepStrictEqual(d.kat, ['elbise-x', 'kadin-giyim', 'giyim-aksesuar']);
  assert.strictEqual(d.ana_kat, 'giyim-aksesuar');
  const { rows: [t] } = await q(`SELECT t.zorunlu, t.tip, (SELECT array_agg(deger ORDER BY sira) FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id) sec
      FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = 6 AND t.alan_adi = 'cinsiyet'`);
  assert.ok(t && t.tip === 'secim' && t.zorunlu === false, 'Filter cinsiyet an Giyim (freiwillig)');
  for (const w of ['Kadın', 'Erkek', 'Çocuk']) assert.ok(t.sec.includes(w), `Option ${w}`);
});
