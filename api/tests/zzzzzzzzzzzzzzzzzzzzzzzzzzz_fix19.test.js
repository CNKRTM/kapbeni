// ════════════════════════════════════════════════════════════════════════════
//  Fix 19 (12.12.2026, Burak): YZ-Kategorieanlage wieder an, aber geschärft
//   – erst im bestehenden Baum suchen (Namen, Übersetzungen, Suchwörter, Google-Zuordnung), dann anlegen,
//   – Elternpfad muss zum Produkt passen (Modellurteil yer_uygun), keine Anlage in ausgeschlossenen Bereichen,
//   – Handy-Weg: Bildbegriff allein („Bag“ für ein Gamepad) legt nie eine Kategorie an,
//   – neue Kategorien: kaynak 'yz', Suchwörter inkl. ASCII, Google-ID (eigene oder Eltern), admin_log,
//   – Admin-Liste „YZ tarafından oluşturulan“ mit Live-Pfad und „Taşı“.
//  Dazu Optik: „+“ immer rund, „Adın nasıl görünsün?“ grün (kb-wahl), „Bu kategoriye geç“ nur einmal,
//  Beden nur bei Kleidung (Numara bei Schuhen), İl-Filter erst nach Auswahl/Pause.
//  KEINE echten Claude-Aufrufe (Attrappe). Testkategorien „Qy…“ werden am Ende entfernt, Einstellungen zurück.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, adminApi, adminGiris } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const NUTZER = 641;
const yzk = require('../src/lib/yzKategori');
const yz = require('../src/lib/yzTaksonomi');
const { tanimlarGetir } = require('../src/lib/ozellik');

const AYARLAR = ['yz_kategori_benzerlik_esik', 'yz_kategori_min_guven', 'yz_kategori_secim_esik', 'yz_kategori_kullanici_gunluk',
  'yz_otomatik_ana_aktif', 'yz_otomatik_alt_aktif', 'yz_otomatik_alt_gunluk'];
let vorher = {};
const CEV = (ad) => ({ de: ad + ' DE', en: ad + ' EN', ar: 'عربي', ru: 'Рус', uk: 'Укр', az: ad + ' AZ' });
async function ayarSetzen(obj) {
  for (const [k, v] of Object.entries(obj)) await q(`INSERT INTO site_ayarlari(anahtar, deger) VALUES($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger`, [k, String(v)]);
  yz.ayarSifirla(); yzk.invalidate();
}
function attrappe(r2 = {}) {
  const calls = [];
  yzk.attrappeSetzen(async ({ asama }) => {
    calls.push(asama);
    return { ana_ayni_id: 0, alt_ayni_id: 0, ana_uygun: true, alt_uygun: true, yer_uygun: true, ana_ceviri: CEV('Ana'), alt_ceviri: CEV('Alt'), ...r2 };
  });
  return calls;
}
const R = (x) => ({ urun_turu: 'Gamepad', urun_ceviri: { de: 'Gamepad', en: 'Gamepad', ar: 'ذراع تحكم', ru: 'Геймпад', uk: 'Геймпад', az: 'Geympad' },
  kanit: 'Oyun kolu, iki analog çubuk', urun_guven: 0.95, baslik: 'Gamepad', marka: '', model: '', adaylar: [],
  eksik_ust_id: 0, eksik_ana_ad: '', eksik_alt_ad: '', eksik_guven: 0.95, yasakli: false, yasakli_grup: '', ...x });
const qyIds = async () => (await q(`SELECT id FROM kategoriler WHERE yz_olusturdu AND ad ILIKE 'Qy%'`)).rows.map((r) => r.id);

