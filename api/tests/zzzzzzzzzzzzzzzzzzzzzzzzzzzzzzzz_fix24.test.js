// ════════════════════════════════════════════════════════════════════════════
//  Fix 24 (13.12.2026, GO Burak): Cayma hakkı und İade für kostenpflichtige Pakete.
//  Pflicht-Haken vor dem Kauf (Nachweis in siparis_onaylari), İade talebi für ungenutzte Pakete binnen 14 Tagen
//  (nur Antrag + Admin-Vermerk, keine Auszahlung), Rechtstexte 2.3/2.4, Übersetzungen in 7 Sprachen.
//  Nur Testkonten (Elif 78, Ayşe 71). Räumt eigene Bestellungen, Anträge und Log-Zeilen wieder ab.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { api, adminApi, tokenFuer, kimlikSicher, testAdminOturum, TEST_ADMIN_EMAIL, q, pool, NUR_TESTLAUF_SQL } = require('./_hilfe');
const PS = require('../src/lib/paketSiparis');
const CY = require('../src/lib/caymaHakki');
const F = require('../src/lib/fatura');
// KolayBi/Mail im Testprozess als Attrappe (wie fix2): Rechnung bleibt in der Warteschlange, keine Mail
const ORIG_F = { mail: F.B.mail, kolaybi: F.B.kolaybi };
Object.assign(F.B, { kolaybi: { ayar: async () => ({ durum: 'eksik', eksik: ['apiKey'] }) }, mail: async () => ({ gonderildi: false, kanal: 'test' }) });

const ELIF = 78, AYSE = 71;
const START = new Date(Date.now() - 2000);
const FATURA_B = { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir', ilce: 'Tepebaşı' };
const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const LEGAL = path.join(SRC, 'pages', 'legal');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const metin = (slug) => fs.readFileSync(path.join(LEGAL, 'metinler', slug + '.html'), 'utf8');
const VERBOTEN = /güvence|güvenli ödeme|Treuhand|Kargo takibi|ilan incelenir/i;

async function bezahlt(userId, { cayma = true } = {}) {
  const u = (await q('SELECT * FROM users WHERE id=$1', [userId])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: 2 });
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, FATURA_B), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test',
    cayma: cayma ? { dil: 'de' } : null });
  const v = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-' + s.id, paymentTxId: 'TEST-TX-' + s.id, paidPrice: s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht');
  return v.siparis;
}

async function aufraeumen() {
  const ids = (await q('SELECT id, siparis_no, abonelik_id FROM paket_siparisleri WHERE user_id = ANY($1) AND created_at >= $2 AND ' + NUR_TESTLAUF_SQL, [[ELIF, AYSE], START])).rows;
  if (!ids.length) return;
  const sid = ids.map((r) => r.id); const nos = ids.map((r) => r.siparis_no);
  await q('DELETE FROM siparis_iade_talepleri WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
  await q("DELETE FROM bildirimler WHERE kaynak_tip='siparis' AND kaynak_id = ANY($1)", [sid]).catch(() => {});
  await q('DELETE FROM kolaybi_cikis_log WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
  await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [sid]);
  await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sid]);
  const ab = ids.map((r) => r.abonelik_id).filter(Boolean);
  if (ab.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [ab]);
  await q("DELETE FROM musteri_olaylari WHERE olay='iade_talebi' AND user_id = ANY($1) AND created_at >= $2 AND hedef_id = ANY($3)", [[ELIF, AYSE], START, nos]).catch(() => {});
  await q("DELETE FROM admin_log WHERE olay IN ('musteri.iade_talebi','iade_talebi.karar') AND created_at >= $1 AND hedef_id = ANY($2)", [START, nos]).catch(() => {});
}

let altPaketZurueck = null; let kimlikZurueck = null;
test.before(async () => {
  altPaketZurueck = await require('./_hilfe').altPaketlerAc();
  kimlikZurueck = await kimlikSicher([ELIF, AYSE]);   // Kauf verlangt Kimlik (wird danach zurückgesetzt)
  await aufraeumen();
});
test.after(async () => {
  if (altPaketZurueck) await altPaketZurueck();
  if (kimlikZurueck) await kimlikZurueck();
  Object.assign(F.B, ORIG_F);
  await new Promise((r) => setTimeout(r, 400));   // entkoppelte Rechnungs-/Bildirim-Schritte abwarten
  await aufraeumen();
  await pool.end();
});

