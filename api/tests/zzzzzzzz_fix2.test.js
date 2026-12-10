// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 2 (09.12.2026): Mail-Sperre für Testkonten (Punkt 3), Favoriten „yayında değil“ (Punkt 7),
//  Kunden-Storno mit İşlem masrafı (Punkt 17). Doppelte Bewertung → 409 (Punkt 6) prüft zzzz_degerlendirme.
//  Nur Testkonten (Elif 78, Ayşe 71, beide test_verisi); iyzico/KolayBi/Mail als Attrappen im Testprozess.
//  Räumt eigene Bestellungen, İlanlar, Favoriten und Log-Zeilen wieder ab.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const { api, tokenFuer, q, pool, NUR_TESTLAUF_SQL } = require('./_hilfe');
const PS = require('../src/lib/paketSiparis');
const F = require('../src/lib/fatura');
const I = require('../src/lib/iade');
const MI = require('../src/lib/musteriIptal');
const { testEmpfaenger } = require('../src/utils/mailer');

const ELIF = 78, AYSE = 71;
const START = new Date(Date.now() - 2000);
const FATURA_B = { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir', ilce: 'Tepebaşı' };
const ORIG = { fmail: F.B.mail, fkolaybi: F.B.kolaybi, iyzico: I.B.iyzico, ikolaybi: I.B.kolaybi, imail: I.B.mail };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
let ilanId = null;

const kolaybiAus = { ayar: async () => ({ durum: 'eksik', eksik: ['apiKey'] }) };

async function bezahlt(userId) {
  const u = (await q('SELECT * FROM users WHERE id=$1', [userId])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: 2 });
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, FATURA_B), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  const v = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-' + s.id, paymentTxId: 'TEST-TX-' + s.id, paidPrice: s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht');
  await bekle(400);
  return v.siparis;
}

async function aufraeumen() {
  const ids = (await q('SELECT id, siparis_no, abonelik_id FROM paket_siparisleri WHERE user_id = ANY($1) AND created_at >= $2 AND ' + NUR_TESTLAUF_SQL, [[ELIF, AYSE], START])).rows;
  if (ids.length) {
    const sid = ids.map((r) => r.id);
    await q('DELETE FROM siparis_iade_denemeleri WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [sid]);
    await q('DELETE FROM kolaybi_cikis_log WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
    await q("DELETE FROM bildirimler WHERE kaynak_tip='siparis' AND kaynak_id = ANY($1)", [sid]).catch(() => {});
    await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [sid]);
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sid]);
    const ab = ids.map((r) => r.abonelik_id).filter(Boolean);
    if (ab.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [ab]);
    // nur Ereignisse zu den eigenen Bestellungen (hedef_id = siparis_no), nicht alle des Zeitfensters
    await q("DELETE FROM musteri_olaylari WHERE olay='siparis_iptal' AND user_id = ANY($1) AND created_at >= $2 AND hedef_id = ANY($3)",
      [[ELIF, AYSE], START, ids.map((r) => r.siparis_no)]).catch(() => {});
  }
  if (ilanId) {
    await q('DELETE FROM favoriler WHERE ilan_id=$1', [ilanId]);
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [ilanId, ELIF]);
  }
}

let altPaketZurueck = null;   // Fix 12: alte Pakete 2–6 nur für die Testdauer aktiv
test.before(async () => { altPaketZurueck = await require('./_hilfe').altPaketlerAc(); await aufraeumen(); });
test.after(async () => {
  if (altPaketZurueck) await altPaketZurueck();
  Object.assign(F.B, { mail: ORIG.fmail, kolaybi: ORIG.fkolaybi });
  Object.assign(I.B, { iyzico: ORIG.iyzico, kolaybi: ORIG.ikolaybi, mail: ORIG.imail });
  await aufraeumen();
  await pool.end();
});

test('Punkt 3: Mail-Auffangnetz erkennt Testadressen und Testkonten', async () => {
  assert.strictEqual(await testEmpfaenger('x@test.kapbeni.com'), 'test_adresi');
  assert.strictEqual(await testEmpfaenger('a@b.invalid'), 'test_adresi');
  const e = (await q('SELECT email FROM users WHERE id=$1 AND test_verisi', [ELIF])).rows[0];
  if (e && !/@test\.kapbeni\.com$/i.test(e.email)) assert.strictEqual(await testEmpfaenger(e.email), 'test_hesabi');
  assert.strictEqual(await testEmpfaenger(''), 'adres_yok');
});

