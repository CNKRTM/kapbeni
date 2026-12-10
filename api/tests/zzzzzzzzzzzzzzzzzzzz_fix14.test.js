// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 14 (10.12.2026, Burak)
//  - Anzeige-Flag aus der API: Startaktion aktiv → kampanya.fiyat_gizli=true + hinweis 'yeni_kullanicilar_ucretsiz'
//    (Preise ausgegraut, Hinweis „Yeni kullanıcılar için ücretsiz“ mit Enddatum); aus/abgelaufen → Flags weg
//  - Oberfläche: KampanyaHinweis auf Paketseite, Kasse, Hesabım, Süper-Auswahl; kein Streichpreis, keine Prozente
//  - Texte fix14.ts in 6 Sprachen, Admin-Karte mit Beschreibung und Vorschau
//  - Gateway-Sammelzeile: Text nennt lesbar den Inhalt, Betrag = Rechnungs-Brutto-Summe auf den Kuruş
//  Nur Testkonto 641 (bireysel). Kampagnen-Ayarlar werden vorher gemerkt und exakt zurückgeschrieben (AUS).
//  Keine Zahlung: odemePayload wird nur gebaut, nie gesendet.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, kimlikSicher } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const BIREYSEL = 641;
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const MARKE = 'FIX14-TEST';
const A = { acik: 'kampanya_ucretsiz_acik', baslangic: 'kampanya_ucretsiz_baslangic', bitis: 'kampanya_ucretsiz_bitis' };

const KDV = require('../src/lib/kdv');
const KA = require('../src/lib/kampanya');
const SI = require('../src/lib/superIlan');
const GW = require('../src/lib/gateway');

const ilanIds = [];
let kimlikZurueck = null;
let ayarVorher = null;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const user = async (id) => (await q('SELECT * FROM users WHERE id=$1', [id])).rows[0];
const heute = () => KA.bugun();
const tagPlus = (n) => { const d = new Date(`${heute()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const CFG = { mod: 'test', returnOrigin: 'https://test.kapbeni.com' };

async function ayarSetzen(w) {
  for (const [k, v] of Object.entries(w))
    await q('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, String(v)]);
  KA.onbellekSil();
}
async function testIlan(baslik) {
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik,test_verisi)
    VALUES($1,3,$2,'Örnek veri: Fix 14 Test, wird sofort entfernt.',1500,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true,true) RETURNING id, uuid`,
  [BIREYSEL, `${MARKE} ${baslik}`]);
  ilanIds.push(i.id);
  return i;
}
/** /super/fiyatlar der Testinstanz – deren Kampagnen-Cache gilt 10 s, daher bis zu 13 s nachfragen. */
async function fiyatKampanya(erwartetAktif) {
  let k = null;
  for (let i = 0; i < 14; i++) {
    const r = await api('GET', '/super/fiyatlar');
    assert.strictEqual(r.status, 200);
    k = r.body.kampanya;
    if (!!k?.aktif === erwartetAktif) return k;
    await bekle(1000);
  }
  return k;
}

