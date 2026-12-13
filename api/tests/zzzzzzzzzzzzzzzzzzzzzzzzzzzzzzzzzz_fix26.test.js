// ════════════════════════════════════════════════════════════════════════════
//  Fix 26 (13.12.2026, GO Burak) – aus dem Handy-Test App 0.27:
//   1. App-Footer „İletişim“ mit VKN, Vergi dairesi, MERSİS, Ticaret sicil, KEP, info@ (wie Web)
//   2. „İlanlarımı indir“ in der App: nativ ablegen + Teilen-Dialog (KapBeniCihaz.dosyaPaylas)
//   3. Keşfet-Filter: „Daha fazla“ liegt über der gemessenen Fußleiste, nicht auf „N ilanı göster“
//   4. AR: Footer-Versionszeile ohne einzelnes „·“
//   5. Tests schalten bereich_* nicht mehr global um (Sicht nur im Testkontext), Einschaltverzögerung
//   6. Seed-İlanlar 71–78/367 ohne „Görsel: Wikimedia Commons.“
//  Nur lesend bzw. ohne bleibende Änderungen; Konten 1/547/548 werden nicht angefasst.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, BEREICH_ANAHTAR } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const schalterStand = async () => Object.fromEntries((await q('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [BEREICH_ANAHTAR])).rows.map((r) => [r.anahtar, r.deger]));
let vorher = {};

test.before(async () => { vorher = await schalterStand(); });
test.after(async () => {
  try { assert.deepStrictEqual(await schalterStand(), vorher, 'Bereichs-Schalter unverändert'); }
  finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});

