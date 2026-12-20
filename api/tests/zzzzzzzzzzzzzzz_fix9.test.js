// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 9 (10.12.2026)
//  G7  Push-Texte ohne eigene Vorlage in der Sprache des Empfängers (pushCeviri, gleiche Vorlagen wie die Glocke).
//  G2  Satıcı tipi: Meili-Feld, Filter /api/arama?satici_tipi=, PG-Rückfall, Kartenfeld satici_tipi, Abzeichen.
//  G5  Admin: Süper-Kontingent ohne Zahlung (Gerekçe Pflicht, admin_log, Geri al; seit Fix 12 auch bireysel).
//  G10 AR/RTL: Firmen-/Nutzername als eigene Richtungseinheit (bdi).
//  Testlücken aus 27-gewerbe: hesaplaKurumsal (bireysel 403, VKN 403), kontingentKullan (Einheit −1, Süper,
//  super_hareketleri kaynak 'kontingent'), Kimlik-Pflicht für Gewerbe (Chat/Teklif 403 ohne, ok mit Kimlik).
//  Nur Testkonten 850 (Gewerbe), 641/642. Temporäre Kimlik über kimlikSicher (exakt zurück). Kein Push an Geräte
//  (850/641 haben keine Geräte; geprüft). Alles Angelegte wird entfernt.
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
const GEWERBE = 850, ALICI = 641, ALICI2 = 642;
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const MARKE = 'FIX9-TEST';

const pc = require('../src/lib/pushCeviri');
const push = require('../src/lib/push');
const superIlan = require('../src/lib/superIlan');

const ilanIds = [];
const kontIds = [];
let kimlikZurueck = null;
let maxB = 0, maxLog = 0;

test.before(async () => {
  const us = (await q('SELECT id, test_verisi, hesap_tipi FROM users WHERE id = ANY($1)', [[GEWERBE, ALICI, ALICI2]])).rows;
  assert.strictEqual(us.length, 3); assert.ok(us.every((u) => u.test_verisi), 'nur Testkonten');
  assert.strictEqual(us.find((u) => u.id === GEWERBE).hesap_tipi, 'kurumsal');
  const g = (await q('SELECT count(*)::int n FROM push_cihazlari WHERE user_id = ANY($1)', [[GEWERBE, ALICI]])).rows[0].n;
  assert.strictEqual(g, 0, 'keine Geräte an 850/641 – kein echter Push möglich');
  maxB = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  maxLog = (await q('SELECT coalesce(max(id),0)::int m FROM admin_log')).rows[0].m;
});

test.after(async () => {
  try { await aufraeumen(); } finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});
