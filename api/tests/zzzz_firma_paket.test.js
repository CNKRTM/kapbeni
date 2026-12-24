// Burak 24.12.2026: Anzeigen je Firmenpaket, Frist, Pause, Rückkehr; Sammel-Upload schont den Server. Eigene Testkonten, alles wird gelöscht.
const test = require('node:test'); const assert = require('node:assert');
const { q, pool, tokenFuer, kimlikSicher, BASIS } = require('./_hilfe');
const FP = require('../src/lib/firmaPaket'); const SA = require('../src/lib/siteAyar'); const S = require('../src/lib/iceAktarim/schonung'); const superIlan = require('../src/lib/superIlan');
let A, uid, tok, zurueck, kat; const GUN = 864e5;
const ruf = async (m, p, body) => { const r = await fetch(BASIS + p, { method: m, headers: { Authorization: 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const sicht = async () => (await q("SELECT baslik FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif' ORDER BY id", [uid])).rows.map((r) => r.baslik.slice(-1)).join('');
const meld = async (t) => (await q("SELECT count(*)::int n FROM bildirimler WHERE user_id=$1 AND tip='firma_paket' AND baslik LIKE $2", [uid, t])).rows[0].n;
const lauf = (ek) => FP.lauf({ ids: [uid], ayar: { ...A, ...ek } });

test.before(async () => {
  A = { ...(await SA.ilanSinirAyar(q)), aktifKurumsal: 1000, ucretsizKurumsal: 50, aktionAcik: false, aktionBaslangic: null, aktionIlan: 5000, paketAcik: false, paketBaslangic: null, paketSure: 14, paketBekleme: 30 };
  kat = (await q("SELECT id FROM kategoriler WHERE slug='basili-kitap'")).rows[0].id;
  uid = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,firma_adi,created_at) VALUES($1,'!','Test','Paket',true,'kurumsal','TEST Paket',now()-interval '60 days') RETURNING id`, [`paket-${Date.now()}@test.kapbeni.com`])).rows[0].id;
  zurueck = await kimlikSicher([uid]); tok = await tokenFuer(uid);
  for (let i = 1; i <= 5; i++) await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,sehir,ilan_durum,test_verisi,created_at,bitis_tarihi) VALUES($1,$2,$3,'TEST',10,'sifir','Ankara','aktif',true,now()-($4*interval '1 day'),now()+interval '5 days')`, [uid, kat, `TEST Paket ${i}`, 10 - i]);
});
test.after(async () => {
  const il = (await q('SELECT uuid::text u FROM ilanlar WHERE user_id=$1', [uid])).rows; for (const x of il) await require('../src/lib/meiliSync').deleteListing(x.u);
  await q('DELETE FROM bildirimler WHERE user_id=$1', [uid]); await q('DELETE FROM super_kontingent WHERE user_id=$1', [uid]); await q('DELETE FROM ice_aktarim WHERE user_id=$1', [uid]);
  await q('DELETE FROM ilanlar WHERE user_id=$1', [uid]); if (zurueck) await zurueck(); await q('DELETE FROM users WHERE id=$1 AND test_verisi', [uid]);
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

test('Preisliste: 250 / 2.000 / 5.000 Anzeigen, Schalter steht auf AUS', async () => {
  const r = await (await fetch(BASIS + '/super/fiyatlar')).json(); assert.deepStrictEqual(r.kurumsal.map((x) => x.ilan_siniri), [250, 2000, 5000]);
  assert.strictEqual(r.firma_ucretsiz.baslangic_donemi, true); const alan = Object.fromEntries(SA.ILAN_SINIR_ALANLAR.map((x) => [x[0], x]));
  assert.strictEqual(alan.firma_paket_acik[2], 0); assert.strictEqual(alan.sinir_ucretsiz_kurumsal[2], 50); assert.strictEqual(alan.firma_paket_bekleme_gun[3], 30); assert.strictEqual(alan.firma_paket_sure_gun[3], 14);
});
test('Grenze: Startphase 1.000, danach 50, laufendes Paket gewinnt, abgelaufenes und storniertes nicht', async () => {
  const an = { ...A, paketAcik: true }; assert.strictEqual((await FP.sinir(q, uid, A)).max, 1000);
  assert.strictEqual((await FP.sinir(q, uid, { ...an, paketBaslangic: new Date(Date.now() + GUN).toISOString() })).max, 1000, 'Ankündigung läuft');
  const los = { ...an, paketBaslangic: new Date(Date.now() - 1000).toISOString() }; assert.strictEqual((await FP.sinir(q, uid, los)).max, 50);
  const { rows: [k] } = await q(`INSERT INTO super_kontingent(user_id,birim_toplam,birim_kalan,birim_gun,bitis,test_verisi,kaynak,ilan_siniri) VALUES($1,15,0,7,now()+interval '9 days',true,'hediye',2000) RETURNING id`, [uid]);
  assert.strictEqual((await FP.sinir(q, uid, los)).max, 2000, 'auch ohne übrige Süper-Wochen'); await q("UPDATE super_kontingent SET iptal_at=now() WHERE id=$1", [k.id]); assert.strictEqual((await FP.sinir(q, uid, los)).max, 50);
  await q("UPDATE super_kontingent SET iptal_at=NULL, bitis=now()-interval '1 minute' WHERE id=$1", [k.id]); assert.strictEqual((await FP.sinir(q, uid, los)).max, 50); await q('DELETE FROM super_kontingent WHERE id=$1', [k.id]);
});
test('Ankündigung genau einmal; Frist; älteste pausieren zuerst, Süper zuletzt; größeres Paket holt sie zurück', async () => {
  const vor = { paketAcik: true, paketBaslangic: new Date(Date.now() + 30 * GUN).toISOString(), ucretsizKurumsal: 3 };
  await lauf(vor); await lauf(vor); assert.strictEqual(await meld('%ilan sınırı değişiyor%'), 1); assert.strictEqual(await sicht(), '12345');
  const los = { ...vor, paketBaslangic: new Date(Date.now() - 1000).toISOString() };
  await lauf(los); await lauf(los); assert.strictEqual(await meld('İlan sınırını aştın%'), 1); assert.strictEqual(await sicht(), '12345', 'innerhalb der Frist bleibt alles sichtbar');
  const { rows: [d] } = await q('SELECT bitis_at FROM firma_sinir_durum WHERE user_id=$1', [uid]); assert.ok(Math.abs(new Date(d.bitis_at) - Date.now() - 14 * GUN) < 60000);
  await q("UPDATE firma_sinir_durum SET asim_at=now()-interval '12 days', bitis_at=now()+interval '2 days' WHERE user_id=$1", [uid]); await lauf(los); await lauf(los); assert.strictEqual(await meld('İlan sınırını aştın%'), 2, 'eine Erinnerung');
  await q("UPDATE ilanlar SET boost_type='super', boost_bitis=now()+interval '3 days' WHERE user_id=$1 AND baslik LIKE '% 1'", [uid]);
  await q("UPDATE firma_sinir_durum SET bitis_at=now()-interval '1 minute' WHERE user_id=$1", [uid]); await lauf(los); assert.strictEqual(await sicht(), '145'); assert.strictEqual(await meld('2 ilanın duraklatıldı'), 1);
  await lauf(los); assert.strictEqual(await sicht(), '145'); assert.strictEqual((await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1', [uid])).rows[0].n, 5, 'nichts gelöscht');
  await q("UPDATE ilanlar SET ilan_durum='satildi' WHERE user_id=$1 AND baslik LIKE '% 5'", [uid]); await lauf(los); assert.strictEqual(await sicht(), '14', 'Verkauf holt nichts ungefragt zurück');
  await q("UPDATE ilanlar SET ilan_durum='pasif' WHERE user_id=$1 AND baslik LIKE '% 5'", [uid]);   // vom Händler selbst pausiert
  await q(`INSERT INTO super_kontingent(user_id,birim_toplam,birim_kalan,birim_gun,bitis,test_verisi,kaynak,ilan_siniri) VALUES($1,5,5,7,now()+interval '30 days',true,'hediye',250)`, [uid]);
  await q(`INSERT INTO ice_aktarim(user_id,kaynak,ad,bicim,basliklar,eslestirme,ayar,durum,mesaj,test_instanz) VALUES($1,'dosya','t','csv','[]','{}','{}','duraklatildi','ILAN_AKTIF_SINIRI',true)`, [uid]);
  await lauf(los); assert.strictEqual(await sicht(), '1234', 'nur automatisch pausierte kommen zurück'); assert.strictEqual(await meld('2 ilanın yeniden yayında'), 1);
  assert.notStrictEqual((await q('SELECT durum FROM ice_aktarim WHERE user_id=$1', [uid])).rows[0].durum, 'duraklatildi', 'Sammel-Upload läuft weiter');
});
test('Paket endet bald: eine Meldung', async () => {
  const los = { paketAcik: true, paketBaslangic: new Date(Date.now() - 1000).toISOString(), ucretsizKurumsal: 3 }; await q("UPDATE super_kontingent SET bitis=now()+interval '2 days' WHERE user_id=$1", [uid]);
  await lauf(los); await lauf(los); assert.strictEqual(await meld('Paketin % tarihinde bitiyor'), 1);
});
test('Übersicht zeigt Paket und Belegung; gekaufter Wert bleibt am Paket', async () => {
  const r = await ruf('GET', '/magaza/ozet'); assert.strictEqual(r.status, 200); assert.strictEqual(r.body.paket.dolu, 4); assert.strictEqual(r.body.paket.max, r.body.paket.aktion ? r.body.paket.aktion.ilan : 1000); assert.strictEqual(r.body.paket.paket.ilan, 250);
  assert.match(String(superIlan.kontingentAc), /ilan_siniri/);
});
test('Startaktion: 3 Monate 5.000, Zeitraum je Konto fest, Hinweis vorher, danach normale Grenze', async () => {
  await q('DELETE FROM super_kontingent WHERE user_id=$1', [uid]); await q('DELETE FROM firma_aktion WHERE user_id=$1', [uid]);
  const start = new Date(Date.now() - 2 * GUN).toISOString(), an = { ...A, aktionAcik: true, aktionBaslangic: start };
  assert.strictEqual((await FP.sinir(q, uid, A)).max, 1000, 'Aktion aus');
  const s = await FP.sinir(q, uid, an); assert.strictEqual(s.max, 5000); assert.strictEqual(s.taban, 1000);
  const zeile = async () => (await q('SELECT ilan, baslangic, bitis, uyari_at, (bitis = baslangic + interval \'3 months\') AS drei FROM firma_aktion WHERE user_id=$1', [uid])).rows[0];
  let z = await zeile(); assert.ok(z.drei); assert.strictEqual(new Date(z.baslangic).toISOString(), start, 'altes Konto: ab Aktionsstart');
  assert.strictEqual((await FP.sinir(q, uid, A)).max, 5000, 'Ausschalten nimmt nichts weg'); assert.strictEqual((await FP.sinir(q, uid, { ...an, aktionIlan: 10 })).max, 5000);
  // Wechsel zum Firmenkonto nach dem Start → ab dem Wechsel; ein zweites Mal gibt es nichts
  await q('DELETE FROM firma_aktion WHERE user_id=$1', [uid]); await q("UPDATE users SET kurumsal_gecis_at=now()-interval '1 day' WHERE id=$1", [uid]);
  await FP.aktionVer(q, an, [uid]); await FP.aktionVer(q, an, [uid]); z = await zeile(); assert.ok(Math.abs(new Date(z.baslangic) - Date.now() + GUN) < 60000);
  const r = await ruf('GET', '/firma/durum'); assert.strictEqual(r.body.aktion.ilan, 5000); assert.strictEqual((await ruf('GET', '/magaza/ozet')).body.paket.max, 5000);
  // Ende naht: Hinweis genau einmal und nur, wenn das Konto danach über der Grenze liegt
  const eng = { aktionAcik: true, aktionBaslangic: start, aktifKurumsal: 2 }; const m = () => meld('Ücretsiz dönemin % tarihinde bitiyor');
  await lauf(eng); assert.strictEqual(await m(), 0, 'noch lange hin');
  await q("UPDATE firma_aktion SET bitis=now()+interval '10 days' WHERE user_id=$1", [uid]); await lauf({ ...eng, aktifKurumsal: 1000 }); assert.strictEqual(await m(), 0, 'nicht betroffen');
  await lauf(eng); await lauf(eng); assert.strictEqual(await m(), 1);
  const vorher = await sicht(); await q("UPDATE firma_aktion SET bitis=now()-interval '1 minute' WHERE user_id=$1", [uid]); await lauf(eng);
  assert.strictEqual((await FP.sinir(q, uid, { ...A, ...eng })).max, 2, 'kein zweiter Zeitraum'); assert.strictEqual(await sicht(), vorher, 'erst 14 Tage Frist');
  assert.ok((await q('SELECT bitis_at FROM firma_sinir_durum WHERE user_id=$1', [uid])).rows[0].bitis_at);
  const alan = Object.fromEntries(SA.ILAN_SINIR_ALANLAR.map((x) => [x[0], x])); assert.strictEqual(alan.firma_aktion_acik[2], 0); assert.strictEqual(alan.firma_aktion_ilan[2], 5000);
});
test('Schonung: Schwellen und Pausen', async () => {
  const g = { last: 0.7, ramMb: 700, diskMb: 3000 }; const m = { last: 0.1, ramMb: 5000, diskMb: 20000 };
  assert.strictEqual(S.bewerten(m, g), null); assert.strictEqual(S.bewerten({ ...m, last: 0.9 }, g), 'LAST'); assert.strictEqual(S.bewerten({ ...m, ramMb: 300 }, g), 'RAM'); assert.strictEqual(S.bewerten({ ...m, diskMb: 100 }, g), 'DISK');
  assert.strictEqual(S.pauseNach(10), 250); assert.strictEqual(S.pauseNach(2000), 2000); assert.strictEqual(S.pauseNach(60000), 5000); const x = await S.messen(); assert.ok(x.ramMb > 0 && x.diskMb > 0);
});
