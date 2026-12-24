// Burak 23.12.2026: „Alıcı vazgeçti“, Privatgrenzen, Händler-Erkennung, Wechsel zum Firmenkonto.
// Eigene Testkonten (test_verisi), werden am Ende samt allem gelöscht. Grenzen nur per Header X-Kapbeni-Sinir-Test.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, tokenFuer, kimlikSicher, adminApi, adminGiris, BASIS } = require('./_hilfe');
const { vknGecerli } = require('../src/lib/dogrula');
const ticari = require('../src/lib/ticari');
const KOPF = { 'X-Kapbeni-Sinir-Test': '1' };
const SPA = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const K = {}, tok = {}; let kat, zurueck, nr = 0;
const ids = () => Object.values(K);

const ruf = async (wer, m, p, body) => {
  const r = await fetch(BASIS + p, { method: m, headers: { Authorization: 'Bearer ' + tok[wer], 'Content-Type': 'application/json', ...KOPF }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const ilan = async (wer, o = {}) => (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,sehir,ilan_durum,yayin_durum,test_verisi,durum,stok_adet,pazarlik)
   VALUES($1,$2,$3,'TEST firma',100,'Ankara',$4,'canli',true,$5,$6,$7) RETURNING id, uuid::text uuid`,
[K[wer], kat, o.ad || `TEST-FRM Artikel ${++nr}`, o.durum || 'aktif', o.zustand || 'kullanilmis', o.stok || 1, !!o.pazarlik])).rows[0];
const stand = async (id) => (await q('SELECT ilan_durum d, stok_adet s, satilan_adet v, alici_id a FROM ilanlar WHERE id=$1', [id])).rows[0];
const gespraech = async (il, kaeufer, verkaeufer = 'v') => {
  const { rows: [k] } = await q('INSERT INTO konusmalar(ilan_id,alici_id,satici_id) VALUES($1,$2,$3) RETURNING id', [il.id, K[kaeufer], K[verkaeufer]]);
  await q(`INSERT INTO mesajlar(konusma_id,gonderen_id,metin) VALUES($1,$2,'TEST a'),($1,$3,'TEST b')`, [k.id, K[kaeufer], K[verkaeufer]]);
  return k.id;
};
const uuidVon = async (wer) => (await q('SELECT uuid::text u FROM users WHERE id=$1', [K[wer]])).rows[0].u;
const neueVkn = () => { for (;;) { const b = '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); for (let z = 0; z < 10; z++) if (vknGecerli(b + z)) return b + z; } };
const FIRMA = (vkn) => ({ onay: true, isletme_turu: 'sirket', firma_adi: 'TEST Ticaret Ltd. Şti.', vkn, vergi_dairesi: 'Kadıköy', ticaret_sicil_no: 'TEST-9',
  ticari_adres: 'Test Mah. Örnek Sok. No 1, Kadıköy/İstanbul', isletme_telefon: '0212 555 44 33', isletme_eposta: 'test@test.kapbeni.com', yetkili_kisi: 'Test Firma' });

test.before(async () => {
  kat = (await q("SELECT id FROM kategoriler WHERE slug='basili-kitap'")).rows[0].id;
  for (const w of ['v', 'a', 'b', 'h', 'f', 'g']) {
    K[w] = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,created_at) VALUES($1,'!','Test',$2,true,'bireysel',now()-interval '60 days') RETURNING id`,
      [`frm-${w}-${Date.now()}@test.kapbeni.com`, 'Firma' + w])).rows[0].id;
  }
  zurueck = await kimlikSicher(ids());
  for (const w of Object.keys(K)) tok[w] = await tokenFuer(K[w]);
});
test.after(async () => {
  const l = ids();
  const il = (await q('SELECT id, uuid::text u FROM ilanlar WHERE user_id=ANY($1)', [l])).rows;
  const i = il.map((x) => x.id);
  await q('DELETE FROM bildirimler WHERE user_id=ANY($1)', [l]);
  await q('DELETE FROM sikayet WHERE sikayet_eden=ANY($1) OR sikayet_edilen_id=ANY($1)', [l]);
  await q('DELETE FROM risk_bayraklari WHERE kullanici_id=ANY($1)', [l]);
  await q('DELETE FROM kurumsal_hediye WHERE user_id=ANY($1)', [l]);
  await q('DELETE FROM super_kontingent WHERE user_id=ANY($1)', [l]);
  await q('DELETE FROM satis_kayitlari WHERE ilan_id=ANY($1)', [i]);
  await q('DELETE FROM mesajlar WHERE konusma_id IN (SELECT id FROM konusmalar WHERE ilan_id=ANY($1))', [i]);
  await q('DELETE FROM konusmalar WHERE ilan_id=ANY($1)', [i]);
  await q('DELETE FROM teklifler WHERE ilan_id=ANY($1)', [i]);
  await q('DELETE FROM ilanlar WHERE id=ANY($1) AND test_verisi', [i]);
  const { deleteListing } = require('../src/lib/meiliSync');
  for (const x of il) await deleteListing(x.u).catch(() => {});
  if (zurueck) await zurueck();
  await q('DELETE FROM users WHERE id=ANY($1) AND test_verisi', [l]);
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

for (const pazarlik of [false, true]) {
  test(`„Alıcı vazgeçti“ nach Satıldı (${pazarlik ? 'Verhandlungspreis' : 'Festpreis'}): wieder online, dieser Käufer kann nicht bewerten`, async () => {
    const x = await ilan('v', { pazarlik }); await gespraech(x, 'a');
    const a = await uuidVon('a');
    if (pazarlik) await q(`INSERT INTO teklifler(ilan_id,alici_id,satici_id,teklif_fiyat,status) VALUES($1,$2,$3,90,'kabul')`, [x.id, K.a, K.v]);
    let r = await ruf('v', 'PUT', `/ilanlar/${x.uuid}/satildi`, { alici_id: a, adet: 1 });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body)); assert.strictEqual((await stand(x.id)).d, 'satildi');
    r = await ruf('v', 'GET', `/ilanlar/${x.uuid}/satislar`);
    assert.deepStrictEqual([r.body.alicilar.length, r.body.alicilar[0].id, r.body.alicisiz], [1, a, 0]);
    assert.strictEqual((await ruf('b', 'GET', `/ilanlar/${x.uuid}/satislar`)).status, 404, 'fremde Anzeige');
    assert.strictEqual((await ruf('b', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, {})).status, 404);
    r = await ruf('v', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, { alici_id: a });
    assert.deepStrictEqual([r.status, r.body.ilan_durum, r.body.stok_adet, r.body.satilan_adet], [200, 'aktif', 1, 0]);
    assert.strictEqual((await stand(x.id)).a, null);
    assert.strictEqual((await ruf('v', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, {})).status, 409, 'nur einmal');
    for (const [w, ziel] of [['a', 'v'], ['v', 'a']]) {
      const d = await ruf(w, 'POST', '/degerlendirme', { ilan_uuid: x.uuid, puan: 5, degerlendirilen_id: K[ziel] });
      assert.strictEqual(d.status, 403, w + ' ' + JSON.stringify(d.body));
      assert.ok(!JSON.stringify((await ruf(w, 'GET', '/degerlendirme/bekleyen')).body).includes(x.uuid));
    }
    assert.ok((await q(`SELECT 1 FROM bildirimler WHERE user_id=$1 AND baslik='Satıcı satışı geri aldı'`, [K.a])).rows[0], 'Käufer informiert');
  });
}

