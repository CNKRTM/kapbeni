// Unit-Test der Info-Mail „İlanınız yayında“ (lib/ilanYayindaMail.js, lib/mailMetin.js) – ohne DB, ohne Netz.
// Lauf: node --test tests/ilan_yayinda_mail_birim.test.js
const test = require('node:test');
const assert = require('node:assert');
const m = require('../src/lib/ilanYayindaMail');
const { DILLER, M } = require('../src/lib/mailMetin');

const ilan = { uuid: '637a9e50-2d89-4040-a274-38e080fab704', baslik: 'Mobilya <b>&</b>', foto_url: '/uploads/ilanlar/x_0_lg.webp' };

test('alle 7 Sprachen vollständig', () => {
  const felder = Object.keys(M.ilan_yayinda.tr);
  for (const d of DILLER) for (const f of felder) assert.ok(M.ilan_yayinda[d][f], `${d}.${f} fehlt`);
});

test('Links, Logo, Bild absolut; Titel escaped; Text-Teil vorhanden', () => {
  const r = m.olustur({ ilan, ad: 'Ayşe', dil: 'tr' });
  assert.match(r.html, /href="https:\/\/kapbeni\.com\/#\/panel\/ilanlarim\?super=1"/);
  assert.match(r.html, /href="https:\/\/kapbeni\.com\/#\/ilan\/637a9e50-2d89-4040-a274-38e080fab704"/);
  assert.match(r.html, /src="https:\/\/kapbeni\.com\/mail\/kapbeni-logo-mail\.png"/);
  assert.match(r.html, /src="https:\/\/kapbeni\.com\/uploads\/ilanlar\/x_0_lg\.webp"/);
  assert.ok(!r.html.includes('<b>&</b>') && r.html.includes('Mobilya &lt;b&gt;&amp;&lt;/b&gt;'));
  assert.ok(!/base64/i.test(r.html));
  assert.match(r.text, /panel\/ilanlarim\?super=1/);
  assert.equal(r.konu, 'İlanınız yayında: Mobilya <b>&</b>');
});

test('AR ist RTL, Rückfall TR bei unbekannter Sprache, Sprache aus de-DE', () => {
  assert.match(m.olustur({ ilan, dil: 'ar' }).html, /<html lang="ar" dir="rtl"/);
  assert.equal(m.olustur({ ilan, dil: 'xx' }).dil, 'tr');
  assert.equal(m.olustur({ ilan, dil: 'de-DE' }).dil, 'de');
});

test('kein Kaufangebot, kein Preis, keine verbotenen Begriffe (alle Sprachen)', () => {
  const verboten = /güvence|güvenli ödeme|treuhand|escrow|kargo takib|incelen|süper|super|fiyat|preis|price|satın al|kaufen|buy|₺|\bTL\b/i;
  for (const d of DILLER) {
    const r = m.olustur({ ilan: { ...ilan, baslik: 'X' }, ad: 'A', dil: d });
    const sichtbar = (r.html.replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ') + ' ' + r.text.replace(/https?:\/\/\S+/g, ' ') + ' ' + r.konu);
    assert.ok(!verboten.test(sichtbar), `${d}: ${sichtbar.match(verboten)}`);
  }
});

test('Versandregeln: Schalter, Testkonto, Tercih, Adresse', () => {
  const ok = { email: 'a@b.com', user_durum: 'aktif', test_verisi: false, bildirim_email: true };
  assert.equal(m.atlamaSebebi(ok, true), null);
  assert.equal(m.atlamaSebebi(ok, false), 'atlandi:kapali');
  assert.equal(m.atlamaSebebi({ ...ok, test_verisi: true }, true), 'atlandi:test');
  assert.equal(m.atlamaSebebi({ ...ok, bildirim_email: false }, true), 'atlandi:tercih');
  assert.equal(m.atlamaSebebi({ ...ok, email: 'silindi+5@silindi.kapbeni.invalid' }, true), 'atlandi:adres');
  assert.equal(m.atlamaSebebi({ ...ok, silindi_at: new Date() }, true), 'atlandi:silindi');
  assert.equal(m.atlamaSebebi({ ...ok, bildirim_email: null }, true), null);
});

test('Süper-Knopf: nur wenn verlangt, Link mit ilan=, kein Preis', () => {
  const ohne = m.olustur({ ilan, dil: 'tr' });
  assert.ok(!ohne.html.includes('ilan=637a9e50') && !/Süper İlan'a çevir/.test(ohne.html + ohne.text));
  for (const d of DILLER) {
    const mit = m.olustur({ ilan: { ...ilan, baslik: 'X' }, dil: d, superButon: true });
    assert.match(mit.html, /href="https:\/\/kapbeni\.com\/#\/panel\/ilanlarim\?super=1&ilan=637a9e50-2d89-4040-a274-38e080fab704"/);
    assert.ok(mit.html.includes(M.ilan_yayinda[d].superButon.replace("'", '&#39;')), d);
    assert.match(mit.text, /ilanlarim\?super=1&ilan=/);
    const sichtbar = mit.html.replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+/g, ' ') + mit.text.replace(/https?:\/\/\S+/g, ' ');
    assert.ok(!/fiyat|preis|price|₺|\bTL\b|\d+[.,]\d{2}/i.test(sichtbar), d);
  }
});

test('Boost-Prüfung im Moment des Versands: aktiver Boost → kein Knopf, abgelaufen/keiner → Knopf', () => {
  const jetzt = new Date('2026-12-07T12:00:00Z');
  // P6: Süper-Knopf nur mit Werbe-Zustimmung (bildirim_promosyon=true)
  const aktiv = { boost_type: 'super', boost_bitis: '2026-12-14T10:00:00Z', bildirim_promosyon: true };
  const abgelaufen = { boost_type: 'super', boost_bitis: '2026-12-01T10:00:00Z', bildirim_promosyon: true };
  const keiner = { boost_type: null, boost_bitis: null, bildirim_promosyon: true };
  assert.equal(m.superButonGoster({ ...keiner, bildirim_promosyon: false }, true, jetzt), false);
  assert.equal(m.superButonGoster({ ...keiner, bildirim_promosyon: null }, true, jetzt), false);
  assert.equal(m.boostAktif(aktiv, jetzt), true);
  assert.equal(m.boostAktif(abgelaufen, jetzt), false);
  assert.equal(m.boostAktif(keiner, jetzt), false);
  assert.equal(m.superButonGoster(aktiv, true, jetzt), false);
  assert.equal(m.superButonGoster(abgelaufen, true, jetzt), true);
  assert.equal(m.superButonGoster(keiner, true, jetzt), true);
  // Schalter aus (Code-Standard) → nie ein Knopf
  assert.equal(m.superButonGoster(keiner, false, jetzt), false);
});