test('Rechtstexte: neue Fassungen mit Cayma/İade-Abschnitt, Haken-Wortlaut identisch, keine verbotenen Wörter', () => {
  const J = JSON.parse(fs.readFileSync(path.join(LEGAL, 'surumler.json'), 'utf8'));
  const soll = { 'mesafeli-satis': '2.3', 'on-bilgilendirme': '2.3', 'iade-ve-cayma': '2.3', 'kullanim-kosullari': '2.4', 'kurumsal-uyelik-sozlesmesi': '2.3' };
  for (const [slug, sv] of Object.entries(soll)) {
    const m = J.metinler.find((x) => x.slug === slug);
    assert.strictEqual(m.surum, sv, slug);
    const h = metin(slug);
    assert.strictEqual(crypto.createHash('sha256').update(h, 'utf8').digest('hex'), m.sha256, slug + ' sha256');
    assert.ok(h.includes(`Sürüm ${sv}`), slug);
    assert.ok(fs.existsSync(path.join(LEGAL, m.onceki.arsiv)), m.onceki.arsiv);
    assert.doesNotMatch(h, VERBOTEN, slug);
    assert.doesNotMatch(h, /taslak|avukat/i, slug);
  }
  // Wortlaut des Hakens: Server = Komponente = Rechtstexte
  assert.strictEqual(CY.ONAY_METNI, 'Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.');
  assert.ok(lies('components', 'CaymaOnay.tsx').includes(`'${CY.ONAY_METNI}'`));
  for (const slug of ['mesafeli-satis', 'on-bilgilendirme', 'iade-ve-cayma']) assert.ok(metin(slug).includes(CY.ONAY_METNI), slug);
  // Regeln: 14 Tage volle Erstattung, gestartet keine, Ausfall anteilig; Kesinti nicht mehr „cayma dahil“
  const ms = metin('mesafeli-satis');
  assert.match(ms, /ödenen bedelin tamamı kesinti yapılmadan iade edilir/);
  assert.match(ms, /Başlamış bir hizmetin bedeli iade edilmez/);
  assert.match(ms, /kullanılamayan kısmına isabet eden bedel oranlı olarak iade edilir/);
  assert.doesNotMatch(ms, /cayma hakkının kullanıldığı hâller dâhil olmak üzere/);
  assert.doesNotMatch(metin('on-bilgilendirme'), /Cayma veya hesaptan iptal hâlinde/);
  assert.match(metin('iade-ve-cayma'), /İade talep et/);
  assert.match(metin('kurumsal-uyelik-sozlesmesi'), /14 gün içinde talep üzerine kesintisiz iade edilir/);
});

