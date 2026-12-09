// Unit-Test der Küfür-/Sexartikel-Sperre (lib/moderasyon.js) – ohne DB, ohne Netz.
// Lauf: node --test tests/moderasyon_birim.test.js
const test = require('node:test');
const assert = require('node:assert');
const mod = require('../src/lib/moderasyon');
const { LISTE } = require('../src/lib/moderasyonListe');

const m = mod.derle(LISTE);
const mesaj = (t) => mod.kontrol(m, t, 'mesaj');
const ilan = (t) => mod.kontrol(m, t, 'ilan');

test('Nachrichten: Flüche werden erkannt (TR und Umgehung)', () => {
  const sperren = [
    'bok', 'Bok gibi ürün', 'BOOOK', 'b.o.k', 'b o k', 'ibne', 'i b n e', 'İBNE', 'ıbne', '1bne', 'eşek', 'esek herif', 'eşşek',
    'hıyar', 'hiyar', 'amk', 'a.m.k', '4mk', 'aq', 'orospu', 'orospuçocuğu', 'o r o s p u', '0r0spu', 'piç', 'siktir git', 's1kt1r',
    's*ktir', 'sikerim', 'yarrak', 'yarak kafalı', 'göt', 'götveren', 'kahpe', 'pezevenk', 'gerizekalı', 'geri zekalı', 'salak mısın',
    'sen mal mısın', 'malsın', 'şerefsiz', 'Ş3r3fs1z', 'amına koyayım', 'amınakoyim', 'yavşak', 'kaltak', 'dangalak', 'puşt',
  ];
  { const f = sperren.filter((t) => mesaj(t).temiz); assert.deepEqual(f, [], `sollte sperren: ${f.join(" | ")}`); }
});

test('Nachrichten: international (EN DE AR RU UK AZ)', () => {
  const sperren = [
    'fuck you', 'F.U.C.K', 'fuuuck', 'motherfucker', 'bitch', 'asshole', 'son of a bitch', 'shit',
    'Arschloch', 'Hurensohn', 'Scheiße', 'scheisse', 'fick dich', 'Wichser',
    'sharmouta', 'kos omak', 'شرموطة', 'كس امك', 'يلعن ابوك', 'ابن الكلب',
    'сука', 'блядь', 'хуй', 'пиздец', 'ёбаный', 'еблан', 'suka blyat', 'pizdec', 'нахуй',
    'підор', 'хуйло', 'qəhbə', 'peysər', 'dalbayob', 'gijdillaq',
  ];
  { const f = sperren.filter((t) => mesaj(t).temiz); assert.deepEqual(f, [], `sollte sperren: ${f.join(" | ")}`); }
});

test('Nachrichten: harmlose Wörter bleiben frei', () => {
  const frei = [
    'Merhaba, ürün hâlâ satılık mı?', 'Bokser köpek yavrusu', 'Sikke koleksiyonu', 'Ambalajı açılmamış', 'Masal kitabı',
    'Kasık bandı', 'Şikayet etmek istiyorum', 'sikayet', 'Çok sıkıldım bekliyorum', 'sıkıntı yok', 'Malı aldım teşekkürler',
    'Mal hâlâ duruyor mu?', 'Malzeme listesi', 'Götürü fiyat olur mu', 'Kargoya götürdüm', 'Teşekkürler', 'boks eldiveni',
    'I got it, thanks', 'Send pic please', 'Analysis', 'cocktail glasses', 'Middlesex', 'Seksen bin lira', 'seksi elbise',
    'Fiyat 500 TL', '0532 555 55 55', 'Amin', 'Penisilin', 'Застрахуй машину', 'portakal sıkma makinesi', 'Sıkıştırma aleti',
    'Alles gut, danke', 'Спасибо, всё хорошо', 'شكرا جزيلا', 'Çox sağ ol', 'kıyarak doğradım', 'Pic du Midi',
  ];
  { const f = frei.filter((t) => !mesaj(t).temiz).map((t) => t + " → " + JSON.stringify(mesaj(t))); assert.deepEqual(f, []); }
});

