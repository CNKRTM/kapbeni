// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a UI (10.12.2026) – reine Quelltext-Prüfungen (fs), keine DB, keine API, kein Token.
//
//  - E4  Kategorienamen übersetzt (tk/tkYol) in Benzer İlanlar, Keşfet-Vorschlägen, Canlı Arama
//  - E6  Adressen: kein sichtbares „Teslimat“, Erklärung, Löschen nur über OnayModal
//  - E8  Teklif-Hinweis auf der Detailseite je Status
//  - E9  Bildzähler LTR isoliert
//  - E11 Abmelden verlässt geschützte Seiten
//  - K9  Vorteilsliste Süper İlan in Paketauswahl und Kasse (Fix-6-Absatz nicht doppelt)
//  - Übersetzungen fix8a_ui in 6 Sprachen mit identischen Schlüsseln, keine verbotenen Wörter
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const SPRACHEN = ['de', 'en', 'ar', 'ru', 'uk', 'az'];

// Schlüssel einer Übersetzungsdatei (Format: "TR": "Text",)
function schluessel(datei) {
  const s = fs.readFileSync(datei, 'utf8');
  const obj = {};
  for (const m of s.matchAll(/^\s+("(?:[^"\\]|\\.)*"):\s*("(?:[^"\\]|\\.)*"),\s*$/gm)) obj[JSON.parse(m[1])] = JSON.parse(m[2]);
  return obj;
}

test('K9: Vorteilsliste in SuperSecim und SuperKasse, Fix-6-Absatz nicht doppelt', () => {
  const comp = lies('components', 'kb', 'SuperVorteile.tsx');
  for (const k of ['Süper İlan’a 1 video ekleyebilirsin', 'Fotoğrafın arka planını kaldır',
    'İlgilenenlere ürün önizlemeli bildirim', 'Süper İlanın Google için öne çıkarılır']) assert.ok(comp.includes(k), k);
  // Fix 8b K8: Hintergrund entfernen funktioniert, „Yakında“ ist weg
  assert.doesNotMatch(comp, /yakinda: true/);
  const secim = lies('components', 'SuperSecim.tsx');
  const kasse = lies('components', 'SuperKasse.tsx');
  assert.match(secim, /<SuperVorteile \/>/);
  assert.match(kasse, /<SuperVorteile \/>/);
  assert.ok(!kasse.includes('kb-spr-bildirim'), 'alter Einzelabsatz entfernt');
  assert.match(lies('styles', 'super.css'), /\.kb-spr-vorteile\{/);
});

test('E6: Adressen ohne sichtbares „Teslimat“, Löschen über OnayModal', () => {
  const s = lies('pages', 'Settings.tsx');
  assert.ok(!/t\('Teslimat/.test(s), 'kein t(\'Teslimat…\')');
  assert.ok(s.includes("t('İletişim adresi')"));
  assert.ok(s.includes('Kap Beni teslimat yapmaz.'));
  assert.match(s, /import OnayModal/);
  assert.match(s, /setAdresSil\(/);
  assert.ok(!/confirm\(/.test(s), 'kein confirm()');
});

test('E8/E9: Teklif-Status auf der Detailseite, Bildzähler LTR', () => {
  const d = lies('pages', 'Details.tsx');
  for (const st of ["'karsi'", "'kabul'", "'reddedildi'", "'suresi_doldu'"]) assert.ok(d.includes(st), st);
  assert.match(d, /kb-det-z" dir="ltr"/);
  assert.match(d, /BILDIRIM_YENILE/);
});

test('E4: Kategorienamen übersetzt', () => {
  assert.match(lies('lib', 'dil.ts'), /export function tkYol/);
  const b = lies('components', 'BenzerIlanlar.tsx');
  assert.match(b, /function katAnzeige/);
  assert.match(b, /\btk\(/);
  assert.match(lies('components', 'kb', 'CanliArama.tsx'), /tkYol\(/);
  assert.match(lies('pages', 'Discover.tsx'), /tk\(k\.ad\)/);
});

test('E11: Abmelden verlässt geschützte Seiten', () => {
  const a = lies('App.tsx');
  assert.match(a, /\['dashboard', ?'ayarlar', ?'messages', ?'favorites', ?'profile'\]\.includes\(activeTab\)/);
  assert.match(a, /sellNachLaden/);
});

test('fix8a_ui: 6 Sprachen, gleiche Schlüssel, Platzhalter, keine verbotenen Wörter', () => {
  const basis = schluessel(path.join(SRC, 'i18n', 'de', 'fix8a_ui.ts'));
  const keys = Object.keys(basis).sort();
  assert.ok(keys.length >= 18);
  const verboten = /güvence|güvenli ödeme|treuhand|kargo takibi|ilan incelenir|garanti/i;
  for (const l of SPRACHEN) {
    const datei = path.join(SRC, 'i18n', l, 'fix8a_ui.ts');
    assert.ok(fs.existsSync(datei), datei);
    const o = schluessel(datei);
    assert.deepStrictEqual(Object.keys(o).sort(), keys, `Schlüssel ${l}`);
    for (const [k, v] of Object.entries(o)) {
      assert.ok(v && v.trim(), `${l}: leer ${k}`);
      for (const ph of ['{ad}', '{fiyat}']) assert.strictEqual(k.includes(ph), v.includes(ph), `${l}: ${ph} in ${k}`);
      assert.ok(!verboten.test(k) && !verboten.test(v), `${l}: verbotenes Wort in ${k}`);
    }
  }
  // Alle Schlüssel der Vorteilsliste sind übersetzt
  const comp = lies('components', 'kb', 'SuperVorteile.tsx');
  for (const m of comp.matchAll(/metin: '([^']+)'/g)) assert.ok(keys.includes(m[1]), m[1]);
});