test('Rücknahme bei Stückzahl: nur die Menge dieses Käufers; Verkauf ohne Käufer', async () => {
  const x = await ilan('v', { stok: 3 }); await gespraech(x, 'a'); await gespraech(x, 'b');
  const a = await uuidVon('a'), b = await uuidVon('b');
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/satildi`, { alici_id: a, adet: 1 });
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/satildi`, { alici_id: b, adet: 1 });
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/satildi`, { adet: 1 });
  assert.deepStrictEqual(Object.values(await stand(x.id)).slice(0, 3), ['satildi', 0, 3]);
  assert.strictEqual((await ruf('v', 'GET', `/ilanlar/${x.uuid}/satislar`)).body.alicisiz, 1);
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, { alici_id: b });
  assert.deepStrictEqual(Object.values(await stand(x.id)).slice(0, 3), ['aktif', 1, 2]);
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, {});
  assert.deepStrictEqual(Object.values(await stand(x.id)).slice(0, 3), ['aktif', 2, 1]);
  assert.deepStrictEqual((await q('SELECT alici_id FROM satis_kayitlari WHERE ilan_id=$1 AND iptal_at IS NULL', [x.id])).rows.map((r) => r.alici_id), [K.a]);
});

test('Gleichzeitige Rücknahme gibt das Stück nur einmal zurück', async () => {
  const x = await ilan('v'); await gespraech(x, 'a'); const a = await uuidVon('a');
  await ruf('v', 'PUT', `/ilanlar/${x.uuid}/satildi`, { alici_id: a, adet: 1 });
  const r = await Promise.all([1, 2, 3].map(() => ruf('v', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, { alici_id: a })));
  assert.strictEqual(r.filter((y) => y.status === 200).length, 1);
  assert.strictEqual((await stand(x.id)).s, 1);
});

test('Käufer „Evet, aldım“ → Verkäufer „Alıcı vazgeçti“: bleibt online, Käufer kann nicht bewerten', async () => {
  const ss = require('../src/lib/satildiSoru');
  ss._baslangicSetze(new Date(Date.now() - 10 * 86400000));
  const x = await ilan('v');
  await q(`INSERT INTO teklifler(ilan_id,alici_id,satici_id,teklif_fiyat,status,guncellendi_at) VALUES($1,$2,$3,90,'kabul',now()-interval '4 days')`, [x.id, K.a, K.v]);
  await ss.lauf({ nurIlanIds: [x.id] });
  const fa = (await ruf('a', 'GET', `/satildi-soru/ilan/${x.uuid}`)).body.sorular[0];
  await ruf('a', 'POST', `/satildi-soru/${fa.id}/cevap`, { cevap: 'evet' });
  await q(`UPDATE satildi_sorulari SET cevap_at=now()-interval '30 days' WHERE ilan_id=$1 AND rol='alici'`, [x.id]);
  await ss.lauf({ nurIlanIds: [x.id] });
  assert.strictEqual((await stand(x.id)).d, 'aktif', 'ohne Antwort des Verkäufers bleibt die Anzeige online');
  const fv = (await ruf('v', 'GET', `/satildi-soru/ilan/${x.uuid}`)).body.sorular[0];
  assert.strictEqual(fv.vazgecti_olur, true); assert.ok(!('otomatik_at' in fv));
  assert.strictEqual((await ruf('v', 'POST', `/satildi-soru/${fv.id}/cevap`, { cevap: 'vazgecti' })).body.durum, 'vazgecti');
  assert.strictEqual((await stand(x.id)).d, 'aktif');
  assert.strictEqual((await ruf('a', 'POST', '/degerlendirme', { ilan_uuid: x.uuid, puan: 5, degerlendirilen_id: K.v })).status, 403);
  const o = await ss.lauf({ nurIlanIds: [x.id] });
  assert.strictEqual(o.teklif + o.konusma, 0, 'keine neue Frage zu diesem Paar');
});

test('Jahresgrenze 60; Verkauftes erneut veröffentlichen zählt, Rücknahme zählt nicht', async () => {
  const x = await ilan('g'); const zahl = async () => (await q('SELECT count(*)::int c FROM ilan_verme_kaydi WHERE user_id=$1', [K.g])).rows[0].c;
  await ruf('g', 'PUT', `/ilanlar/${x.uuid}/satildi`, { adet: 1 });
  assert.strictEqual((await ruf('g', 'PUT', `/ilanlar/${x.uuid}/alici-vazgecti`, {})).status, 200); assert.strictEqual(await zahl(), 0);
  await ruf('g', 'PUT', `/ilanlar/${x.uuid}/satildi`, { adet: 1 });
  assert.strictEqual((await ruf('g', 'PUT', `/ilanlar/${x.uuid}/yeniden`)).status, 200); assert.strictEqual(await zahl(), 1);
  await ruf('g', 'PUT', `/ilanlar/${x.uuid}/satildi`, { adet: 1 });
  await q(`INSERT INTO ilan_verme_kaydi(user_id,olusturma) SELECT $1, now()-interval '100 days' FROM generate_series(1,59)`, [K.g]);
  const r = await ruf('g', 'PUT', `/ilanlar/${x.uuid}/yeniden`);
  assert.deepStrictEqual([r.status, r.body.kod, r.body.sinir, r.body.firma_oneri], [429, 'ILAN_YIL_SINIRI', 60, true]);
  assert.strictEqual((await stand(x.id)).d, 'satildi');
  const d = (await ruf('g', 'GET', '/firma/durum')).body;
  assert.deepStrictEqual([d.kurumsal, d.yil, d.yil_sinir, d.aktif_sinir, d.adet_sinir], [false, 60, 60, 15, 3]);
  assert.strictEqual(d.hediye.fiyat, Number((await q(`SELECT brutto_fiyat b FROM super_fiyatlar WHERE kod='kurumsal_super_5'`)).rows[0].b), 'Preis inkl. KDV');
  await q(`UPDATE ilan_verme_kaydi SET olusturma=now()-interval '13 months' WHERE user_id=$1`, [K.g]);
  assert.strictEqual((await ruf('g', 'PUT', `/ilanlar/${x.uuid}/yeniden`)).status, 200, 'älter als 12 Monate zählt nicht');
});

test('Händler-Erkennung: Hinweis → Wartezeit → Sperre nur für Neues → Widerspruch → Mensch entscheidet', async () => {
  const u = { id: K.h, hesap_tipi: 'bireysel' };
  assert.strictEqual((await ticari.degerlendir(u)).durum, 'yok');
  for (let i = 0; i < 10; i++) await ilan('h', { ad: `TEST-FRM Neu ${i}`, zustand: 'sifir', stok: 3 });
  assert.deepStrictEqual(await ticari.degerlendir(u), { durum: 'uyari', yeni: true });
  assert.deepStrictEqual(await ticari.degerlendir(u), { durum: 'uyari', yeni: false }, 'vor Ablauf der Wartezeit nur Hinweis');
  await q(`UPDATE ticari_inceleme SET uyari_at=now()-interval '8 days' WHERE user_id=$1`, [K.h]);
  assert.deepStrictEqual(await ticari.degerlendir(u), { durum: 'engelli', yeni: true });
  assert.strictEqual((await q(`SELECT count(*)::int c FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif'`, [K.h])).rows[0].c, 10, 'Bestand bleibt online');
  const x = await ilan('h', { durum: 'satildi' });
  let r = await ruf('h', 'PUT', `/ilanlar/${x.uuid}/yeniden`);
  assert.deepStrictEqual([r.body.kod, r.body.firma_oneri], ['TICARI_ENGEL', true]);
  assert.strictEqual((await ruf('h', 'POST', '/firma/itiraz', { metin: 'kurz' })).status, 400);
  assert.strictEqual((await ruf('h', 'POST', '/firma/itiraz', { metin: 'Taşınıyorum, kendi eşyalarımı satıyorum.' })).status, 200);
  assert.strictEqual((await ruf('h', 'POST', '/firma/itiraz', { metin: 'Taşınıyorum, kendi eşyalarımı satıyorum.' })).status, 409);
  const t = await adminGiris();
  const l = (await adminApi('GET', '/ticari-inceleme', { token: t })).body;
  const z = l.liste.find((y) => y.user_id === K.h);
  assert.ok(z && z.durum === 'engelli' && z.itiraz_metin.startsWith('Taşınıyorum') && z.isaretler.sifir === 10, JSON.stringify(z));
  assert.strictEqual((await adminApi('PATCH', `/ticari-inceleme/${K.h}`, { token: t, body: { karar: 'serbest' } })).status, 400, 'Begründung Pflicht');
  assert.strictEqual((await adminApi('PATCH', `/ticari-inceleme/${K.h}`, { token: t, body: { karar: 'serbest', sebep: 'Test' } })).status, 200);
  assert.strictEqual((await ruf('h', 'PUT', `/ilanlar/${x.uuid}/yeniden`)).status, 200);
  assert.strictEqual((await ticari.degerlendir(u)).durum, 'serbest');
  const s = (await adminApi('GET', '/site-ayarlari/sistem', { token: t })).body.ilanSinir;
  for (const k of ['sinir_yil_bireysel', 'ticari_acik', 'ticari_esik_sifir', 'kurumsal_hediye_acik']) assert.ok(s.some((y) => y.anahtar === k), k);
});

