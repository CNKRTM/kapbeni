// Portalbewertung mit Zustimmung (Burak 23.12.2026). Eigene Route im Testprozess, Compendus-Attrappe auf 127.0.0.1,
// zwei frische Testkonten; alles Angelegte wird entfernt. Der echte Dienst wird nie angesprochen.
const SCHLUESSEL = 'test-schluessel';
process.env.KAPBENI_TEST_INSTANZ = '1';
process.env.COMPENDUS_REVIEWS_KEY = SCHLUESSEL;
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { q, pool, tokenFuer } = require('./_hilfe');
let pd, server, attrappe, basis, antwort = () => [201, {}], eingang = [];
const ids = [], uu = {}, tok = {}, ilanlar = [];
const warte = async (f) => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

async function satis(durum = 'onaylandi') {
  const i = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce)
    VALUES($1,3,'TEST Portal davet','Automatischer Test',100,'kullanilmis','satildi','Mersin','Akdeniz') RETURNING id, uuid`, [ids[0]])).rows[0];
  ilanlar.push(i.id);
  const s = (await q(`INSERT INTO satis_kayitlari(ilan_id,ilan_baslik,satici_id,alici_id,teslim_sekli,kaynak,durum,onay_at,test_verisi)
    VALUES($1,'TEST Portal davet',$2,$3,'elden','satildi',$4::text,CASE WHEN $4::text='onaylandi' THEN now() END,true) RETURNING id`, [i.id, ids[0], ids[1], durum])).rows[0];
  return { uuid: i.uuid, id: i.id, satis: s.id };
}
const ruf = async (uid, pfad, body) => {
  const r = await fetch(basis + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: 'Bearer ' + tok[uid] } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const stand = async (s, t) => (await q('SELECT * FROM portal_davetleri WHERE satis_id=$1 AND taraf=$2', [s, t])).rows[0];
const leeren = () => q('DELETE FROM portal_davetleri WHERE user_id=ANY($1)', [ids]);

test.before(async () => {
  attrappe = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const ts = req.headers['x-cs-timestamp'];
      const sig = crypto.createHmac('sha256', SCHLUESSEL).update(`${ts}.${b}`).digest('hex');
      eingang.push({ url: req.url, gueltig: sig === req.headers['x-cs-signature'] && Math.abs(Date.now() / 1000 - ts) < 300, shop: req.headers['x-cs-shop'], veri: JSON.parse(b) });
      const [st, v] = antwort(); res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v));
    });
  });
  await new Promise((r) => attrappe.listen(0, '127.0.0.1', r));
  process.env.COMPENDUS_REVIEWS_TEST_URL = 'http://127.0.0.1:' + attrappe.address().port;
  pd = require('../src/lib/portalDavet');
  const express = require('express');
  const app = express(); app.use(express.json()); app.use('/d', require('../src/routes/degerlendirme'));
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  basis = `http://127.0.0.1:${server.address().port}/d`;
  for (const [n, ad] of [['satici', 'Deniz Can'], ['alici', 'Umut']]) {
    const u = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi) VALUES($1,'!',$2,'Test',true) RETURNING id, uuid`, [`portal-${n}-${Date.now()}@test.kapbeni.com`, ad])).rows[0];
    ids.push(u.id); uu[u.id] = u.uuid; tok[u.id] = await tokenFuer(u.id);
  }
});
test.after(async () => {
  await leeren();
  await q('DELETE FROM bildirimler WHERE user_id=ANY($1)', [ids]);
  await q('DELETE FROM musteri_olaylari WHERE user_id=ANY($1)', [ids]).catch(() => {});
  await q('DELETE FROM degerlendirmeler WHERE degerlendiren=ANY($1)', [ids]);
  await q("DELETE FROM audit_log WHERE hedef_tip='user' AND hedef_id::text=ANY($1)", [ids.map(String)]).catch(() => {});
  await q('DELETE FROM satis_kayitlari WHERE satici_id=ANY($1)', [ids]);
  await q('DELETE FROM ilanlar WHERE id=ANY($1)', [ilanlar]);
  await q('DELETE FROM users WHERE id=ANY($1) AND test_verisi', [ids]);
  server.close(); server.closeAllConnections(); attrappe.close(); attrappe.closeAllConnections();
  await pool.end();
  setTimeout(() => process.exit(), 500).unref();   // DB-/Redis-Verbindungen der eingebundenen Route
});

test('Frage nach Bewertung (auch bei 1 Stern), Ja sendet genau die vereinbarten Felder mit gültiger Signatur', async () => {
  const [sa, al] = ids, s = await satis();
  const r = await ruf(al, '/', { ilan_uuid: s.uuid, degerlendirilen_id: uu[sa], puan: 1 });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body)); assert.strictEqual(r.body.portal_davet, true);
  assert.strictEqual(eingang.length, 0, 'ohne Zustimmung nichts senden');
  assert.strictEqual((await ruf(null, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: true })).status, 401);
  assert.strictEqual((await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: 'evet' })).status, 400);
  assert.strictEqual((await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: true, dil: 'ar' })).status, 200);
  assert.ok(await warte(async () => (await stand(s.satis, 'A')).durum === 'gonderildi'));
  const mail = (await q('SELECT email FROM users WHERE id=$1', [al])).rows[0].email;
  assert.strictEqual(eingang.length, 1);
  assert.deepStrictEqual(eingang[0], { url: '/api/public/reviews/events', gueltig: true, shop: 'CS-E6FECABF',
    veri: { order_number: `KB-${s.satis}-A`, email: mail, first_name: 'Umut', lang: 'en', consent: true } });
  // zweites Mal und nächster Verkauf innerhalb von 180 Tagen: keine Frage mehr
  assert.strictEqual((await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: true })).status, 409);
  const s2 = await satis(); assert.strictEqual(await pd.uygunSatis(al, s2.id, sa), null);
  // Gegenseite hat eigene Nummer, mehrteiliger Vorname wird gekürzt
  assert.strictEqual((await ruf(sa, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[al], kabul: true, dil: 'de' })).status, 200);
  assert.ok(await warte(async () => (await stand(s.satis, 'S')).durum === 'gonderildi'));
  assert.deepStrictEqual([eingang[1].veri.order_number, eingang[1].veri.first_name, eingang[1].veri.lang], [`KB-${s.satis}-S`, 'Deniz', 'de']);
});

test('Nein sendet nichts und fragt nicht erneut; unbestätigter Verkauf und Fremde werden nicht gefragt', async () => {
  await leeren(); eingang = [];
  const [sa, al] = ids, s = await satis(), offen = await satis('bekliyor');
  assert.strictEqual(await pd.uygunSatis(al, offen.id, sa), null);
  assert.strictEqual(await pd.uygunSatis(71, s.id, sa), null);
  assert.strictEqual((await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: false })).status, 200);
  await pd.isle();
  assert.strictEqual((await stand(s.satis, 'A')).durum, 'red'); assert.strictEqual(eingang.length, 0);
  assert.strictEqual(await pd.uygunSatis(al, (await satis()).id, sa), null);
});

test('Fehlerfälle: 503/429 später erneut, 200/202 übersprungen, 409 erledigt, 401 endgültig; Aufgabe nach 6 Versuchen', async () => {
  const [sa, al] = ids; let s;
  const lauf = async (st, v = {}) => { await leeren(); antwort = () => [st, v]; s = await satis();
    await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: true });
    await warte(async () => (await stand(s.satis, 'A')).son_sonuc); return stand(s.satis, 'A'); };
  for (const [st, durum] of [[503, 'bekliyor'], [429, 'bekliyor'], [200, 'atlandi'], [202, 'atlandi'], [409, 'gonderildi'], [401, 'hata']]) {
    const z = await lauf(st, st === 200 ? { skipped: 'recent' } : {}); assert.strictEqual(z.durum, durum, String(st));
    if (durum === 'bekliyor') assert.ok(z.sonraki_at > new Date(Date.now() + 8 * 60e3));
  }
  let z = await lauf(500);
  for (let i = 0; i < 5; i++) { await q('UPDATE portal_davetleri SET sonraki_at=now() WHERE id=$1', [z.id]); await pd.isle(z.id); }
  z = await stand(s.satis, 'A'); assert.deepStrictEqual([z.durum, z.deneme], ['hata', 6]);
  antwort = () => [201, {}];
});

test('Tägliche Verkäufernote ohne Testdaten; ohne Schlüssel ist alles aus', async () => {
  eingang = []; await pd.saticiPuaniBildir();
  const soll = (await q(`SELECT count(*)::int c FROM degerlendirmeler WHERE durum='yayinda' AND rol='satici' AND NOT COALESCE(test_verisi,false)`)).rows[0].c;
  assert.deepStrictEqual([eingang[0].url, eingang[0].gueltig, eingang[0].veri.count], ['/api/public/reviews/marketplace', true, soll]);
  await leeren(); const s = await satis(); eingang = [];
  delete process.env.COMPENDUS_REVIEWS_KEY;
  try {
    assert.strictEqual(await pd.uygunSatis(ids[1], s.id, ids[0]), null);
    assert.strictEqual(await pd.saticiPuaniBildir(), null);
    assert.strictEqual((await ruf(ids[1], '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[ids[0]], kabul: true })).status, 409);
    assert.strictEqual(eingang.length, 0);
  } finally { process.env.COMPENDUS_REVIEWS_KEY = SCHLUESSEL; }
});

test('Kontolöschung: nie Gesendetes verschwindet sofort, Gesendetes wird widerrufen und bei Ausfall nachgeholt', async () => {
  await leeren(); eingang = []; antwort = () => [201, {}];
  const [sa, al] = ids, s = await satis();
  await ruf(al, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[sa], kabul: true });
  await ruf(sa, '/portal-davet', { ilan_uuid: s.uuid, karsi_id: uu[al], kabul: false });
  assert.ok(await warte(async () => (await stand(s.satis, 'A')).durum === 'gonderildi'));
  const hs = require('../src/lib/hesapSilme'); antwort = () => [500, {}]; eingang = [];
  await q("UPDATE users SET durum='silme_bekliyor', silinme_istegi=now()-interval '31 days' WHERE id=ANY($1) AND test_verisi", [ids]);
  assert.strictEqual((await hs.fristAbgelaufenLauf({ nurIds: ids })).anonimlestirildi, 2);
  assert.ok(await warte(async () => (await stand(s.satis, 'A')).son_sonuc === 'geri_al 500'));
  assert.strictEqual(await stand(s.satis, 'S'), undefined);
  const id = (await stand(s.satis, 'A')).id;
  for (let i = 0; i < 7; i++) { await q('UPDATE portal_davetleri SET sonraki_at=now() WHERE id=$1', [id]); await pd.isle(id); }
  assert.strictEqual((await stand(s.satis, 'A')).durum, 'geri_al', 'Widerruf wird nie aufgegeben');
  antwort = () => [200, { erased: 1 }]; await q('UPDATE portal_davetleri SET sonraki_at=now() WHERE id=$1', [id]);
  assert.strictEqual((await pd.isle(id)).geri_alinan, 1);
  assert.strictEqual(await stand(s.satis, 'A'), undefined);
  assert.ok(eingang.every((x) => x.gueltig && x.url === '/api/public/reviews/withdraw'));
  assert.deepStrictEqual(eingang[0].veri, { order_number: `KB-${s.satis}-A` });
});

test('Texte stehen in allen sechs Übersetzungen', () => {
  const i18n = path.join(__dirname, '../../Kapbeni_Prod/src/src/i18n');
  const keys = (d) => [...fs.readFileSync(path.join(i18n, d, 'portaldavet.ts'), 'utf8').matchAll(/^ {2}"(.+?)": "(.+)",$/gm)].map((m) => m[1]);
  const de = keys('de'); assert.strictEqual(de.length, 6);
  for (const d of ['en', 'ar', 'ru', 'uk', 'az']) assert.deepStrictEqual(keys(d), de, d);
});
