// ════════════════════════════════════════════════════════════════════════════
//  Fix 15 (10.12.2026, Burak „Ja, angleichen“): Netto und KDV jeder Gateway-Zeile = Rechnung.
//  - Sammelzeile SUPER_SEPET: netto = Σ Rechnungs-Netto, KDV (tutar − netto) = Σ Rechnungs-KDV, tutar = Rechnungs-Brutto.
//  - Einzelzeilen: netto/tutar/KDV je Zeile = Rechnungszeile.
//  - Brutto jeder Rechnungszeile bleibt der Shop-Preis (29 / 99 / 349 / 499 / 1.299 / 2.999), keine Preisänderung.
//  Warenkörbe: 1×29, 2×29, 29+99+29, 349, Kurumsal 499/1.299/2.999, gemischt, 10×29, mit Kupon (Testkupon).
//  Keine Zahlung: odemePayload wird nur gebaut, nie gesendet. Nur Testkonten 641 (bireysel) und 850 (kurumsal).
//  Kampagne bleibt AUS. Testdaten (İlanlar, Testkupon) werden entfernt.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { q, pool, kimlikSicher } = require('./_hilfe');

const KDV = require('../src/lib/kdv');
const KA = require('../src/lib/kampanya');
const SI = require('../src/lib/superIlan');
const GW = require('../src/lib/gateway');

const BIREYSEL = 641, GEWERBE = 850;
const MARKE = 'FIX15-TEST';
const KUPON = 'TESTKUPON' + crypto.randomBytes(2).toString('hex').toUpperCase() + 'F15';
const CFG = { mod: 'test', returnOrigin: 'https://test.kapbeni.com' };
const ilanIds = [];
let kimlikZurueck = null;
const user = async (id) => (await q('SELECT * FROM users WHERE id=$1', [id])).rows[0];