test('i18n: Fix-24-Texte in allen 6 Sprachen, im Quelltext vorhanden, Platzhalter erhalten', () => {
  const quelle = ['components/CaymaOnay.tsx', 'components/IadeTalepSheet.tsx', 'pages/Dashboard.tsx', 'components/SuperKasse.tsx']
    .map((f) => lies(...f.split('/'))).join('\n') + fs.readFileSync(path.join(ROOT, 'api', 'src', 'lib', 'caymaHakki.js'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'api', 'src', 'routes', 'odeme.js'), 'utf8');
  const m = /const s: Record<string, string> = \{([\s\S]*?)\n\}/.exec(lies('i18n', 'de', 'fix24.ts'));
  const keys = [...m[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((x) => JSON.parse('"' + x[1] + '"'));
  assert.ok(keys.length >= 20);
  for (const k of keys) assert.ok(quelle.includes(k), 'im Quelltext: ' + k);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies('i18n', d, 'fix24.ts');
    for (const k of keys) {
      const zeile = s.split('\n').find((z) => z.startsWith('  ' + JSON.stringify(k) + ':'));
      assert.ok(zeile, `${d}: ${k}`);
      for (const ph of (k.match(/\{[a-z]+\}/g) || [])) assert.ok(zeile.split('": "')[1].includes(ph), `${d} Platzhalter ${ph}`);
    }
    assert.doesNotMatch(s, /güvence|güvenli ödeme|Treuhand|Kargo takibi/i);
  }
});

test('Regeln: Antrag nur für bezahlte, ungestartete Pakete binnen 14 Tagen', () => {
  const jetzt = new Date();
  const s = { durum: 'odendi', odenen_tutar: '120.00', toplam: '120.00', odendi_at: new Date(jetzt - 3 * 86400e3), kampanya: false };
  let d = CY.durumHesapla(s, null, null, { basladi: false }, jetzt);
  assert.deepStrictEqual([d.mumkun, d.tutar], [true, 120]);
  assert.strictEqual(CY.durumHesapla(s, null, null, { basladi: true }, jetzt).neden, 'basladi');
  assert.strictEqual(CY.durumHesapla({ ...s, odendi_at: new Date(jetzt - 15 * 86400e3) }, null, null, { basladi: false }, jetzt).neden, 'sure_doldu');
  assert.strictEqual(CY.durumHesapla({ ...s, durum: 'beklemede' }, null, null, null, jetzt).neden, 'odenmedi');
  assert.strictEqual(CY.durumHesapla({ ...s, kampanya: true, odenen_tutar: '0', toplam: '0' }, null, null, { basladi: false }, jetzt).neden, 'tutar_yok');
  assert.strictEqual(CY.durumHesapla(s, { durum: 'bekliyor', created_at: jetzt }, null, null, jetzt).neden, 'talep_var');
  assert.strictEqual(CY.durumHesapla(s, null, {}, null, jetzt).neden, 'iade_var');
  // Ablehnungsgrund nur bei reddedildi sichtbar
  d = CY.durumHesapla(s, { durum: 'reddedildi', admin_notu: 'Hizmet başlamış', created_at: jetzt }, null, null, jetzt);
  assert.strictEqual(d.talep.admin_notu, 'Hizmet başlamış');
});

test('Kauf: ohne Cayma-Haken 400 (alan cayma), keine Bestellung', async (t) => {
  const tk = await tokenFuer(AYSE);
  const vor = (await q('SELECT count(*)::int n FROM paket_siparisleri WHERE user_id=$1', [AYSE])).rows[0].n;
  const r = await api('POST', '/odeme/paket/baslat', { token: tk, body: { paket_id: 2, fatura: FATURA_B, onaylar: { mesafeli_satis: true, on_bilgilendirme: true } } });
  if (r.status === 429) return t.skip('Bremse: 5 Bestellungen in 30 min (andere Testdateien)');
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.alan, 'cayma');
  assert.strictEqual((await q('SELECT count(*)::int n FROM paket_siparisleri WHERE user_id=$1', [AYSE])).rows[0].n, vor);
  // Quelltext: Kasse sendet cayma_feragat nur mit Haken
  assert.match(lies('components', 'SuperKasse.tsx'), /cayma_feragat: !kampanyaAktif && onayCy/);
});

test('Nachweis: Zustimmung mit Zeit, Nutzer, Fassung, sha256, Wortlaut und Sprache gespeichert', async () => {
  const s = await bezahlt(ELIF);
  const o = (await q("SELECT * FROM siparis_onaylari WHERE siparis_id=$1 AND belge='cayma_feragat'", [s.id])).rows[0];
  assert.ok(o, 'cayma_feragat-Zeile');
  assert.strictEqual(o.user_id, ELIF);
  assert.strictEqual(o.belge_surum, CY.ONAY_SURUM);
  assert.strictEqual(o.belge_hash, crypto.createHash('sha256').update(CY.ONAY_METNI, 'utf8').digest('hex'));
  assert.strictEqual(o.metin, CY.ONAY_METNI);
  assert.strictEqual(o.dil, 'de');
  assert.ok(o.kabul_at instanceof Date);
  const belgeler = (await q('SELECT belge, belge_surum FROM siparis_onaylari WHERE siparis_id=$1 ORDER BY belge', [s.id])).rows;
  assert.deepStrictEqual(belgeler.map((b) => b.belge), ['cayma_feragat', 'mesafeli_satis', 'on_bilgilendirme']);
  assert.strictEqual(belgeler.find((b) => b.belge === 'mesafeli_satis').belge_surum, '2.3');
});

