// E2E3 (10.12.2026, Geschäftskunde mit 30-Tage-Paket): Quelltextprüfungen für die beiden Funde.
// 1. geriTusu: „ausstehend“ wird beim Planen des Zurück sofort erhöht (nicht erst im Microtask), sonst
//    entfernt das history.go(-n) den Eintrag eines im selben Render geöffneten Fensters (Süper-Kasse
//    nach „★ Süper yap“ ging sofort wieder zu).
// 2. Kategoriesuche der İlan-ver-Maske findet „matkap“, „darbeli“, „vidalama“ (Elektrikli El Aletleri).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

test('geriTusu: ausstehend++ steht vor queueMicrotask, nicht darin', () => {
  const s = lies('lib', 'geriTusu.ts');
  const m = s.match(/function zurueck\(\) \{([\s\S]*?)\n\}/);
  assert.ok(m, 'zurueck() gefunden');
  const rumpf = m[1];
  const iA = rumpf.indexOf('ausstehend++');
  const iQ = rumpf.indexOf('queueMicrotask');
  assert.ok(iA > 0 && iQ > 0 && iA < iQ, 'ausstehend++ vor queueMicrotask');
  assert.strictEqual((rumpf.match(/ausstehend\+\+/g) || []).length, 1, 'genau einmal');
});

test('İlan ver: /yz/tanimla nur mit Titel, Marke oder Fototext (sonst 400 im Log)', () => {
  const s = lies('components', 'SellModal.tsx');
  const m = s.match(/const yzTaniHole = async[\s\S]*?yzMetinTani\(/);
  assert.ok(m, 'yzTaniHole gefunden');
  assert.match(m[0], /if \(!o0\.baslik && !o0\.marka && !\(analiz\.metin \|\| ''\)\.trim\(\)\) return r/);
});

test('İlan ver: Kategoriesuche kennt matkap/darbeli/vidalama', () => {
  const s = lies('components', 'SellModal.tsx');
  const m = s.match(/'elektrikli-el-aletleri': \[([^\]]*)\]/);
  assert.ok(m, 'Eintrag elektrikli-el-aletleri');
  for (const w of ['matkap', 'darbeli', 'vidalama']) assert.ok(m[1].includes(`'${w}'`), w);
});

test('İlan ver: Kategoriesuche faltet Türkisch („hoparlor“ findet Hoparlör)', () => {
  const s = lies('components', 'SellModal.tsx');
  const m = s.match(/const treffer = useMemo\(\(\) => \{[\s\S]*?return out[^\n]*?\.slice/);   // Fix 18: Namenstreffer zuerst (sort)
  assert.ok(m, 'treffer gefunden');
  assert.match(m[0], /const q = tuerkischFalten\(suche\.trim\(\)\)/);
  assert.match(m[0], /tuerkischFalten\(label\)\.includes\(q\)/);
  assert.doesNotMatch(m[0], /kleinTr\(/);
  // Faltregel selbst
  const f = lies('data', 'iller.ts');
  assert.match(f, /'Ö':'o','ö':'o'/);
});

test('YZ: „Tire“/„Wheel“ ohne Fahrzeug-Begriff → keine Kategorie Jant & Lastik (Saugroboter, Lautsprecher)', async () => {
  const yz = require('../src/lib/yzTaksonomi');
  try {
    // ohne userId: keine Selbsterweiterung, nichts wird geschrieben
    const robot = await yz.eslestir({ etiketler: [{ ad: 'Tire', guven: 0.85 }, { ad: 'Floor', guven: 0.7 }] });
    assert.ok(!robot.kategori || !/lastik|jant|araba/.test(robot.kategori.slug + ' ' + (robot.kategori.yol || '')), 'Saugroboter nicht als Reifen: ' + JSON.stringify(robot.kategori));
    const box = await yz.eslestir({ etiketler: [{ ad: 'Wheel', guven: 0.77 }] });
    assert.ok(!box.kategori || !/lastik|jant/.test(box.kategori.slug), 'Lautsprecher nicht als Felge');
    // mit Fahrzeug-Kontext weiter erkannt
    const reifen = await yz.eslestir({ etiketler: [{ ad: 'Tire', guven: 0.85 }, { ad: 'Automotive tire', guven: 0.8 }, { ad: 'Car', guven: 0.7 }] });
    assert.ok(reifen.kategori, 'Reifen mit Fahrzeug-Kontext hat eine Kategorie');
    // Client-Heuristik spiegelt die Regel
    const a = lies('lib', 'ilanAsistan.ts');
    assert.match(a, /if \(FORM_ETIKET\.has\(ad\) && !fahrzeugDa && e\.guven < 0\.95\) continue/);
  } finally {
    await require('../src/db/pool').pool.end().catch(() => {});
  }
});

test('Hesabım-Karte: laufendes Süper + Kontingent bricht um (kein Buchstabensalat am Handy)', () => {
  const css = lies('styles', 'kb.css');
  assert.match(css, /\.kb-hs-ilan \.alt:has\(\.kb-spr-etiket\)\{flex-wrap:wrap\}/);
  assert.match(css, /\.kb-hs-ilan \.alt:has\(\.kb-spr-etiket\)>button\{flex:1 1 100%/);
});
