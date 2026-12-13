// ════════════════════════════════════════════════════════════════════════════
const H12 = require('./_hilfe');
//  Etappe 1 Zahlung (07.12.2026): Paket-Bestellung + iyzico Checkout Form.
//  Ohne echtes Geld, ohne Kartendaten:
//  - Altwege 410 (islemler, abonelik/krediler/vitaminler satin-al, Param)
//  - Vorschau rechnet aus der DB (netto/KDV/brutto), Kurumsal-Paket nur für Kurumsal
//  - baslat: ohne Einwilligung 400, App 403, iyzico disabled → 503 ohne Bestellung,
//    iyzico lehnt ab (z. B. ungültige Schlüssel) → 502, Bestellung basarisiz, nichts gutgeschrieben
//  - Callback: gefälschtes Token → 303 ohne Wirkung; Token einer Bestellung, iyzico-Abfrage scheitert → basarisiz
//  - odendiIsaretle direkt (ohne iyzico): Abo genau einmal, Kupon zählt erst jetzt, Wiederholung idempotent
//  - Verfall nach Frist, fremde Bestellung 404
//  Nur Testkonten (Kaya 73 kurumsal, Elif 78 bireysel), nie users.id=1. Räumt alles ab.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const { api, tokenFuer, q, pool, BASIS, NUR_TESTLAUF_SQL } = require('./_hilfe');
const PS = require('../src/lib/paketSiparis');

const KURUMSAL = 73, BIREYSEL = 78;
// v1.102.2: Aufräumen nur für Bestellungen, die DIESER Lauf angelegt hat (created_at ≥ START). Vorher wurden alle
// Bestellungen der Testkonten gelöscht – auch Nachweise echter Sandbox-Läufe (Vorfall 08.12.2026: KB-000142..144).
const START = new Date(Date.now() - 2000);
let tK, tB, iyzicoZeileVorher, kuponId, kimlikVorher;
const angelegt = new Set();
// v1.102.1: Ist das Cankartim-Gateway eingerichtet, läuft die Kasse nicht über iyzico direkt → iyzico-Fälle überspringen
const gatewayAktif = async () => !!(await require('../src/lib/gateway').ayar().catch(() => null));

const FATURA_K = { unvan: 'Kaya Elektronik Tic. Ltd. Şti.', adres: 'Test Mah. Deneme Sok. No:1', il: 'Antalya', ilce: 'Muratpaşa' };
const ONAY = { mesafeli_satis: true, on_bilgilendirme: true, cayma_feragat: true };   // Fix 24: Pflicht-Haken Cayma

async function aufraeumen() {
  const ids = (await q('SELECT id FROM paket_siparisleri WHERE user_id = ANY($1) AND created_at >= $2 AND ' + NUR_TESTLAUF_SQL, [[KURUMSAL, BIREYSEL], START])).rows.map((r) => r.id);
  if (ids.length) {
    const ab = (await q('SELECT abonelik_id, kredi_hareket_id FROM paket_siparisleri WHERE id = ANY($1)', [ids])).rows;
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [ids]);
    await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [ids]);
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [ids]);
    const abIds = ab.map((r) => r.abonelik_id).filter(Boolean);
    if (abIds.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [abIds]);
  }
  if (kuponId) await q('DELETE FROM paket_kuponlari WHERE id=$1', [kuponId]);
}

