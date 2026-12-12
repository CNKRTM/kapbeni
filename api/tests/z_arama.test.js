// ════════════════════════════════════════════════════════════════════════════
//  Stufe B (07, 02.12.2026): Suche über Meilisearch, Facetten, Sichtbarkeit, Index-Sync.
//  - Türkisch falten, Synonyme, Tippfehler („ifone“ → iPhone, „kiralik daire“)
//  - Facetten mit Zählern (disjunktiv), Seiten, Sortierung, Postgres-Rückfall
//  - Index folgt Anlegen/Status/Sperre (syncListing entscheidet selbst)
//  - arama_log ohne Personendaten, kayitli_aramalar mit filtreler
//  Nur Testkonto Elif (test_verisi), eigene Testinserate „Zzb…“, alles wird entfernt.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
// Fix 20: Bereiche Araç/Emlak/Kiralama sind standardmäßig ausgeblendet – für diese Datei einblenden, danach Vorher-Zustand
let _bereichZurueck = null;
test.before(async () => { _bereichZurueck = await require('./_hilfe').bereicheAc(); });
test.after(async () => { if (_bereichZurueck) await _bereichZurueck(); });
const assert = require('node:assert');
const { api, tokenFuer, q, pool, kimlikSicher } = require('./_hilfe');
const { falten, logBegriff } = require('../src/lib/aramaMetin');
const meiliSync = require('../src/lib/meiliSync');
const intern = require('../src/routes/arama')._intern;

let SATICI, token, kimlikZurueck;
const ilanlar = [];
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const MARKE = 'zzbtest' + Date.now().toString(36);