async function aufraeumen() {
  if (kimlikZurueck) await kimlikZurueck();
  if (ilanIds.length) {
    await q('DELETE FROM super_hareketleri WHERE ilan_id = ANY($1::int[])', [ilanIds]);
    const uu = (await q('SELECT uuid FROM ilanlar WHERE id = ANY($1::int[])', [ilanIds])).rows.map((r) => String(r.uuid));
    const ks = (await q('SELECT id FROM konusmalar WHERE ilan_id = ANY($1::int[])', [ilanIds])).rows.map((r) => r.id);
    if (ks.length) { await q('DELETE FROM mesajlar WHERE konusma_id = ANY($1)', [ks]); await q('DELETE FROM konusmalar WHERE id = ANY($1)', [ks]); }
    await q('DELETE FROM teklifler WHERE ilan_id = ANY($1::int[])', [ilanIds]).catch(() => {});
    await q("DELETE FROM musteri_olaylari WHERE user_id = ANY($1) AND hedef_id = ANY($2::text[])", [[GEWERBE, ALICI], ilanIds.map(String)]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND user_id=$2 AND test_verisi', [ilanIds, GEWERBE]);
    for (const u of uu) await require('../src/lib/meiliSync').deleteListing(u).catch(() => {});
  }
  if (kontIds.length) await q('DELETE FROM super_kontingent WHERE id = ANY($1::int[]) AND user_id=$2 AND test_verisi', [kontIds, GEWERBE]);
  await q('DELETE FROM bildirimler WHERE user_id = ANY($1) AND id > $2', [[GEWERBE, ALICI, ALICI2], maxB]);
  const { rows: [r] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2) i,
    (SELECT count(*)::int FROM super_kontingent WHERE user_id=$1 AND kaynak='admin') k,
    (SELECT tc_dogrulama_durumu FROM users WHERE id=$1) t`, [GEWERBE, MARKE + '%']);
  assert.deepStrictEqual(r, { i: 0, k: 0, t: 'yok' }, 'aufgeräumt, Kimlik 850 zurück');
}

async function testIlan(baslik, extra = {}) {
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik,test_verisi)
    VALUES($1,3,$2,'Örnek veri: Fix 9 Test, wird sofort entfernt.',$3,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true,true) RETURNING id, uuid`,
  [GEWERBE, `${MARKE} ${baslik}`, extra.fiyat || 1500]);
  ilanIds.push(i.id);
  // Fix 28: Listen/Suche zeigen Testdaten nur mit Foto – Platzhalterfoto
  await q("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/test.jpg',0,true)", [i.id]);
  return i;
}

// ── G7 ──────────────────────────────────────────────────────────────────────
test('G7: alle Bildirim-Vorlagen in 6 Sprachen übersetzt, Platzhalter erhalten', () => {
  const d = pc._daten();
  assert.ok(d.muster.length >= 30, 'Vorlagen gelesen: ' + d.muster.length);
  for (const dil of DILLER) {
    const w = d.woerter[dil];
    for (const m of d.muster) {
      const z = w.get(m.vorlage);
      assert.ok(z, `${dil}: fehlt „${m.vorlage}“`);
      for (const n of m.namen) assert.ok(z.includes(`{${n}}`), `${dil}: Platzhalter {${n}} in „${m.vorlage}“`);
    }
    for (const p of pc.PARAM_WOERTER) assert.ok(w.get(p), `${dil}: Wort „${p}“`);
  }
});

test('G7: Teklif-Pushes (kabul/red/karşı) in AR/DE/EN, Freitext bleibt, Türkisch = Rückfall', () => {
  const b = 'Teklifiniz kabul edildi: 1.500 TL';
  const i = '"iPhone 13 Ltd. Şti." için teklifiniz kabul edildi. Teslimatı satıcıyla mesajlaşarak ayarlayın.';
  for (const dil of ['ar', 'de', 'en', 'ru', 'uk', 'az']) {
    const r = push.metinSec({ baslik: b, icerik: i }, dil);
    assert.notStrictEqual(r.baslik, b, `${dil}: Titel übersetzt`);
    assert.notStrictEqual(r.icerik, i, `${dil}: Text übersetzt`);
    assert.ok(r.icerik.replace(/[⁦-⁩]/g, '').includes('iPhone 13 Ltd. Şti.'), `${dil}: İlan-Titel unverändert`);
    assert.ok(!/kabul edildi/.test(r.baslik + r.icerik), `${dil}: kein Türkisch übrig`);
  }
  const ar = push.metinSec({ baslik: b, icerik: i }, 'ar');
  assert.ok(/[؀-ۿ]/.test(ar.baslik), 'AR arabisch');
  assert.ok(/⁨iPhone [\s\S]*Ltd\. Şti\.⁩/.test(ar.icerik), 'AR: Titel isoliert (FSI…PDI)');
  // Rückfall
  assert.strictEqual(push.metinSec({ baslik: b, icerik: i }, 'tr').icerik, i);
  assert.strictEqual(push.metinSec({ baslik: b, icerik: i }, 'xx').icerik, i, 'unbekannte Sprache → Türkisch');
  const frei = 'Merhaba, bu tamamen serbest bir yönetici metnidir.';
  assert.strictEqual(push.metinSec({ baslik: 'Kap Beni', icerik: frei }, 'de').icerik, frei, 'Freitext unverändert');
  // Karşı teklif und Ablehnung
  const k = push.metinSec({ baslik: 'Karşı teklif: 1.200 TL', icerik: 'Satıcı "Masa" için 1.000 TL teklifine 1.200 TL karşı teklif verdi. Kabul edebilir veya yeni teklif verebilirsin.' }, 'en');
  assert.ok(!/teklif/.test(k.baslik + k.icerik), 'EN karşı teklif übersetzt: ' + k.icerik);
  const red = push.metinSec({ baslik: 'Teklifiniz reddedildi', icerik: '"Masa" için 1.000 TL teklifiniz reddedildi. Daha yüksek yeni bir teklif verebilirsiniz.' }, 'de');
  assert.ok(!/reddedildi/.test(red.baslik + red.icerik), 'DE red übersetzt');
  // Feste Vorlage aus pushMetin hat Vorrang
  const v = push.metinSec({ baslik: 'x', icerik: 'y', metin: { anahtar: 'teklif_yeni', p: { kim: 'Ali', ilan: 'Masa', tutar: '1.000 TL' } } }, 'de');
  assert.notStrictEqual(v.baslik, 'x');
});

