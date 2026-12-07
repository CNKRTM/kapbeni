// Unit-Tests KDV netto + 20 % (Sitzung 24, 07.12.2026). Ohne DB, ohne API.
const test = require('node:test');
const assert = require('node:assert');
const K = require('../src/lib/kdv');

test('Brutto je Zeile: round(round(netto,2) × 1,2, 2)', () => {
  for (const [netto, brutto] of [[34, 40.80], [127, 152.40], [349, 418.80], [3299, 3958.80], [539, 646.80], [1429, 1714.80]]) {
    assert.strictEqual(K.bruttoTl(netto), brutto, `${netto} → ${brutto}`);
    const s = K.satir(netto);
    assert.strictEqual(s.tutar_kurus, Math.round(brutto * 100));
    assert.strictEqual(s.netto_kurus + s.kdv_kurus, s.tutar_kurus);
  }
  assert.strictEqual(K.tlStr(K.satir(349).tutar_kurus), '418.80');
  // Netto mit Faktor (z. B. 127 × 1,25 = 158,75 → 190,50)
  assert.strictEqual(K.bruttoTl(158.75), 190.5);
  assert.strictEqual(K.kurus('1.005'), 101);
});

test('Summe aus 3 Zeilen = Summe der Zeilen-Brutto', () => {
  const z = [K.satir(34), K.satir(127), K.satir(349)];
  const b = K.belge(z);
  assert.strictEqual(b.netto_toplam_kurus, 51000);
  assert.strictEqual(b.matrah_kurus, 51000);
  assert.strictEqual(b.toplam_kurus, 4080 + 15240 + 41880);   // 612,00
  assert.strictEqual(b.kdv_kurus, b.toplam_kurus - b.matrah_kurus);
  assert.strictEqual(b.indirim_netto_kurus, 0);
  const t = K.tutarlarNetto(349);
  assert.deepStrictEqual([t.ara_toplam, t.kdv_tutari, t.toplam, t.liste_fiyati], [349, 69.8, 418.8, 418.8]);
});

test('Belegrabatt (Kupon-Platz): 49/149/349 netto, 10 % → 590,76', () => {
  const z = [K.satir(49), K.satir(149), K.satir(349)];
  const b = K.belge(z, { indirimNettoKurus: 5470 });
  assert.strictEqual(b.matrah_kurus, 49230);
  assert.strictEqual(b.kdv_kurus, 9846);
  assert.strictEqual(b.toplam_kurus, 59076);
  // Positionen bleiben beim vollen Listenpreis
  assert.deepStrictEqual(z.map((s) => s.tutar_kurus), [5880, 17880, 41880]);
});
