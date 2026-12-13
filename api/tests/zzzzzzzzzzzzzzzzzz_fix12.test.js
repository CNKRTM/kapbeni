// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 12 (10.12.2026): Preisplan
//  - Bruttopreise 29/99/349 (Süper) und 499/1.299/2.999 (Kurumsal) inkl. KDV, KDV-Satz als Ayar
//  - alte İlan-hakkı-Pakete (paketler 2–6) unsichtbar (aktif=false)
//  - Startaktion „İlk 3 ay ücretsiz“: an/aus/abgelaufen, Kasse 0 TL ohne Gateway, kein Kupon, keine Rechnung,
//    Missbrauchsschutz (keine Verlängerung, max. aktive Gratis-Süper, ein Gratis-Kontingent zur Zeit)
//  - Admin-Kontingent auch für Bireysel (Gerekçe, admin_log, Geri al)
//  Nur Testkonten 641 (bireysel) und 850 (kurumsal). Temporäre Kimlik über kimlikSicher (exakt zurück).
//  Kampagnen-Ayarlar werden vorher gemerkt und am Ende exakt zurückgeschrieben (Schalter bleibt AUS).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, adminApi, tokenFuer, kimlikSicher, testAdminOturum, TEST_ADMIN_EMAIL } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const BIREYSEL = 641, GEWERBE = 850;
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const MARKE = 'FIX12-TEST';
const ONAY = { mesafeli_satis: true, on_bilgilendirme: true, cayma_feragat: true };   // Fix 24: Pflicht-Haken Cayma
const A = { acik: 'kampanya_ucretsiz_acik', baslangic: 'kampanya_ucretsiz_baslangic', bitis: 'kampanya_ucretsiz_bitis', max_aktif: 'kampanya_super_max_aktif' };

const KDV = require('../src/lib/kdv');
const KA = require('../src/lib/kampanya');
const SI = require('../src/lib/superIlan');
const GW = require('../src/lib/gateway');

const ilanIds = [];
const sipIds = [];
const kontIds = [];
let kimlikZurueck = null;
let ayarVorher = null;
let maxLog = 0;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const user = async (id) => (await q('SELECT * FROM users WHERE id=$1', [id])).rows[0];

