// ════════════════════════════════════════════════════════════════════════════
//  Kupon-System (08.12.2026): Rechnung (Belegrabatt netto), Prüfungen, Rate-Limit,
//  Reservierung/Limit ohne Wettlauf, Zahlung → kullanildi, Fehlschlag → iptal, İade → iade,
//  Rechnung (KolayBi-Mock) mit subtotal_discount_amount, Admin-CRUD.
//  Ohne echtes Geld, ohne iyzico-/KolayBi-Netz. Nur Testkonten (Zeynep 74, Elif 78), nie users.id=1.
//  Testkupons heißen TESTKUPON…, tragen test_verisi und werden am Ende deaktiviert
//  (Kupons werden nie gelöscht; Bestellungen/Reservierungen der Testkonten räumt der Test weg).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { api, adminApi, q, pool, tokenFuer, NUR_TESTLAUF_SQL } = require('./_hilfe');
const KDV = require('../src/lib/kdv');
const K = require('../src/lib/kupon');
const PS = require('../src/lib/paketSiparis');
const F = require('../src/lib/fatura');
const I = require('../src/lib/iade');

const ZEYNEP = 74, ELIF = 78;
// v1.102.2: Aufräumen nur für Bestellungen, die DIESER Lauf angelegt hat (created_at ≥ START). Vorher wurden alle
// Bestellungen der Testkonten gelöscht – auch Nachweise echter Sandbox-Läufe (Vorfall 08.12.2026: KB-000142..144).
const START = new Date(Date.now() - 2000);
const FATURA_B = { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir', ilce: 'Tepebaşı' };
const ORIG = { kolaybi: F.B.kolaybi, mail: F.B.mail, iyzico: I.B.iyzico, ikolaybi: I.B.kolaybi, imail: I.B.mail };
const PRAEFIX = 'TESTKUPON' + crypto.randomBytes(2).toString('hex').toUpperCase();
let nr = 0; let MUH; let kimlikVorher;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const user = async (id) => (await q('SELECT * FROM users WHERE id=$1', [id])).rows[0];

async function kupon(felder = {}) {
  const kod = `${PRAEFIX}${++nr}`;
  const f = { indirim_tipi: 'yuzde', indirim_degeri: 10, aktif: true, kapsam: ['super', 'super_kurumsal', 'paket'], ...felder };
  const { rows: [k] } = await q(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, max_indirim, min_tutar, kullanim_limiti, kisi_basi_limit,
      baslangic, gecerlilik_bitis, kapsam, urun_kodlari, aciklama, test_verisi, aktif)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Örnek – automatischer Test',true,$12) RETURNING *`,
  [kod, f.indirim_tipi, f.indirim_degeri, f.max_indirim ?? null, f.min_tutar ?? null, f.kullanim_limiti ?? null, f.kisi_basi_limit ?? null,
    f.baslangic ?? null, f.gecerlilik_bitis ?? null, f.kapsam, f.urun_kodlari || [], f.aktif]);
  return k;
}

async function aufraeumen() {
  const kids = (await q(`SELECT id FROM paket_kuponlari WHERE kod LIKE 'TESTKUPON%' AND test_verisi`)).rows.map((r) => r.id);
  const sids = (await q(`SELECT id FROM paket_siparisleri WHERE user_id = ANY($1) AND created_at >= $3 AND ${NUR_TESTLAUF_SQL} AND (kupon_id = ANY($2) OR kupon_kodu LIKE 'TESTKUPON%')`, [[ZEYNEP, ELIF], kids, START])).rows.map((r) => r.id);
  if (sids.length) {
    const ab = (await q('SELECT abonelik_id FROM paket_siparisleri WHERE id = ANY($1) AND abonelik_id IS NOT NULL', [sids])).rows.map((r) => r.abonelik_id);
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [sids]);
    await q('DELETE FROM kolaybi_cikis_log WHERE siparis_id = ANY($1)', [sids]);
    await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [sids]);
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sids]);   // kupon_kullanimlari per CASCADE
    if (ab.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [ab]);
  }
  await q(`DELETE FROM kupon_denemeleri WHERE user_id = ANY($1) OR ip LIKE '198.51.100.%'`, [[ZEYNEP, ELIF]]);
  // Testkupons: nur deaktivieren, nie löschen
  await q(`UPDATE paket_kuponlari SET aktif=false, updated_at=now() WHERE kod LIKE 'TESTKUPON%' AND test_verisi AND aktif`);
}

