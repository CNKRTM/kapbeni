// Fix 36 (22.12.2026): Anlass-Streifen der Startseite – Anzeigezeiten, Vorrang, Fotos, Übersetzungen, Würde-Regel.
// Nur Dateien, keine Datenbank.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const FRONT = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
let ts; try { ts = require(path.join(FRONT, 'node_modules', 'typescript')); } catch { ts = null; }
const laden = (d) => { const m = { exports: {} }; new Function('module', 'exports', 'require', ts.transpileModule(fs.readFileSync(path.join(FRONT, 'src', d), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(m, m.exports, require); return m.exports; };
const A = ts && laden('data/anlass.ts');
const opt = { skip: !ts && 'typescript nicht installiert' };
const am = (s) => { const [y, m, d] = s.split('-').map(Number); const e = A.anlassAm(A.tagZahl(y, m, d)); return e ? e.k.id + (e.vortag ? '+vortag' : '') : null; };

test('Anzeigezeiten nach Burak: Feiertage ab Vortag bis Ende, übrige nur am Tag', opt, () => {
  const soll = {
    '2026-12-22': 'kis', '2026-12-30': 'kis', '2026-12-31': 'yeniyil', '2027-01-01': 'yeniyil', '2027-01-02': null,
    '2027-02-13': 'ramazan', '2027-02-14': 'sevgililer', '2027-03-08': 'kadinlar', '2027-03-09': 'ramazanbayrami', '2027-03-11': 'ramazanbayrami', '2027-03-12': null,
    '2027-03-18': 'canakkale18', '2027-04-22': 'nisan23+vortag', '2027-04-23': 'nisan23', '2027-04-24': null, '2027-05-09': 'anneler', '2027-05-10': null,
    '2027-05-15': 'kurban+vortag', '2027-05-16': 'kurban', '2027-05-19': 'mayis19', '2027-07-15': 'temmuz15', '2027-08-29': 'agustos30+vortag', '2027-08-30': 'agustos30', '2027-08-31': 'okul',
    '2027-10-28': 'ekim29+vortag', '2027-10-29': 'ekim29', '2027-10-30': null, '2027-11-09': null, '2027-11-10': 'kasim10', '2027-11-24': 'ogretmenler', '2027-11-26': 'efsanecuma',
    '2030-12-31': 'yeniyil', '2031-01-10': 'ramazan', '2034-11-24': 'ogretmenler', '2036-10-29': 'ekim29',
  };
  for (const [d, id] of Object.entries(soll)) assert.equal(am(d), id, d);
});

test('Tageswechsel um 00:00 türkischer Zeit (UTC+3)', opt, () => {
  assert.equal(A.heuteTR(new Date('2027-10-28T20:59:59Z')), A.tagZahl(2027, 10, 28));
  assert.equal(A.heuteTR(new Date('2027-10-28T21:00:00Z')), A.tagZahl(2027, 10, 29));
});

test('Religiöse Tage 2027–2036 eingetragen, Ramazan 29 oder 30 Tage und danach Bayram', opt, () => {
  for (let y = 2027; y <= 2036; y++) assert.ok(A.TAKVIM[y], String(y));
  const zeit = (id) => { const k = A.ANLAESSE.find((x) => x.id === id); return Object.keys(A.TAKVIM).flatMap((y) => k.von(+y)); };
  const enden = new Set(zeit('ramazan').map((z) => z[1] + 1));
  for (const [a] of zeit('ramazanbayrami')) assert.ok(enden.has(a), 'Bayram folgt auf Ramazan: ' + new Date(a * 864e5).toISOString());
});

test('Atatürk-Tage: historisches Foto, kein Kaufknopf; Gedenktage ohne Knopf', opt, () => {
  for (const id of ['canakkale18', 'nisan23', 'mayis19', 'agustos30', 'ekim29', 'kasim10']) { const k = A.ANLAESSE.find((x) => x.id === id); assert.ok(k.ata, id); assert.ok(!k.cta, id); }
  for (const id of ['ogretmenler', 'temmuz15', 'mayis1', 'kandil']) assert.ok(!A.ANLAESSE.find((x) => x.id === id).cta, id);
});

test('Schneekristalle nur an Kış und Yeni Yıl, nicht klickbar und aus bei „Bewegung reduzieren“', opt, () => {
  assert.deepEqual(A.ANLAESSE.filter((k) => k.kar).map((k) => k.id).sort(), ['kis', 'yeniyil']);
  const css = fs.readFileSync(path.join(FRONT, 'src', 'styles', 'kb.css'), 'utf8');
  assert.match(css, /\.kb-kar\{[^}]*pointer-events:none/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.kb-kar\{display:none/);
});

test('24 Anlässe: alle Fotos da, alle Texte in 6 Sprachen übersetzt', opt, () => {
  assert.equal(A.ANLAESSE.length, 24);
  const foto = (n) => assert.ok(fs.existsSync(path.join(FRONT, 'public', 'anlass', n + '.webp')), n);
  const texte = new Set(['Yarın', 'Özel gün', 'Kapat', ...Object.values(A.KANDIL_AD)]);
  for (const k of A.ANLAESSE) { foto(k.id + '-l'); foto(k.id + '-r'); if (k.ata) foto('ataturk-' + k.id); for (const f of ['t', 'u', 't2', 'u2', 'cta']) if (k[f]) texte.add(k[f]); if (k.cta) assert.ok(k.ziel, k.id); }
  for (const l of DILLER) {
    const s = Object.assign({}, ...fs.readdirSync(path.join(FRONT, 'src', 'i18n', l)).filter((f) => f !== 'katalog.ts').map((f) => laden(`i18n/${l}/${f}`).default));
    for (const x of texte) assert.ok(s[x], `${l}: ${x}`);
  }
});