async function testIlan(baslik) {
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik,test_verisi)
    VALUES($1,3,$2,'Örnek veri: Fix 15 Test, wird sofort entfernt.',1500,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true,true) RETURNING id, uuid`,
  [BIREYSEL, `${MARKE} ${baslik}`]);
  ilanIds.push(i.id);
  return i;
}

/** Gateway-Regeln (37-gateway-antworten.md §4): je Zeile tutar = round(adet × netto × 1,2), Regel 1, Zeilenweg ohne Kupon. */
function gatewayRegeln(g) {
  const b20 = GW.brutto20;
  for (const [i, z] of g.kalem.entries()) assert.strictEqual(KDV.kurus(z.tutar), b20(KDV.kurus(z.netto) * (z.adet || 1)), `kalem[${i}].tutar`);
  const ind = KDV.kurus(g.kupon?.indirim_netto || 0);
  assert.strictEqual(GW.odenenKurus(g.kalem, ind), KDV.kurus(g.odenen_tutar), 'Regel 1');
  if (!ind) assert.strictEqual(g.kalem.reduce((a, z) => a + KDV.kurus(z.tutar), 0), KDV.kurus(g.odenen_tutar), 'Zeilenweg (KDV je Zeile)');
}

/** Rechnung (Zeilen + Kopf) gegen Gateway-Payload: Text, Brutto, Netto, KDV. → Tabellenzeile für den Bericht */
function vergleich(name, h, g) {
  const zeilen = Array.isArray(h.kalemler) && h.kalemler.length ? h.kalemler
    // Ein-Zeilen-Rechnung: Zeile vor Kupon = Netto-Listenpreis / Brutto-Listenpreis (Kupon wirkt nur auf den Kopf)
    : [{ ad: h.urun_adi, netto_kurus: KDV.kurus(h.netto_toplam), kdv_kurus: KDV.kurus(h.liste_fiyati) - KDV.kurus(h.netto_toplam), tutar_kurus: KDV.kurus(h.liste_fiyati) }];
  // Shop-Preis je Zeile unverändert: netto + KDV = Brutto
  for (const z of zeilen) assert.strictEqual(z.netto_kurus + z.kdv_kurus, z.tutar_kurus, `${name}: Zeile netto+KDV=Brutto`);
  const rN = zeilen.reduce((a, z) => a + z.netto_kurus, 0);
  const rK = zeilen.reduce((a, z) => a + z.kdv_kurus, 0);
  const rB = zeilen.reduce((a, z) => a + z.tutar_kurus, 0);
  const gN = g.kalem.reduce((a, z) => a + KDV.kurus(z.netto) * (z.adet || 1), 0);
  const gB = g.kalem.reduce((a, z) => a + KDV.kurus(z.tutar), 0);
  // Vor Kupon: Zeilen-Summen gleich
  assert.strictEqual(gN, rN, `${name}: Netto Gateway = Rechnung`);
  assert.strictEqual(gB, rB, `${name}: Brutto Gateway = Rechnung`);
  assert.strictEqual(gB - gN, rK, `${name}: KDV Gateway = Rechnung`);
  // Kopf: Matrah/KDV/Toplam nach Kupon (Gateway: Regel 1)
  const ind = KDV.kurus(g.kupon?.indirim_netto || 0);
  const gMatrah = gN - ind; const gToplam = GW.brutto20(gMatrah);
  assert.strictEqual(gMatrah, KDV.kurus(h.matrah), `${name}: Matrah`);
  assert.strictEqual(gToplam - gMatrah, KDV.kurus(h.kdv_tutari), `${name}: Kopf-KDV`);
  assert.strictEqual(gToplam, KDV.kurus(h.toplam), `${name}: Toplam`);
  assert.strictEqual(KDV.kurus(g.odenen_tutar), KDV.kurus(h.toplam), `${name}: odenen_tutar`);
  if (g.kalem.length === zeilen.length) {
    g.kalem.forEach((z, n) => {
      assert.strictEqual(KDV.kurus(z.netto), zeilen[n].netto_kurus, `${name}: Zeile ${n} netto`);
      assert.strictEqual(KDV.kurus(z.tutar), zeilen[n].tutar_kurus, `${name}: Zeile ${n} brutto`);
      assert.strictEqual(KDV.kurus(z.tutar) - KDV.kurus(z.netto), zeilen[n].kdv_kurus, `${name}: Zeile ${n} KDV`);
    });
  }
  gatewayRegeln(g);
  const f = (k) => KDV.tlStr(k);
  return `| ${name} | ${f(rN)} + ${f(rK)} = ${f(rB)} | ${g.kalem.map((z) => `${z.kod} „${z.ad}“ ${z.netto} + ${f(KDV.kurus(z.tutar) - KDV.kurus(z.netto))} = ${z.tutar}`).join('; ')}${g.kupon ? ` · Kupon −${g.kupon.indirim_netto} netto → ${g.odenen_tutar}` : ''} |`;
}

const tabelle = [];
const sepet = (u, liste, extra = {}) => SI.hesaplaSepet(pool, u, { kalemler: liste.map(([ilan, kod]) => ({ ilan_id: ilan.id, kod })), ...extra });
const sSepet = (no, h, extra = {}) => ({ siparis_no: no, toplam: h.toplam, kdv_orani: 20, kalem_tipi: 'super_sepet', urun_adi: h.urun_adi, tur: 'bireysel', user_id: BIREYSEL, ...extra });

test.before(async () => {
  const u = (await q('SELECT id, test_verisi FROM users WHERE id = ANY($1) ORDER BY id', [[BIREYSEL, GEWERBE]])).rows;
  assert.ok(u.length === 2 && u.every((x) => x.test_verisi), 'nur Testkonten');
  const d = await KA.durum(pool, { frisch: true });
  assert.notStrictEqual(d.durum, 'aktif', 'Kampagne muss AUS sein');
  kimlikZurueck = await kimlikSicher([BIREYSEL, GEWERBE]);
});
test.after(async () => {
  try { await aufraeumen(); } finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});
async function aufraeumen() {
  if (ilanIds.length) {
    const uu = (await q('SELECT uuid FROM ilanlar WHERE id = ANY($1::int[])', [ilanIds])).rows.map((r) => String(r.uuid));
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND test_verisi', [ilanIds]);
    for (const x of uu) await require('../src/lib/meiliSync').deleteListing(x).catch(() => {});
    ilanIds.length = 0;
  }
  // Testkupon: nie benutzt (keine Bestellung) → löschen; falls doch referenziert, nur deaktivieren
  await q('DELETE FROM paket_kuponlari WHERE kod=$1 AND test_verisi', [KUPON]).catch(() => q('UPDATE paket_kuponlari SET aktif=false WHERE kod=$1 AND test_verisi', [KUPON]));
  if (kimlikZurueck) { await kimlikZurueck(); kimlikZurueck = null; }
}

// ── Reine Rechnung ──────────────────────────────────────────────────────────
test('KDV.belgeAusgleich: Σ netto = Netto zur Brutto-Summe, Brutto je Zeile unverändert', () => {
  const fall = (preise) => KDV.belgeAusgleich(preise.map((p) => KDV.satirBrutto(p)));
  const s = fall([29, 99, 29]);
  assert.deepStrictEqual(s.map((z) => [z.netto_kurus, z.kdv_kurus, z.tutar_kurus]), [[2417, 483, 2900], [8250, 1650, 9900], [2416, 484, 2900]]);
  assert.strictEqual(s[2].ausgleich_kurus, -1);
  assert.deepStrictEqual(fall([29, 29]).map((z) => z.netto_kurus), [2417, 2416]);
  assert.deepStrictEqual(fall([29, 99]).map((z) => z.netto_kurus), [2417, 8250], 'geht ohne Ausgleich auf');
  for (const p of [[29, 99, 29], [29, 29], [349, 29, 99], Array(10).fill(29), [99, 349, 29, 29, 99], Array(20).fill(29)]) {
    const z = fall(p);
    const n = z.reduce((a, x) => a + x.netto_kurus, 0); const b = z.reduce((a, x) => a + x.tutar_kurus, 0);
    assert.strictEqual(b, KDV.kurus(p.reduce((a, x) => a + x, 0)), 'Brutto-Summe = Shop-Preise');
    assert.strictEqual(GW.brutto20(n), b, 'Gateway-Regel auf den Beleg');
    z.forEach((x, i) => { assert.strictEqual(x.tutar_kurus, KDV.kurus(p[i])); assert.strictEqual(x.netto_kurus + x.kdv_kurus, x.tutar_kurus); });
  }
  assert.deepStrictEqual(fall([29]).map((z) => z.netto_kurus), [2417], 'eine Zeile unverändert');
});

// ── Warenkörbe: Rechnung vs. Gateway ────────────────────────────────────────
test('Warenkörbe: Text + Brutto + Netto + KDV der Gateway-Zeilen = Rechnung', async () => {
  const u = await user(BIREYSEL);
  const I = [];
  for (const n of ['A', 'B', 'C', 'D', 'E']) I.push(await testIlan(n));
  const [a, b, c, d, e] = I;

  // 1 × 29 (Sammelkasse mit einer Zeile) → Einzelzeile
  const h1 = await sepet(u, [[a, 'super_1']]);
  const g1 = GW.odemePayload(CFG, sSepet('KB-T15a', h1), h1, null, {});
  assert.strictEqual(g1.kalem.length, 1); assert.strictEqual(g1.kalem[0].ad, h1.kalemler[0].ad);
  tabelle.push(vergleich('1 × 29 (Sepet)', h1, g1));

  // 1 × 29 Einzelkauf
  const hE = await SI.hesaplaSuper(pool, u, { ilan_id: a.id, kod: 'super_1' });
  const gE = GW.odemePayload(CFG, { siparis_no: 'KB-T15b', toplam: hE.toplam, kdv_orani: 20, kalem_tipi: 'super', urun_adi: hE.urun_adi, urun_snapshot: hE.snapshot, tur: 'bireysel', user_id: BIREYSEL, netto_toplam: hE.netto_toplam }, hE, null, {});
  assert.match(gE.kalem[0].ad, /Süper İlan 1 gün/);
  tabelle.push(vergleich('1 × 29 (Einzelkauf)', hE, gE));

  // 2 × 29 → Sammelzeile 48,33 + 9,67 = 58,00 (Rechnung 24,17/4,83 + 24,16/4,84)
  const h2 = await sepet(u, [[a, 'super_1'], [b, 'super_1']]);
  const g2 = GW.odemePayload(CFG, sSepet('KB-T15c', h2), h2, null, {});
  assert.strictEqual(g2.kalem.length, 1); assert.strictEqual(g2.kalem[0].kod, 'SUPER_SEPET');
  assert.strictEqual(g2.kalem[0].ad, 'KapBeni Süper İlan 1 Gün × 2');
  assert.deepStrictEqual([g2.kalem[0].netto, g2.kalem[0].tutar], ['48.33', '58.00']);
  assert.strictEqual(h2.kdv_tutari, 9.67);
  tabelle.push(vergleich('2 × 29', h2, g2));

  // 29 + 99 + 29 → Sammelzeile 130,83 + 26,17 = 157,00 = Rechnung
  const h3 = await sepet(u, [[a, 'super_1'], [b, 'super_7'], [c, 'super_1']]);
  const g3 = GW.odemePayload(CFG, sSepet('KB-T15d', h3), h3, null, {});
  assert.strictEqual(g3.kalem.length, 1);
  assert.strictEqual(g3.kalem[0].ad, 'KapBeni Süper İlan 1 Gün × 2, 7 Gün × 1', 'Text wie Fix 14');
  assert.match(g3.kalem[0].aciklama, /^3 ilan: İlan No /);
  assert.deepStrictEqual([g3.kalem[0].netto, g3.kalem[0].tutar], ['130.83', '157.00']);
  assert.deepStrictEqual(h3.kalemler.map((k) => [k.netto_kurus, k.kdv_kurus, k.tutar_kurus]), [[2417, 483, 2900], [8250, 1650, 9900], [2416, 484, 2900]]);
  assert.deepStrictEqual([h3.matrah, h3.kdv_tutari, h3.toplam], [130.83, 26.17, 157]);
  assert.strictEqual(h3.kalemler[2].snapshot.ausgleich_kurus, -1, 'Nachweis im Snapshot');
  tabelle.push(vergleich('29 + 99 + 29', h3, g3));

  // 29 + 99 → geht ohne Ausgleich auf → Einzelzeilen
  const h4 = await sepet(u, [[a, 'super_1'], [b, 'super_7']]);
  const g4 = GW.odemePayload(CFG, sSepet('KB-T15e', h4), h4, null, {});
  assert.strictEqual(g4.kalem.length, 2);
  g4.kalem.forEach((z, n) => assert.strictEqual(z.ad, h4.kalemler[n].ad));
  tabelle.push(vergleich('29 + 99', h4, g4));

  // 349 (Sepet und Einzelkauf)
  const h5 = await sepet(u, [[a, 'super_30']]);
  tabelle.push(vergleich('349 (Sepet)', h5, GW.odemePayload(CFG, sSepet('KB-T15f', h5), h5, null, {})));
  const h5e = await SI.hesaplaSuper(pool, u, { ilan_id: a.id, kod: 'super_30' });
  tabelle.push(vergleich('349 (Einzelkauf)', h5e, GW.odemePayload(CFG, { siparis_no: 'KB-T15g', toplam: h5e.toplam, kdv_orani: 20, kalem_tipi: 'super', urun_adi: h5e.urun_adi, urun_snapshot: h5e.snapshot, tur: 'bireysel', user_id: BIREYSEL, netto_toplam: h5e.netto_toplam }, h5e, null, {})));

  // Gemischt: 349 + 29 + 99 (geht auf) und 99 + 349 + 29 + 29 + 99 (Ausgleich)
  const h6 = await sepet(u, [[a, 'super_30'], [b, 'super_1'], [c, 'super_7']]);
  tabelle.push(vergleich('349 + 29 + 99', h6, GW.odemePayload(CFG, sSepet('KB-T15h', h6), h6, null, {})));
  const h7 = await sepet(u, [[a, 'super_7'], [b, 'super_30'], [c, 'super_1'], [d, 'super_1'], [e, 'super_7']]);
  const g7 = GW.odemePayload(CFG, sSepet('KB-T15i', h7), h7, null, {});
  tabelle.push(vergleich('99 + 349 + 29 + 29 + 99', h7, g7));
  // Text der Sammelzeile = gruppierter Inhalt der Rechnungszeilen (Fix 14)
  if (g7.kalem.length === 1) assert.strictEqual(g7.kalem[0].ad, GW.sepetText(h7.kalemler).ad);
  const h8 = await sepet(u, [[a, 'super_1'], [b, 'super_1'], [c, 'super_1'], [d, 'super_1'], [e, 'super_1']]);
  tabelle.push(vergleich('5 × 29', h8, GW.odemePayload(CFG, sSepet('KB-T15j', h8), h8, null, {})));

  // Mit Kupon (Testkupon 10 %): Zeilen ohne Ausgleich einzeln, Kupon netto auf den Beleg
  await q(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, kapsam, urun_kodlari, aciklama, test_verisi, aktif)
    VALUES ($1,'yuzde',10,$2,$3,'Örnek – automatischer Test Fix 15',true,true)`, [KUPON, ['super', 'super_kurumsal'], []]);
  const h9 = await sepet(u, [[a, 'super_1'], [b, 'super_7'], [c, 'super_1']], { kupon_kodu: KUPON });
  assert.ok(h9.indirim_netto > 0, 'Kupon greift');
  assert.ok(h9.kalemler.every((k) => !k.snapshot.ausgleich_kurus), 'mit Kupon kein Zeilenausgleich');
  const g9 = GW.odemePayload(CFG, sSepet('KB-T15k', h9, { kupon_kodu: KUPON }), h9, null, {});
  assert.strictEqual(g9.kalem.length, 3); assert.ok(g9.kupon);
  tabelle.push(vergleich('29 + 99 + 29, Kupon 10 %', h9, g9));
  const h9e = await SI.hesaplaSuper(pool, u, { ilan_id: a.id, kod: 'super_30', kupon_kodu: KUPON });
  tabelle.push(vergleich('349, Kupon 10 %', h9e, GW.odemePayload(CFG, { siparis_no: 'KB-T15l', toplam: h9e.toplam, kdv_orani: 20, kalem_tipi: 'super', urun_adi: h9e.urun_adi, urun_snapshot: h9e.snapshot, tur: 'bireysel', user_id: BIREYSEL, kupon_kodu: KUPON, netto_toplam: h9e.netto_toplam, indirim_netto: h9e.indirim_netto }, h9e, null, {})));
  await q('UPDATE paket_kuponlari SET aktif=false WHERE kod=$1 AND test_verisi', [KUPON]);

  // Kurumsal 499 / 1.299 / 2.999
  const ug = await user(GEWERBE);
  for (const [kod, preis] of [['kurumsal_super_5', 499], ['kurumsal_super_15', 1299], ['kurumsal_super_40', 2999]]) {
    const hk = await SI.hesaplaKurumsal(pool, ug, { kod });
    assert.strictEqual(hk.toplam, preis);
    const gk = GW.odemePayload(CFG, { siparis_no: 'KB-T15k' + preis, toplam: hk.toplam, kdv_orani: 20, kalem_tipi: 'super_kurumsal', urun_adi: hk.urun_adi, urun_snapshot: hk.snapshot, super_fiyat_id: hk.super.id, tur: 'kurumsal', user_id: GEWERBE, netto_toplam: hk.netto_toplam }, hk, null, {});
    assert.match(gk.kalem[0].ad, /^Kap Beni Kurumsal /);
    tabelle.push(vergleich(`Kurumsal ${preis}`, hk, gk));
  }
  console.log('\n| Warenkorb | Rechnung netto + KDV = brutto | Gateway-Zeile(n) netto + KDV = tutar |\n|---|---|---|\n' + tabelle.join('\n'));
});

