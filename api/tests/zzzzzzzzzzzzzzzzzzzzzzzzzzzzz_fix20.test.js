// ════════════════════════════════════════════════════════════════════════════
//  Fix 20 (12.12.2026, Burak): Araç, Emlak und Kiralama ausblenden – nicht entfernen.
//   – je Bereich ein Schalter in site_ayarlari (bereich_<kod>_goster), Standard 0, Admin Kategoriler › Bölüm görünürlüğü
//   – 0: Kategoriebaum, Flat-Liste, Slider, Suche (Meili/PG + Vorschläge), Detail (Direktlink), YZ-Wahl und
//        YZ-Neuanlage (Sperrliste, auch Günlük kiralık) ohne den Bereich; POST /ilanlar → 403 bereich_kapali
//   – 1: alles wie vorher (Emlak/Kiralama mit „Yakında“)
//   – Daten bleiben: Kategorien und İlanlar unverändert
//  Dazu: Auswahl-Knöpfe der Front rot (kb-wahl-marke-Farbe), Formular-Auswahlen grün, Texte in 7 Sprachen.
//  Fix 26: Die globalen Schalter werden für die Sicht-Prüfungen NICHT mehr umgestellt (echte Besucher sahen die
//  Bereiche sonst während der Suite). Sicht nur im Testkontext (Kopf X-KB-Test-Bereich, bereichSicht). Der Admin-Test
//  schaltet je Bereich 1 und sofort zurück 0; wegen der Einschaltverzögerung (3 s) wird das nie öffentlich sichtbar.
//  Am Ende stehen die Schalter wie vorher.
//  Nur Lesen bei Fremd-İlanlar (826 gehört 547 → nur ansehen). KEINE echten Claude-Aufrufe (Attrappe).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { q, pool, api, tokenFuer, TESTKONTO, adminApi, adminGiris, BEREICH_ANAHTAR, bereichSicht, tcSicher, kimlikSicher } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const bereich = require('../src/lib/bereich');
const yzk = require('../src/lib/yzKategori');
const yz = require('../src/lib/yzTaksonomi');

const KOK = { arac: 'araba', emlak: 'emlak', kiralama: 'kiralama' };
// Fix 20.1: zu Araç gehören auch Motosiklet und Diğer Araçlar
const ARAC_EK = ['motosiklet', 'diger-araclar'];
const ALLE_KOK = [...Object.values(KOK), ...ARAC_EK];
const NUTZER = 641;
let vorher = {};
let adminToken = null;

