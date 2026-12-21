// Fix 32 (21.12.2026): Örnek-Karten ohne Favori-Herz, Cloudflare-Rand-Cache 1 Stunde
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('fix32: ProductCard zeigt auf Örnek-Karten kein Herz (außer schon gemerkt)', () => {
  const s = fs.readFileSync(path.join(__dirname, '../../Kapbeni_Prod/src/src/components/ProductCard.tsx'), 'utf8');
  assert.match(s, /!favGizle && !\(listing\.ornek && !isFav\) && <button/);
});

test('fix32: Medien-Cache am Cloudflare-Rand höchstens 1 Stunde', () => {
  const { CACHE } = require('../src/lib/medyaDepo');
  assert.match(CACHE, /s-maxage=3600\b/);
  assert.doesNotMatch(CACHE, /s-maxage=86400/);
});