test('G7: alle Push-Auslöser im Code laufen über metinSec (push.gonderDetay)', () => {
  const s = lies(ROOT, 'api', 'src', 'lib', 'push.js');
  assert.ok(/const \{ baslik, icerik \} = metinSec\(o, c\.dil\)/.test(s), 'gonderDetay nutzt metinSec je Gerät');
  assert.ok(/require\('\.\/pushCeviri'\)/.test(s));
});

// ── G2 ──────────────────────────────────────────────────────────────────────
test('G2: Meili-Dokument satici_tipi und filterbar', async () => {
  const ms = require('../src/lib/meiliSync');
  const s = lies(ROOT, 'api', 'src', 'lib', 'meiliSync.js');
  assert.ok(/'satici_tipi'(, 'suite')?\]/.test(s), 'filterableAttributes');   // Fix 31: dahinter 'suite' (Suite-Daten)
  assert.ok(s.includes("satici_tipi: i.u_tip === 'kurumsal' ? 'kurumsal' : 'bireysel'"));
  assert.ok(typeof ms.syncListing === 'function');
});

test('G2: Suche filtert nach Satıcı tipi (Meili + PG-Rückfall), Karten tragen satici_tipi', async () => {
  const intern = require('../src/routes/arama')._intern;
  const sp = intern.specAus({ satici_tipi: 'kurumsal' });
  assert.strictEqual(sp.saticiTipi, 'kurumsal');
  assert.strictEqual(intern.specAus({ satici_tipi: 'x' }).saticiTipi, '');
  assert.deepStrictEqual(intern.meiliGruppen(sp).satici, ['satici_tipi = "kurumsal"']);
  // Testanzeige von 850 (mit temporärer Kimlik, sonst nicht öffentlich)
  kimlikZurueck = await kimlikSicher([GEWERBE, ALICI]);
  const ilan = await testIlan('Kurumsal arama');
  await require('../src/lib/meiliSync').syncListing(String(ilan.uuid));
  await new Promise((r) => setTimeout(r, 1500));
  const k = await api('GET', `/arama?q=${encodeURIComponent(MARKE + ' Kurumsal')}&satici_tipi=kurumsal`);
  assert.strictEqual(k.status, 200);
  const hit = (k.body.ilanlar || []).find((x) => String(x.uuid) === String(ilan.uuid));
  assert.ok(hit, 'Treffer mit satici_tipi=kurumsal');
  assert.strictEqual(hit.satici_tipi, 'kurumsal');
  assert.ok(k.body.facetler && k.body.facetler.satici_tipi, 'Facette satici_tipi');
  const b = await api('GET', `/arama?q=${encodeURIComponent(MARKE + ' Kurumsal')}&satici_tipi=bireysel`);
  assert.ok(!(b.body.ilanlar || []).some((x) => String(x.uuid) === String(ilan.uuid)), 'nicht bei bireysel');
  // PG-Rückfall in gleicher Form
  const pg = await intern.pgSuche(intern.specAus({ q: MARKE + ' Kurumsal', satici_tipi: 'kurumsal' }), []);
  const pgl = pg.ilanlar || pg.hits || [];
  assert.ok(pgl.some((x) => String(x.uuid) === String(ilan.uuid)), 'PG findet');
  const pgb = await intern.pgSuche(intern.specAus({ q: MARKE + ' Kurumsal', satici_tipi: 'bireysel' }), []);
  assert.ok(!(pgb.ilanlar || pgb.hits || []).some((x) => String(x.uuid) === String(ilan.uuid)), 'PG bireysel ohne');
  // Kartenliste /ilanlar liefert satici_tipi (kartPuanSql + Whitelist)
  const l = await api('GET', `/ilanlar?arama=${encodeURIComponent(MARKE)}&limit=50`);
  const kl = (l.body.ilanlar || l.body || []).find?.((x) => String(x.uuid) === String(ilan.uuid));
  if (kl) assert.strictEqual(kl.satici_tipi, 'kurumsal');
  assert.ok(lies(ROOT, 'api', 'src', 'lib', 'oeffentlich.js').includes("'satici_tipi'"));
});

