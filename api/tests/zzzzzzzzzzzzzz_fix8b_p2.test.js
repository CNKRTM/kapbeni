// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8b, Phase 2 (10.12.2026) – K5 YZ-Produkterkennung und fehlende Kategorien
//  Zweistufig (Produkt → Kategorie), Vorschläge bei Unsicherheit, Neuanlage mit Dublettenprüfung,
//  Namensregeln, Sperrbegriffe, Ratenbremse, Admin-Schwellen/Liste/Pasif/Birleştir, admin_log, 7 Sprachen.
//  KEINE echten Claude-Aufrufe: lib/yzKategori bekommt eine Attrappe (attrappeSetzen). Angelegte
//  Testkategorien (Präfix „Qx“) und ihre Einträge werden am Ende entfernt, Einstellungen zurückgesetzt.
//  Schreibende API-Aufrufe nur mit Testkonto 641 (test_verisi).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
// Fix 20: Bereiche Araç/Emlak/Kiralama sind standardmäßig ausgeblendet; die Datei nimmt die ersten freien Kategorien
// (oft Araba/Motosiklet) – für diese Datei einblenden, danach Vorher-Zustand
let _bereichZurueck = null;
test.before(async () => { _bereichZurueck = await require('./_hilfe').bereicheAc(); });
test.after(async () => { if (_bereichZurueck) await _bereichZurueck(); });
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer, adminApi, adminGiris } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const NUTZER = 641;
const yzk = require('../src/lib/yzKategori');
const yz = require('../src/lib/yzTaksonomi');

const AYARLAR = ['yz_kategori_benzerlik_esik', 'yz_kategori_min_guven', 'yz_kategori_secim_esik', 'yz_kategori_kullanici_gunluk', 'yz_otomatik_ana_aktif', 'yz_otomatik_alt_aktif', 'yz_otomatik_alt_gunluk', 'yz_metin_aktif', 'yz_metin_gunluk_limit'];
let vorher = {};
const CEV = (ad) => ({ de: ad + ' DE', en: ad + ' EN', ar: 'عربي', ru: 'Рус', uk: 'Укр', az: ad + ' AZ' });

async function ayarSetzen(obj) {
  for (const [k, v] of Object.entries(obj)) await q(`INSERT INTO site_ayarlari(anahtar, deger) VALUES($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger`, [k, String(v)]);
  yz.ayarSifirla(); yzk.invalidate();
}
async function testKatIds() {
  return (await q(`SELECT id FROM kategoriler WHERE yz_olusturdu AND ad ILIKE 'Qx%'`)).rows.map((r) => r.id);
}
// Attrappe: Aufruf 1 = r1, Aufruf 2 = Übersetzungen (+ optional Urteil)
function attrappe(r1, r2 = {}) {
  const calls = [];
  yzk.attrappeSetzen(async ({ asama }) => {
    calls.push(asama);
    if (asama === 1) return r1;
    return { ana_ayni_id: 0, alt_ayni_id: 0, ana_uygun: true, alt_uygun: true, ana_ceviri: CEV('Ana'), alt_ceviri: CEV('Alt'), ...r2 };
  });
  return calls;
}
const R1 = (x) => ({ urun_turu: 'El kremi', urun_ceviri: { de: 'Handcreme', en: 'Hand cream', ar: 'كريم اليدين', ru: 'Крем для рук', uk: 'Крем для рук', az: 'Əl kremi' },
  kanit: 'ARKO yazısı, krem kutusu', urun_guven: 0.95, baslik: 'ARKO El kremi', marka: 'ARKO', model: '',
  adaylar: [], eksik_ust_id: 0, eksik_ana_ad: '', eksik_alt_ad: '', eksik_guven: 0, yasakli: false, yasakli_grup: '', ...x });