let altPaketZurueck = null;   // Fix 12: alte Pakete 2–6 nur für die Testdauer aktiv
test.before(async () => {
  altPaketZurueck = await H12.altPaketlerAc();
  tK = await tokenFuer(KURUMSAL); tB = await tokenFuer(BIREYSEL);
  // Kimlik-Pflicht (Paket 26-K): die Pflicht bleibt; nur die beiden Testkonten gelten für die Dauer des Tests als geprüft, danach zurück
  kimlikVorher = (await q('SELECT id, tc_dogrulama_durumu FROM users WHERE id = ANY($1) AND test_verisi', [[KURUMSAL, BIREYSEL]])).rows;
  await q("UPDATE users SET tc_dogrulama_durumu='dogrulandi' WHERE id = ANY($1) AND test_verisi", [[KURUMSAL, BIREYSEL]]);
  iyzicoZeileVorher = (await q("SELECT * FROM entegrasyon_ayarlari WHERE provider='iyzico'")).rows[0] || null;
  kuponId = (await q("INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, kullanim_limiti, aktif) VALUES ('ODEMETEST10','yuzde',10,5,true) RETURNING id")).rows[0].id;
});
test.after(async () => {
  if (altPaketZurueck) await altPaketZurueck();
  await aufraeumen();
  for (const k of kimlikVorher || []) await q('UPDATE users SET tc_dogrulama_durumu=$2 WHERE id=$1', [k.id, k.tc_dogrulama_durumu]);
  // iyzico-Einstellung exakt wiederherstellen
  if (!iyzicoZeileVorher) await q("DELETE FROM entegrasyon_ayarlari WHERE provider='iyzico'");
  else await q('UPDATE entegrasyon_ayarlari SET mod=$1, aktif=$2 WHERE provider=$3', [iyzicoZeileVorher.mod, iyzicoZeileVorher.aktif, 'iyzico']);
  await pool.end();
});

test('Altwege antworten 410', async () => {
  for (const [m, p] of [['POST', '/islemler/satin-al'], ['GET', '/islemler/benim'], ['POST', '/abonelik/satin-al'], ['POST', '/krediler/satin-al'],
    ['POST', '/vitaminler/satin-al'], ['POST', '/odeme/vitamin-baslat'], ['POST', '/odeme/param-webhook']]) {
    const r = await api(m, p, { token: tB, ...(m === 'GET' ? {} : { body: { paket_id: 2, tutar: 500 } }) });
    assert.strictEqual(r.status, 410, `${m} ${p}`);
  }
});

test('Vorschau aus der DB: netto/KDV/brutto, Kupon, Kontotyp', async () => {
  const r = await api('GET', '/odeme/paket/onizleme?paket_id=3', { token: tK });
  assert.strictEqual(r.status, 200);
  const p = (await q('SELECT fiyat, kdv_orani FROM paketler WHERE id=3')).rows[0];
  assert.strictEqual(r.body.toplam, Number(p.fiyat));
  assert.strictEqual(Math.round((r.body.ara_toplam + r.body.kdv_tutari) * 100), Math.round(r.body.toplam * 100));
  const k = await api('GET', '/odeme/paket/onizleme?paket_id=3&kupon_kodu=odemetest10', { token: tK });
  assert.strictEqual(k.status, 200); assert.strictEqual(k.body.indirim, Math.round(Number(p.fiyat) * 10) / 100);
  assert.strictEqual((await api('GET', '/odeme/paket/onizleme?paket_id=3', { token: tB })).status, 403);   // bireysel → Kurumsal-Paket
  assert.strictEqual((await api('GET', '/odeme/paket/onizleme?paket_id=1', { token: tB })).status, 400);   // Ücretsiz
  assert.strictEqual((await api('GET', '/odeme/paket/onizleme?paket_id=3&kupon_kodu=YOKBOYLE', { token: tK })).status, 400);
});

test('baslat: Einwilligung Pflicht, App 403, Rechnungsfelder', async () => {
  assert.strictEqual((await api('POST', '/odeme/paket/baslat', { token: tK, body: { paket_id: 3, fatura: FATURA_K } })).status, 400);
  const app = await fetch(BASIS + '/odeme/paket/baslat', { method: 'POST', headers: { Authorization: `Bearer ${tK}`, 'Content-Type': 'application/json', 'X-Kapbeni-Istemci': 'android/1.0.0' },
    body: JSON.stringify({ paket_id: 3, fatura: FATURA_K, onaylar: ONAY }) });
  assert.strictEqual(app.status, 403);
  assert.match((await app.json()).hata, /web sitesinden/);
});