async function ayarSetzen(w) {
  for (const [k, v] of Object.entries(w))
    await q('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, String(v)]);
  KA.onbellekSil();
}
const heute = () => KA.bugun();
const tagPlus = (n) => { const d = new Date(`${heute()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function testIlan(userId, baslik) {
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik,test_verisi)
    VALUES($1,3,$2,'Örnek veri: Fix 12 Test, wird sofort entfernt.',1500,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true,true) RETURNING id, uuid`,
  [userId, `${MARKE} ${baslik}`]);
  ilanIds.push(i.id);
  return i;
}

test.before(async () => {
  const us = (await q('SELECT id, test_verisi, hesap_tipi FROM users WHERE id = ANY($1)', [[BIREYSEL, GEWERBE]])).rows;
  assert.strictEqual(us.length, 2); assert.ok(us.every((u) => u.test_verisi), 'nur Testkonten');
  assert.strictEqual(us.find((u) => u.id === GEWERBE).hesap_tipi, 'kurumsal');
  assert.notStrictEqual(us.find((u) => u.id === BIREYSEL).hesap_tipi, 'kurumsal');
  ayarVorher = (await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)`, [KA.ANAHTAR])).rows;
  maxLog = (await q('SELECT coalesce(max(id),0)::int m FROM admin_log')).rows[0].m;
  kimlikZurueck = await kimlikSicher([BIREYSEL, GEWERBE]);
});

test.after(async () => {
  try { await aufraeumen(); } finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});
async function aufraeumen() {
  // Kampagne exakt zurück (fehlende Schlüssel = vorher nicht vorhanden → Standard aus der Migration)
  const alt = Object.fromEntries((ayarVorher || []).map((r) => [r.anahtar, r.deger]));
  for (const k of KA.ANAHTAR) {
    if (k in alt) await q('UPDATE site_ayarlari SET deger=$2, guncelleme=now() WHERE anahtar=$1', [k, alt[k]]);
  }
  KA.onbellekSil();
  const sids = (await q(`SELECT id FROM paket_siparisleri WHERE (id = ANY($1::int[]) OR (user_id = ANY($2) AND kampanya AND created_at > now() - interval '2 hours'))
     AND user_id = ANY($2)`, [sipIds, [BIREYSEL, GEWERBE]])).rows.map((r) => r.id);
  if (sids.length) {
    const ks = (await q('SELECT id FROM super_kontingent WHERE siparis_id = ANY($1)', [sids])).rows.map((r) => r.id);
    if (ks.length) { await q('DELETE FROM super_hareketleri WHERE kontingent_id = ANY($1)', [ks]); await q('DELETE FROM super_kontingent WHERE id = ANY($1)', [ks]); }
    await q('DELETE FROM super_hareketleri WHERE siparis_id = ANY($1)', [sids]);
    await q('DELETE FROM siparis_olaylari WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM siparis_onaylari WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM siparis_kalemleri WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1) AND test_verisi', [sids]);
  }
  if (kontIds.length) {
    await q('DELETE FROM super_hareketleri WHERE kontingent_id = ANY($1::int[])', [kontIds]);
    await q('DELETE FROM super_kontingent WHERE id = ANY($1::int[]) AND test_verisi', [kontIds]);
  }
  if (ilanIds.length) {
    await q('DELETE FROM super_hareketleri WHERE ilan_id = ANY($1::int[])', [ilanIds]);
    const uu = (await q('SELECT uuid FROM ilanlar WHERE id = ANY($1::int[])', [ilanIds])).rows.map((r) => String(r.uuid));
    await q("DELETE FROM musteri_olaylari WHERE user_id = ANY($1) AND hedef_id = ANY($2::text[])", [[BIREYSEL, GEWERBE], ilanIds.map(String)]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND test_verisi', [ilanIds]);
    for (const u of uu) await require('../src/lib/meiliSync').deleteListing(u).catch(() => {});
  }
  if (kimlikZurueck) { await kimlikZurueck(); kimlikZurueck = null; }
}

// ── Preise ───────────────────────────────────────────────────────────────────
test('Preise: brutto 29/99/349 und 499/1.299/2.999 in der DB, KDV-Satz als Ayar, Kasse exakt', async () => {
  const r = (await q(`SELECT kod, tur, brutto_fiyat, fiyat, kdv_orani, ad FROM super_fiyatlar WHERE aktif ORDER BY tur, sira, id`)).rows;
  const m = Object.fromEntries(r.map((x) => [x.kod, x]));
  const soll = { super_1: 29, super_7: 99, super_30: 349, kurumsal_super_5: 499, kurumsal_super_15: 1299, kurumsal_super_40: 2999 };
  for (const [kod, b] of Object.entries(soll)) {
    assert.ok(m[kod], kod);
    assert.strictEqual(Number(m[kod].brutto_fiyat), b, kod);
    assert.strictEqual(KDV.bruttoKurus(KDV.kurus(m[kod].fiyat), m[kod].kdv_orani), b * 100, `${kod}: netto ${m[kod].fiyat} ergibt brutto`);
  }
  assert.deepStrictEqual(['kurumsal_super_5', 'kurumsal_super_15', 'kurumsal_super_40'].map((k) => m[k].ad), ['Kurumsal Başlangıç', 'Kurumsal Pro', 'Kurumsal Mağaza+']);
  assert.strictEqual(await KA.kdvOrani(pool), 20);
  // öffentliche Liste: fiyat = brutto, kdv_dahil, kampanya-Objekt
  const f = await api('GET', '/super/fiyatlar');
  assert.strictEqual(f.status, 200);
  assert.strictEqual(f.body.kdv_dahil, true);
  assert.deepStrictEqual(f.body.bireysel.map((x) => x.fiyat), [29, 99, 349]);
  assert.deepStrictEqual(f.body.kurumsal.map((x) => x.fiyat), [499, 1299, 2999]);
  assert.ok(f.body.kampanya && typeof f.body.kampanya.aktif === 'boolean');
  // Rechnung ohne Kampagne: Toplam = Bruttopreis, KDV korrekt (netto + kdv = brutto)
  await ayarSetzen({ [A.acik]: '0' });
  const ilan = await testIlan(BIREYSEL, 'Preis');
  for (const [kod, b] of [['super_1', 29], ['super_7', 99], ['super_30', 349]]) {
    const h = await SI.hesaplaSuper(pool, await user(BIREYSEL), { ilan_id: ilan.id, kod });
    assert.strictEqual(h.kampanya, false);
    assert.strictEqual(h.toplam, b, kod);
    assert.strictEqual(Math.round((h.matrah + h.kdv_tutari) * 100), b * 100, kod);
    assert.strictEqual(h.kdv_orani, 20);
  }
  const hk = await SI.hesaplaKurumsal(pool, await user(GEWERBE), { kod: 'kurumsal_super_15' });
  assert.strictEqual(hk.toplam, 1299);
  // Sammelkasse 2 × 29 TL: Summe exakt 58,00; Gateway bekommt eine Sammelzeile, beide Gateway-Regeln gehen auf
  const ilan2 = await testIlan(BIREYSEL, 'Preis 2');
  const hs = await SI.hesaplaSepet(pool, await user(BIREYSEL), { kalemler: [{ ilan_id: ilan.id, kod: 'super_1' }, { ilan_id: ilan2.id, kod: 'super_1' }] });
  assert.strictEqual(hs.toplam, 58);
  const g = GW.odemePayload({ mod: 'test', returnOrigin: 'https://test.kapbeni.com' },
    { siparis_no: 'KB-T', toplam: hs.toplam, kdv_orani: 20, kalem_tipi: 'super_sepet', urun_adi: hs.urun_adi, tur: 'bireysel', user_id: BIREYSEL }, hs, null, {});
  assert.strictEqual(g.kalem.length, 1, 'Sammelzeile');
  assert.strictEqual(g.odenen_tutar, '58.00'); assert.strictEqual(g.kalem[0].tutar, '58.00');
  assert.strictEqual(KDV.bruttoKurus(KDV.kurus(g.kalem[0].netto)), 5800, 'Zeilenregel');
  // 29 + 99: Einzelzeilen gehen schon auf → bleiben einzeln
  const hs2 = await SI.hesaplaSepet(pool, await user(BIREYSEL), { kalemler: [{ ilan_id: ilan.id, kod: 'super_1' }, { ilan_id: ilan2.id, kod: 'super_7' }] });
  const g2 = GW.odemePayload({ mod: 'test', returnOrigin: 'https://test.kapbeni.com' },
    { siparis_no: 'KB-T2', toplam: hs2.toplam, kdv_orani: 20, kalem_tipi: 'super_sepet', urun_adi: hs2.urun_adi, tur: 'bireysel', user_id: BIREYSEL }, hs2, null, {});
  assert.strictEqual(hs2.toplam, 128); assert.strictEqual(g2.kalem.length, 2); assert.strictEqual(g2.odenen_tutar, '128.00');
});

test('Option A: alte Pakete 2–6 unsichtbar, nicht gelöscht; UI ohne İlan hakkı / PackagesModal', async () => {
  const p = (await q('SELECT id, aktif FROM paketler WHERE id BETWEEN 2 AND 6 ORDER BY id')).rows;
  assert.strictEqual(p.length, 5, 'Zeilen bleiben');
  assert.ok(p.every((x) => x.aktif === false), 'aktif=false');
  const r = await api('GET', '/abonelik/paketler');
  if (r.status === 200) assert.ok(!(r.body || []).some((x) => x.id >= 2 && x.id <= 6), 'nicht ausgeliefert');
  assert.ok(!fs.existsSync(path.join(SRC, 'modals', 'PackagesModal.tsx')), 'PackagesModal entfernt');
  const pk = lies(SRC, 'pages', 'Paketler.tsx');
  assert.doesNotMatch(pk, /abonelik\/paketler|onIlanHakki|İlan hakkı/);
  assert.match(pk, /İlan vermek ücretsiz\. Öne çıkmak uygun fiyatlı\./);
  assert.match(pk, /En avantajlı/);
  assert.doesNotMatch(lies(SRC, 'App.tsx'), /import PackagesModal|<PackagesModal|ilanHakkiAcik/);
  assert.doesNotMatch(lies(SRC, 'pages', 'Dashboard.tsx'), /abonelik\/paketler|abonelik\/benim/);
  // keine verbotenen Begriffe / kein Streichpreis in den neuen Texten
  const ohneKommentar = (x) => x.split('\n').filter((z) => !/^\s*(\/\/|\*|\/\*)/.test(z)).join('\n');
  for (const f of [pk, lies(SRC, 'components', 'SuperKasse.tsx'), lies(SRC, 'lib', 'super.ts')].map(ohneKommentar)) {
    assert.doesNotMatch(f, /güvence|güvenli ödeme|Treuhand|Kargo takibi|ilan incelenir|line-through|%30/i);
  }
});

test('i18n: neue Texte in allen 6 Sprachen (fix12.ts), Platzhalter erhalten', () => {
  const tr = lies(SRC, 'pages', 'Paketler.tsx') + lies(SRC, 'components', 'SuperKasse.tsx') + lies(SRC, 'lib', 'super.ts') + lies(SRC, 'pages', 'Dashboard.tsx') + lies(SRC, 'modals', 'OdemeSonucModal.tsx');
  // Fix 14: „İlk 3 ay ücretsiz“ steht nicht mehr im Code (ersetzt durch „Yeni kullanıcılar için ücretsiz“, Test fix14)
  const keys = ['Kampanya: ücretsiz ({tarih} tarihine kadar)', 'Ücretsiz etkinleştir', 'En avantajlı', '{n} Süper hafta',
    'Kap Beni yalnızca ilan platformudur, alım satımın tarafı değildir. Satıcılar T.C. kimlik numarası ile doğrulanır. Fiyatlara %{n} KDV dahildir; faturanız e-posta ile gönderilir.'];
  for (const k of keys) assert.ok(tr.includes(k), 'TR im Code: ' + k);
  for (const dil of DILLER) {
    const s = lies(SRC, 'i18n', dil, 'fix12.ts');
    for (const k of keys) {
      const zeile = s.split('\n').find((z) => z.startsWith('  ' + JSON.stringify(k) + ':'));
      assert.ok(zeile, `${dil}: ${k}`);
      for (const ph of (k.match(/\{[a-z]+\}/g) || [])) assert.ok(zeile.split('": "')[1].includes(ph), `${dil} Platzhalter ${ph}`);
    }
  }
});

// ── Startaktion ──────────────────────────────────────────────────────────────
test('Kampagne: Status aus/bekliyor/aktif/bitti aus den Ayarlar', async () => {
  await ayarSetzen({ [A.acik]: '0', [A.baslangic]: heute(), [A.bitis]: tagPlus(30) });
  assert.strictEqual((await KA.durum(pool, { frisch: true })).durum, 'kapali');
  await ayarSetzen({ [A.acik]: '1', [A.baslangic]: tagPlus(2) });
  assert.strictEqual((await KA.durum(pool, { frisch: true })).durum, 'bekliyor');
  await ayarSetzen({ [A.baslangic]: tagPlus(-40), [A.bitis]: tagPlus(-1) });
  const b = await KA.durum(pool, { frisch: true });
  assert.strictEqual(b.durum, 'bitti'); assert.strictEqual(b.aktif, false);
  await ayarSetzen({ [A.bitis]: heute() });
  assert.strictEqual((await KA.durum(pool, { frisch: true })).aktif, true, 'Bitiş-Tag zählt mit');
  assert.strictEqual(KA.ayEkle('2026-12-10', 3), '2027-03-10');
  assert.strictEqual(KA.ayEkle('2026-11-30', 3), '2027-02-28');
  // abgelaufen → normaler Preis
  await ayarSetzen({ [A.bitis]: tagPlus(-1) });
  const ilan = await testIlan(BIREYSEL, 'Abgelaufen');
  const h = await SI.hesaplaSuper(pool, await user(BIREYSEL), { ilan_id: ilan.id, kod: 'super_7' });
  assert.strictEqual(h.kampanya, false); assert.strictEqual(h.toplam, 99);
  await ayarSetzen({ [A.acik]: '0' });
});

test('Kampagne aktiv: Süper 0 TL ohne Gateway, kampanya-Kennzeichen, keine Rechnung, kein Kupon, Schutz gegen Missbrauch', async () => {
  await ayarSetzen({ [A.acik]: '1', [A.baslangic]: heute(), [A.bitis]: tagPlus(90), [A.max_aktif]: '1' });
  const i1 = await testIlan(BIREYSEL, 'Kampagne 1');
  const i2 = await testIlan(BIREYSEL, 'Kampagne 2');
  const t = await tokenFuer(BIREYSEL);
  // Vorschau: 0 TL, Normalpreis als liste_fiyati
  const o = await api('GET', `/super/onizleme?kod=super_7&ilan_id=${i1.uuid}`, { token: t });
  assert.strictEqual(o.status, 200, JSON.stringify(o.body));
  assert.strictEqual(o.body.kampanya, true); assert.strictEqual(Number(o.body.toplam), 0); assert.strictEqual(Number(o.body.liste_fiyati), 99);
  // Bestellung: 201, odeme_url null, kein Gateway-Aufruf (Gateway-Protokoll unverändert), Süper aktiv
  const gwVor = (await q('SELECT coalesce(max(id),0)::int m FROM gateway_cagrilari')).rows[0].m;
  const r = await api('POST', '/super/siparis', { token: t, body: { ilan_id: i1.uuid, kod: 'super_7', onaylar: ONAY, kupon_kodu: 'GIBTESNICHT', fatura: {} } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.strictEqual(r.body.kampanya, true); assert.strictEqual(r.body.odeme_url, null); assert.strictEqual(r.body.toplam, 0);
  const s = (await q('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [r.body.siparis_no])).rows[0];
  sipIds.push(s.id);
  assert.strictEqual(s.kampanya, true); assert.strictEqual(Number(s.toplam), 0); assert.strictEqual(s.durum, 'odendi');
  assert.strictEqual(s.fatura_durum, 'yok', 'keine Rechnung über 0 TL'); assert.strictEqual(s.saglayici_mod, 'kampanya');
  assert.strictEqual(s.kupon_kodu, null, 'Kupon in der Kampagne ignoriert');
  assert.strictEqual(Number(s.liste_fiyati), 99);
  assert.strictEqual((await q('SELECT coalesce(max(id),0)::int m FROM gateway_cagrilari')).rows[0].m, gwVor, 'Gateway nicht gerufen');
  const il = (await q(`SELECT boost_type, boost_bitis > now() + interval '6 days' AS lang FROM ilanlar WHERE id=$1`, [i1.id])).rows[0];
  assert.strictEqual(il.boost_type, 'super'); assert.ok(il.lang);
  const ol = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1', [s.id])).rows.map((x) => x.olay);
  assert.ok(ol.includes('kampanya_onay'), ol.join(','));
  // Kundenansicht: kampanya sichtbar
  const sl = await api('GET', `/odeme/siparis/${r.body.siparis_no}`, { token: t });
  if (sl.status === 200) assert.strictEqual(sl.body.kampanya, true);
  // Missbrauch 1: laufendes Süper nicht gratis verlängern
  const v = await api('POST', '/super/siparis', { token: t, body: { ilan_id: i1.uuid, kod: 'super_30', onaylar: ONAY } });
  assert.strictEqual(v.status, 409, JSON.stringify(v.body)); assert.match(v.body.hata, /uzatılamaz/);
  // Missbrauch 2: max. aktive Gratis-Süper je Konto (hier 1)
  const m2 = await api('POST', '/super/siparis', { token: t, body: { ilan_id: i2.uuid, kod: 'super_1', onaylar: ONAY } });
  assert.strictEqual(m2.status, 409, JSON.stringify(m2.body)); assert.match(m2.body.hata, /en fazla 1/);
  // mit höherer Grenze geht das zweite
  await ayarSetzen({ [A.max_aktif]: '5' });
  const m3 = await api('POST', '/super/sepet-siparis', { token: t, body: { kalemler: [{ ilan_id: i2.uuid, kod: 'super_1' }], onaylar: ONAY } });
  assert.strictEqual(m3.status, 201, JSON.stringify(m3.body)); assert.strictEqual(m3.body.kampanya, true);
  const s3 = (await q('SELECT id, toplam, kampanya, fatura_durum FROM paket_siparisleri WHERE siparis_no=$1', [m3.body.siparis_no])).rows[0];
  sipIds.push(s3.id);
  assert.deepStrictEqual([Number(s3.toplam), s3.kampanya, s3.fatura_durum], [0, true, 'yok']);
  // Kampagnen-Bestellung nicht stornierbar (kein Betrag)
  assert.strictEqual((await q('SELECT count(*)::int n FROM super_hareketleri WHERE siparis_id=$1', [s3.id])).rows[0].n, 1);
});

test('Kampagne aktiv: Kurumsal-Kontingent 0 TL, nur eins zur Zeit; Kampagne aus → wieder Preis', async () => {
  await ayarSetzen({ [A.acik]: '1', [A.baslangic]: heute(), [A.bitis]: tagPlus(90) });
  const t = await tokenFuer(GEWERBE);
  const r = await api('POST', '/super/kurumsal-siparis', { token: t, body: { kod: 'kurumsal_super_5', onaylar: ONAY } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const s = (await q('SELECT id, toplam, kampanya, fatura_durum FROM paket_siparisleri WHERE siparis_no=$1', [r.body.siparis_no])).rows[0];
  sipIds.push(s.id);
  assert.deepStrictEqual([Number(s.toplam), s.kampanya, s.fatura_durum], [0, true, 'yok']);
  const k = (await q('SELECT birim_kalan, kaynak FROM super_kontingent WHERE siparis_id=$1', [s.id])).rows[0];
  assert.deepStrictEqual([k.birim_kalan, k.kaynak], [5, 'siparis']);
  const r2 = await api('POST', '/super/kurumsal-siparis', { token: t, body: { kod: 'kurumsal_super_40', onaylar: ONAY } });
  assert.strictEqual(r2.status, 409, JSON.stringify(r2.body)); assert.match(r2.body.hata, /yalnız bir/);
  // Kampagne aus → wieder normaler Preis
  await ayarSetzen({ [A.acik]: '0' });
  const h = await SI.hesaplaKurumsal(pool, await user(GEWERBE), { kod: 'kurumsal_super_40' });
  assert.strictEqual(h.kampanya, false); assert.strictEqual(h.toplam, 2999);
});

test('Admin: Kampagne schalten (Standard +3 Monate, admin_log), Preise brutto pflegen, Bireysel-Kontingent', async () => {
  const { token } = await testAdminOturum(TEST_ADMIN_EMAIL);
  await ayarSetzen({ [A.acik]: '0', [A.baslangic]: '', [A.bitis]: '' });
  let r = await adminApi('GET', '/super/kampanya', { token });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.kampanya.durum, 'kapali');
  r = await adminApi('PUT', '/super/kampanya', { token, body: { acik: true } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.kampanya.baslangic, heute()); assert.strictEqual(r.body.kampanya.bitis, KA.ayEkle(heute(), 3));
  assert.strictEqual(r.body.kampanya.durum, 'aktif');
  r = await adminApi('PUT', '/super/kampanya', { token, body: { acik: false } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.kampanya.durum, 'kapali');
  assert.strictEqual((await adminApi('PUT', '/super/kampanya', { token, body: { bitis: '10.03.2027' } })).status, 400);
  assert.strictEqual((await adminApi('PUT', '/super/kampanya', { token, body: { baslangic: '2027-03-10', bitis: '2027-01-01' } })).status, 400);
  const log = (await q(`SELECT olay FROM admin_log WHERE id > $1 AND olay='super.kampanya'`, [maxLog])).rows;
  assert.ok(log.length >= 2, 'admin_log');
  // Preisliste im Admin: fiyat = brutto; Speichern prüft Teilbarkeit
  r = await adminApi('GET', '/super/fiyatlar', { token });
  assert.strictEqual(r.status, 200);
  const s1 = r.body.fiyatlar.find((f) => f.kod === 'super_1');
  assert.strictEqual(s1.fiyat, 29); assert.strictEqual(s1.netto, 24.17);
  r = await adminApi('PUT', `/super/fiyatlar/${s1.id}`, { token, body: { fiyat: 29.01 } });   // 2901 Kuruş: kein Netto ergibt exakt diesen Bruttopreis
  assert.strictEqual(r.status, 400, 'nicht exakt teilbar'); assert.match(r.body.hata, /kuruş/);
  r = await adminApi('PUT', `/super/fiyatlar/${s1.id}`, { token, body: { fiyat: 29 } });
  assert.ok([200, 400].includes(r.status));
  assert.strictEqual(Number((await q('SELECT brutto_fiyat FROM super_fiyatlar WHERE id=$1', [s1.id])).rows[0].brutto_fiyat), 29);
  // Bireysel-Kontingent: anlegen (Gerekçe Pflicht), einlösen, zurücknehmen
  const mno = (await q('SELECT musteri_no FROM users WHERE id=$1', [BIREYSEL])).rows[0].musteri_no;
  r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, birim: 2, gun: 30, birim_gun: 7 } });
  assert.strictEqual(r.status, 400, 'ohne Gerekçe');
  r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, birim: 2, gun: 30, birim_gun: 7, sebep: 'Fix 12 Test: Bireysel Kulanz' } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body)); kontIds.push(r.body.id);
  const lg = (await q(`SELECT hedef_ozet, sebep FROM admin_log WHERE id > $1 AND olay='super.kontingent_tanimla' AND hedef_id=$2`, [maxLog, String(r.body.id)])).rows[0];
  assert.ok(lg && /bireysel/.test(lg.hedef_ozet) && /Kulanz/.test(lg.sebep));
  const ilan = await testIlan(BIREYSEL, 'Kontingent');
  const ku = await api('POST', '/super/kontingent-kullan', { token: await tokenFuer(BIREYSEL), body: { ilan_id: ilan.uuid } });
  assert.strictEqual(ku.status, 200, JSON.stringify(ku.body)); assert.strictEqual(ku.body.birim_kalan, 1);
  const g = await adminApi('POST', `/super/kontingent/${r.body.id}/iptal`, { token, body: { sebep: 'Fix 12 Test zurück' } });
  assert.strictEqual(g.status, 200);
  assert.strictEqual(await SI.kontingentOzet(pool, BIREYSEL), null);
});

test('Ende: Kampagnen-Schalter steht wieder AUS', async () => {
  await aufraeumen();
  const d = await KA.durum(pool, { frisch: true });
  assert.notStrictEqual(d.durum, 'aktif');
  await bekle(10);
});