test('Punkt 17: Betrag – 30 % İşlem masrafı, Kuruş, nie über bezahlt', () => {
  const cfg = { acik: true, kesintiYuzde: 30, saat: 0 };
  const s = { durum: 'odendi', odenen_tutar: '100.00', toplam: '100.00', saglayici: 'iyzico', iyzico_payment_id: 'x', odendi_at: new Date() };
  let d = MI.durumHesapla(s, null, cfg);
  assert.deepStrictEqual([d.mumkun, d.iade_tutari, d.kesinti], [true, 70, 30]);
  d = MI.durumHesapla({ ...s, odenen_tutar: '33.33' }, null, cfg);
  assert.deepStrictEqual([d.iade_tutari, d.kesinti], [23.33, 10]);
  assert.ok(d.iade_tutari + d.kesinti === 33.33);
  assert.strictEqual(MI.durumHesapla(s, null, { ...cfg, acik: false }).neden, 'kapali');
  assert.strictEqual(MI.durumHesapla({ ...s, odendi_at: new Date(Date.now() - 5 * 3600e3) }, null, { ...cfg, saat: 2 }).neden, 'sure_doldu');
  assert.strictEqual(MI.durumHesapla(s, { durum: 'isleniyor' }, cfg).neden, 'isleniyor');
  assert.strictEqual(MI.durumHesapla({ ...s, durum: 'beklemede' }, null, cfg).neden, 'odenmedi');
});

test('Punkt 17 + 3: Kunde storniert – Teil-Erstattung refund, Rechte zurück, Beleg elle, Log, keine Mail an Testkonto', async () => {
  const s = await bezahlt(ELIF);
  const aufrufe = []; let mails = 0;
  Object.assign(F.B, { kolaybi: kolaybiAus, mail: async () => { mails++; return { gonderildi: true, kanal: 'test' }; } });
  Object.assign(I.B, {
    kolaybi: kolaybiAus, mail: async () => { mails++; return { gonderildi: true, kanal: 'test' }; },
    iyzico: { ayar: async () => ({ sandbox: true }),
      odemeIptal: async (cfg, a) => { aufrufe.push(['cancel', a]); return { status: 'success', paymentId: a.paymentId }; },
      odemeIade: async (cfg, a) => { aufrufe.push(['refund', a]); return { status: 'success', paymentTransactionId: a.paymentTransactionId }; } },
  });
  const cfg = await MI.ayar();
  if (!cfg.acik) return test.skip?.('Müşteri iptali im Admin ausgeschaltet');
  // Fehlerfälle zuerst
  await assert.rejects(MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'diger', onay: false }), (e) => e.status === 400);
  await assert.rejects(MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'quatsch', onay: true }), (e) => e.status === 400);
  await assert.rejects(MI.iptalEt({ siparisNo: s.siparis_no, userId: AYSE, gerekce: 'diger', onay: true }), (e) => e.status === 404);
  const odenen = Number(s.odenen_tutar || s.toplam);
  const erwartet = Math.floor(odenen * (100 - cfg.kesintiYuzde)) / 100;
  // gleichzeitiger Doppelklick: genau ein Vorgang
  const [a, b] = await Promise.allSettled([
    MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'yanlislikla', not: 'Test <b>x</b>', onay: true, ip: '127.0.0.1' }),
    MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'yanlislikla', onay: true, ip: '127.0.0.1' }),
  ]);
  const ok = [a, b].filter((x) => x.status === 'fulfilled');
  assert.strictEqual(ok.length, 1, 'genau eine Stornierung');
  assert.strictEqual([a, b].find((x) => x.status === 'rejected').reason.status, 409);
  const r = ok[0].value;
  assert.strictEqual(r.iade.tutar, erwartet);
  assert.strictEqual(aufrufe.length, 1);
  assert.strictEqual(aufrufe[0][0], 'refund', 'Teil-İade nie als cancel (storniert voll)');
  assert.strictEqual(Number(aufrufe[0][1].price), erwartet);
  const i = (await q('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0];
  assert.strictEqual(i.kaynak, 'musteri');
  assert.strictEqual(i.odeme_durum, 'basarili');
  assert.strictEqual(i.hak_durum, 'basarili');
  assert.strictEqual(i.belge_durum, 'manuel', 'Teil-İade: Rechnung bleibt, iade faturası elle');
  assert.match(i.aciklama, /Müşteri iptali/);
  assert.doesNotMatch(i.aciklama, /<b>/);
  const n = (await q('SELECT durum, fatura_durum, abonelik_id FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
  assert.strictEqual(n.durum, 'iade');
  assert.notStrictEqual(n.fatura_durum, 'iptal', 'Rechnung wird bei Teil-İade nicht storniert');
  if (n.abonelik_id) assert.strictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [n.abonelik_id])).rows[0].durum, 'iade');
  // Nachvollziehbarkeit
  const log = (await q("SELECT * FROM admin_log WHERE olay='musteri.iptal' AND hedef_id=$1 ORDER BY id DESC LIMIT 1", [s.siparis_no])).rows[0];
  assert.ok(log, 'admin_log musteri.iptal');
  assert.strictEqual(log.yontem, 'MUSTERI'); assert.strictEqual(log.admin_id, null);
  assert.strictEqual(log.sonraki.ip, '127.0.0.1'); assert.strictEqual(log.sonraki.sebep, 'yanlislikla');
  assert.ok(log.sonraki.gateway_ref);
  const ol = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1', [s.id])).rows.map((x) => x.olay);
  for (const o of ['musteri_iptal_talebi', 'iade_baslatildi', 'iade_odeme_basarili', 'iade_hak_geri_alindi', 'iade_belge_manuel', 'iade_bildirim']) assert.ok(ol.includes(o), o);
  // Punkt 3: Testkonto bekommt keine İade-Mail, Vorgang protokolliert
  assert.ok(ol.includes('iade_mail_atlandi') || !s.fatura_eposta, 'iade_mail_atlandi');
  assert.strictEqual(mails, 0, 'keine Mail an Testkonto');
  // zweiter Versuch → 409
  await assert.rejects(MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'diger', onay: true }), (e) => e.status === 409);
});

