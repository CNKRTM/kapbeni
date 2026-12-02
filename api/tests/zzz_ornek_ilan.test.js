// Stufe D3 – Örnek-İlanlar: Feld test_verisi in Süper/Suche, Werbeaussagen ohne Beleg gesperrt.
const test = require('node:test');
const assert = require('node:assert');
const { api, q, pool } = require('./_hilfe');
const { yasakliBul } = require('../src/lib/yasakliIfadeler');

test.after(() => pool.end());

test('Spalte ilanlar.test_verisi existiert, Örnek nur bei Testkonten', async () => {
  // Seed-Testkunden (users.test_verisi) dürfen Örnek-İlanlar haben, echte Konten nie
  const { rows } = await q(`SELECT count(*)::int n FROM ilanlar i JOIN users u ON u.id=i.user_id WHERE i.test_verisi AND NOT u.test_verisi`);
  assert.strictEqual(rows[0].n, 0);
});

test('/ilanlar/boosted und /arama liefern test_verisi', async () => {
  const b = await api('GET', '/ilanlar/boosted');
  assert.strictEqual(b.status, 200);
  for (const x of b.body) assert.ok('test_verisi' in x, 'boosted ohne test_verisi');
  const a = await api('GET', '/arama?q=');
  assert.strictEqual(a.status, 200);
  for (const x of a.body.ilanlar || []) assert.ok('test_verisi' in x, 'arama ohne test_verisi');
});

test('Vitrin: „en iyi fiyat“ und „tasarruf“ sind gesperrt, Slides 2/7 neutral', async () => {
  assert.ok(yasakliBul('İkinci el elektronik ürünlerde en iyi fiyatlar').length);
  assert.ok(yasakliBul('klimada büyük tasarruf').length);
  const { rows } = await q(`SELECT baslik, alt_baslik, cta_text FROM hero_slider WHERE aktif`);
  for (const s of rows) assert.deepStrictEqual(yasakliBul(s.baslik, s.alt_baslik, s.cta_text), [], s.baslik);
});