// Fix 19: Neuanlage-Fälle mit einem erfundenen Produkt – „El kremi“ findet seit Fix 19 die vorhandene
// Kategorie Kişisel Bakım & Kozmetik › Cilt Bakımı › Nemlendirici & Losyon (Suche im Bestand vor jeder Anlage)
const R1N_W = ['alfa', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'kappa', 'lambda', 'sigma', 'omega', 'tau', 'phi', 'psi'];
let r1nZ = 0;
const R1N = (x) => { const w = 'Qxürün' + R1N_W[(r1nZ++) % R1N_W.length]; return R1({ urun_turu: w, urun_ceviri: { de: w, en: w, ar: 'Qx', ru: 'Qx', uk: 'Qx', az: w }, ...x }); };

let ustKat; let ustKat2;
test.before(async () => {
  const { rows } = await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1::text[])`, [AYARLAR]);
  vorher = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  await ayarSetzen({ yz_kategori_kullanici_gunluk: 20, yz_otomatik_alt_gunluk: 500, yz_otomatik_ana_aktif: 1, yz_otomatik_alt_aktif: 1,
    yz_kategori_benzerlik_esik: 0.85, yz_kategori_min_guven: 0.8, yz_kategori_secim_esik: 0.75 });
  // zwei aktive Hauptkategorien mit Unterkategorien (nur gelesen)
  const { rows: k } = await q(`SELECT id FROM kategoriler k WHERE aktif AND COALESCE(parent_id, ust_id) IS NULL AND NOT yz_olusturdu
      AND EXISTS (SELECT 1 FROM kategoriler c WHERE COALESCE(c.parent_id, c.ust_id)=k.id AND c.aktif) ORDER BY id LIMIT 2`);
  ustKat = k[0].id; ustKat2 = k[1].id;
});

test.after(async () => {
  try {
    yzk.attrappeSetzen(null);
    const ids = await testKatIds();
    if (ids.length) {
      await q(`DELETE FROM yz_taksonomi WHERE kaynak='yz' AND canli_kategori_id = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM yz_kategori_onerileri WHERE kategori_id = ANY($1::int[]) OR ust_kategori_id = ANY($1::int[])`, [ids]);
      // Kinder zuerst
      await q(`DELETE FROM kategoriler WHERE id = ANY($1::int[]) AND COALESCE(parent_id, ust_id) = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM kategoriler WHERE id = ANY($1::int[])`, [ids]);
    }
    await q(`DELETE FROM yz_kategori_onerileri WHERE ad ILIKE 'Qx%'`);
    await q(`DELETE FROM yz_metin_kullanim WHERE user_id=$1`, [NUTZER]);
    for (const k of AYARLAR) {
      if (k in vorher) await q(`UPDATE site_ayarlari SET deger=$2 WHERE anahtar=$1`, [k, vorher[k]]);
      else await q(`DELETE FROM site_ayarlari WHERE anahtar=$1`, [k]);
    }
    yz.ayarSifirla(); yz.invalidate();
    const rest = await testKatIds();
    assert.strictEqual(rest.length, 0, 'Testkategorien entfernt');
  } finally {
    await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
  }
});

test('Schema: Migration fix8b_2 (Checks, Tabelle, Einstellungen, Modell)', async () => {
  const { rows: c } = await q(`SELECT conname, pg_get_constraintdef(oid) d FROM pg_constraint WHERE conrelid='yz_kategori_onerileri'::regclass AND contype='c'`);
  const alle = c.map((x) => x.d).join(' ');
  for (const w of ['ana_otomatik', 'pasif', 'metin']) assert.ok(alle.includes(w), w);
  const { rows: t } = await q(`SELECT to_regclass('yz_metin_kullanim') r`);
  assert.ok(t[0].r);
  const { rows: a } = await q(`SELECT anahtar FROM site_ayarlari WHERE anahtar = ANY($1::text[])`, [AYARLAR]);
  assert.strictEqual(a.length, AYARLAR.length);
  const { rows: m } = await q(`SELECT 1 FROM admin_log WHERE yol='sistem:migration 20261210_fix8b_2'`);
  assert.ok(m.length >= 1, 'Modellwechsel im admin_log');
});

test('Ähnlichkeit: Faltung, Stamm, Synonyme, Edit-Distanz', () => {
  const s = (a, b) => yzk.benzerlik(a, b).skor;
  assert.ok(s('Kozmetik', 'Kosmetik') >= 0.85);
  assert.ok(s('Kozmetik', 'Güzellik') >= 0.85);
  assert.ok(s('Kozmetik', 'Kişisel Bakım') >= 0.85);
  assert.ok(s('Kremler', 'Krem') >= 0.85);
  assert.ok(s('Parfümler', 'Parfum') >= 0.85);
  assert.ok(s('ÇANTA', 'Çantalar') >= 0.85);
  assert.ok(s('Kozmetik', 'Elektronik') < 0.85);
  assert.ok(s('Kremler', 'Mutfak') < 0.5);
  assert.strictEqual(yzk.levenshtein('kitten', 'sitting'), 3);
});

test('Namensregeln: Länge, Zeichen, Marke, Fotowort, Sperrbegriffe', async () => {
  const k = (ad, o) => yzk.adKontrol(ad, o);
  assert.strictEqual(await k('Kremler', { urun: 'El kremi' }), null);
  assert.strictEqual(await k('ARKO', { marka: 'ARKO' }), 'marka');
  assert.strictEqual(await k('Krem 2000'), 'karakter');
  assert.strictEqual(await k('Ab'), 'uzunluk');
  assert.strictEqual(await k('Diğer'), 'genel');
  assert.strictEqual(await k('Bir İki Üç Dört Beş'), 'kelime');
  assert.strictEqual(await k('Güvenli Ürünler'), 'yasakli_ifade');
  assert.strictEqual(await k('Taksitli Kremler'), 'yasakli_ifade');
  assert.strictEqual(await k('Fresh', { metin: 'ARKO Fresh 75 ml', urun: 'El kremi' }), 'foto_kelime');
  assert.strictEqual(await k('Kremler', { metin: 'ARKO Kremler', urun: 'El kremi' }), null);
});

test('Erkennung: sichere Wahl, Unsicherheit mit 2–3 Vorschlägen, Sperrprodukt, niedrige Konfidenz', async () => {
  // Fix 18: Blätter unter ustKat – sonst wählt die zweite Stufe (Teilbaum) nach und es gäbe zwei Aufrufe
  const { rows: subs } = await q(`SELECT id FROM kategoriler k WHERE aktif AND yol @> ARRAY[$1::int] AND id<>$1
      AND NOT EXISTS (SELECT 1 FROM kategoriler c WHERE COALESCE(c.parent_id, c.ust_id)=k.id) ORDER BY id LIMIT 3`, [ustKat]);
  // sicher
  let calls = attrappe(R1({ adaylar: [{ kategori_id: subs[0].id, guven: 0.93 }, { kategori_id: subs[1].id, guven: 0.4 }] }));
  let r = await yzk.tani({ metin: { baslik: 'ARKO krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori.id, subs[0].id); assert.strictEqual(r.urun, 'El kremi');
  assert.strictEqual(r.urun_ceviri.de, 'Handcreme'); assert.strictEqual(r.oneriler.length, 1);
  assert.deepStrictEqual(calls, [1], 'nur ein Aufruf');
  // unsicher → keine Wahl, Vorschläge
  calls = attrappe(R1({ adaylar: [{ kategori_id: subs[0].id, guven: 0.55 }, { kategori_id: subs[1].id, guven: 0.5 }, { kategori_id: subs[2].id, guven: 0.3 }] }));
  r = await yzk.tani({ metin: { baslik: 'krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori, null); assert.strictEqual(r.oneriler.length, 3); assert.ok(r.oneriler[0].yol);
  // knapper Abstand trotz hoher Konfidenz → Vorschläge
  attrappe(R1({ adaylar: [{ kategori_id: subs[0].id, guven: 0.82 }, { kategori_id: subs[1].id, guven: 0.8 }] }));
  r = await yzk.tani({ metin: { baslik: 'krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori, null); assert.strictEqual(r.oneriler.length, 2);
  // Sperrprodukt
  attrappe(R1({ yasakli: true, yasakli_grup: 'Silah', adaylar: [{ kategori_id: subs[0].id, guven: 0.99 }] }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.yasakli, true); assert.strictEqual(r.kategori, null);
  // fehlende Kategorie, aber niedrige Konfidenz → nichts angelegt
  calls = attrappe(R1({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxdusuk Kremleri', eksik_guven: 0.5 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori, null); assert.strictEqual(r.kategori_sebep, 'dusuk_guven'); assert.deepStrictEqual(calls, [1]);
  // ohne Anmeldung nie anlegen
  attrappe(R1({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxanonim Kremleri', eksik_guven: 0.95 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: null, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'giris');
  // Fotowort / Marke als Name → nichts
  attrappe(R1({ eksik_ust_id: ustKat, eksik_alt_ad: 'ARKO', eksik_guven: 0.95 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'ad_marka');
  assert.strictEqual((await testKatIds()).length, 0);
});

let altKat; let anaKat;
test('Neuanlage Unterkategorie: 7 Sprachen, sofort aktiv, Liste, audit_log + admin_log; Dublette wird wiederverwendet', async () => {
  const calls = attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxfiksek Kremleri', eksik_guven: 0.92 }), { alt_ceviri: CEV('Qxfiksek') });
  const r = await yzk.tani({ metin: { baslik: 'ARKO krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.deepStrictEqual(calls, [1, 2], 'höchstens zwei Aufrufe');
  assert.ok(r.kategori && r.yeni_kategori, JSON.stringify(r));
  altKat = r.kategori.id;
  const { rows: [k] } = await q(`SELECT ad, aktif, yz_olusturdu, ceviriler, COALESCE(parent_id, ust_id) ust FROM kategoriler WHERE id=$1`, [altKat]);
  assert.strictEqual(k.ad, 'Qxfiksek Kremleri'); assert.strictEqual(k.aktif, true); assert.strictEqual(k.yz_olusturdu, true); assert.strictEqual(k.ust, ustKat);
  for (const d of DILLER) assert.ok(k.ceviriler[d], d);
  const { rows: [o] } = await q(`SELECT tur, durum, kaynak, user_id, ceviri FROM yz_kategori_onerileri WHERE kategori_id=$1`, [altKat]);
  assert.deepStrictEqual([o.tur, o.durum, o.kaynak, o.user_id, o.ceviri], ['alt_otomatik', 'otomatik', 'metin', NUTZER, 'tam']);
  assert.ok((await q(`SELECT 1 FROM admin_log WHERE olay='yz.kategori_olustur' AND hedef_id=$1::text`, [altKat])).rows.length, 'admin_log');
  assert.ok((await q(`SELECT 1 FROM audit_log WHERE olay='yz.kategori_olustur' AND hedef_id=$1`, [altKat])).rows.length, 'audit_log');
  // öffentliche Kategorienliste
  const kl = await api('GET', '/kategoriler/flat');
  assert.ok(JSON.stringify(kl.body).includes('Qxfiksek Kremleri'), 'in /kategoriler/flat');
  // ähnlicher Name → vorhandene Kategorie, kein zweiter Aufruf
  const c2 = attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxfiksek Kremi', eksik_guven: 0.92 }));
  const r2 = await yzk.tani({ metin: { baslik: 'krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r2.kategori.id, altKat); assert.ok(!r2.yeni_kategori); assert.deepStrictEqual(c2, [1]);
});

test('Neuanlage Hauptkategorie + Dublette (Kozmetik/Kosmetik), Modellurteil „gleich“, Ratenbremse, Schalter', async () => {
  let calls = attrappe(R1N({ eksik_ust_id: 0, eksik_ana_ad: 'Qxkozmetik', eksik_alt_ad: 'Qxkremler', eksik_guven: 0.9 }), { ana_ceviri: CEV('Qxkozmetik'), alt_ceviri: CEV('Qxkremler') });
  let r = await yzk.tani({ metin: { baslik: 'krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.ok(r.yeni_kategori && r.yeni_ana, JSON.stringify(r)); assert.deepStrictEqual(calls, [1, 2]);
  const { rows: [alt] } = await q(`SELECT COALESCE(parent_id, ust_id) ust FROM kategoriler WHERE id=$1`, [r.kategori.id]);
  anaKat = alt.ust;
  const { rows: [a] } = await q(`SELECT ad, level, aktif FROM kategoriler WHERE id=$1`, [anaKat]);
  assert.strictEqual(a.ad, 'Qxkozmetik'); assert.strictEqual(a.level, 1); assert.strictEqual(a.aktif, true);
  assert.ok((await q(`SELECT 1 FROM yz_kategori_onerileri WHERE kategori_id=$1 AND tur='ana_otomatik'`, [anaKat])).rows.length);
  // Schreibvariante → vorhandene Hauptkategorie, neue Unterkategorie darunter
  attrappe(R1N({ eksik_ust_id: 0, eksik_ana_ad: 'Qxkosmetik', eksik_alt_ad: 'Qxparfumler', eksik_guven: 0.9 }), { alt_ceviri: CEV('Qxparfumler') });
  r = await yzk.tani({ metin: { baslik: 'parfüm' }, userId: NUTZER, kaynak: 'metin' });
  assert.ok(r.yeni_kategori && !r.yeni_ana, JSON.stringify(r));
  const { rows: [p] } = await q(`SELECT COALESCE(parent_id, ust_id) ust FROM kategoriler WHERE id=$1`, [r.kategori.id]);
  assert.strictEqual(p.ust, anaKat);
  // Modellurteil: gleiche Bedeutung wie vorhandene Unterkategorie → nichts neu
  calls = attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxtamamenbaska', eksik_guven: 0.9 }), { alt_ayni_id: altKat });
  r = await yzk.tani({ metin: { baslik: 'krem' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori.id, altKat); assert.ok(!r.yeni_kategori); assert.deepStrictEqual(calls, [1, 2]);
  // Modell hält den Namen für unbrauchbar
  attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxsaçmalık', eksik_guven: 0.9 }), { alt_uygun: false });
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'ad_uygun_degil');
  // Ratenbremse je Nutzer/Tag. Fix 33: Grenze = heutige Anzahl (statt fest 4), sonst fällt der Test,
  // wenn der Lauf über Mitternacht UTC geht und die Tageszählung (olusturma >= CURRENT_DATE) neu beginnt
  const { rows: [heute] } = await q(`SELECT count(*)::int n FROM yz_kategori_onerileri
      WHERE tur IN ('ana_otomatik','alt_otomatik') AND user_id=$1 AND olusturma >= CURRENT_DATE`, [NUTZER]);
  await ayarSetzen({ yz_kategori_kullanici_gunluk: heute.n });
  calls = attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxlimit Kremleri', eksik_guven: 0.95 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'kullanici_limit'); assert.deepStrictEqual(calls, [1]);
  await ayarSetzen({ yz_kategori_kullanici_gunluk: 20 });
  // Hauptkategorie-Automatik aus → nur Vorschlag (ana_oneri)
  await ayarSetzen({ yz_otomatik_ana_aktif: 0 });
  attrappe(R1N({ eksik_ust_id: 0, eksik_ana_ad: 'Qxbahcecilik', eksik_alt_ad: '', eksik_guven: 0.95 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'ana_kapali');
  assert.ok((await q(`SELECT 1 FROM yz_kategori_onerileri WHERE ad='Qxbahcecilik' AND tur='ana_oneri'`)).rows.length);
  await ayarSetzen({ yz_otomatik_ana_aktif: 1 });
  // Mindest-Konfidenz-Schwelle aus den Einstellungen
  await ayarSetzen({ yz_kategori_min_guven: 0.97 });
  attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxesik Kremleri', eksik_guven: 0.95 }));
  r = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(r.kategori_sebep, 'dusuk_guven');
  await ayarSetzen({ yz_kategori_min_guven: 0.8 });
});

test('Admin: Einstellungen (Grenzen, admin_log), Liste mit ana_otomatik, Pasif → keine Neuanlage, Birleştir mit Unterkategorien', async () => {
  const t = await adminGiris();
  let r = await adminApi('GET', '/yz/ozet', { token: t });
  assert.strictEqual(r.status, 200);
  const a = r.body.ayarlar;
  for (const k of ['yz_kategori_benzerlik_esik', 'yz_kategori_min_guven', 'yz_kategori_kullanici_gunluk', 'yz_metin_aktif']) assert.ok(k in a, k);
  r = await adminApi('POST', '/yz/ayarlar', { token: t, body: { yz_kategori_benzerlik_esik: '1.5' } });
  assert.strictEqual(r.status, 400);
  r = await adminApi('POST', '/yz/ayarlar', { token: t, body: { yz_kategori_benzerlik_esik: '0,88' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual((await q(`SELECT deger FROM site_ayarlari WHERE anahtar='yz_kategori_benzerlik_esik'`)).rows[0].deger, '0.88');
  const { rows: [l] } = await q(`SELECT row_to_json(a)::text j FROM admin_log a WHERE olay='yz.ayarlar' ORDER BY id DESC LIMIT 1`);
  assert.ok(l.j.includes('0.88'), l.j);
  await ayarSetzen({ yz_kategori_benzerlik_esik: 0.85 });
  // Liste
  r = await adminApi('GET', '/yz/oneriler?tur=ana_otomatik', { token: t });
  assert.strictEqual(r.status, 200);
  const liste = r.body.oneriler || r.body;
  const ana = liste.find((o) => o.kategori_id === anaKat);
  assert.ok(ana, 'ana_otomatik in der Liste'); assert.ok(ana.alt_sayisi >= 2);
  // Pasif
  const { rows: [oAlt] } = await q(`SELECT id FROM yz_kategori_onerileri WHERE kategori_id=$1`, [altKat]);
  r = await adminApi('POST', `/yz/oneriler/${oAlt.id}/pasif`, { token: t, body: { aktif: false } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual((await q(`SELECT aktif FROM kategoriler WHERE id=$1`, [altKat])).rows[0].aktif, false);
  assert.strictEqual((await q(`SELECT durum FROM yz_kategori_onerileri WHERE id=$1`, [oAlt.id])).rows[0].durum, 'pasif');
  assert.ok((await q(`SELECT 1 FROM admin_log WHERE olay='yz.kategori_pasif' AND hedef_id=$1::text`, [altKat])).rows.length);
  yzk.invalidate();
  attrappe(R1N({ eksik_ust_id: ustKat, eksik_alt_ad: 'Qxfiksek Kremler', eksik_guven: 0.95 }));
  const rr = await yzk.tani({ metin: { baslik: 'x' }, userId: NUTZER, kaynak: 'metin' });
  assert.strictEqual(rr.kategori_sebep, 'pasif_benzer', JSON.stringify(rr));
  r = await adminApi('POST', `/yz/oneriler/${oAlt.id}/pasif`, { token: t, body: { aktif: true } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await q(`SELECT aktif FROM kategoriler WHERE id=$1`, [altKat])).rows[0].aktif, true);
  // Umbenennen
  r = await adminApi('POST', `/yz/oneriler/${oAlt.id}/yeniden-adlandir`, { token: t, body: { ad: 'Qxfiksek El Kremleri' } });
  assert.strictEqual(r.status, 200);
  assert.ok((await q(`SELECT 1 FROM admin_log WHERE olay='yz.kategori_yeniden_adlandir' AND hedef_id=$1::text`, [altKat])).rows.length);
  // Birleştir: Hauptkategorie Qxkozmetik (mit 2 Unterkategorien) in eine zweite Test-Hauptkategorie
  const ziel = await yzk.kategoriEkle({ ad: 'Qxbakim', ust: null, ceviri: CEV('Qxbakim'), userId: NUTZER, kaynak: 'metin', urun: 'test' });
  const { rows: [oAna] } = await q(`SELECT id FROM yz_kategori_onerileri WHERE kategori_id=$1 AND tur='ana_otomatik'`, [anaKat]);
  r = await adminApi('POST', `/yz/oneriler/${oAna.id}/birlestir`, { token: t, body: { hedef_kategori_id: ziel.kat.id } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const { rows: kinder } = await q(`SELECT id FROM kategoriler WHERE COALESCE(parent_id, ust_id)=$1`, [ziel.kat.id]);
  assert.ok(kinder.length >= 2, 'Unterkategorien umgehängt');
  const { rows: weg } = await q(`SELECT aktif FROM kategoriler WHERE id=$1`, [anaKat]);
  assert.ok(!weg[0] || weg[0].aktif === false, 'Quelle entfernt');
  assert.ok((await q(`SELECT 1 FROM admin_log WHERE olay='yz.oneri_birlestir' AND hedef_id=$1::text`, [oAna.id])).rows.length);
  // nicht-YZ-Kategorie lässt sich nicht über Pasif ändern (kein Eintrag mit kategori_id einer Bestandskategorie → 404)
  r = await adminApi('POST', '/yz/oneriler/999999999/pasif', { token: t, body: { aktif: false } });
  assert.strictEqual(r.status, 404);
});

test('API /yz/tanimla: Anmeldung Pflicht, Tageslimit, Attrappe der Testinstanz', async () => {
  let r = await api('POST', '/yz/tanimla', { body: { baslik: 'krem' } });
  assert.strictEqual(r.status, 401);
  const tok = await tokenFuer(NUTZER);
  r = await api('POST', '/yz/tanimla', { token: tok, body: {} });
  assert.ok([400, 503].includes(r.status), String(r.status));
  if (process.env.YZ_TEST_ATTRAPPE === '1') {
    const { rows: [sub] } = await q(`SELECT id FROM kategoriler WHERE aktif AND COALESCE(parent_id, ust_id)=$1 ORDER BY id LIMIT 1`, [ustKat2]);
    const a1 = JSON.stringify(R1({ adaylar: [{ kategori_id: sub.id, guven: 0.9 }] }));
    r = await api('POST', '/yz/tanimla', { token: tok, body: { baslik: 'ARKO krem', aciklama: 'ATTRAPPE1:' + a1 } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.urun, 'El kremi'); assert.strictEqual(r.body.kategori.id, sub.id); assert.strictEqual(typeof r.body.kalan, 'number');
    // Tageslimit: Zähler auf das Limit setzen (Einstellungen der API-Instanz sind 30 s zwischengespeichert)
    await q(`UPDATE yz_metin_kullanim SET sayi=1000 WHERE user_id=$1 AND gun=CURRENT_DATE`, [NUTZER]);
    r = await api('POST', '/yz/tanimla', { token: tok, body: { baslik: 'ARKO krem', aciklama: 'ATTRAPPE1:' + a1 } });
    assert.strictEqual(r.status, 429);
  }
  r = await api('GET', '/yz/durum', { token: tok });
  assert.strictEqual(r.status, 200); assert.ok('metin' in r.body);
});

test('Texte: 7 Sprachen vollständig, keine verbotenen Begriffe, Websuche nicht verwendet', () => {
  const sm = fs.readFileSync(path.join(SRC, 'components', 'SellModal.tsx'), 'utf8');
  const de = require('fs').readFileSync(path.join(SRC, 'i18n', 'de', 'fix8b_p2.ts'), 'utf8');
  const keys = [...de.matchAll(/^\s+"((?:[^"\\]|\\.)*)":/gm)].map((m) => JSON.parse('"' + m[1] + '"'));
  assert.ok(keys.length >= 7);
  for (const k of keys) assert.ok(sm.includes(k), 'in SellModal: ' + k.slice(0, 40));
  for (const d of DILLER) {
    const txt = fs.readFileSync(path.join(SRC, 'i18n', d, 'fix8b_p2.ts'), 'utf8');
    for (const k of keys) assert.ok(txt.includes(JSON.stringify(k)), `${d}: ${k.slice(0, 30)}`);
    assert.ok(!/güvence|güvenli ödeme|treuhand|kargo takibi|incelenir/i.test(txt), d);
  }
  const lib = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'yzKategori.js'), 'utf8');
  assert.ok(!/web_search/.test(lib));
});