test('İade talebi: Liste zeigt Möglichkeit, Antrag 201, doppelt 409, fremd 404, gestartet 409', async () => {
  const s = await bezahlt(AYSE);
  const tk = await tokenFuer(AYSE);
  let l = await api('GET', '/odeme/siparislerim', { token: tk });
  let z = l.body.find((x) => x.siparis_no === s.siparis_no);
  assert.ok(z.iade_talebi && z.iade_talebi.mumkun, JSON.stringify(z.iade_talebi));
  assert.strictEqual(z.iade_talebi.tutar, Number(s.odenen_tutar || s.toplam));
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iade-talebi`, { token: tk, body: {} })).status, 400);
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iade-talebi`, { token: await tokenFuer(ELIF), body: { onay: true } })).status, 404);
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iade-talebi`, { body: { onay: true } })).status, 401);
  const r = await api('POST', `/odeme/siparis/${s.siparis_no}/iade-talebi`, { token: tk, body: { onay: true, not: 'Test <b>x</b>' } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.strictEqual(r.body.durum, 'bekliyor');
  const t = (await q('SELECT * FROM siparis_iade_talepleri WHERE siparis_id=$1', [s.id])).rows[0];
  assert.strictEqual(t.musteri_notu, 'Test bx/b');
  assert.strictEqual(t.test_verisi, true);
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iade-talebi`, { token: tk, body: { onay: true } })).status, 409);
  // Kein Geld bewegt, Paket unverändert, keine İade angelegt
  assert.strictEqual((await q('SELECT count(*)::int n FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0].n, 0);
  assert.strictEqual((await q('SELECT durum FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0].durum, 'odendi');
  l = await api('GET', '/odeme/siparislerim', { token: tk });
  z = l.body.find((x) => x.siparis_no === s.siparis_no);
  assert.deepStrictEqual([z.iade_talebi.mumkun, z.iade_talebi.talep.durum], [false, 'bekliyor']);
  // Gestartet: ein İlan hakkı verbraucht → kein Antrag
  const s2 = await bezahlt(AYSE);
  await q('UPDATE abonelikler SET ilan_hakki_kalan = GREATEST(ilan_hakki - 1, 0) WHERE id=$1 AND ilan_hakki > 0', [s2.abonelik_id]);
  const b = await CY.baslamaDurumu(pool, s2);
  if (b.basladi) {
    const r2 = await api('POST', `/odeme/siparis/${s2.siparis_no}/iade-talebi`, { token: tk, body: { onay: true } });
    assert.strictEqual(r2.status, 409); assert.strictEqual(r2.body.kod, 'basladi');
  }
  // Süper ist immer gestartet
  assert.strictEqual((await CY.baslamaDurumu(pool, { kalem_tipi: 'super' })).basladi, true);
});

test('Admin: Anträge sehen und vermerken (onaylandi/reddedildi), Ablehnung nur mit Grund, keine Auszahlung', async () => {
  const s = await bezahlt(ELIF);
  await CY.talepOlustur({ siparisNo: s.siparis_no, userId: ELIF, onay: true, ip: '127.0.0.1', userAgent: 'test' });
  const tid = (await q('SELECT id FROM siparis_iade_talepleri WHERE siparis_id=$1', [s.id])).rows[0].id;
  const { token } = await testAdminOturum(TEST_ADMIN_EMAIL);
  const li = await adminApi('GET', '/iadeler/talepler', { token });
  assert.strictEqual(li.status, 200, JSON.stringify(li.body));
  const z = li.body.satirlar.find((x) => x.id === tid);
  assert.ok(z); assert.strictEqual(z.durum, 'bekliyor'); assert.strictEqual(z.simdi_basladi, false);
  assert.strictEqual((await adminApi('POST', `/iadeler/talepler/${tid}`, { token, body: { durum: 'reddedildi' } })).status, 400);
  assert.strictEqual((await adminApi('POST', `/iadeler/talepler/${tid}`, { token, body: { durum: 'quatsch' } })).status, 400);
  const k = await adminApi('POST', `/iadeler/talepler/${tid}`, { token, body: { durum: 'onaylandi', not: 'Fix 24 Test' } });
  assert.strictEqual(k.status, 200, JSON.stringify(k.body));
  assert.strictEqual(k.body.talep.durum, 'onaylandi');
  assert.strictEqual((await adminApi('POST', `/iadeler/talepler/${tid}`, { token, body: { durum: 'reddedildi', not: 'x' } })).status, 409);
  assert.strictEqual((await adminApi('POST', '/iadeler/talepler/99999999', { token, body: { durum: 'onaylandi' } })).status, 404);
  assert.strictEqual((await q('SELECT count(*)::int n FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0].n, 0, 'keine automatische İade');
  assert.ok((await q("SELECT 1 FROM admin_log WHERE olay='iade_talebi.karar' AND hedef_id=$1", [s.siparis_no])).rows.length);
  assert.ok((await q("SELECT 1 FROM siparis_olaylari WHERE siparis_id=$1 AND olay='iade_talebi_onaylandi'", [s.id])).rows.length);
});