test('İlan: Sexartikel werden gesperrt', () => {
  const sperren = [
    'Dildo sıfır kutusunda', 'Vibratör', 'v1brat0r', 'Yapay vajina', 'Penis pompası', 'Seks oyuncağı', 'sex toy', 'Fleshlight',
    'Şişme bebek', 'prezervatif 12li', 'Durex kondom', 'Kayganlaştırıcı jel', 'erotik iç giyim', 'Porno DVD', 'masturbator',
    'Butt plug set', 'Gleitgel', 'Sexspielzeug', 'вибратор', 'фаллоимитатор', 'презерватив', 'ديلدو', 'Strap-on', 'Viagra',
    'd.i.l.d.o', 'D I L D O',
  ];
  { const f = sperren.filter((t) => ilan(t).temiz); assert.deepEqual(f, [], `sollte sperren: ${f.join(' | ')}`); }
  assert.equal(ilan('Dildo').tip, 'cinsel');
});

test('İlan: erlaubt (Tierverkauf, Gurke, Medizin, Beton)', () => {
  const frei = [
    'Hıyar tohumu 1 kg', 'Taze hıyar', 'Satılık eşek', 'Eşek sütü', 'Sıfır mal, faturalı', 'Jinekolojik muayene masası',
    'Vajinal ultrason probu', 'Beton vibratörü 2 HP', 'Vibratör motoru', 'Bokser yavru', 'Sikke albümü', 'Ambalajlı ürün',
    'Masal seti', 'Kasık fıtığı korsesi', 'Ford Escort 1996', 'Analog fotoğraf makinesi', 'Seksen model araba',
    'Kalıp vibratörü', 'Yangın geciktirici boya',
  ];
  { const f = frei.filter((t) => !ilan(t).temiz).map((t) => t + " → " + JSON.stringify(ilan(t))); assert.deepEqual(f, []); }
});

test('İlan: Flüche im İlan-Text werden als kufur erkannt', () => {
  const r = ilan('Orospu çocukları almasın');
  assert.equal(r.temiz, false);
  assert.equal(r.tip, 'kufur');
});

test('Normalisierung', () => {
  assert.equal(mod.vorbereiten('İBNE'), 'ibne');
  assert.equal(mod.vorbereiten('ŞEREFSİZ'), 'serefsiz');
  assert.equal(mod.vorbereiten('b.o.k'), 'bok');
  assert.equal(mod.vorbereiten('4mk'), 'amk');
  assert.equal(mod.vorbereiten('500 TL'), '500 tl');
  assert.equal(mod.vorbereiten('göt', true), 'göt');
});

test('Ausnahme (izinli) aus der DB hebt Treffer auf', () => {
  const m2 = mod.derle([...LISTE, { kelime: 'boktan film', tip: 'izinli', baglam: 'ikisi' }]);
  assert.equal(mod.kontrol(m2, 'boktan film', 'mesaj').temiz, true);
  assert.equal(mod.kontrol(m2, 'boktan', 'mesaj').temiz, false);
});

// Fix-Paket 2 (09.12.2026, E2E2 Befund 1): KI-Vorschlag „Mchose 5m ACE68“ wurde als „s2m“ gesperrt.
test('Fix-Paket 2: Maße und Modellnamen bleiben frei, Umgehungen weiter gesperrt', () => {
  const frei = [
    'Mchose 5m ACE68 klavye', 'Mchose ACE68 mekanik klavye, kablolu 5m', '5m kablo', '2m', '1m hdmi', '7m hortum',
    '4k monitör', '3d yazıcı', '10kg dambıl seti', '128gb hafıza', '2.5m uzatma', '5k koşu ayakkabısı', '3mm vida',
  ];
  { const f = frei.filter((t) => !ilan(t).temiz || !mesaj(t).temiz); assert.deepEqual(f, [], `sollte frei sein: ${f.join(' | ')}`); }
  const sperren = ['s2m', 'S2M', 's2k', '4mk', '1bne', '0r0spu', 's1kt1r', '5ik', 'siktir git'];
  { const f = sperren.filter((t) => mesaj(t).temiz); assert.deepEqual(f, [], `sollte sperren: ${f.join(' | ')}`); }
});