test.before(async () => {
  const { rows } = await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1::text[])`, [AYARLAR]);
  vorher = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
  await ayarSetzen({ yz_kategori_kullanici_gunluk: 20, yz_otomatik_alt_gunluk: 500, yz_otomatik_ana_aktif: 1, yz_otomatik_alt_aktif: 1,
    yz_kategori_benzerlik_esik: 0.85, yz_kategori_min_guven: 0.8, yz_kategori_secim_esik: 0.75 });
});

test.after(async () => {
  try {
    yzk.attrappeSetzen(null);
    const ids = await qyIds();
    if (ids.length) {
      await q(`DELETE FROM yz_taksonomi WHERE kaynak='yz' AND canli_kategori_id = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM yz_kategori_onerileri WHERE kategori_id = ANY($1::int[]) OR ust_kategori_id = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM kategoriler WHERE id = ANY($1::int[]) AND COALESCE(parent_id, ust_id) = ANY($1::int[])`, [ids]);
      await q(`DELETE FROM kategoriler WHERE id = ANY($1::int[])`, [ids]);
    }
    await q(`DELETE FROM yz_kategori_onerileri WHERE ad ILIKE 'Qy%'`);
    for (const k of AYARLAR) {
      if (k in vorher) await q(`UPDATE site_ayarlari SET deger=$2 WHERE anahtar=$1`, [k, vorher[k]]);
      else await q(`DELETE FROM site_ayarlari WHERE anahtar=$1`, [k]);
    }
    yz.ayarSifirla(); yz.invalidate();
    assert.strictEqual((await qyIds()).length, 0, 'Testkategorien entfernt');
  } finally {
    await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
  }
});

test('Bestand: 2585 bleibt (yz, Suchwörter, Google), 2586 deaktiviert, Gamepad-Suchwörter in der DB', async () => {
  const { rows: k } = await q('SELECT id, aktif, kaynak, es_anlamlar, google_id FROM kategoriler WHERE id IN (2585,2586,109) ORDER BY id');
  const m = Object.fromEntries(k.map((x) => [x.id, x]));
  assert.ok(m[2585].aktif && m[2585].kaynak === 'yz' && m[2585].es_anlamlar.includes('bluetooth hoparlor') && m[2585].google_id);
  assert.strictEqual(m[2586].aktif, false);
  assert.strictEqual(m[2586].kaynak, 'yz');
  for (const w of ['gamepad', 'oyun kolu', 'joystick']) assert.ok(m[109].es_anlamlar.includes(w), w);
  const { rows: t } = await q(`SELECT canli_kategori_id FROM yz_taksonomi WHERE slug='canta-aksesuar'`);
  assert.notStrictEqual(t[0].canli_kategori_id, 2586, 'Taxonomie zeigt nicht mehr auf 2586');
});

test('Suche im Bestand: Gamepad/Oyun kumandası finden eine vorhandene Elektronik-Kategorie', async () => {
  for (const b of [['Gamepad'], ['Oyun kumandası'], ['oyun kolu']]) {
    const v = await yzk.vorhandeneSuche(b, { esik: 0.85 });
    assert.ok(v, b[0]);
    const { rows } = await q('SELECT yol FROM kategoriler WHERE id=$1', [v.kat.id]);
    assert.strictEqual(rows[0].yol[0], 3, b[0] + ' unter Elektronik (3)');
  }
  assert.strictEqual(await yzk.vorhandeneSuche(['Qyunbekanntes Ding'], { esik: 0.85 }), null);
});

test('Cloud-Weg: Gamepad mit Vorschlag „Çanta & Aksesuar“ unter Giyim → vorhandene Konsol-Kategorie, keine Neuanlage', async () => {
  attrappe();
  const vor = (await q('SELECT count(*)::int n FROM kategoriler')).rows[0].n;
  const y = await yzk.eksikIsle(R({ eksik_ust_id: 6, eksik_alt_ad: 'Çanta & Aksesuar' }), { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.ok(y.kategori, JSON.stringify(y));
  assert.strictEqual(y.yeni, false);
  assert.match(String(y.benzer), /^mevcut_/);
  assert.ok(/Elektronik/.test(y.kategori.yol), y.kategori.yol);
  assert.strictEqual((await q('SELECT count(*)::int n FROM kategoriler')).rows[0].n, vor);
});

test('Cloud-Weg: wirklich neue Unterkategorie → kaynak yz, Suchwörter ASCII + 7 Sprachen, Google-ID, admin_log', async () => {
  const { rows: [ust] } = await q(`SELECT id, google_id FROM kategoriler WHERE aktif AND NOT kontrol AND level=2 AND google_id IS NOT NULL AND yol[1]=3 ORDER BY id LIMIT 1`);
  attrappe();
  const y = await yzk.eksikIsle(R({ urun_turu: 'Qyzeta Ölçer', urun_ceviri: CEV('Qyzeta'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qyzeta Ölçerler' }),
    { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.ok(y.kategori && y.yeni, JSON.stringify(y));
  const { rows: [k] } = await q('SELECT * FROM kategoriler WHERE id=$1', [y.kategori.id]);
  assert.strictEqual(k.kaynak, 'yz');
  assert.ok(k.yz_olusturdu && k.aktif);
  assert.strictEqual(k.parent_id, ust.id);
  assert.ok(k.es_anlamlar.includes('qyzeta ölçerler') && k.es_anlamlar.includes('qyzeta olcerler'), k.es_anlamlar.join('|'));
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) assert.ok(k.ceviriler && k.ceviriler[d], d);
  assert.strictEqual(k.google_id, ust.google_id);
  assert.strictEqual(k.google_eslesme, 'ust');
  const { rows: log } = await q(`SELECT 1 FROM admin_log WHERE olay='yz.kategori_olustur' AND hedef_id=$1`, [String(k.id)]);
  assert.ok(log.length >= 1, 'admin_log');
  // gleicher Name (ASCII) nochmal → keine Dublette
  attrappe();
  const y2 = await yzk.eksikIsle(R({ urun_turu: 'Qyzeta Ölçer', urun_ceviri: CEV('Qyzeta'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qyzeta Olcerler' }),
    { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.strictEqual(y2.kategori && y2.kategori.id, k.id);
  assert.strictEqual(y2.yeni, false);
});

test('Cloud-Weg: Elternpfad unpassend (yer_uygun=false) → keine Anlage', async () => {
  const { rows: [ust] } = await q(`SELECT id FROM kategoriler WHERE aktif AND NOT kontrol AND level=2 AND yol[1]=6 ORDER BY id LIMIT 1`);
  const calls = attrappe({ yer_uygun: false });
  const y = await yzk.eksikIsle(R({ urun_turu: 'Qyfoo Kolu', urun_ceviri: CEV('Qyfoo'), eksik_ust_id: ust.id, eksik_alt_ad: 'Qyfoo Kolları' }),
    { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.strictEqual(y.sebep, 'yer_uygun_degil');
  assert.ok(calls.includes(2));
});

test('Ausgeschlossene Bereiche: Google haric und Prüffälle sperren die Anlage', async () => {
  const { rows: [h] } = await q(`SELECT ad->>'tr' tr FROM google_taksonomi WHERE durum='haric' AND ebene>=2 ORDER BY id LIMIT 1`);
  assert.strictEqual(await yzk.sperrPruefung([h.tr], null), 'haric');
  const { rows: [kk] } = await q(`SELECT id FROM kategoriler WHERE kontrol LIMIT 1`);
  const K = await yzk.katYukle();
  assert.strictEqual(await yzk.sperrPruefung(['Qyirgendwas'], K.byId.get(kk.id)), 'kontrol');
  attrappe();
  const y = await yzk.eksikIsle(R({ urun_turu: 'Qybar', urun_ceviri: CEV('Qybar'), eksik_ust_id: kk.id, eksik_alt_ad: 'Qybar Ürünleri' }), { userId: NUTZER, kaynak: 'bulut', metin: '' });
  assert.ok(!y.kategori, JSON.stringify(y));
});

test('Handy-Weg: Bildbegriff „Bag“ allein legt keine Kategorie an', async () => {
  const vor = (await q('SELECT count(*)::int n FROM kategoriler WHERE yz_olusturdu')).rows[0].n;
  const r = await yz.eslestir({ etiketler: [{ ad: 'Bag', guven: 0.95 }, { ad: 'Handbag', guven: 0.89 }], userId: NUTZER, kaynak: 'cihaz' });
  assert.ok(!r.yeni_kategori);
  assert.strictEqual((await q('SELECT count(*)::int n FROM kategoriler WHERE yz_olusturdu')).rows[0].n, vor);
  const g = await yz.eslestir({ etiketler: [{ ad: 'Game controller', guven: 0.9 }], userId: NUTZER, kaynak: 'cihaz' });
  assert.ok(g.kategori && /Konsol|Oyun/.test(g.kategori.yol), JSON.stringify(g.kategori));
});

test('Admin: Liste mit Live-Pfad/Google, Knopf „Taşı“', async () => {
  const tok = await adminGiris();
  const r = await adminApi('GET', '/yz/oneriler', { token: tok });
  assert.strictEqual(r.status, 200);
  const e = r.body.find((o) => o.kategori_id === 2585);
  assert.ok(e && e.canli_yol === 'Elektronik › Ses Sistemleri › Bluetooth Hoparlör', e && e.canli_yol);
  assert.ok('kategori_google_id' in e && 'es_sayisi' in e);
  const html = fs.readFileSync(path.join(ROOT, 'admin', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('async function yoTasi(id)') && html.includes('onclick="yoTasi('));
  assert.ok(html.includes('/kategoriler/${+o.kategori_id}/tasi'));
});

test('Merkmale: Beden nur bei Kleidung, Numara bei Schuhen, nicht bei Kamp/Çanta/Takı', async () => {
  const felder = async (id) => (await tanimlarGetir(id)).map((t) => t.alan_adi);
  assert.ok(!(await felder(2364)).includes('beden'), 'Kamp ohne Beden');
  assert.ok(!(await felder(288)).includes('beden'), 'Dambıl ohne Beden');
  assert.ok(!(await felder(1030)).includes('beden'), 'Çanta & Valiz ohne Beden');
  assert.ok(!(await felder(923)).includes('beden'), 'Takı ohne Beden');
  assert.ok((await felder(179)).includes('beden'), 'Kadın Üst Giyim mit Beden');
  assert.ok((await felder(918)).includes('beden'), 'Giyim mit Beden');
  assert.ok((await felder(2356)).includes('beden'), 'Su Sporu Giyim mit Beden');
  const s = await tanimlarGetir(192);
  assert.ok(!s.some((t) => t.alan_adi === 'beden'), 'Ayakkabı ohne Beden');
  const n = s.find((t) => t.alan_adi === 'numara');
  assert.ok(n && n.secenekler.includes('42') && n.ceviriler && n.ceviriler.en === 'Shoe size');
});

test('Optik: „+“ exakt rund in allen Zuständen', () => {
  const css = lies('styles', 'kb.css');
  const i = css.indexOf('Fix 19 (12.12.2026, Burak): roter „+“');
  assert.ok(i > 0);
  const b = css.slice(i, i + 2200);
  for (const w of ['aspect-ratio:1/1', 'width:var(--plus)!important', 'height:var(--plus)!important', 'flex:0 0 var(--plus)!important',
    'padding:0!important', 'border-radius:50%!important', 'transform:none!important', '--plus:44px']) assert.ok(b.includes(w), w);
});

test('Optik: „Adın nasıl görünsün?“ grün (kb-wahl), „Bu kategoriye geç“ nur einmal, İl-Filter mit Pause', () => {
  const d = lies('components', 'DegerlendirmeSheet.tsx');
  assert.match(d, /role="radio" aria-checked=\{adMod === m\} className=\{`kb-wahl/);
  assert.doesNotMatch(d, /name="dg-ad"/);
  const s = lies('components', 'SellModal.tsx');
  assert.ok(s.includes('kat.slug !== ohneKnopf') && s.includes('yzTaniKutusu(kat && !katPasst ? kat.slug : undefined)'));
  const p = lies('pages', 'Discover.tsx');
  assert.ok(p.includes("const [ilText, setIlText] = useState('')"));
  assert.match(p, /setTimeout\(\(\) => \{[\s\S]{0,300}passend\.length === 1/);
  assert.ok(p.includes('<IlIlceAlanlari ohneLabel il={ilText}'));
});