test('1/4: App-Footer mit Firmendaten, Copyright und Version ohne „·“ dazwischen', () => {
  const f = lies('components', 'Footer.tsx');
  const app = f.slice(f.indexOf('if (IST_APP) {'), f.indexOf('return (\n    <>'));
  assert.ok(app.length > 200, 'App-Zweig gefunden');
  for (const w of ['SIRKET.vkn', 'SIRKET.vergiDairesi', 'SIRKET.mersis', 'SIRKET.ticaretSicilNo', 'SIRKET.kep', 'SIRKET.eposta', "t('Vergi dairesi')", "t('Ticaret sicil no')"]) {
    assert.ok(app.includes(w), 'App-Footer: ' + w);
  }
  assert.ok(!/·\s*<SurumEtiketi/.test(app), 'kein „·“ vor der Version');
  assert.match(app, /<SurumEtiketi className="block whitespace-nowrap/);
});

test('2: Export in der App über dosyaPaylas (nativ), Web unverändert per Link', () => {
  const a = lies('api', 'index.ts');
  const teil = a.slice(a.indexOf('export const disaAktarimApi'), a.indexOf('export const odemeApi'));
  assert.match(teil, /if \(IST_APP\) \{\s*try \{\s*if \(await dosyaPaylas\(mutlakUrl\(url\), ad, 'application\/zip'/);
  assert.match(teil, /a\.download = ad/, 'Web-Weg bleibt');
  const c = lies('lib', 'cihaz.ts');
  assert.match(c, /export async function dosyaPaylas\(/);
  assert.match(c, /UNIMPLEMENTED/, 'Rückfall für ältere Apps');
});

test('3: Keşfet-Filter – Hinweis über der gemessenen Fußleiste', () => {
  const d = lies('pages', 'Discover.tsx');
  assert.match(d, /<KbMehrHinweis ziel=\{sheetRef\} ueber=\{fussRef\}/);
  assert.match(d, /<div ref=\{fussRef\} className="kb-fsheet-f">/);
  assert.ok(!/unten=\{84\}/.test(d));
  const h = lies('components', 'kb', 'KbScrollHint.tsx');
  assert.match(h, /bottom: unten \+ leiste/);
  assert.match(h, /new ResizeObserver\(messen\)/);
});

test('5a: Testhilfe schreibt keine Bereichs-Schalter, nur Fix 20 schaltet über den Admin (1→0 sofort)', () => {
  const h = fs.readFileSync(path.join(__dirname, '_hilfe.js'), 'utf8');
  const teil = h.slice(h.indexOf('const BEREICH_ANAHTAR'), h.indexOf('module.exports = { bereicheAc'));
  assert.ok(!/site_ayarlari/.test(teil), 'bereicheAc schreibt site_ayarlari nicht');
  for (const d of fs.readdirSync(__dirname).filter((x) => x.endsWith('.js') && x !== path.basename(__filename))) {
    const s = fs.readFileSync(path.join(__dirname, d), 'utf8');
    if (/INSERT INTO site_ayarlari[^;]*bereich_|UPDATE site_ayarlari[^;]*bereich_/.test(s)) assert.fail('schreibt bereich_*: ' + d);
  }
});

test('5b: Sicht nur im Testkontext – Kopf wirkt in der Testinstanz, nicht in der öffentlichen API', async (t) => {
  const mit = (await api('GET', '/kategoriler', { headers: { 'X-KB-Test-Bereich': 'emlak' } })).body.map((k) => k.slug);
  const ohne = (await api('GET', '/kategoriler', { headers: { 'X-KB-Test-Bereich': null } })).body.map((k) => k.slug);
  const yok = (await api('GET', '/kategoriler', { headers: { 'X-KB-Test-Bereich': 'yok' } })).body.map((k) => k.slug);
  assert.ok(!yok.includes('emlak') && !yok.includes('araba'));
  if (process.env.KAPBENI_TEST_INSTANZ === '1') {
    assert.ok(mit.includes('emlak'), 'Testinstanz: Kopf blendet Emlak ein');
    assert.ok(!mit.includes('araba') && !mit.includes('kiralama'), 'nur der genannte Bereich');
  }
  if (vorher.bereich_emlak_goster !== '1') assert.ok(!ohne.includes('emlak'), 'ohne Kopf global ausgeblendet');
  // Öffentliche API (pm2, :3001, ohne KAPBENI_TEST_INSTANZ) ignoriert den Kopf
  let r;
  try { r = await fetch('http://127.0.0.1:3001/api/kategoriler', { headers: { 'X-KB-Test-Bereich': 'arac,emlak,kiralama' } }); }
  catch { return t.skip('öffentliche API nicht erreichbar'); }
  if (r.status === 429) return t.skip('Rate-Limit');
  const pub = (await r.json()).map((k) => k.slug);
  if (Object.values(vorher).every((v) => v !== '1')) {
    for (const s of ['araba', 'emlak', 'kiralama']) assert.ok(!pub.includes(s), 'öffentliche API zeigt ' + s);
  }
});

test('5c: Einschaltverzögerung und Test-Override in bereich.js', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'api', 'src', 'lib', 'bereich.js'), 'utf8');
  assert.match(src, /process\.env\.KAPBENI_TEST_INSTANZ !== '1'\) return next\(\)/);
  assert.match(src, /cf-connecting-ip/);
  assert.match(src, /guncelleme > now\(\) - make_interval\(secs => \$2\)/);
  const b = require('../src/lib/bereich');
  assert.strictEqual(b._test.EIN_VERZOEGERUNG_S, 3);
  // Testprozess-Sicht: lokal setzen und zurücknehmen, globale Sicht unverändert
  await b.yenile();
  const global = b.durum();
  b._test.lokal(['kiralama']);
  assert.deepStrictEqual(b.durum(), { arac: false, emlak: false, kiralama: true });
  assert.ok(!b.gizliSlug('kiralama') && b.gizliSlug('emlak'));
  b._test.lokal(null);
  assert.deepStrictEqual(b.durum(), global);
  assert.match(fs.readFileSync(path.join(ROOT, 'api', 'src', 'index.js'), 'utf8'), /app\.use\(require\('\.\/lib\/bereich'\)\.testGorunum\)/);
});

test('6: Seed-İlanlar der Testkonten ohne Wikimedia-Hinweis, Skript schützt KORUNAN', async () => {
  const { rows } = await q(`SELECT count(*)::int n FROM ilanlar i JOIN users u ON u.id=i.user_id
    WHERE u.test_verisi AND i.user_id = ANY($1) AND i.aciklama ILIKE '%Wikimedia Commons%'`, [[71, 72, 73, 74, 75, 76, 77, 78, 367]]);
  assert.strictEqual(rows[0].n, 0, 'Seed-İlanlar mit Wikimedia-Hinweis');
  const s = fs.readFileSync(path.join(ROOT, 'api', 'scripts', 'fix26-gorsel-aciklama.js'), 'utf8');
  assert.match(s, /i\.user_id <> ALL\(\$2\)/);
  assert.match(s, /u\.test_verisi/);
  assert.match(s, /ACIKLAMA_GORSEL/);
  assert.ok(!/Wikimedia/i.test(require('../src/lib/ornekGorsel').ACIKLAMA_GORSEL));
});
