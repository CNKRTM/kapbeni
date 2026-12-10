// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a (10.12.2026) – E1/E3: Push-Registrierung in der App.
//  - registrationError wird gemerkt, an den Server gemeldet (push-kayit-hatasi) und erneut versucht
//  - Deneme ohne Gerät: in der App mit Erlaubnis eigene Meldung „konnte nicht registriert werden“
//  - Meldung in 6 Übersetzungen
//  Reine Quelltext-Prüfung, kein Push, keine DB.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

test('push.ts: Fehler melden und erneut versuchen', () => {
  const s = lies('lib', 'push.ts');
  assert.match(s, /addListener\('registrationError', \(e\)/);
  assert.match(s, /\/bildirimler\/push-kayit-hatasi/);
  assert.match(s, /TEKRAR_MS = \[/);
  assert.match(s, /export function pushKayitHatasi/);
  assert.match(s, /export async function pushYenidenKaydet/);
  assert.match(s, /visibilitychange/);
});

test('BildirimAyarlari: Meldung bei Gerät ohne Registrierung', () => {
  const s = lies('components', 'kb', 'BildirimAyarlari.tsx');
  assert.match(s, /IST_APP && izin === 'granted'/);
  assert.match(s, /henüz kaydedilemedi/);
  assert.match(s, /pushYenidenKaydet\(\)/);
});

test('Übersetzungen fix8a_push in 6 Sprachen', () => {
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies('i18n', d, 'fix8a_push.ts');
    assert.strictEqual((s.match(/henüz kaydedilemedi/g) || []).length, 2, d);
    assert.match(s, /\{hata\}/, d);
  }
});

test('Server: Endpunkt push-kayit-hatasi vorhanden', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'bildirimler.js'), 'utf8');
  assert.match(s, /push-kayit-hatasi/);
  assert.match(s, /kayit_hatasi/);
});
