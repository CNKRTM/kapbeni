// ════════════════════════════════════════════════════════════════════════════
//  Fix 25 (13.12.2026, GO Burak): Seed-Skripte nutzen nur noch eigene „ÖRNEK“-Bilder
//  (lib/ornekGorsel.js) statt fremder Fotos (Wikimedia/Unsplash). Nur lesend: prüft Dateien und
//  erzeugt ein Bild im Speicher. Schreibt nichts, führt kein Seed-Skript aus.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const ornekGorsel = require('../src/lib/ornekGorsel');

const SKRIPTE = path.join(__dirname, '..', 'scripts');

/** Alle Dateien unter api/scripts (rekursiv), Pfad relativ zu scripts/. */
function dateien(ordner = SKRIPTE, basis = '') {
  const out = [];
  for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
    const rel = path.join(basis, e.name);
    if (e.isDirectory()) out.push(...dateien(path.join(ordner, e.name), rel));
    else out.push(rel);
  }
  return out;
}
const lies = (rel) => fs.readFileSync(path.join(SKRIPTE, rel), 'utf8');

// Fremde Bildquellen (Hosts und Dienste), die in Seeds nicht vorkommen dürfen
const FREMD = /wikimedia|wikipedia\.org|unsplash|pexels|pixabay|picsum|loremflickr|placeimg|placekitten|placehold|dummyimage|flickr|shutterstock|istockphoto|gettyimages|freepik|googleusercontent|redeal24/i;
// Direkte Bild-Adresse im Netz
const BILD_URL = /https?:\/\/[^\s'"`)]+\.(jpe?g|png|webp|gif|avif|heic)\b/i;
// Seed-Skripte, die Muster-İlanlar mit Bildern anlegen oder deren Bilder ersetzen
const ILAN_SEEDS = ['seed-testkunden.js', 'testilan-fotolar.js', 'ornek-ilanlar.js', 'ornek-gorsel-yenile.js'];

test('Seeds: keine fremden Bildquellen, keine Bild-URLs, keine Bilddateien in api/scripts', () => {
  const alle = dateien();
  assert.ok(alle.length > 5);
  for (const rel of alle) {
    assert.doesNotMatch(rel, /\.(jpe?g|png|webp|gif|avif|heic)$/i, `Bilddatei im Skriptordner: ${rel}`);
    const t = lies(rel);
    assert.doesNotMatch(t, FREMD, `fremde Bildquelle in ${rel}`);
    assert.doesNotMatch(t, BILD_URL, `Bild-URL in ${rel}`);
    assert.doesNotMatch(t, /seed-fotos/, `Verweis auf seed-fotos in ${rel}`);
  }
  assert.ok(!fs.existsSync(path.join(SKRIPTE, 'seed-fotos')), 'Ordner seed-fotos ist entfernt');
});

test('İlan-Seeds: Bilder nur aus lib/ornekGorsel, kein Netzabruf, kein Fotoordner', () => {
  for (const rel of ILAN_SEEDS) {
    const t = lies(rel);
    assert.match(t, /require\('\.\.\/src\/lib\/ornekGorsel'\)/, `${rel} nutzt ornekGorsel`);
    assert.match(t, /ornekGorsel\.musterbild\(/, `${rel} erzeugt ÖRNEK-Bilder`);
    // Keine Bilddateien von der Platte einlesen (früher seed-fotos/*.jpg bzw. Entwurfsfotos)
    assert.doesNotMatch(t, /readFileSync\([^)]*(\.jpe?g|foto)/i, `${rel} liest keine Fotodatei`);
    // Netzabrufe nur gegen die eigene API (ornek-ilanlar: POST an 127.0.0.1)
    for (const m of t.matchAll(/https?:\/\/[^\s'"`)]+/g)) assert.match(m[0], /^http:\/\/127\.0\.0\.1[:/]/, `${rel}: ${m[0]}`);
    assert.doesNotMatch(t, /require\('(axios|node-fetch|https?)'\)/, `${rel} lädt nichts herunter`);
  }
  // Beschreibungstext der Seed-İlanlar nennt keine fremde Bildquelle mehr
  for (const rel of ['seed-testkunden.js', 'testilan-fotolar.js']) assert.match(lies(rel), /ornekGorsel\.ACIKLAMA_GORSEL/);
});

test('Konten 1, 547, 548 bleiben ausgeschlossen', () => {
  assert.deepStrictEqual([...ornekGorsel.KORUNAN], [1, 547, 548]);
  assert.ok(Object.isFrozen(ornekGorsel.KORUNAN));
  assert.match(lies('ornek-gorsel-yenile.js'), /const KORUNAN = \[1, 547, 548\]/);
  for (const rel of ['seed-testkunden.js', 'testilan-fotolar.js']) {
    const t = lies(rel);
    assert.match(t, /const KORUNAN = ornekGorsel\.KORUNAN/, rel);
    // Jede Abfrage auf users/Testkonten schließt die geschützten Konten über KORUNAN aus, nicht nur id 1
    assert.doesNotMatch(t, /id\s*<>\s*1\b|id\s*!=\s*1\b/, `${rel}: nur id<>1`);
    assert.match(t, /<> ALL\(\$\d::int\[\]\)/, rel);
  }
  // ornek-ilanlar schreibt nur für das Testkonto 15
  assert.match(lies('ornek-ilanlar.js'), /const TESTKONTO = 15;/);
});

test('ÖRNEK-Bild: eigenes PNG 1200×900 mit Kennzeichnung, Namensregel', async () => {
  const svg = ornekGorsel.musterSvg('Espresso makinesi <Lelit> & Co', 0, 7);
  assert.match(svg, />ÖRNEK</);
  assert.match(svg, /Örnek görsel · gerçek ürün fotoğrafı değildir/);
  assert.match(svg, /&lt;Lelit&gt;/, 'Titel ist escaped');
  assert.match(svg, />&amp; Co</, 'Titel ist escaped');
  assert.doesNotMatch(svg, /<Lelit>/);
  assert.doesNotMatch(svg, /<image|href=/, 'keine eingebetteten oder verlinkten Fremdbilder');
  const png = await ornekGorsel.musterbild('Akıllı saat, kare kasa', 1, 5);
  const meta = await sharp(png).metadata();
  assert.strictEqual(meta.format, 'png');
  assert.strictEqual(meta.width, 1200);
  assert.strictEqual(meta.height, 900);
  assert.match(ornekGorsel.dosyaAdi('abc', 2), /^abc_ornek2_lg\.webp$/);
  // Lange Titel: höchstens zwei Zeilen
  assert.ok(ornekGorsel.zeilen('a '.repeat(80)).length <= 2);
  assert.doesNotMatch(ornekGorsel.ACIKLAMA_GORSEL, FREMD);
});
