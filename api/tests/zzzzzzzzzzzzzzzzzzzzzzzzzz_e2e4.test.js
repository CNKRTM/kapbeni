// E2E4 (12.12.2026, gemischter Test App + Web): Quelltextprüfungen für die Funde.
// F1: Hinweis-Link „Fotoğraftan yapay zekâ önerisiyle…“ öffnet in neuem Tab (sonst blieb die Maske unsichtbar offen).
// F2: yasaklı-Ergebnis der Foto-Erkennung füllt keine Felder und zeigt den Hinweis im Foto-Schritt;
//     ein alter yasaklı-Hinweis wird bei einem gültigen Ergebnis gelöscht.
// F3: YZ-Açıklama-Vorschlag ohne „Kategori: …“.
// F6: Bewertungsfenster im Hesabım liegt außerhalb von icerik() (Lade-Zustand baute es leer neu auf).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

test('F1: Uygulama-Hinweis öffnet in neuem Tab', () => {
  const s = lies('components', 'SellModal.tsx');
  assert.match(s, /<a href="\/#\/uygulama" target="_blank" rel="noopener noreferrer" className="iv-app-not">/);
});

test('F2: yasaklı → kein Feld füllen, früh zurück; sonst Hinweis zurücksetzen (Gerät + Cloud)', () => {
  const s = lies('components', 'SellModal.tsx');
  const frueh = s.match(/if \(z\.yasakli\) \{ setYzHinweis\('yasakli'\); setFotoOneri\(null\); setFotoOneriKey\(quelle\(b\)\); return \}/g) || [];
  assert.strictEqual(frueh.length, 2, 'beide Pfade');
  const reset = s.match(/setYzHinweis\(\(h\) => h === 'yasakli' \? '' : h\)/g) || [];
  assert.strictEqual(reset.length, 1, 'Reset im Geräte-Pfad');
  assert.ok(s.includes("setYzHinweis((h) => h === 'yasakli' || (h === 'bos' && (z.o.baslik || z.o.kategoriSlug)) ? '' : h)"), 'Reset im Cloud-Pfad inkl. „bos“');
  assert.doesNotMatch(s, /if \(z\.yasakli\) setYzHinweis\('yasakli'\)\n/);
});

test('F2: Foto-Schritt zeigt yasaklı-Hinweis', () => {
  const s = lies('components', 'SellModal.tsx');
  const i = s.indexOf('data-f="fotoOneri"');
  assert.ok(i > 0);
  assert.ok(s.slice(i, i + 600).includes("yzHinweis === 'yasakli'"));
});

test('F3: Açıklama-Vorschlag ohne Kategorie-Pfad', () => {
  const s = lies('components', 'SellModal.tsx');
  assert.doesNotMatch(s, /\$\{t\('Kategori'\)\}: \$\{td \? td\.label/);
  assert.match(s, /aciklama = t\('\{urun\} satılık\.', \{ urun: baslik \}\)\.slice\(0, ACIKLAMA_MAX\)/);
});

test('F6: DegerlendirmeSheet nicht innerhalb von icerik()', () => {
  const s = lies('pages', 'Dashboard.tsx');
  const a = s.indexOf('const icerik = () =>');
  const e = s.indexOf('<Inhalt render=');
  const i = s.indexOf('<DegerlendirmeSheet');
  assert.ok(a > 0 && e > a && i > e, 'Sheet nach <Inhalt>, nicht im switch');
  assert.strictEqual((s.match(/<DegerlendirmeSheet /g) || []).length, 1);
});

test('F5: Details zieht Açıklama aus der Detail-Antwort nach', () => {
  const s = lies('pages', 'Details.tsx');
  assert.match(s, /setAciklamaDetay\(typeof data\.aciklama === 'string' \? data\.aciklama : ''\)/);
  assert.match(s, /\{listing\.description \|\| aciklamaDetay \|\| t\('Satıcı açıklama eklememiş\.'\)\}/);
});

test('F7: Kategoriesuche mit mehreren Wörtern fällt auf Wort-Treffer zurück', () => {
  const s = lies('components', 'SellModal.tsx');
  const i = s.indexOf('const treffer = useMemo(');
  const block = s.slice(i, s.indexOf('}, [suche, kategoriler])', i));
  assert.match(block, /const ganz = sammle\(q\)/);
  assert.ok(block.includes(String.raw`suche.trim().split(/\s+/)`), 'Wörter getrennt');
  assert.match(block, /sort\(\(a, b\) => b\.n - a\.n/);
});

test('F9: Kategoriesuche kennt gamepad / oyun kolu (Konsol Aksesuarları)', () => {
  const s = lies('components', 'SellModal.tsx');
  const m = s.match(/'konsol-aksesuarlari': \[([^\]]*)\]/);
  assert.ok(m, 'Eintrag konsol-aksesuarlari');
  for (const w of ['gamepad', 'oyun kolu', 'joystick']) assert.ok(m[1].includes(`'${w}'`), w);
});