test('Meldegrund „ticari satış“ wird angenommen und gezählt', async () => {
  const x = await ilan('g');
  assert.ok((await ruf('b', 'POST', '/sikayet', { ilan_uuid: x.uuid, sikayet_tipi: 'ticari_satis', aciklama: 'TEST' })).status < 300);
  assert.strictEqual((await ticari.say(K.g, 90)).sikayet, 1);
});

test('Wechsel zum Firmenkonto: Warnung Pflicht, Geschenk einmal je Steuernummer, kein Zurück, keine zweite Kimlik', async () => {
  const vkn = neueVkn();
  let r = await ruf('f', 'PATCH', '/ayarlar', { hesap_tipi: 'kurumsal' });
  assert.deepStrictEqual([r.status, r.body.kod], [409, 'FIRMA_GECIS']);
  assert.strictEqual((await ruf('f', 'POST', '/firma/gecis', { ...FIRMA(vkn), onay: false })).body.alan, 'onay');
  assert.strictEqual((await ruf('f', 'POST', '/firma/gecis', { ...FIRMA(vkn.slice(0, 9) + ((Number(vkn[9]) + 1) % 10)) })).body.alan, 'vkn');
  assert.strictEqual((await ruf('f', 'POST', '/firma/gecis', { ...FIRMA(vkn), ticari_adres: '' })).body.alan, 'ticari_adres');
  assert.strictEqual((await q('SELECT hesap_tipi FROM users WHERE id=$1', [K.f])).rows[0].hesap_tipi, 'bireysel');
  const x = await ilan('f');
  const par = await Promise.all([1, 2, 3].map(() => ruf('f', 'POST', '/firma/gecis', FIRMA(vkn))));
  assert.strictEqual(par.filter((y) => y.status === 200).length, 1, JSON.stringify(par));
  r = par.find((y) => y.status === 200);
  assert.deepStrictEqual([r.body.hediye.birim, r.body.hediye.birim_gun], [5, 7]);
  assert.ok(Math.abs(new Date(r.body.hediye.bitis) - Date.now() - 30 * 86400000) < 2 * 3600000, '30 Tage');
  const { rows: ks } = await q('SELECT birim_kalan, kaynak FROM super_kontingent WHERE user_id=$1', [K.f]);
  assert.deepStrictEqual(ks, [{ birim_kalan: 5, kaynak: 'hediye' }]);
  assert.strictEqual((await stand(x.id)).d, 'aktif', 'Anzeigen bleiben');
  assert.deepStrictEqual([(await ruf('f', 'PATCH', '/ayarlar', { hesap_tipi: 'bireysel' })).body.kod, (await ruf('f', 'POST', '/firma/gecis', FIRMA(vkn))).status], ['FIRMA_GERI_YOK', 409]);
  const { rows: [t] } = await q('SELECT tc_hmac, tc_no_hash FROM users WHERE id=$1', [K.f]);
  if (t.tc_hmac) assert.strictEqual(await require('../src/services/tcDogrulama').dubletteVar(q, { kayit: { tc_hmac: t.tc_hmac }, eski_hash: t.tc_no_hash }), true, 'neues Privatkonto mit derselben Kimlik gesperrt');
  // dieselbe Steuernummer in einem anderen Konto → Wechsel ja, Geschenk nein
  r = await ruf('b', 'POST', '/firma/gecis', FIRMA(vkn));
  if (r.status === 200) assert.strictEqual(r.body.hediye, null); else assert.ok([400, 409].includes(r.status), JSON.stringify(r.body));
  assert.strictEqual((await q('SELECT count(*)::int c FROM super_kontingent WHERE user_id=$1', [K.b])).rows[0].c, 0);
});