test('Punkt 17: API – siparislerim liefert iptal-Angaben, Route prüft Eigentum und Bestätigung', async () => {
  const s = await bezahlt(AYSE);
  const tk = await tokenFuer(AYSE);
  const l = await api('GET', '/odeme/siparislerim', { token: tk });
  assert.strictEqual(l.status, 200);
  const z = l.body.find((x) => x.siparis_no === s.siparis_no);
  assert.ok(z && z.iptal, 'iptal-Feld');
  assert.strictEqual(typeof z.iptal.iade_tutari, 'number');
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iptal`, { token: tk, body: { sebep: 'diger' } })).status, 400);
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iptal`, { token: await tokenFuer(ELIF), body: { sebep: 'diger', onay: true } })).status, 404);
  assert.strictEqual((await api('POST', `/odeme/siparis/${s.siparis_no}/iptal`, { body: { sebep: 'diger', onay: true } })).status, 401);
});

test('Punkt 7: Favoriten zeigen nicht veröffentlichte İlanlar mit yayinda=false', async () => {
  ilanId = (await q(`INSERT INTO ilanlar(user_id, baslik, fiyat, durum, ilan_durum, test_verisi) VALUES($1,'TEST Fix2 favori',100,'sifir','aktif',true) RETURNING id`, [ELIF])).rows[0].id;
  await q('INSERT INTO favoriler(user_id, ilan_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [AYSE, ilanId]);
  const tk = await tokenFuer(AYSE);
  const hole = async () => { const r = await api('GET', '/favoriler', { token: tk }); assert.strictEqual(r.status, 200); return (r.body.ilanlar || r.body).find((x) => Number(x.id) === ilanId); };
  const a = await hole();
  // erwarteter Wert aus derselben Sichtbarkeitsregel (Kimlik-Pflicht des Verkäufers kann ihn schon false machen)
  const { oeffentlichSql } = require('../src/lib/oeffentlich');
  const soll = (await q(`SELECT ${oeffentlichSql('i')} AS y FROM ilanlar i WHERE i.id=$1`, [ilanId])).rows[0].y;
  assert.ok(a, 'Favorit sichtbar'); assert.strictEqual(a.yayinda, soll);
  await q("UPDATE ilanlar SET ilan_durum='pasif' WHERE id=$1", [ilanId]);
  const b = await hole();
  assert.ok(b, 'bleibt in der Liste'); assert.strictEqual(b.yayinda, false);
});