// Fix 26: nur Caches neu laden (keine Schalter schreiben)
async function neuLaden() { await bereich.yenile(); yzk.invalidate(); yz.invalidate && yz.invalidate(); }
const schalterStand = async () => Object.fromEntries((await q('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [BEREICH_ANAHTAR])).rows.map((r) => [r.anahtar, r.deger]));
const kokSlugs = async () => (await api('GET', '/kategoriler')).body.map((k) => k.slug);
const idVon = async (slug) => (await q('SELECT id FROM kategoriler WHERE slug=$1', [slug])).rows[0].id;

test.before(async () => {
  vorher = await schalterStand();
  await bereichSicht([]);   // Fix 26: für diese Datei alle Bereiche ausgeblendet – nur im Testkontext
  await neuLaden();
});

test.after(async () => {
  try {
    yzk.attrappeSetzen(null);
    await bereichSicht(null);
  } finally {
    await pool.end();
    await require('../src/db/pool').pool.end().catch(() => {});   // Pool der direkt geladenen Bibliotheken
  }
});

test('Migration: drei Schalter vorhanden, Standard 0; Kategorien und İlanlar unverändert vorhanden', async () => {
  assert.deepStrictEqual(Object.keys(vorher).sort(), [...BEREICH_ANAHTAR].sort());
  const mig = fs.readFileSync(path.join(ROOT, 'api', 'migrations', '20270103_01_fix20_bereiche.sql'), 'utf8');
  for (const k of BEREICH_ANAHTAR) assert.match(mig, new RegExp(`'${k}', '0'`));
  // nichts gelöscht: Wurzeln aktiv, Günlük Kiralık (Emlak › Konut, Kiralama › Ev & Konut) aktiv
  const { rows } = await q(`SELECT slug, aktif FROM kategoriler WHERE slug = ANY($1)`, [['araba', 'emlak', 'kiralama', 'kiralik-araclar']]);
  assert.strictEqual(rows.length, 4); assert.ok(rows.every((r) => r.aktif));
  const g = (await q(`SELECT count(*)::int n FROM kategoriler WHERE ad='Günlük Kiralık' AND aktif`)).rows[0].n;
  assert.strictEqual(g, 2);
});

test('Schalter 0: Baum, Flat, Slider und Vorschläge ohne Araç/Emlak/Kiralama', async () => {
  const slugs = await kokSlugs();
  for (const s of Object.values(KOK)) assert.ok(!slugs.includes(s), 'Wurzel sichtbar: ' + s);
  for (const s of ARAC_EK) assert.ok(!slugs.includes(s), 'Vasıta-Wurzel sichtbar: ' + s);
  assert.ok(slugs.includes('telefon') && slugs.includes('elektronik'), 'andere Bereiche bleiben');
  const flat = (await api('GET', '/kategoriler/flat')).body.map((k) => k.slug);
  for (const s of ['araba', 'emlak', 'kiralama', 'kiralik-araclar', 'araba-araba', 'kiralama-arac-kiralama', ...ARAC_EK, 'karavan', 'tekne']) assert.ok(!flat.includes(s), 'flat: ' + s);
  const gunluk = (await q(`SELECT id FROM kategoriler WHERE ad='Günlük Kiralık'`)).rows.map((r) => r.id);
  const flatIds = (await api('GET', '/kategoriler/flat')).body.map((k) => k.id);
  assert.ok(gunluk.every((id) => !flatIds.includes(id)), 'Günlük Kiralık in flat');
  const sl = (await api('GET', '/slider')).body;
  assert.ok(Array.isArray(sl) && sl.length > 0);
  assert.ok(!sl.some((s) => ALLE_KOK.includes(s.kategori_slug)), 'Slider-Folie eines ausgeblendeten Bereichs');
  const o = (await api('GET', '/arama/oneri?q=kiralik')).body;
  assert.ok(!(o.kategoriAdlari || []).some((k) => bereich.gizliSlug(k.slug)), JSON.stringify(o.kategoriAdlari));
  assert.ok(!(o.kategoriler || []).some((k) => ALLE_KOK.includes(k.slug)));
  const o3 = (await api('GET', '/arama/oneri?q=motosiklet')).body;
  assert.ok(!(o3.kategoriAdlari || []).some((k) => bereich.gizliSlug(k.slug)), 'Motosiklet-Vorschlag');
  const o2 = (await api('GET', '/arama/oneri?q=gunluk kiralik')).body;
  assert.ok(!(o2.kategoriAdlari || []).some((k) => /günlük kiralık/i.test(k.ad)));
});

test('Schalter 0: İlan im Bereich (826, nur lesen) weder in Suche, Liste noch per Direktlink; Filterfelder leer', async () => {
  const s = (await api('GET', '/arama?q=Ampermetre')).body;
  assert.ok(!s.ilanlar.some((x) => x.uuid === '5bc4711c-9d6c-40fd-b2ef-de21f9aba2d7'), 'in der Suche');
  const s2 = (await api('GET', '/arama?kategori=araba')).body;
  assert.strictEqual(s2.toplam, 0);
  assert.deepStrictEqual(s2.alanlar, [], 'Filterfelder für Araba');
  const d = await api('GET', '/ilanlar/5bc4711c-9d6c-40fd-b2ef-de21f9aba2d7');
  assert.strictEqual(d.status, 404);
  const l = (await api('GET', '/ilanlar?kategori=araba&limit=50')).body;
  const liste = Array.isArray(l) ? l : (l.ilanlar || l.data || []);
  assert.ok(!liste.some((x) => String(x.uuid) === '5bc4711c-9d6c-40fd-b2ef-de21f9aba2d7'));
  // Meili-Index bleibt vollständig (kein Neuaufbau nach dem Einschalten nötig)
  const { oeffentlichSql } = require('../src/lib/oeffentlich');
  assert.ok(!/gbr\.slug/.test(oeffentlichSql('i', { bereich: false })));
  assert.ok(/gbr\.slug IN \('araba','motosiklet','diger-araclar','emlak','kiralama'\)/.test(oeffentlichSql('i').replace(/\s+/g, ' ')));
  assert.strictEqual((await api('GET', '/arama?kategori=motosiklet')).body.toplam, 0);
});

test('Schalter 0: POST /ilanlar in Günlük Kiralık / Araba / Kiralama → 403 bereich_kapali (nichts angelegt)', async () => {
  // Kimlik/T.C. des Testkontos kurz setzen (sonst greift vorher KIMLIK_GEREKLI), danach Vorher-Zustand
  const tcZurueck = await tcSicher(TESTKONTO); const kimlikZurueck = await kimlikSicher(TESTKONTO);
  try {
  const token = await tokenFuer(TESTKONTO);
  const bild = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#b61722' } }).png().toBuffer();
  const vorherN = (await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1', [TESTKONTO])).rows[0].n;
  const gunluk = (await q(`SELECT k.id FROM kategoriler k JOIN kategoriler r ON r.id=k.yol[1] WHERE k.ad='Günlük Kiralık' AND r.slug='emlak'`)).rows[0].id;
  for (const kat of [gunluk, await idVon('araba-araba'), await idVon('kiralama-arac-kiralama')]) {
    const f = new FormData();
    for (const [k, v] of Object.entries({ baslik: 'TEST-INSERAT Fix20 bitte ignorieren', aciklama: 'Automatischer Test, wird nicht angelegt.', fiyat: '1000',
      kategori_id: String(kat), sehir: 'Aksaray', ilce: 'Merkez', durum: 'kullanilmis' })) f.append(k, v);
    f.append('fotograflar', new Blob([bild], { type: 'image/png' }), 'test.png');
    const r = await api('POST', '/ilanlar', { token, form: f });
    assert.strictEqual(r.status, 403, JSON.stringify(r.body));
    assert.strictEqual(r.body.kod, 'bereich_kapali');
    assert.strictEqual(r.body.hata, 'Bu kategoride şu anda ilan verilemiyor.');
  }
  assert.strictEqual((await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1', [TESTKONTO])).rows[0].n, vorherN);
  // Fremde Kategorie ist nicht betroffen (Funktion direkt)
  assert.strictEqual(await bereich.kategoriBereich(await idVon('telefon')), null);
  assert.strictEqual(await bereich.kategoriBereich(gunluk), 'emlak');
  } finally { await kimlikZurueck(); await tcZurueck(); }
});

test('Schalter 0: YZ wählt nichts im Bereich und legt nichts an (Sperrliste, auch Günlük kiralık)', async () => {
  await neuLaden();
  const K = await yzk.katYukle();
  const emlak = K.rows.find((k) => k.slug === 'emlak');
  assert.strictEqual(emlak.aktif, false, 'für die YZ inaktiv');
  const prompt = await yzk.system1();
  assert.ok(!/\| Emlak( ›|$)/m.test(prompt) && !/\| Kiralama( ›|$)/m.test(prompt) && !/\| Araba( ›|$)/m.test(prompt), 'Bereich im Prompt');
  assert.ok(!/\| Motosiklet( ›|$)/m.test(prompt) && !/\| Diğer Araçlar( ›|$)/m.test(prompt), 'Vasıta im Prompt');
  assert.ok(/\| Telefon/m.test(prompt));
  // Sperrbegriffe
  assert.strictEqual(bereich.sperrBegriff('Günlük Kiralık Daire'), 'emlak');
  assert.strictEqual(bereich.sperrBegriff('Gayrimenkul'), 'emlak');
  assert.strictEqual(bereich.sperrBegriff('Otomobil'), 'arac');
  assert.strictEqual(bereich.sperrBegriff('Motosiklet Kaskı'), 'arac');
  assert.strictEqual(bereich.sperrBegriff('Karavan'), 'arac');
  assert.strictEqual(bereich.sperrBegriff('Otomatik Kapı'), null, 'kein Präfix-Treffer');
  assert.strictEqual(bereich.sperrBegriff('Matkap'), null);
  yzk.attrappeSetzen(async () => ({ ana_ayni_id: 0, alt_ayni_id: 0, ana_uygun: true, alt_uygun: true, yer_uygun: true,
    ana_ceviri: { de: 'x', en: 'x', ar: 'x', ru: 'x', uk: 'x', az: 'x' }, alt_ceviri: { de: 'x', en: 'x', ar: 'x', ru: 'x', uk: 'x', az: 'x' } }));
  const R = (x) => ({ urun_turu: 'Günlük kiralık daire', urun_ceviri: { en: 'Short-term rental apartment' }, kanit: 'Test', urun_guven: 0.95,
    baslik: 'Daire', marka: '', model: '', adaylar: [], eksik_ust_id: 0, eksik_ana_ad: '', eksik_alt_ad: '', eksik_guven: 0.95, yasakli: false, yasakli_grup: '', ...x });
  const vorherK = (await q('SELECT count(*)::int n FROM kategoriler')).rows[0].n;
  // a) Modell nennt die Günlük-Kiralık-Kategorie als Kandidat → verworfen
  const gunluk = K.rows.filter((k) => k.ad === 'Günlük Kiralık').map((k) => k.id);
  let o = await yzk.sonucIsle(R({ adaylar: [{ kategori_id: gunluk[0], guven: 0.97 }] }), { userId: NUTZER, kaynak: 'bulut' });
  assert.strictEqual(o.kategori, null);
  // b) Neuanlage als neue Hauptkategorie „Gayrimenkul“ / „Kısa Süreli Kiralama“ → gesperrt
  o = await yzk.sonucIsle(R({ eksik_ana_ad: 'Gayrimenkul', eksik_alt_ad: 'Günlük Kiralık Daire' }), { userId: NUTZER, kaynak: 'bulut' });
  assert.strictEqual(o.kategori, null); assert.match(String(o.kategori_sebep), /^bereich_gizli/);
  o = await yzk.sonucIsle(R({ urun_turu: 'Tatil evi', urun_ceviri: {}, eksik_ust_id: await idVon('ev-yasam'), eksik_alt_ad: 'Günlük Kiralık Evler' }), { userId: NUTZER, kaynak: 'bulut' });
  assert.strictEqual(o.kategori, null); assert.match(String(o.kategori_sebep), /^bereich_gizli/);
  // c) Produkt passt zu einer Kategorie des Bereichs (Akü → Oto Yedek Parça) → kein Ausweichen auf eine neue Kategorie
  o = await yzk.sonucIsle(R({ urun_turu: 'Akü', urun_ceviri: { en: 'Car battery' }, eksik_ust_id: await idVon('elektronik'), eksik_alt_ad: 'Aküler' }), { userId: NUTZER, kaynak: 'bulut' });
  assert.ok(!o.yeni_kategori, 'keine Neuanlage');
  assert.strictEqual((await q('SELECT count(*)::int n FROM kategoriler')).rows[0].n, vorherK, 'keine Kategorie angelegt');
  // d) Geräte-Weg: Taxonomie-Export ohne Live-Zuordnung in den Bereich
  const ex = JSON.parse((await yz.exportListe()).json);
  const gizliIds = new Set(K.rows.filter((k) => k.bereich_gizli).map((k) => k.id));
  assert.ok(gizliIds.size > 100);
  assert.ok(!ex.dugumler.some((n) => n.k && gizliIds.has(n.k)), 'Export zeigt in den Bereich');
  const konut = await idVon('emlak-konut');
  await assert.rejects(() => yz.altKategoriOlustur({ ad: 'Günlük Kiralık Villa', ustKategoriId: konut, kaynak: 'cihaz', userId: NUTZER }), /Ausgeblendeter Bereich/);
  yzk.attrappeSetzen(null);
});

test('Admin: Bölüm görünürlüğü – je Schalter 1 und sofort 0 (nie öffentlich sichtbar), Sicht bei 1 wie vorher (Yakında), admin_log', async (t) => {
  // Fix 26: Burak-Standard ist 0. Steht ein Schalter schon auf 1, schaltet der Test nichts (Einstellung bleibt).
  if (Object.values(vorher).some((v) => v === '1')) return t.skip('Ein Bereich ist eingeschaltet – Admin-Schalter-Test ausgelassen');
  adminToken = await adminGiris();
  const liste = await adminApi('GET', '/kategoriler/bolumler', { token: adminToken });
  assert.strictEqual(liste.status, 200, JSON.stringify(liste.body));
  assert.deepStrictEqual(liste.body.map((b) => b.kod), ['arac', 'emlak', 'kiralama']);
  assert.ok(liste.body.every((b) => b.goster === false && b.kategori > 0 && Number.isInteger(b.ilan)));
  const logVorher = (await q(`SELECT coalesce(max(id),0) m FROM admin_log`)).rows[0].m;
  for (const kod of ['arac', 'emlak', 'kiralama']) {
    let r = await adminApi('PATCH', '/kategoriler/bolumler/' + kod, { token: adminToken, body: { goster: true } });
    try {
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.bolumler.find((b) => b.kod === kod).goster, true);
      // Einschaltverzögerung: ein frisch gesetzter Schalter wirkt noch nicht (globale Sicht, ohne Test-Override)
      await bereichSicht(null);
      assert.strictEqual(bereich.durum()[kod], false, 'frischer Schalter darf noch nicht wirken: ' + kod);
    } finally {
      r = await adminApi('PATCH', '/kategoriler/bolumler/' + kod, { token: adminToken, body: { goster: false } });
      await bereichSicht([]);
    }
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.bolumler.find((b) => b.kod === kod).goster, false);
    // Sicht „Schalter 1“ nur im Testkontext prüfen (Kopf X-KB-Test-Bereich: <kod>)
    const kopf = { headers: { 'X-KB-Test-Bereich': kod } };
    const ana = (await api('GET', '/kategoriler', kopf)).body;
    const k = ana.find((x) => x.slug === KOK[kod]);
    assert.ok(k, 'bei 1 sichtbar: ' + kod);
    if (kod !== 'arac') assert.strictEqual(k.yakinda, true, 'Yakında wie vorher: ' + kod);
    if (kod === 'arac') for (const s of ARAC_EK) assert.ok(ana.some((x) => x.slug === s), 'bei 1 sichtbar: ' + s);
    else for (const s of ARAC_EK) assert.ok(!ana.some((x) => x.slug === s), 'nur dieser Bereich: ' + s);
    // nur dieser Bereich ist zurück
    for (const [ak, slug] of Object.entries(KOK)) if (ak !== kod) assert.ok(!ana.some((x) => x.slug === slug));
    if (kod === 'emlak') {
      const flat = (await api('GET', '/kategoriler/flat', kopf)).body.map((x) => x.ad);
      assert.ok(flat.includes('Günlük Kiralık'), 'Günlük Kiralık wieder da');
      const sl = (await api('GET', '/slider', kopf)).body;
      assert.ok(sl.some((s) => s.kategori_slug === 'emlak'), 'Emlak-Folie wieder da');
    }
    if (kod === 'arac') {
      const d = await api('GET', '/ilanlar/5bc4711c-9d6c-40fd-b2ef-de21f9aba2d7', kopf);
      assert.strictEqual(d.status, 200, '826 wieder öffentlich');
      const s = (await api('GET', '/arama?q=Ampermetre', kopf)).body;
      assert.ok(s.ilanlar.some((x) => x.uuid === '5bc4711c-9d6c-40fd-b2ef-de21f9aba2d7'), '826 wieder in der Suche');
    }
    // ohne Kopf (globale Schalter) bleibt der Bereich ausgeblendet
    const global = (await api('GET', '/kategoriler', { headers: { 'X-KB-Test-Bereich': null } })).body.map((x) => x.slug);
    assert.ok(!global.includes(KOK[kod]), 'global ausgeblendet: ' + kod);
  }
  const log = (await q(`SELECT olay, sonraki FROM admin_log WHERE id > $1 AND olay='kategori.bolum' ORDER BY id`, [logVorher])).rows;
  assert.strictEqual(log.length, 6, JSON.stringify(log));
  assert.strictEqual((await adminApi('PATCH', '/kategoriler/bolumler/xyz', { token: adminToken, body: { goster: true } })).status, 404);
  assert.strictEqual((await adminApi('PATCH', '/kategoriler/bolumler/arac', { token: adminToken, body: { goster: 'evet' } })).status, 400);
  const slugs = await kokSlugs();
  for (const s of ALLE_KOK) assert.ok(!slugs.includes(s), 'am Ende ausgeblendet: ' + s);
  assert.deepStrictEqual(await schalterStand(), vorher, 'Schalter wie vorher');
});

test('Admin-Oberfläche: Karte „Bölüm görünürlüğü“ (Türkisch) und Kennzeichen BÖLÜM KAPALI', () => {
  const h = fs.readFileSync(path.join(ROOT, 'admin', 'public', 'index.html'), 'utf8');
  assert.match(h, /Bölüm görünürlüğü/);
  assert.match(h, /Sitede ve uygulamada göster/);
  assert.match(h, /BÖLÜM KAPALI/);
  assert.match(h, /function katBolum\(kod,goster\)/);
});

test('Front: gewählte Filter-/Ansichtsknöpfe rot, Formular-Auswahlen grün, kb-sec nie Auswahl', () => {
  const css = lies('styles', 'kb.css');
  const teil = css.slice(css.indexOf('Fix 20 (Burak 12.12.2026)'));
  assert.ok(teil.length > 100, 'Fix-20-Block fehlt');
  assert.match(teil, /\.kb-chip,\.kb-fchip,\.kb-view-t button,\.kb-spr-seg button,\.kb-kchip,\.kb-kgz-rail button\{--wahl-an:var\(--marke-an\)\}/);
  assert.match(teil, /\.kb-chip\[role="radio"\],\.kb-chip\[role="checkbox"\],\.kb-chip\.kb-wahl-form,\.kb-ivm \.kb-chip/);
  assert.match(css, /--marke-an:#D32F2F/);
  // Auswahl-Regel nutzt die Variable (rot in der Front, Rückfall grün)
  assert.match(css, /\.kb-view-t button\.on\{\s*background:var\(--wahl-an,var\(--sec\)\)/);
  // kb-wahl (Formular) und kb-sec (Abschnitt) bekommen im Fix-20-Block keine Farbe
  const regeln = teil.split('*/').pop();
  assert.ok(!/\.kb-wahl[^-]/.test(regeln) && !/\.kb-sec\b/.test(regeln), 'kb-wahl/kb-sec im roten Block');
  assert.match(lies('components', 'DestekMerkezi.tsx'), /kb-chip kb-wahl-form justify-center/);
  // Startseite: Raster/Liste und Tümü-Chip sind kb-view-t / kb-chip (→ rot)
  const a = lies('pages', 'Anasayfa.tsx');
  assert.match(a, /className="kb-view-t"/); assert.match(a, /kb-chip\$\{filtre === 'all' \? ' on' : ''\}/);
});

test('Texte in 7 Sprachen (TR = Schlüssel), AuthModal ohne „galeri, emlak ofisi“ bei ausgeblendetem Bereich', () => {
  const keys = ['Bu kategoride şu anda ilan verilemiyor.', 'Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.'];
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies('i18n', d, 'fix20.ts');
    for (const k of keys) assert.ok(s.includes(JSON.stringify(k)), d + ': ' + k);
  }
  const am = lies('components', 'AuthModal.tsx');
  assert.match(am, /aracEmlakSichtbar/);
  assert.ok(am.includes("t('Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.')"));
  // Server-Meldung = i18n-Schlüssel
  assert.ok(fs.readFileSync(path.join(ROOT, 'api', 'src', 'routes', 'ilanlar.js'), 'utf8').includes("'Bu kategoride şu anda ilan verilemiyor.'"));
});
