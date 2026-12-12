'use strict';
// E2E5 (12.12.2026): Befunde aus dem gemischten Web/App-Test nach Fix 19.
//  1. Echte Lücken (Cezve, Nazar boncuğu) kamen vom Modell mit eksik_guven 0,70–0,75 → nie angelegt.
//     Jetzt reicht für die Lücke min_guven − 0,10 (Produkt weiter ≥ min_guven).
//  2. Geräte-Stufe: Bildbegriffe allein (Gamepad = „Bag 95 %“) wählen nie automatisch (≤ 0,74).
//  3. „Türk kahvesi“ allein (Cezve-Aufdruck) führte zu „Kahve Makinesi“.
//  4. App: Text-Erkennung wartete nur 20 s, die Neuanlage braucht bis zu drei Modellaufrufe.
//  5. App: unsicherer Server → keine Hauptkategorie aus der lokalen Heuristik vorwählen; lange Vorschläge umbrechen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const NUTZER = 641;
const yzk = require('../src/lib/yzKategori');
const yz = require('../src/lib/yzTaksonomi');

const AYARLAR = ['yz_kategori_benzerlik_esik', 'yz_kategori_min_guven', 'yz_kategori_kullanici_gunluk', 'yz_otomatik_ana_aktif', 'yz_otomatik_alt_aktif', 'yz_otomatik_alt_gunluk'];
let vorher = {};
const CEV = (ad) => ({ de: ad + ' DE', en: ad + ' EN', ar: 'عربي', ru: 'Рус', uk: 'Укр', az: ad + ' AZ' });
async function ayarSetzen(obj) {
  for (const [k, v] of Object.entries(obj)) await q(`INSERT INTO site_ayarlari(anahtar, deger) VALUES($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger`, [k, String(v)]);
  yz.ayarSifirla(); yzk.invalidate();
}
function attrappe() {
  const calls = [];
  yzk.attrappeSetzen(async ({ asama }) => {
    calls.push(asama);
    return { ana_ayni_id: 0, alt_ayni_id: 0, ana_uygun: true, alt_uygun: true, yer_uygun: true, ana_ceviri: CEV('Ana'), alt_ceviri: CEV('Alt') };
  });
  return calls;
}
const R = (x) => ({ urun_turu: 'Qzurun', urun_ceviri: CEV('Qzurun'), kanit: '', urun_guven: 0.9, baslik: '', marka: '', model: '', adaylar: [],
  eksik_ust_id: 0, eksik_ana_ad: '', eksik_alt_ad: '', eksik_guven: 0.72, yasakli: false, yasakli_grup: '', ...x });
const qzIds = async () => (await q(`SELECT id FROM kategoriler WHERE yz_olusturdu AND ad ILIKE 'Qz%'`)).rows.map((r) => r.id);