test('iyzico disabled → 503 „Ödeme şu an kullanılamıyor“, keine Bestellung', async (t) => {
  if (await gatewayAktif()) return t.skip('Gateway aktiv: Kasse läuft über das Gateway (geprüft in zzzzzzz_gateway)');
  await q(`INSERT INTO entegrasyon_ayarlari (provider, kategori, mod, aktif) VALUES ('iyzico','odeme','disabled',false)
           ON CONFLICT (provider) DO UPDATE SET mod='disabled', aktif=false`);
  await new Promise((r) => setTimeout(r, 11000));   // Cache der API (10 s)
  const vor = (await q('SELECT count(*)::int n FROM paket_siparisleri')).rows[0].n;
  const r = await api('POST', '/odeme/paket/baslat', { token: tK, body: { paket_id: 3, fatura: FATURA_K, onaylar: ONAY } });
  assert.strictEqual(r.status, 503); assert.strictEqual(r.body.hata, 'Ödeme şu an kullanılamıyor.');
  assert.strictEqual((await q('SELECT count(*)::int n FROM paket_siparisleri')).rows[0].n, vor);
  assert.strictEqual((await api('GET', '/odeme/config')).body.aktif, false);
  if (!iyzicoZeileVorher) await q("DELETE FROM entegrasyon_ayarlari WHERE provider='iyzico'");
  else await q('UPDATE entegrasyon_ayarlari SET mod=$1, aktif=$2 WHERE provider=$3', [iyzicoZeileVorher.mod, iyzicoZeileVorher.aktif, 'iyzico']);
  await new Promise((r) => setTimeout(r, 11000));
});