test.before(async () => {
  const u = (await q('SELECT id, test_verisi, hesap_tipi FROM users WHERE id=$1', [BIREYSEL])).rows[0];
  assert.ok(u && u.test_verisi, 'nur Testkonto'); assert.notStrictEqual(u.hesap_tipi, 'kurumsal');
  ayarVorher = (await q('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [KA.ANAHTAR])).rows;
  kimlikZurueck = await kimlikSicher([BIREYSEL]);
});
test.after(async () => {
  try { await aufraeumen(); } finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});
async function aufraeumen() {
  // Kampagne exakt zurück – Schalter zuerst (sonst füllt der Trigger ein geleertes Ende wieder auf)
  const alt = Object.fromEntries((ayarVorher || []).map((r) => [r.anahtar, r.deger]));
  for (const k of KA.ANAHTAR) if (k in alt) await q('UPDATE site_ayarlari SET deger=$2, guncelleme=now() WHERE anahtar=$1', [k, alt[k]]);
  KA.onbellekSil();
  if (ilanIds.length) {
    const uu = (await q('SELECT uuid FROM ilanlar WHERE id = ANY($1::int[])', [ilanIds])).rows.map((r) => String(r.uuid));
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND test_verisi', [ilanIds]);
    for (const x of uu) await require('../src/lib/meiliSync').deleteListing(x).catch(() => {});
    ilanIds.length = 0;
  }
  if (kimlikZurueck) { await kimlikZurueck(); kimlikZurueck = null; }
}

// ── 1. Anzeige-Flag ─────────────────────────────────────────────────────────
test('oeffentlich(): aktiv → fiyat_gizli + hinweis + bitis; aus/bekliyor/bitti → keine Flags', () => {
  assert.deepStrictEqual(KA.oeffentlich({ aktif: true, bitis: '2027-03-10' }),
    { aktif: true, bitis: '2027-03-10', fiyat_gizli: true, hinweis: 'yeni_kullanicilar_ucretsiz' });
  for (const d of [{ aktif: false, bitis: '2027-03-10', durum: 'kapali' }, { aktif: false, bitis: '2027-03-10', durum: 'bitti' }, { aktif: false, bitis: null, durum: 'bekliyor' }])
    assert.deepStrictEqual(KA.oeffentlich(d), { aktif: false, bitis: null, fiyat_gizli: false, hinweis: null });
  assert.strictEqual(KA.HINWEIS, 'yeni_kullanicilar_ucretsiz');
});

test('API /super/fiyatlar: Kampagne an → fiyat_gizli/hinweis, Preise unverändert; aus → Flags weg', async () => {
  const vorher = await api('GET', '/super/fiyatlar');
  const preise = (b) => JSON.stringify({ b: b.bireysel.map((x) => [x.kod, x.fiyat]), k: b.kurumsal.map((x) => [x.kod, x.fiyat]) });
  await ayarSetzen({ [A.acik]: '1', [A.baslangic]: heute(), [A.bitis]: tagPlus(90) });
  const an = await fiyatKampanya(true);
  assert.strictEqual(an.aktif, true);
  assert.strictEqual(an.fiyat_gizli, true, 'fiyat_gizli');
  assert.strictEqual(an.hinweis, 'yeni_kullanicilar_ucretsiz');
  assert.strictEqual(an.bitis, tagPlus(90), 'Enddatum für den kleinen Text');
  const mit = await api('GET', '/super/fiyatlar');
  assert.strictEqual(preise(mit.body), preise(vorher.body), 'Normalpreise bleiben in der API (Transparenz), nur die Anzeige ändert sich');
  // Ende erreicht → wie aus
  await ayarSetzen({ [A.baslangic]: tagPlus(-40), [A.bitis]: tagPlus(-1) });
  const abgelaufen = await fiyatKampanya(false);
  assert.deepStrictEqual({ a: abgelaufen.aktif, f: abgelaufen.fiyat_gizli, h: abgelaufen.hinweis, b: abgelaufen.bitis }, { a: false, f: false, h: null, b: null });
  await ayarSetzen({ [A.acik]: '0' });
  const aus = await fiyatKampanya(false);
  assert.strictEqual(aus.fiyat_gizli, false); assert.strictEqual(aus.hinweis, null);
});

// ── 2. Oberfläche ───────────────────────────────────────────────────────────
test('UI: KampanyaHinweis + fiyatGizli auf Paketseite, Kasse, Hesabım, Süper-Auswahl; kein Streichpreis, keine Prozente', () => {
  const ohneKommentar = (x) => x.split('\n').filter((z) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(z)).join('\n');
  const komp = lies(SRC, 'components', 'kb', 'KampanyaHinweis.tsx');
  assert.match(komp, /Yeni kullanıcılar için ücretsiz/);
  assert.match(komp, /fiyatGizli\(kampanya\)/);
  const sup = lies(SRC, 'lib', 'super.ts');
  assert.match(sup, /export const fiyatGizli/);
  assert.match(sup, /fiyat_gizli: d\?\.kampanya\?\.fiyat_gizli/);
  assert.match(sup, /Kampanya \{tarih\} tarihine kadar geçerlidir\./);
  const dateien = { Paketler: lies(SRC, 'pages', 'Paketler.tsx'), SuperKasse: lies(SRC, 'components', 'SuperKasse.tsx'),
    Dashboard: lies(SRC, 'pages', 'Dashboard.tsx'), SuperSecim: lies(SRC, 'components', 'SuperSecim.tsx') };
  for (const [n, s] of Object.entries(dateien)) {
    assert.match(s, /<KampanyaHinweis /, `${n}: Hinweis`);
    assert.match(s, /fiyatGizli\(/, `${n}: Flag`);
    const c = ohneKommentar(s);
    assert.doesNotMatch(c, /İlk 3 ay ücretsiz/, `${n}: alter Hinweis entfernt`);
    assert.doesNotMatch(c, /line-through|<s>|<del>|%\s?\d+\s?(ucuz|indirim)|güvence|güvenli ödeme|Treuhand|Kargo takibi|ilan incelenir/i, `${n}: verbotene Darstellung`);
  }
  assert.match(dateien.Paketler, /Kampanya sonrası: \{tutar\}/);
  assert.match(dateien.SuperKasse, /Kampanya sonrası fiyat \(KDV dahil\)/);
  assert.doesNotMatch(ohneKommentar(dateien.SuperKasse), /−\{para\(listeFiyati\)\}/, 'keine Minus-Zeile in der Aktion');
  assert.match(lies(SRC, 'components', 'SuperSahipKutu.tsx'), /Yeni kullanıcılar için ücretsiz/);
  assert.match(lies(SRC, 'styles', 'super.css'), /\.kb-kamp-hinweis\{/);
});

test('i18n: fix14.ts in 6 Sprachen mit Platzhaltern, DE „Für neue Kunden kostenlos“', () => {
  const keys = ['Yeni kullanıcılar için ücretsiz', 'Kampanya {tarih} tarihine kadar geçerlidir.', 'Kampanya sonrası: {tutar}', 'Kampanya sonrası', 'Kampanya sonrası fiyat (KDV dahil)'];
  for (const dil of DILLER) {
    const s = lies(SRC, 'i18n', dil, 'fix14.ts');
    for (const k of keys) {
      const zeile = s.split('\n').find((z) => z.startsWith('  ' + JSON.stringify(k) + ':'));
      assert.ok(zeile, `${dil}: ${k}`);
      const wert = JSON.parse(zeile.slice(('  ' + JSON.stringify(k) + ': ').length).replace(/,\s*$/, ''));
      assert.ok(wert && wert !== k, `${dil}: übersetzt ${k}`);
      for (const ph of (k.match(/\{[a-z]+\}/g) || [])) assert.ok(wert.includes(ph), `${dil} Platzhalter ${ph}`);
      assert.doesNotMatch(wert, /%|güvence|Treuhand/i);
    }
  }
  assert.match(lies(SRC, 'i18n', 'de', 'fix14.ts'), /"Yeni kullanıcılar için ücretsiz": "Für neue Kunden kostenlos"/);
});

test('Admin-Karte: Beschreibung was im Frontend passiert + Vorschau', () => {
  const a = lies(ROOT, 'admin', 'public', 'index.html');
  assert.match(a, /function kampanyaOnizleme\(k\)/);
  assert.match(a, /\$\{kampanyaOnizleme\(k\)\}/);
  assert.match(a, /Sitede görünüm \(web ve uygulama\)/);
  assert.match(a, /Yeni kullanıcılar için ücretsiz/);
  assert.match(a, /kayıt tarihine göre sınırlama yoktur/);
});

// ── 3. Gateway-Zeilen passen zu Kauf und Rechnung ───────────────────────────
test('Gateway: Sammelzeile nennt den Inhalt (Laufzeit × Anzahl), Betrag = Rechnungs-Brutto auf den Kuruş', async () => {
  await ayarSetzen({ [A.acik]: '0' });
  const u = await user(BIREYSEL);
  const i1 = await testIlan('A'); const i2 = await testIlan('B'); const i3 = await testIlan('C');
  // 2 × 1 Gün + 1 × 7 Gün = 29 + 29 + 99 = 157,00 (Σ round(netto×1,2) ≠ round(Σ netto×1,2) → Sammelzeile)
  const hs = await SI.hesaplaSepet(pool, u, { kalemler: [{ ilan_id: i1.id, kod: 'super_1' }, { ilan_id: i2.id, kod: 'super_7' }, { ilan_id: i3.id, kod: 'super_1' }] });
  assert.strictEqual(hs.toplam, 157);
  const s = { siparis_no: 'KB-T14', toplam: hs.toplam, kdv_orani: 20, kalem_tipi: 'super_sepet', urun_adi: hs.urun_adi, tur: 'bireysel', user_id: BIREYSEL };
  const g = GW.odemePayload(CFG, s, hs, null, {});
  assert.strictEqual(g.kalem.length, 1, 'Sammelzeile');
  const z = g.kalem[0];
  assert.strictEqual(z.kod, 'SUPER_SEPET');
  assert.strictEqual(z.ad, 'KapBeni Süper İlan 1 Gün × 2, 7 Gün × 1', 'lesbarer Inhalt');
  const nos = hs.kalemler.map((k) => k.aciklama.replace('İlan No ', ''));
  assert.strictEqual(z.aciklama, `3 ilan: İlan No ${nos.join(', ')}`);
  // Rechnung: je İlan eine Zeile (siparis_kalemleri), Brutto je Zeile = Shop-Preis → Brutto-Summe
  // (Fix 15: Zeilen-Netto/KDV sind auf die Beleg-KDV angeglichen, Netto/KDV-Vergleich im Test fix15)
  const rechnungBrutto = hs.kalemler.reduce((a, k) => a + k.tutar_kurus, 0);
  assert.strictEqual(rechnungBrutto, 15700);
  assert.strictEqual(hs.kalemler.reduce((a, k) => a + k.tutar_kurus, 0), 15700);
  assert.strictEqual(KDV.kurus(z.tutar), rechnungBrutto, 'Zeile = Rechnung');
  assert.strictEqual(KDV.kurus(g.odenen_tutar), rechnungBrutto, 'odenen_tutar = Rechnung');
  assert.strictEqual(KDV.bruttoKurus(KDV.kurus(z.netto)), rechnungBrutto, 'Gateway-Zeilenregel');
  // Inhalt der Sammelzeile = Rechnungszeilen (gleiche Bezeichnung, gleiche Anzahl)
  const zaehl = {}; for (const k of hs.kalemler) zaehl[k.ad.replace('KapBeni Süper İlan ', '')] = (zaehl[k.ad.replace('KapBeni Süper İlan ', '')] || 0) + 1;
  for (const [ad, n] of Object.entries(zaehl)) assert.ok(z.ad.includes(`${ad} × ${n}`), `${ad} × ${n}`);

  // 2 × 1 Gün = 58,00
  const hs2 = await SI.hesaplaSepet(pool, u, { kalemler: [{ ilan_id: i1.id, kod: 'super_1' }, { ilan_id: i3.id, kod: 'super_1' }] });
  const g2 = GW.odemePayload(CFG, { ...s, toplam: hs2.toplam, urun_adi: hs2.urun_adi }, hs2, null, {});
  assert.strictEqual(g2.kalem.length, 1); assert.strictEqual(g2.kalem[0].ad, 'KapBeni Süper İlan 1 Gün × 2'); assert.strictEqual(g2.kalem[0].tutar, '58.00');

  // Einzelzeilen (gehen ohne Sammelzeile auf): Text = Rechnungsbezeichnung, Betrag je Zeile = Rechnungszeile
  const hs3 = await SI.hesaplaSepet(pool, u, { kalemler: [{ ilan_id: i1.id, kod: 'super_1' }, { ilan_id: i2.id, kod: 'super_7' }] });
  const g3 = GW.odemePayload(CFG, { ...s, toplam: hs3.toplam, urun_adi: hs3.urun_adi }, hs3, null, {});
  assert.strictEqual(g3.kalem.length, 2);
  g3.kalem.forEach((zz, n) => {
    assert.strictEqual(zz.ad, hs3.kalemler[n].ad);
    assert.strictEqual(KDV.kurus(zz.tutar), hs3.kalemler[n].tutar_kurus);
    assert.match(zz.aciklama, /^İlan No /);
  });
  assert.strictEqual(KDV.kurus(g3.odenen_tutar), hs3.kalemler.reduce((a, k) => a + k.tutar_kurus, 0));

  // Einzelkauf Süper 7 Gün: eine Zeile, lesbar, Betrag = Rechnung
  const h1 = await SI.hesaplaSuper(pool, u, { ilan_id: i2.id, kod: 'super_7' });
  const g4 = GW.odemePayload(CFG, { siparis_no: 'KB-T14b', toplam: h1.toplam, kdv_orani: 20, kalem_tipi: 'super', urun_adi: h1.urun_adi, urun_snapshot: h1.snapshot, tur: 'bireysel', user_id: BIREYSEL }, h1, null, {});
  assert.strictEqual(g4.kalem.length, 1);
  assert.match(g4.kalem[0].ad, /Süper İlan 7 gün/);
  assert.strictEqual(g4.kalem[0].tutar, '99.00'); assert.strictEqual(g4.odenen_tutar, '99.00');

  // Lange Warenkörbe: Name gekürzt, Aufstellung vollständig in aciklama (≤ 200)
  const viele = Array.from({ length: 20 }, (_, n) => ({ ad: n % 3 === 0 ? 'KapBeni Süper İlan 1 Ay' : n % 2 ? 'KapBeni Süper İlan 7 Gün' : 'KapBeni Süper İlan 1 Gün', gun: n % 3 === 0 ? 30 : n % 2 ? 7 : 1, aciklama: `İlan No ${1000 + n}` }));
  const st = GW.sepetText(viele);
  assert.ok(Array.from(st.ad).length <= 120 && /× \d/.test(st.ad));
});

test('Ende: Kampagnen-Schalter steht wieder AUS, Testdaten weg', async () => {
  await aufraeumen();
  const d = await KA.durum(pool, { frisch: true });
  assert.notStrictEqual(d.durum, 'aktif');
  assert.strictEqual((await q("SELECT count(*)::int n FROM ilanlar WHERE baslik LIKE 'FIX14-TEST%'")).rows[0].n, 0);
});