test('G2: SPA Abzeichen, Filter, 7 Sprachen', () => {
  assert.ok(lies(SRC, 'components', 'ProductCard.tsx').includes("t('Kurumsal satıcı')"));
  assert.ok(lies(SRC, 'api', 'index.ts').includes("d.satici_tipi === 'kurumsal'"));
  const disc = lies(SRC, 'pages', 'Discover.tsx');
  assert.ok(disc.includes("t('Satıcı tipi')") && disc.includes('saticiTipi'));
  assert.ok(lies(SRC, 'api', 'arama.ts').includes("p.set('satici_tipi'"));
  for (const d of DILLER) {
    const s = lies(SRC, 'i18n', d, 'fix9.ts');
    assert.ok(/"Satıcı tipi": "[^"]+"/.test(s), d);
    for (const k of ['Kurumsal satıcı', 'Bireysel satıcı']) assert.ok(new RegExp(`["']${k}["']\s*:`).test(lies(SRC, 'i18n', d, 'ilan.ts')), `${d} ${k}`);
  }
});

// ── G10 ─────────────────────────────────────────────────────────────────────
test('G10: Firmenname in Detail und Satıcı-Profil als bdi', () => {
  assert.ok(lies(SRC, 'pages', 'Details.tsx').includes('<b><bdi>{saticiAdi}</bdi></b>'));
  const sp = lies(SRC, 'pages', 'SellerProfile.tsx');
  assert.ok(sp.includes('<h1><bdi>{ad}</bdi></h1>') && sp.includes('<dd dir="auto">'));
});