async function ilanAnlegen({ baslik, kategoriSlug, fiyat, sehir = 'İstanbul', ilce = 'Kadıköy', durum = 'kullanilmis', oz = {} }) {
  const k = (await q('SELECT id FROM kategoriler WHERE slug=$1', [kategoriSlug])).rows[0];
  const i = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik)
    VALUES($1,$2,$3,$4,$5,$6,'aktif',$7,$8,false,false) RETURNING id, uuid`,
    [SATICI, k.id, baslik, `Stufe-B-Test ${MARKE}, wird sofort entfernt.`, fiyat, durum, sehir, ilce])).rows[0];
  for (const [alan, wert] of Object.entries(oz)) {
    const t = (await q(`WITH RECURSIVE z AS (SELECT id, ust_id FROM kategoriler WHERE id=$1 UNION ALL SELECT c.id, c.ust_id FROM kategoriler c JOIN z ON c.id=z.ust_id)
      SELECT t.id FROM kategori_ozellik_tanimlari t JOIN z ON z.id=t.kategori_id WHERE t.alan_adi=$2 LIMIT 1`, [k.id, alan])).rows[0];
    if (t) await q('INSERT INTO ilan_ozellik_degerleri(ilan_id,tanim_id,deger) VALUES($1,$2,$3)', [i.id, t.id, String(wert)]);
  }
  ilanlar.push(i);
  await meiliSync.syncListing(String(i.uuid));
  return i;
}
/** Warten, bis Meili die Aufgaben abgearbeitet hat (Index ist asynchron). */
async function meiliFertig() {
  const { meili } = require('../src/lib/meili');
  for (let n = 0; n < 40; n++) {
    const t = await meili('GET', '/tasks?indexUids=ilanlar&statuses=enqueued,processing&limit=1');
    if (!t.results || !t.results.length) return;
    await warte(250);
  }
}

test.before(async () => {
  SATICI = (await q("SELECT id FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0].id;
  assert.ok(SATICI && SATICI !== 1);
  // Kimlik-Pflicht (Paket 26-K): Verkäuferin für den Lauf geprüft (sonst nicht öffentlich/kein Speichern), danach exakt zurück
  kimlikZurueck = await kimlikSicher(SATICI);
  token = await tokenFuer(SATICI);
  await meiliSync.einstellungenSetzen();
  await ilanAnlegen({ baslik: `iPhone 13 ${MARKE} 128GB`, kategoriSlug: 'telefon', fiyat: 21000, durum: 'yeni_gibi' });
  await ilanAnlegen({ baslik: `Samsung Galaxy ${MARKE}`, kategoriSlug: 'telefon', fiyat: 9000, sehir: 'Ankara', ilce: 'Çankaya' });
  await ilanAnlegen({ baslik: `Kiralık ${MARKE} 3+1 Daire Moda`, kategoriSlug: 'emlak-konut-kiralik-daire', fiyat: 35000, durum: null,
    oz: { ilan_tipi: 'Kiralık', oda_sayisi: '3+1', m2_brut: '120' } });
  await ilanAnlegen({ baslik: `Satılık ${MARKE} 2+1 Daire`, kategoriSlug: 'emlak-konut-satilik-daire', fiyat: 4500000, durum: null,
    oz: { ilan_tipi: 'Satılık', oda_sayisi: '2+1', m2_brut: '90' } });
  await meiliFertig();
});

test.after(async () => {
  try {
    for (const i of ilanlar) {
      await meiliSync.deleteListing(String(i.uuid));
      await q('DELETE FROM ilan_ozellik_degerleri WHERE ilan_id=$1', [i.id]);
      await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [i.id, SATICI]);
    }
    await q('DELETE FROM arama_log WHERE begriff LIKE $1', [`%${MARKE}%`]);
    await q('DELETE FROM kayitli_aramalar WHERE user_id=$1 AND arama_terimi LIKE $2', [SATICI, `%${MARKE}%`]);
  } finally {
    if (kimlikZurueck) await kimlikZurueck().catch((e) => console.error('kimlikZurueck', e.message));
    await pool.end().catch(() => {});
    require('../src/db/pool').pool.end().catch(() => {});
  }
});

test('falten + logBegriff', () => {
  assert.strictEqual(falten('Kiralık DAİRE Şişli Çöğü'), 'kiralik daire sisli cogu');
  assert.strictEqual(falten('IŞIK'), 'isik');
  assert.strictEqual(logBegriff('ara 0532 123 45 67'), 'ara #');
  assert.strictEqual(logBegriff('ali@ornek.com'), '');
});

test('Filter-Beschreibung: Werte werden entschärft', () => {
  const s = intern.specAus({ q: 'x', kategori: 'telefon', durum: 'sifir,unsinn', oz_oda_sayisi: '3+1|2+1', 'oz_x;drop': 'a', ozmin_m2_brut: '80', limit: '500' });
  assert.deepStrictEqual(s.durum, ['sifir']);
  assert.deepStrictEqual(s.oz, { oda_sayisi: ['3+1', '2+1'] });
  assert.strictEqual(s.limit, 48);
  const f = intern.filterAus(intern.meiliGruppen({ ...s, kat: 'a" OR x = "b' }));
  assert.ok(!f.includes('" OR x = "'), 'Anführungszeichen entfernt');
});

test('Türkisch + Tippfehler + Synonyme', async () => {
  // „ifone“ (Synonym) und Tippfehler im Markennamen
  let r = await api('GET', `/arama?q=${encodeURIComponent('ifone ' + MARKE)}`);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.ilanlar.some((x) => /iPhone 13/.test(x.baslik)), 'ifone findet iPhone');
  // ohne Sonderzeichen: kiralik daire
  r = await api('GET', `/arama?q=${encodeURIComponent('kiralik daire ' + MARKE)}`);
  assert.ok(r.body.ilanlar[0] && /Kiralık/.test(r.body.ilanlar[0].baslik), 'kiralik daire → Kiralık … Daire zuerst');
  // Synonym ev → daire
  r = await api('GET', `/arama?q=${encodeURIComponent('kiralık ev ' + MARKE)}`);
  assert.ok(r.body.ilanlar.some((x) => /Daire/.test(x.baslik)), 'ev findet daire');
  // Präfix beim Tippen
  r = await api('GET', `/arama?q=${encodeURIComponent(MARKE.slice(0, -2))}`);
  assert.ok(r.body.toplam >= 4, 'Präfix findet alle Testinserate');
  // nichts mit allen Wörtern → gelockert, gekennzeichnet
  const lo = await api('GET', `/arama?q=${encodeURIComponent(MARKE + ' qqqxyz')}`);
  assert.ok(lo.body.gevsek === true && lo.body.toplam >= 4, 'gelockerte Suche gekennzeichnet');
  // keine Personendaten im Treffer
  assert.ok(!('user_id' in r.body.ilanlar[0]) && !('phone' in r.body.ilanlar[0]));
});

test('Facetten, Zähler, Seiten, Sortierung', async () => {
  let r = await api('GET', `/arama?q=${MARKE}&kategori=emlak&facet=1`);
  assert.strictEqual(r.body.toplam, 2);
  assert.strictEqual(r.body.facetler.kat['emlak-konut'], 2);
  assert.strictEqual(r.body.facetler.oz.oda_sayisi['3+1'], 1);
  assert.ok(r.body.alanlar.some((a) => a.alan_adi === 'oda_sayisi' && a.tip === 'secim'), 'Felder der Kategorie');
  // disjunktiv: mit oda_sayisi=3+1 bleibt der Zähler für 2+1 sichtbar
  r = await api('GET', `/arama?q=${MARKE}&kategori=emlak&oz_oda_sayisi=3%2B1`);
  assert.strictEqual(r.body.toplam, 1);
  assert.strictEqual(r.body.facetler.oz.oda_sayisi['2+1'], 1, 'disjunktiver Zähler');
  // Zahlenbereich
  r = await api('GET', `/arama?q=${MARKE}&kategori=emlak&ozmin_m2_brut=100`);
  assert.strictEqual(r.body.toplam, 1);
  // İl + disjunktive İl-Zähler
  r = await api('GET', `/arama?q=${MARKE}&il=ankara`);
  assert.strictEqual(r.body.toplam, 1);
  assert.ok(r.body.facetler.sehir['İstanbul'] >= 3, 'andere İller bleiben zählbar');
  // Preis + Sortierung + Seiten
  r = await api('GET', `/arama?q=${MARKE}&siralama=ucuz&limit=2&sayfa=1`);
  assert.strictEqual(r.body.ilanlar.length, 2); assert.strictEqual(r.body.toplamSayfa, 2);
  assert.ok(r.body.ilanlar[0].fiyat <= r.body.ilanlar[1].fiyat);
  const r2 = await api('GET', `/arama?q=${MARKE}&siralama=ucuz&limit=2&sayfa=2`);
  assert.ok(r2.body.ilanlar[0].fiyat >= r.body.ilanlar[1].fiyat, 'Seite 2 setzt fort');
  r = await api('GET', `/arama?q=${MARKE}&siralama=pahali&max=30000`);
  assert.ok(r.body.ilanlar.every((x) => x.fiyat <= 30000) && r.body.ilanlar[0].fiyat >= r.body.ilanlar[r.body.ilanlar.length - 1].fiyat);
  r = await api('GET', `/arama?q=${MARKE}&durum=yeni_gibi`);
  assert.strictEqual(r.body.toplam, 1);
});

test('Postgres-Rückfall liefert dieselbe Form', async () => {
  const s = intern.specAus({ q: 'kiralik daire ' + MARKE, kategori: 'emlak' });
  const al = await intern.alanlarFuer('emlak');
  const r = await intern.pgSuche(s, al);
  assert.strictEqual(r.kaynak, 'postgres');
  assert.strictEqual(r.toplam, 1);
  assert.strictEqual(r.facetler.kat['emlak'], 1);
  assert.strictEqual(r.facetler.oz.oda_sayisi['3+1'], 1);
  const r2 = await intern.pgSuche(intern.specAus({ q: 'ifone ' + MARKE }), []);
  assert.strictEqual(r2.toplam, 1, 'Synonym auch im Rückfall');
});

test('Vorschläge beim Tippen', async () => {
  const r = await api('GET', `/arama/oneri?q=${encodeURIComponent('kiralik ' + MARKE)}`);
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.ilanlar.length >= 1 && r.body.ilanlar[0].baslik);
  assert.ok(r.body.kategoriler.some((k) => k.slug === 'emlak' && k.ad === 'Emlak'), '„… in Emlak“');
  assert.ok(Array.isArray(r.body.begriffe));
  const leer = await api('GET', '/arama/oneri?q=a');
  assert.deepStrictEqual(leer.body.ilanlar, []);
});

test('Index folgt dem Status (pasif, askida, Sperre des Nutzers ausgenommen)', async () => {
  const ziel = ilanlar[1];
  // nur die eigenen Testinserate zählen (mehrwortige Suche lockert sich bei 0 Treffern)
  const finde = async () => (await api('GET', `/arama?q=${MARKE}`)).body.ilanlar.filter((x) => x.uuid === String(ziel.uuid)).length;
  assert.strictEqual(await finde(), 1);
  await q("UPDATE ilanlar SET ilan_durum='pasif' WHERE id=$1", [ziel.id]); await meiliSync.syncListing(String(ziel.uuid)); await meiliFertig();
  assert.strictEqual(await finde(), 0, 'pasif → raus');
  await q("UPDATE ilanlar SET ilan_durum='aktif', yayin_durum='askida' WHERE id=$1", [ziel.id]); await meiliSync.syncListing(String(ziel.uuid)); await meiliFertig();
  assert.strictEqual(await finde(), 0, 'askida → raus');
  // auch Liste und Detail-Liste folgen derselben Regel
  const liste = await api('GET', `/ilanlar?q=${MARKE}&limit=48`);
  assert.ok(!liste.body.ilanlar.some((x) => x.id === ziel.id), 'GET /ilanlar ohne askida');
  await q("UPDATE ilanlar SET yayin_durum='canli' WHERE id=$1", [ziel.id]); await meiliSync.syncListing(String(ziel.uuid)); await meiliFertig();
  assert.strictEqual(await finde(), 1, 'wieder sichtbar');
});

test('GET /ilanlar: Seiten statt festem Limit 48', async () => {
  const a = await api('GET', `/ilanlar?q=${MARKE}&limit=2&sayfa=1`);
  const b = await api('GET', `/ilanlar?q=${MARKE}&limit=2&sayfa=2`);
  assert.strictEqual(a.body.toplam, 4); assert.strictEqual(a.body.ilanlar.length, 2); assert.strictEqual(b.body.ilanlar.length, 2);
  assert.ok(!a.body.ilanlar.some((x) => b.body.ilanlar.some((y) => y.id === x.id)));
});

test('arama_log ohne Personendaten, nur mit log=1', async () => {
  await api('GET', `/arama?q=${MARKE}+telefon`);            // ohne log=1 → nichts
  await api('GET', `/arama?q=${MARKE}+telefon&log=1`);
  await warte(300);
  const rows = (await q('SELECT * FROM arama_log WHERE begriff LIKE $1', [`%${MARKE}%`])).rows;
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['begriff', 'id', 'treffer_sayisi', 'zaman']);
  assert.strictEqual(rows[0].treffer_sayisi, 2);
});

test('Aramayı kaydet mit allen Filtern (nur angemeldet)', async () => {
  let r = await api('POST', '/kayitli-aramalar', { body: { arama_terimi: MARKE } });
  assert.strictEqual(r.status, 401);
  r = await api('POST', '/kayitli-aramalar', { token, body: { arama_terimi: `daire ${MARKE}`,
    filtreler: { kategori: 'emlak', il: 'İstanbul', oz: { oda_sayisi: ['3+1'] }, ozAralik: { m2_brut: { min: 100 } }, boese: 'x' } } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.strictEqual(r.body.filtreler.kategori, 'emlak');
  assert.ok(!('boese' in r.body.filtreler));
  assert.ok(r.body.kategori_id > 0, 'kategori_id aus dem Slug');
  r = await api('GET', '/kayitli-aramalar', { token });
  assert.ok(r.body.some((x) => x.kategori_slug === 'emlak' && x.filtreler && x.filtreler.oz));
  r = await api('POST', '/kayitli-aramalar', { token, body: {} });
  assert.strictEqual(r.status, 400);
});
