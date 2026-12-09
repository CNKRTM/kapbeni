// Fix-Paket 2 (09.12.2026), Punkt 4/5: Benachrichtigungstexte in 7 Sprachen.
// Prüft ohne Server/DB: (1) jede Vorlage aus Kapbeni_Prod/src/src/lib/bildirimMetin.ts hat in allen sechs
// Sprachdateien i18n/<dil>/bildirim.ts eine Übersetzung mit denselben {platzhaltern}; (2) typische Texte, wie
// das Backend sie heute baut (auch Altbestand), werden von einer Vorlage erkannt; (3) die Push-Vorlagen
// für Zahlung/İade gibt es in allen Sprachen.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];

function vorlagen() {
  const ts = fs.readFileSync(path.join(SRC, 'lib', 'bildirimMetin.ts'), 'utf8');
  const block = ts.split('export const VORLAGEN: string[] = [')[1].split('\n]')[0];
  return block.split('\n').map((z) => z.trim()).filter((z) => z && !z.startsWith('//')).map((z) => JSON.parse(z.replace(/,$/, '')));
}
function sozluk(dil) {
  const ts = fs.readFileSync(path.join(SRC, 'i18n', dil, 'bildirim.ts'), 'utf8');
  const obj = '{' + ts.split('const s: Record<string, string> = {')[1].split('\n}\nexport default s')[0] + '}';
  // Kommentarzeilen (seit Fix 3) entfernen
  return JSON.parse(obj.split('\n').filter((z) => !z.trim().startsWith('//')).join('\n').replace(/,\s*}$/, '}'));
}
// Gleiche Umsetzung wie vorlageMuster() im Frontend
function muster(v) {
  const namen = [];
  const q = v.split(/(\{\w+\})/).map((x) => {
    const m = /^\{(\w+)\}$/.exec(x);
    if (m) { namen.push(m[1]); return '([\\s\\S]+?)'; }
    return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return { re: new RegExp('^' + q + '$'), namen };
}
const platz = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');

test('Fix-Paket 2: jede Vorlage in allen 6 Sprachen mit denselben Platzhaltern', () => {
  const v = vorlagen();
  assert.ok(v.length >= 60, 'Vorlagen geladen: ' + v.length);
  for (const d of DILLER) {
    const s = sozluk(d);
    for (const x of v) {
      assert.ok(s[x], `${d}: Übersetzung fehlt für „${x}“`);
      assert.strictEqual(platz(s[x]), platz(x), `${d}: Platzhalter weichen ab bei „${x}“`);
    }
  }
});

test('Fix-Paket 2: Backend-Texte (neu und Altbestand) werden erkannt', () => {
  const ms = vorlagen().sort((a, b) => b.length - a.length).map(muster);
  // Fix 4: Altbestand mit „…“ wird im Frontend vorher normalisiert (lib/bidi.ts anfuehrungNormal)
  const normal = (s) => s.replace(/„([^“”„]*)[“”]/g, '"$1"');
  const treffer = (s) => ms.some((m) => m.re.test(normal(s)));
  const beispiele = [
    'Ayşe Y. size mesaj gönderdi',
    'Yeni teklif: 520 TL',
    'Bir kullanıcı, "iPhone 13 128 GB" ilanınıza teklif verdi.',
    'Teklifiniz kabul edildi: 1.250 TL',
    '"Bisiklet" için 300 TL teklifiniz reddedildi. Daha yüksek yeni bir teklif verebilirsiniz.',
    'Satıcı "Masa" için 400 TL teklifine 450 TL karşı teklif verdi. Kabul edebilir veya yeni teklif verebilirsin.',
    'Ödemeniz alındı: 149,00 TL',
    'KB-000123 numaralı siparişiniz onaylandı. Süper İlan artık aktif.',
    'İade yapıldı: 149,00 TL',
    'KB-000123 numaralı siparişinizin tutarı ödeme kuruluşuna iade edildi. Kartınıza yansıma süresi bankanıza bağlıdır.',
    'Takip numarası: AB123456. Gönderi takibini Yurtiçi Kargo yapar; Kap Beni gönderi takibi yapmaz.',
    'Kayıtlı aramanda 3 yeni ilan: bisiklet',
    'Alışveriş nasıl geçti? satıcıyı 1–5 yıldızla değerlendirebilirsin. Değerlendirmeler iki taraf da değerlendirince veya 14 gün sonra görünür.',
    '„Koltuk“ ilanının Süper İlan süresi yarın sona eriyor. İstersen uzatabilirsin.',
    '"Koltuk" ilanının Süper İlan’ı KB-000406 numaralı siparişin iadesi nedeniyle sona erdi. Ücret iadesi: 28,56 TL. İlanın normal şekilde yayında kalmaya devam ediyor.',
    '„Koltuk“ ilanının Süper İlan süresi KB-000406 numaralı siparişin iadesi nedeniyle kısaldı. Ücret iadesi: 28,56 TL.',
    'Hesabınız yeniden etkin',
  ];
  for (const b of beispiele) assert.ok(treffer(b), 'nicht erkannt: ' + b);
  // Freitexte bleiben unverändert (kein Treffer)
  assert.ok(!treffer('Merhaba, ürün hâlâ satılık mı?'));
  // Lange Vorlage gewinnt vor der kurzen („Takip numarası: {no}“)
  const lang = ms.find((m) => m.re.test('Takip numarası: X1. Gönderi takibini Aras yapar; Kap Beni gönderi takibi yapmaz.'));
  assert.deepStrictEqual(lang.namen, ['no', 'firma']);
});

test('Fix-Paket 2: Push-Vorlagen Zahlung/İade in 7 Sprachen', () => {
  const { metin } = require('../src/lib/pushMetin');
  for (const d of ['tr', ...DILLER]) {
    for (const a of ['odeme_alindi', 'odeme_super', 'iade_yapildi']) {
      const m = metin(a, { tutar: '149,00 TL', siparis: 'KB-1' }, d);
      assert.ok(m && m.baslik && !/\{/.test(m.baslik + m.icerik), `${a}/${d}`);
    }
  }
});