async function bestellung(userId, kod) {
  const u = await user(userId);
  const h = await PS.hesapla(pool, u, { paket_id: 2, kupon_kodu: kod });
  return { h, s: await PS.olustur(u, h, PS.faturaKontrol(u, FATURA_B), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' }) };
}
const kullanim = async (sid) => (await q('SELECT * FROM kupon_kullanimlari WHERE siparis_id=$1', [sid])).rows[0];

test.before(async () => {
  await aufraeumen();
  // Kimlik-Pflicht (Paket 26-K): die Pflicht bleibt; nur die Testkonten gelten für die Dauer des Tests als geprüft, danach zurück
  kimlikVorher = (await q('SELECT id, tc_dogrulama_durumu FROM users WHERE id = ANY($1) AND test_verisi', [[ZEYNEP, ELIF]])).rows;
  await q("UPDATE users SET tc_dogrulama_durumu='dogrulandi' WHERE id = ANY($1) AND test_verisi", [[ZEYNEP, ELIF]]);
  const a = (await q(`SELECT * FROM admin_users WHERE lower(email)='muhasebe-test@test.kapbeni.com' AND test_verisi`)).rows[0];
  if (a) {
    await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
    const sid = crypto.randomUUID();
    await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
    MUH = jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' });
  }
});
test.after(async () => {
  Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail });
  Object.assign(I.B, { iyzico: ORIG.iyzico, kolaybi: ORIG.ikolaybi, mail: ORIG.imail });
  await aufraeumen();
  for (const k of kimlikVorher || []) await q('UPDATE users SET tc_dogrulama_durumu=$2 WHERE id=$1', [k.id, k.tc_dogrulama_durumu]);
  await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
  await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
  await pool.end();
});

test('Rechnung: 49/149/349 netto, 10 % → İskonto 54,70 · Matrah 492,30 · KDV 98,46 · Toplam 590,76', () => {
  const z = [49, 149, 349].map((n) => KDV.satir(n));
  const ohne = KDV.kopfAusZeilen(z, 0);
  assert.strictEqual(ohne.toplam, 656.4);
  const ind = 5470;   // 10 % von 547,00
  const r = KDV.kopfAusZeilen(z, ind);
  assert.deepStrictEqual([r.netto_toplam, r.indirim_netto, r.matrah, r.kdv_tutari, r.toplam], [547, 54.7, 492.3, 98.46, 590.76]);
  assert.strictEqual(r.toplam_kurus, 59076);
  // Ein-Zeilen-Bestellung ohne Rabatt bleibt unverändert (Brutto je Zeile)
  assert.strictEqual(KDV.tutarlarNetto(34).toplam, 40.8);
});