// ── G5 ──────────────────────────────────────────────────────────────────────
test('G5: Admin vergibt Kontingent ohne Zahlung (Gerekçe Pflicht, admin_log, Geri al; seit Fix 12 auch bireysel)', async () => {
  const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name='super_kontingent'`)).rows.map((r) => r.column_name);
  for (const c of ['kaynak', 'admin_id', 'sebep', 'iptal_sebebi', 'iptal_admin_id']) assert.ok(cols.includes(c), c);
  const { token } = await testAdminOturum(TEST_ADMIN_EMAIL);
  const mno = (await q('SELECT musteri_no FROM users WHERE id=$1', [GEWERBE])).rows[0].musteri_no;
  const mnoB = (await q('SELECT musteri_no FROM users WHERE id=$1', [ALICI])).rows[0].musteri_no;
  const paket = (await q(`SELECT id, birim, gun FROM super_fiyatlar WHERE tur='kurumsal' ORDER BY birim LIMIT 1`)).rows[0];
  let r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, super_fiyat_id: paket.id } });
  assert.strictEqual(r.status, 400, 'ohne Gerekçe');
  // Fix 12: Bireysel-Konten bekommen jetzt ebenfalls Admin-Kontingente (Test in zzzzzzzzzzzzzzzzzz_fix12)
  r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, birim: 500, gun: 30, sebep: 'Fix 9 Test zu viel' } });
  assert.strictEqual(r.status, 400, 'Grenzen');
  r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, super_fiyat_id: paket.id, sebep: 'Fix 9 Test: Kulanz für Testkonto' } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  kontIds.push(r.body.id);
  assert.strictEqual(r.body.kaynak, 'admin'); assert.strictEqual(r.body.siparis_id, null);
  assert.strictEqual(r.body.birim_kalan, paket.birim); assert.strictEqual(r.body.test_verisi, true);
  const log = (await q(`SELECT olay, sebep, hedef_id FROM admin_log WHERE id > $1 AND olay='super.kontingent_tanimla'`, [maxLog])).rows;
  assert.ok(log.some((l) => l.hedef_id === String(r.body.id) && /Kulanz/.test(l.sebep)), 'admin_log mit Gerekçe');
  // Liste zeigt kaynak/sebep
  const li = await adminApi('GET', '/super/kontingent', { token });
  assert.ok(li.body.some((k) => k.id === r.body.id && k.kaynak === 'admin' && k.sebep));
  // Kein Bestellsatz entstanden
  assert.strictEqual((await q('SELECT count(*)::int n FROM paket_siparisleri WHERE user_id=$1 AND created_at > now() - interval \'5 minutes\'', [GEWERBE])).rows[0].n, 0);
  // Ozet für das Konto
  const oz = await superIlan.kontingentOzet(pool, GEWERBE);
  assert.ok(oz && oz.birim_kalan >= paket.birim);
  // Geri al
  let g = await adminApi('POST', `/super/kontingent/${r.body.id}/iptal`, { token, body: {} });
  assert.strictEqual(g.status, 400, 'Geri al ohne Gerekçe');
  // Zweites Kontingent für den Einlöse-Test bleibt, dieses wird zurückgenommen
  g = await adminApi('POST', `/super/kontingent/${r.body.id}/iptal`, { token, body: { sebep: 'Fix 9 Test zurück' } });
  assert.strictEqual(g.status, 200); assert.ok(g.body.iptal_at);
  g = await adminApi('POST', `/super/kontingent/${r.body.id}/iptal`, { token, body: { sebep: 'Fix 9 Test zurück' } });
  assert.strictEqual(g.status, 409, 'doppelt');
  assert.strictEqual(await superIlan.kontingentOzet(pool, GEWERBE), null, 'nach Geri al kein Guthaben');
});

// ── Testlücken 27-gewerbe ─────────────────────────────────────────────────────
test('Lücke: hesaplaKurumsal – bireysel 403, kurumsal ohne gültige VKN 403', async () => {
  const kod = (await q(`SELECT kod FROM super_fiyatlar WHERE tur='kurumsal' AND aktif ORDER BY birim LIMIT 1`)).rows[0].kod;
  await assert.rejects(superIlan.hesaplaKurumsal(pool, { id: ALICI, hesap_tipi: 'bireysel' }, { kod }), (e) => e.status === 403 || e.kod === 403 || /kurumsal/i.test(e.message));
  await assert.rejects(superIlan.hesaplaKurumsal(pool, { id: GEWERBE, hesap_tipi: 'kurumsal', vkn: '123', isletme_turu: 'sirket' }, { kod }), (e) => e.status === 403 || e.kod === 403 || /VKN|vergi/i.test(e.message));
});

test('Lücke: kontingentKullan – Einheit −1, Süper aktiv, super_hareketleri kaynak kontingent', async () => {
  const { token } = await testAdminOturum(TEST_ADMIN_EMAIL);
  const mno = (await q('SELECT musteri_no FROM users WHERE id=$1', [GEWERBE])).rows[0].musteri_no;
  const r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, birim: 2, gun: 10, birim_gun: 3, sebep: 'Fix 9 Test Einlösen' } });
  assert.strictEqual(r.status, 201); kontIds.push(r.body.id);
  if (!kimlikZurueck) kimlikZurueck = await kimlikSicher([GEWERBE, ALICI]);
  const ilan = await testIlan('Kontingent einlösen');
  const u = (await q('SELECT * FROM users WHERE id=$1', [GEWERBE])).rows[0];
  const s = await superIlan.kontingentKullan(u, ilan.id);
  assert.strictEqual(s.gun, 3); assert.strictEqual(s.birim_kalan, 1);
  const k = (await q('SELECT birim_kalan FROM super_kontingent WHERE id=$1', [r.body.id])).rows[0];
  assert.strictEqual(k.birim_kalan, 1);
  const h = (await q('SELECT kaynak, kontingent_id, gun FROM super_hareketleri WHERE ilan_id=$1', [ilan.id])).rows;
  assert.deepStrictEqual(h.map((x) => [x.kaynak, x.kontingent_id, x.gun]), [['kontingent', r.body.id, 3]]);
  const i = (await q(`SELECT boost_type, boost_bitis > now() + interval '2 days' AS lang FROM ilanlar WHERE id=$1`, [ilan.id])).rows[0];
  assert.strictEqual(i.boost_type, 'super'); assert.ok(i.lang);
  // Fremdes İlan → 403
  await assert.rejects(superIlan.kontingentKullan({ ...u, id: ALICI }, ilan.id), (e) => e.status === 403 || /size ait/.test(e.message));
});

test('Lücke: Kimlik-Pflicht gilt auch für Gewerbe – ohne Kimlik kein Chat/Teklif', async () => {
  if (kimlikZurueck) { await kimlikZurueck(); kimlikZurueck = null; }
  // Eigene Anzeige von 641 ist nicht nötig: 850 versucht, eine fremde Testanzeige anzuschreiben
  const fremd = (await q(`SELECT uuid FROM ilanlar WHERE user_id=$1 AND test_verisi AND ilan_durum='aktif' LIMIT 1`, [ALICI2])).rows[0]
    || (await q(`SELECT uuid FROM ilanlar WHERE user_id IN (71,78) AND test_verisi AND ilan_durum='aktif' LIMIT 1`)).rows[0];
  assert.ok(fremd, 'fremde Testanzeige');
  const t = await tokenFuer(GEWERBE);
  const k = await api('POST', '/mesajlar/konusma', { token: t, body: { ilan_uuid: fremd.uuid } });
  assert.strictEqual(k.status, 403, 'Chat ohne Kimlik: ' + k.status);
  const tk = await api('POST', '/teklifler', { token: t, body: { ilan_uuid: fremd.uuid, teklif_fiyat: 100, fiyat: 100 } });
  assert.strictEqual(tk.status, 403, 'Teklif ohne Kimlik: ' + tk.status);
});

test('Texte: keine verbotenen Begriffe in neuen Texten', () => {
  const alle = DILLER.map((d) => lies(SRC, 'i18n', d, 'fix9.ts')).join('\n') + lies(ROOT, 'admin', 'super.js');
  for (const w of [/güvence/i, /güvenli ödeme/i, /treuhand/i, /kargo takibi/i, /ilan incelenir/i]) assert.ok(!w.test(alle), String(w));
});