test('Banner für gewerbliche Verkäufer: alle Texte in 6 Sprachen', () => {
  const m = fs.readFileSync(path.join(SPA, 'components', 'kb', 'KurumsalBanner.tsx'), 'utf8'); const keys = [...m.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map((x) => x[1]); assert.ok(keys.length > 15);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) { const dir = path.join(SPA, 'i18n', d); const alle = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    for (const k of keys) assert.ok(alle.includes(`'${k}':`) || alle.includes(`"${k}":`), `${d}: ${k}`); }
  for (const v of ['güvence', 'güvenli ödeme', 'kargo takibi', 'ilan incelenir', 'online mağaza']) assert.ok(!m.toLowerCase().includes(v), v);
});
test('Texte in 6 Sprachen; Fenster ohne unzulässige Zusagen', () => {
  const m = fs.readFileSync(path.join(SPA, 'components', 'kb', 'FirmaModal.tsx'), 'utf8');
  const keys = [...m.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map((x) => x[1]);
  assert.ok(keys.length > 30);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const dir = path.join(SPA, 'i18n', d);
    const alle = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    for (const k of keys) assert.ok(alle.includes(`'${k}':`) || alle.includes(`"${k}":`), `${d}: ${k}`);
  }
  for (const v of ['güvence', 'güvenli ödeme', 'kargo takibi', 'ilan incelenir']) assert.ok(!m.toLowerCase().includes(v), v);
});