test.before(async () => {
  const { rows } = await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1::text[])`, [AYARLAR]);
  vorher = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  await ayarSetzen({ yz_kategori_kullanici_gunluk: 20, yz_otomatik_alt_gunluk: 500, yz_otomatik_ana_aktif: 1, yz_otomatik_alt_aktif: 1,
    yz_kategori_benzerlik_esik: 0.85, yz_kategori_min_guven: 0.8 });
});

test.after(async () => {
  try {
    yzk.attrappeSetzen(null);
    const ids = await qzIds();
    if (ids.length) {
      await q(`DELETE FROM yz_kategori_onerileri WHERE kategori_id = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM kategoriler WHERE id = ANY($1::int[])`, [ids]);
    }
    for (const k of AYARLAR) {
      if (k in vorher) await q(`UPDATE site_ayarlari SET deger=$2 WHERE anahtar=$1`, [k, vorher[k]]);
      else await q(`DELETE FROM site_ayarlari WHERE anahtar=$1`, [k]);
    }
    yz.ayarSifirla(); yzk.invalidate();
  } finally { /* Pool schließt _hilfe */ }
});

test('Lücke mit eksik_guven 0,72 (Produkt 0,9) wird angelegt; 0,65 und unsicheres Produkt nicht', async () => {
  const { rows: [ust] } = await q(`SELECT id FROM kategoriler WHERE aktif AND NOT kontrol AND level=2 AND yol[1]=3 ORDER BY id LIMIT 1`);
  attrappe();
  const y = await yzk.eksikIsle(R({ urun_turu: 'Qzalfa Kabı', urun_ceviri: CEV('Qzalfa'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qzalfa Kapları' }), { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.ok(y.kategori && y.yeni, JSON.stringify(y));
  attrappe();
  const z = await yzk.eksikIsle(R({ urun_turu: 'Qzbeta Kabı', urun_ceviri: CEV('Qzbeta'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qzbeta Kapları', eksik_guven: 0.65 }), { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.strictEqual(z.sebep, 'dusuk_guven');
  const u = await yzk.eksikIsle(R({ urun_turu: 'Qzgama Kabı', urun_ceviri: CEV('Qzgama'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qzgama Kapları', urun_guven: 0.75 }), { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.strictEqual(u.sebep, 'dusuk_guven');
});

test('Geräte-Stufe: nur Bildbegriffe → höchstens 0,74 (nur Vorschlag); mit Textbeleg weiter sicher', async () => {
  const r = await yz.eslestir({ etiketler: [{ ad: 'Bag', guven: 0.95 }, { ad: 'Handbag', guven: 0.89 }], kaynak: 'cihaz' });
  assert.ok(!r.kategori || r.guven <= 0.74, JSON.stringify({ g: r.guven }));
  const t = await yz.eslestir({ metin: 'Nespresso kahve makinesi', etiketler: [], kaynak: 'cihaz' });
  assert.ok(t.kategori && t.guven >= 0.75, JSON.stringify({ k: t.kategori, g: t.guven }));
});

test('„Türk kahvesi“ allein (Cezve) ist keine Kahve Makinesi', async () => {
  const r = await yz.eslestir({ metin: 'BAKIR CEZVE Türk kahvesi cezvesi 250 ml', etiketler: [], kaynak: 'cihaz' });
  assert.ok(!r.kategori || !/Kahve Makinesi/.test(r.kategori.yol), JSON.stringify(r.kategori));
  const { rows: [t] } = await q(`SELECT es_anlamlar FROM yz_taksonomi WHERE slug='kahve-makinesi'`);
  assert.ok(!t.es_anlamlar.includes('turk kahvesi') && t.es_anlamlar.includes('turk kahvesi makinesi'));
});

test('App: Text-Erkennung wartet lange genug, unsicher → keine Vorwahl, Vorschläge brechen um', () => {
  const a = lies('lib', 'ilanAsistan.ts');
  const m = a.match(/export async function yzMetinTani\([\s\S]*?ms = (\d+)\)/);
  assert.ok(m && Number(m[1]) >= 45000, m && m[1]);
  const s = lies('components', 'SellModal.tsx');
  assert.ok(/if \(!r\.kategori\) return \{ o: r\.oneriler\?\.length \? \{ \.\.\.o, kategoriSlug: undefined/.test(s));
  assert.ok(s.includes('kb-chip kb-chip-umbruch'));
  assert.ok(/\.kb-chip\.kb-chip-umbruch\s*\{[^}]*white-space:\s*normal/.test(lies('styles', 'kb.css')));
});

test('Live-Neuanlagen aus E2E5 im Bestand: Nazarlık und Çay & Kahve Gereçleri (yz, 7 Sprachen, Google)', async () => {
  const { rows } = await q(`SELECT id, ad, kaynak, google_id, ceviriler, aktif FROM kategoriler WHERE ad IN ('Nazarlık','Çay & Kahve Gereçleri') AND yz_olusturdu`);
  if (!rows.length) return; // Testinstanz ohne Staging-Bestand
  for (const k of rows) {
    assert.strictEqual(k.kaynak, 'yz');
    assert.ok(k.google_id, k.ad);
    for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) assert.ok(k.ceviriler && k.ceviriler[d], k.ad + ' ' + d);
  }
});