test('hesapla: Prozent, Festbetrag, Höchstrabatt, Mindestbetrag, Produktbindung, Mindest-Matrah', async () => {
  const u = await user(ZEYNEP);
  const satir = (tl, urun_kodu = 'super_7') => ({ netto_kurus: KDV.kurus(tl), urun_kodu });
  const a = await kupon({ indirim_degeri: 10 });
  const r = await K.hesapla(pool, { kod: a.kod.toLowerCase() + ' ', user: u, tur: 'super', satirlar: [satir(49), satir(149), satir(349)] });
  assert.strictEqual(r.indirimNettoKurus, 5470);
  const b = await kupon({ indirim_tipi: 'sabit', indirim_degeri: 20 });
  assert.strictEqual((await K.hesapla(pool, { kod: b.kod, user: u, tur: 'paket', satirlar: [satir(127)] })).indirimNettoKurus, 2000);
  const c = await kupon({ indirim_degeri: 50, max_indirim: 30 });
  assert.strictEqual((await K.hesapla(pool, { kod: c.kod, user: u, tur: 'super', satirlar: [satir(349)] })).indirimNettoKurus, 3000);
  const d = await kupon({ indirim_degeri: 100 });
  assert.strictEqual((await K.hesapla(pool, { kod: d.kod, user: u, tur: 'super', satirlar: [satir(34)] })).indirimNettoKurus, 3300);   // 1,00 TL bleibt
  const e = await kupon({ min_tutar: 100 });
  await assert.rejects(K.hesapla(pool, { kod: e.kod, user: u, tur: 'super', satirlar: [satir(34)] }), (x) => x.kod === 'min_tutar' && x.ek.tutar === 100);
  const f = await kupon({ urun_kodlari: ['super_30'] });
  const rf = await K.hesapla(pool, { kod: f.kod, user: u, tur: 'super', satirlar: [satir(34, 'super_1'), satir(349, 'super_30')] });
  assert.strictEqual(rf.indirimNettoKurus, 3490);   // nur die gebundene Zeile
  await assert.rejects(K.hesapla(pool, { kod: f.kod, user: u, tur: 'super', satirlar: [satir(34, 'super_1')] }), (x) => x.kod === 'uygulanamaz');
});