test('baslat mit Testmodus: iyzico erreicht, Ergebnis ehrlich (ohne gültige Schlüssel 502, nichts gutgeschrieben)', async (t) => {
  if (await gatewayAktif()) return t.skip('Gateway aktiv: Kasse läuft über das Gateway (geprüft in zzzzzzz_gateway)');
  const abVor = (await q('SELECT count(*)::int n FROM abonelikler WHERE kullanici_id=$1', [KURUMSAL])).rows[0].n;
  const r = await api('POST', '/odeme/paket/baslat', { token: tK, body: { paket_id: 3, fatura: FATURA_K, onaylar: ONAY } });
  assert.ok([201, 502].includes(r.status), JSON.stringify(r.body));
  const s = (await q('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [r.body.siparis_no])).rows[0];
  assert.ok(s); assert.strictEqual(s.tur, 'kurumsal'); assert.strictEqual(s.fatura_unvan, FATURA_K.unvan);
  const onay = (await q('SELECT belge, belge_hash FROM siparis_onaylari WHERE siparis_id=$1 ORDER BY belge', [s.id])).rows;
  assert.deepStrictEqual(onay.map((o) => o.belge), ['cayma_feragat', 'mesafeli_satis', 'on_bilgilendirme']);   // Fix 24
  assert.ok(onay.every((o) => /^[0-9a-f]{64}$/.test(o.belge_hash)));
  if (r.status === 201) {
    assert.match(r.body.odeme_url, /^https:\/\/sandbox-/);   // Sandbox-Seite, nicht bezahlen
    assert.strictEqual(s.durum, 'beklemede');
  } else {
    assert.strictEqual(s.durum, 'basarisiz'); assert.strictEqual(s.durum_sebebi, 'iyzico_baslatilamadi');
  }
  assert.strictEqual((await q('SELECT count(*)::int n FROM abonelikler WHERE kullanici_id=$1', [KURUMSAL])).rows[0].n, abVor);
  // fremde Bestellung
  assert.strictEqual((await api('GET', `/odeme/siparis/${s.siparis_no}`, { token: tB })).status, 404);
  assert.strictEqual((await api('GET', `/odeme/siparis/${s.siparis_no}`, { token: tK })).status, 200);
});

test('Callback: gefälschtes Token wird abgewiesen, Bestellung mit Token → Abfrage bei iyzico entscheidet', async () => {
  const f = await fetch(BASIS + '/odeme/iyzico-callback', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=sahte-token-0000000000' });
  assert.strictEqual(f.status, 303); assert.strictEqual(f.headers.get('location'), 'https://kapbeni.com/#/odeme/sonuc');
  // Bestellung mit einem Token, das iyzico nicht kennt → Abfrage scheitert → basarisiz, kein Abo
  const fatura = PS.faturaKontrol((await q('SELECT * FROM users WHERE id=$1', [KURUMSAL])).rows[0], FATURA_K);
  const u = (await q('SELECT * FROM users WHERE id=$1', [KURUMSAL])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: 3 });
  const s = await PS.olustur(u, h, fatura, { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  const tok = 'test-' + Date.now() + '-kein-iyzico-token';
  await q('UPDATE paket_siparisleri SET iyzico_token=$2 WHERE id=$1', [s.id, tok]);
  const r = await fetch(BASIS + '/odeme/iyzico-callback', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + tok });
  assert.strictEqual(r.status, 303); assert.strictEqual(r.headers.get('location'), `https://kapbeni.com/#/odeme/sonuc?siparis=${s.siparis_no}`);
  const n = (await q('SELECT durum, abonelik_id FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
  assert.strictEqual(n.durum, 'basarisiz'); assert.strictEqual(n.abonelik_id, null);
  const ol = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1 ORDER BY id', [s.id])).rows.map((x) => x.olay);
  assert.ok(ol.includes('callback') && ol.includes('basarisiz'), ol.join(','));
});

test('odendiIsaretle: Abo genau einmal, Kupon zählt erst nach Zahlung, idempotent', async () => {
  const u = (await q('SELECT * FROM users WHERE id=$1', [KURUMSAL])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: 4, kupon_kodu: 'ODEMETEST10' });
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, FATURA_K), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  assert.strictEqual((await q('SELECT kullanim_sayisi FROM paket_kuponlari WHERE id=$1', [kuponId])).rows[0].kullanim_sayisi, 0);
  const v = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-1', paidPrice: s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht'); assert.strictEqual(v.siparis.durum, 'odendi'); assert.strictEqual(v.siparis.fatura_durum, 'bekliyor');
  const a = (await q('SELECT * FROM abonelikler WHERE id=$1', [v.siparis.abonelik_id])).rows[0];
  const p = (await q('SELECT * FROM paketler WHERE id=4')).rows[0];
  assert.strictEqual(a.kullanici_id, KURUMSAL); assert.strictEqual(a.ilan_hakki_kalan, p.ilan_hakki); assert.strictEqual(a.siparis_id, s.id);
  assert.strictEqual((await q('SELECT kullanim_sayisi FROM paket_kuponlari WHERE id=$1', [kuponId])).rows[0].kullanim_sayisi, 1);
  const w = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-1', paidPrice: s.toplam });
  assert.strictEqual(w.art, 'wiederholt');
  const d = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-2', paidPrice: s.toplam });
  assert.strictEqual(d.art, 'doppelt');
  assert.strictEqual((await q('SELECT count(*)::int n FROM abonelikler WHERE siparis_id=$1', [s.id])).rows[0].n, 1);
  const g = await api('GET', `/odeme/siparis/${s.siparis_no}`, { token: tK });
  assert.strictEqual(g.body.durum, 'odendi'); assert.strictEqual(g.body.fatura_durum, 'bekliyor');
  assert.ok(!('iyzico_payment_id' in g.body) && !('iyzico_token' in g.body));
});

test('Verfall: offene Bestellung nach Frist → basarisiz', async () => {
  const u = (await q('SELECT * FROM users WHERE id=$1', [BIREYSEL])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: 2 });
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir' }), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  await q("UPDATE paket_siparisleri SET odeme_son_tarih = now() - interval '1 minute' WHERE id=$1", [s.id]);
  const g = await api('GET', `/odeme/siparis/${s.siparis_no}`, { token: tB });
  assert.strictEqual(g.body.durum, 'basarisiz'); assert.match(g.body.sebep, /süresi/);
});