test('Ältere, nicht angeglichene Rechnungszeilen: Sammelzeile fällt auf Netto aus toplam zurück (Betrag bleibt exakt)', () => {
  const alt = [KDV.satirBrutto(29), KDV.satirBrutto(29)].map((z, n) => ({ ...z, ad: 'KapBeni Süper İlan 1 Gün', gun: 1, aciklama: `İlan No ${900 + n}`, kod: 'SUPER_ILAN_1GUN' }));
  const g = GW.odemePayload(CFG, { siparis_no: 'KB-T15z', toplam: 58, kdv_orani: 20, kalem_tipi: 'super_sepet', tur: 'bireysel', user_id: BIREYSEL }, { kalemler: alt }, null, {});
  assert.deepStrictEqual([g.kalem.length, g.kalem[0].netto, g.kalem[0].tutar, g.odenen_tutar], [1, '48.33', '58.00', '58.00']);
});

test('Ende: Kampagne AUS, Testdaten weg', async () => {
  await aufraeumen();
  assert.notStrictEqual((await KA.durum(pool, { frisch: true })).durum, 'aktif');
  assert.strictEqual((await q("SELECT count(*)::int n FROM ilanlar WHERE baslik LIKE 'FIX15-TEST%'")).rows[0].n, 0);
  assert.strictEqual((await q('SELECT count(*)::int n FROM paket_kuponlari WHERE kod=$1', [KUPON])).rows[0].n, 0);
});