test('hesapla: Fehlercodes (gleiche Meldung für unbekannt und inaktiv)', async () => {
  const u = await user(ZEYNEP);
  const s = [{ netto_kurus: 12700, urun_kodu: 'super_7' }];
  const fehler = async (kod, tur = 'super') => { try { await K.hesapla(pool, { kod, user: u, tur, satirlar: s }); return null; } catch (e) { return [e.kod, e.message, e.status]; } };
  assert.deepStrictEqual(await fehler(''), ['kod_gerekli', K.METIN.kod_gerekli, 400]);
  const unbekannt = await fehler(PRAEFIX + 'GIBTESNICHT');
  const inaktiv = await fehler((await kupon({ aktif: false })).kod);
  assert.deepStrictEqual(unbekannt, inaktiv); assert.strictEqual(unbekannt[0], 'gecersiz');
  assert.strictEqual((await fehler((await kupon({ gecerlilik_bitis: new Date(Date.now() - 60e3) })).kod))[0], 'suresi_doldu');
  assert.strictEqual((await fehler((await kupon({ baslangic: new Date(Date.now() + 3600e3) })).kod))[0], 'henuz_baslamadi');
  assert.strictEqual((await fehler((await kupon({ kapsam: ['paket'] })).kod))[0], 'uygulanamaz');
  // DB-Prüfungen: Prozent > 100 und doppelter Code (Groß/Klein) werden abgelehnt
  await assert.rejects(kupon({ indirim_degeri: 101 }), /check/i);
  const dup = await kupon();
  await assert.rejects(q(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, test_verisi) VALUES ($1,'yuzde',5,true)`, [dup.kod.toLowerCase()]), /duplicate|unique/i);
});

test('API-Vorschau: Süper mit Kupon (netto, Rabatt, Fehlercode), Rate-Limit nach 5 falschen Codes', async () => {
  const ilan = (await q(`SELECT id FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif' ORDER BY id LIMIT 1`, [ZEYNEP])).rows[0];
  const t = await tokenFuer(ZEYNEP);
  const k = await kupon({ indirim_degeri: 10 });
  if (ilan) {
    const r = await api('GET', `/super/onizleme?kod=super_7&ilan_id=${ilan.id}&kupon_kodu=${k.kod}`, { token: t });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const netto = Number(r.body.netto_toplam);
    assert.strictEqual(Number(r.body.indirim_netto), Math.round(netto * 10) / 100);
    assert.strictEqual(r.body.kupon.kod, k.kod);
    assert.strictEqual(Number(r.body.toplam), KDV.tl(Math.round((KDV.kurus(netto) - KDV.kurus(r.body.indirim_netto)) * 1.2)));
    const sepet = await api('POST', '/super/sepet-onizleme', { token: t, body: { kalemler: [{ ilan_id: ilan.id, kod: 'super_7' }], kupon_kodu: k.kod } });
    if (sepet.status !== 409) {   // 409 = İlan ist schon Süper (Sammelkasse lehnt ab)
      assert.strictEqual(sepet.status, 200, JSON.stringify(sepet.body));
      assert.ok(Number(sepet.body.indirim_netto) > 0);
    }
  }
  await q('DELETE FROM kupon_denemeleri WHERE user_id=$1', [ZEYNEP]);
  const p = await api('GET', `/odeme/paket/onizleme?paket_id=2&kupon_kodu=${PRAEFIX}FALSCH`, { token: t });
  assert.strictEqual(p.status, 400); assert.strictEqual(p.body.kupon_hata, 'gecersiz');
  // Rate-Limit direkt (eigene Test-IP, kein Einfluss auf echte Besucher)
  await q('DELETE FROM kupon_denemeleri WHERE user_id=$1', [ZEYNEP]);
  const req = { user: { id: ZEYNEP }, headers: {}, socket: { remoteAddress: '198.51.100.7' }, ip: '198.51.100.7' };
  const u = await user(ZEYNEP);
  for (let i = 0; i < 5; i++) await assert.rejects(K.onizlemeKontrol(pool, req, { kod: PRAEFIX + 'X' + i, user: u, tur: 'paket', satirlar: [{ netto_kurus: 4167, urun_kodu: 'paket_2' }] }), (e) => e.kod === 'gecersiz');
  await assert.rejects(K.onizlemeKontrol(pool, req, { kod: k.kod, user: u, tur: 'paket', satirlar: [{ netto_kurus: 4167, urun_kodu: 'paket_2' }] }), (e) => e.kod === 'cok_deneme' && e.status === 429);
  const api429 = await api('GET', `/odeme/paket/onizleme?paket_id=2&kupon_kodu=${k.kod}`, { token: t });
  assert.strictEqual(api429.status, 429); assert.strictEqual(api429.body.kupon_hata, 'cok_deneme');
  await q('DELETE FROM kupon_denemeleri WHERE user_id=$1', [ZEYNEP]);
});

test('Bestellung: Reservierung, Limit, Fehlschlag → iptal, Zahlung → kullanildi, İade → iade', async () => {
  const k = await kupon({ indirim_degeri: 10, kullanim_limiti: 1 });
  const { h, s } = await bestellung(ELIF, k.kod);
  assert.ok(h.indirim_netto > 0); assert.strictEqual(s.kupon_id, k.id);
  const b = (await q('SELECT netto_toplam, indirim_netto, matrah, toplam, toplam_kurus FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
  assert.strictEqual(Math.round((Number(b.netto_toplam) - Number(b.indirim_netto)) * 100), Math.round(Number(b.matrah) * 100));
  assert.strictEqual(Number(b.toplam_kurus), Math.round(Number(b.matrah) * 100) + Math.round(Number(b.matrah) * 20));
  assert.strictEqual((await kullanim(s.id)).durum, 'rezerve');
  // Limit 1 ist durch die Reservierung belegt
  await assert.rejects(PS.hesapla(pool, await user(ZEYNEP), { paket_id: 2, kupon_kodu: k.kod }), (e) => e.kod === 'limit_doldu');
  // Fehlschlag gibt frei
  await PS.basarisizIsaretle(s.id, 'Test: abgebrochen');
  assert.strictEqual((await kullanim(s.id)).durum, 'iptal');
  // Neue Bestellung, Zahlung (ohne iyzico verbucht)
  const n = await bestellung(ELIF, k.kod);
  const v = await PS.odendiIsaretle(n.s.id, { paymentId: 'TEST-PAY-' + n.s.id, paymentTxId: 'TEST-TX-' + n.s.id, paidPrice: n.s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht');
  await bekle(400);
  assert.strictEqual((await kullanim(n.s.id)).durum, 'kullanildi');
  assert.strictEqual((await q('SELECT kullanim_sayisi FROM paket_kuponlari WHERE id=$1', [k.id])).rows[0].kullanim_sayisi, 1);
  await assert.rejects(PS.hesapla(pool, await user(ZEYNEP), { paket_id: 2, kupon_kodu: k.kod }), (e) => e.kod === 'limit_doldu');
  // Rechnung: Positionen zum vollen Netto-Preis, Rabatt als subtotal_discount
  const aufrufe = [];
  const KM = {
    ayar: async () => ({ durum: 'hazir', mod: 'test', basis: 'mock', eksik: [], otomatik: true, cfg: { mod: 'test', basis: 'mock', apiKey: 'x', channel: 'y' } }),
    cariHazirla: async () => 'CARI-1', adresHazirla: async () => 'ADR-1', urunHazirla: async () => 'URUN-1',
    faturaOlustur: async (cfg, a) => { aufrufe.push(a); return { belgeId: 'BELGE-' + Date.now() }; },
    eBelgeOlustur: async () => ({ uuid: crypto.randomUUID(), no: 'TST2026' + String(Date.now()).slice(-9) }),
    pdfAl: async () => Buffer.from('%PDF-1.4\n%%EOF\n'), eArsivIptal: async () => ({ ok: true }),
  };
  Object.assign(F.B, { kolaybi: KM, mail: async () => ({ gonderildi: true, kanal: 'test' }) });
  Object.assign(I.B, { kolaybi: KM, mail: async () => ({ gonderildi: true, kanal: 'test' }),
    iyzico: { ayar: async () => ({ sandbox: true }), odemeIptal: async (cfg, a) => ({ status: 'success', paymentId: a.paymentId }),
      odemeIade: async (cfg, a) => ({ status: 'success', paymentTransactionId: a.paymentTransactionId }) } });
  try {
    const f = await F.isle(n.s.id, { zorla: true });
    // Fix-Paket 2: Testkonto → Beleg ja, Mail nein (fatura_mail_atlandi)
    assert.strictEqual(f.sonuc, 'olusturuldu', JSON.stringify(f));
    const s2 = (await q('SELECT * FROM paket_siparisleri WHERE id=$1', [n.s.id])).rows[0];
    assert.strictEqual(aufrufe.length, 1);
    assert.strictEqual(aufrufe[0].indirimNetto, Number(s2.indirim_netto));
    assert.strictEqual(aufrufe[0].kalemler.length, 1);
    assert.strictEqual(aufrufe[0].kalemler[0].netFiyat, Number(s2.netto_toplam));
    assert.match(aufrufe[0].aciklama, new RegExp('kupon ' + k.kod));
    // İade → Nutzung zurück
    const i = await I.uygula(n.s.siparis_no, { sebep: 'buyer_request', aciklama: 'Test-İade (Mock)', adminId: null });
    assert.strictEqual(i.durum, 'tamamlandi', JSON.stringify(i));
    assert.strictEqual((await kullanim(n.s.id)).durum, 'iade');
    assert.strictEqual((await q('SELECT kullanim_sayisi FROM paket_kuponlari WHERE id=$1', [k.id])).rows[0].kullanim_sayisi, 0);
    await PS.hesapla(pool, await user(ZEYNEP), { paket_id: 2, kupon_kodu: k.kod });   // wieder frei
  } finally {
    Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail });
    Object.assign(I.B, { iyzico: ORIG.iyzico, kolaybi: ORIG.ikolaybi, mail: ORIG.imail });
  }
});

test('Limit ohne Wettlauf: zwei gleichzeitige Bestellungen, Limit 1 → genau eine', async () => {
  const k = await kupon({ indirim_degeri: 5, kullanim_limiti: 1 });
  const ergebnis = await Promise.allSettled([bestellung(ELIF, k.kod), bestellung(ZEYNEP, k.kod)]);
  const ok = ergebnis.filter((r) => r.status === 'fulfilled');
  const nein = ergebnis.filter((r) => r.status === 'rejected');
  assert.strictEqual(ok.length, 1, JSON.stringify(ergebnis.map((r) => r.reason?.message)));
  assert.strictEqual(nein[0].reason.kod, 'limit_doldu');
  assert.strictEqual((await q(`SELECT count(*)::int c FROM kupon_kullanimlari WHERE kupon_id=$1`, [k.id])).rows[0].c, 1);
  // Kişi başı limit
  const p = await kupon({ indirim_degeri: 5, kisi_basi_limit: 1 });
  await bestellung(ELIF, p.kod);
  await assert.rejects(bestellung(ELIF, p.kod), (e) => e.kod === 'kisi_limiti');
  await bestellung(ZEYNEP, p.kod);   // anderer Kunde darf
  // Kredi-Pakete nehmen keinen Kupon
  await assert.rejects(PS.hesapla(pool, await user(ELIF), { kredi_paket_id: 1, kupon_kodu: p.kod }), (e) => e.kod === 'uygulanamaz' || e.status === 404);
});

test('Admin: Liste mit Auswertung, Anlegen (Prüfung, Dublette), Ändern, Pasif – kein Löschen', async (t) => {
  if (!MUH) return t.skip('Test-Admin muhasebe fehlt');
  const kod = `${PRAEFIX}ADM`;
  const ung = await adminApi('POST', '/paket-kuponlari', { token: MUH, body: { kod, indirim_tipi: 'yuzde', indirim_degeri: 150 } });
  assert.strictEqual(ung.status, 400);
  const neu = await adminApi('POST', '/paket-kuponlari', { token: MUH, body: { kod: kod.toLowerCase(), indirim_tipi: 'yuzde', indirim_degeri: 15, max_indirim: 25,
    kapsam: ['paket'], urun_kodlari: ['paket_2'], kisi_basi_limit: 1, gecerlilik_bitis: '2027-01-31T23:59', test_verisi: true, aciklama: 'Örnek' } });
  assert.strictEqual(neu.status, 200, JSON.stringify(neu.body));
  assert.strictEqual(neu.body.kupon.kod, kod);
  assert.strictEqual(new Date(neu.body.kupon.gecerlilik_bitis).toISOString(), '2027-01-31T20:59:00.000Z');   // İstanbul-Zeit
  const dup = await adminApi('POST', '/paket-kuponlari', { token: MUH, body: { kod, indirim_tipi: 'sabit', indirim_degeri: 5 } });
  assert.strictEqual(dup.status, 400); assert.match(dup.body.hata, /zaten/);
  const falsch = await adminApi('POST', '/paket-kuponlari', { token: MUH, body: { kod: kod + 'X', indirim_degeri: 5, urun_kodlari: ['gibtsnicht'] } });
  assert.strictEqual(falsch.status, 400);
  const id = neu.body.kupon.id;
  const upd = await adminApi('PUT', `/paket-kuponlari/${id}`, { token: MUH, body: { indirim_degeri: 12 } });
  assert.strictEqual(upd.status, 200, JSON.stringify(upd.body));
  const tog = await adminApi('PUT', `/paket-kuponlari/${id}/toggle`, { token: MUH });
  assert.strictEqual(tog.body.aktif, false);
  const l = await adminApi('GET', '/paket-kuponlari', { token: MUH });
  assert.strictEqual(l.status, 200);
  const z = l.body.kuponlar.find((x) => x.id === id);
  assert.strictEqual(Number(z.indirim_degeri), 12); assert.strictEqual(z.aktif, false); assert.strictEqual(z.test_verisi, true);
  assert.ok('ozet' in l.body && 'kullanildi' in z && 'ciro' in z);
  const del = await adminApi('DELETE', `/paket-kuponlari/${id}`, { token: MUH });
  assert.ok([404, 405].includes(del.status) || del.status >= 400);
  const ur = await adminApi('GET', '/paket-kuponlari/urunler', { token: MUH });
  assert.ok(ur.body.some((u) => u.kod === 'paket_2') && ur.body.some((u) => u.kod === 'super_7'));
});
