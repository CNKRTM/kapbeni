// Fix 35 (Burak 22.12.2026): Stückzahl, Doppelt-Sperre, dauerhafte Grenzen, Auto-Pause.
// Grenzen sind in der Testinstanz aus; hier per Header X-Kapbeni-Sinir-Test eingeschaltet.
const test = require('node:test');
const assert = require('node:assert');
const sharp = require('sharp');
const { q, pool, tokenFuer, kimlikSicher, adminApi, adminGiris, BASIS } = require('./_hilfe');
const KOPF = { 'X-Kapbeni-Sinir-Test': '1' };
let ids = [], tok = {}, zurueck = null, kat;
const foto = async (n) => { // sichtbar verschiedene Muster, damit dHash unterscheidet
  let s = ''; for (let i = 0; i < 9; i++) s += `<rect x="${i * 60}" y="${((n * 7 + i * i * (n + 3)) % 8) * 50}" width="60" height="${60 + ((n * 31 + i * 17) % 5) * 60}" fill="hsl(${(n * 47 + i * 40) % 360},70%,${25 + ((n + i * 3) % 6) * 10}%)"/>`;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="400"><rect width="540" height="400" fill="#ddd"/>${s}</svg>`)).jpeg().toBuffer();
};
async function neu(uid, felder = {}, n = 1) {
  const f = new FormData();
  const b = { baslik: 'TEST-F35 Kitap ' + n, aciklama: 'Automatischer Test', fiyat: '100', durum: 'kullanilmis', kategori_id: String(kat), sehir: 'Mersin', ilce: 'Akdeniz', elden_teslim: '1', kargo_var: '0', ...felder };
  for (const [k, v] of Object.entries(b)) f.append(k, String(v));
  f.append('fotograflar', new Blob([await foto(n)], { type: 'image/jpeg' }), 'a.jpg');
  const r = await fetch(BASIS + '/ilanlar', { method: 'POST', headers: { Authorization: 'Bearer ' + tok[uid], ...KOPF }, body: f });
  return { status: r.status, body: await r.json() };
}
async function ruf(uid, m, p, body) {
  const r = await fetch(BASIS + p, { method: m, headers: { Authorization: 'Bearer ' + tok[uid], 'Content-Type': 'application/json', ...KOPF }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const leeren = (u) => q('DELETE FROM ilan_verme_kaydi WHERE user_id=$1', [u]);

test.before(async () => {
  kat = (await q("SELECT id FROM kategoriler WHERE slug='basili-kitap'")).rows[0].id;
  for (const tip of ['bireysel', 'kurumsal']) {
    const u = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,created_at) VALUES($1,'!','Test','Stok',true,$2, now()-interval '60 days') RETURNING id`,
      [`f35-${tip}-${Date.now()}@test.kapbeni.com`, tip])).rows[0].id;
    ids.push(u);
  }
  zurueck = await kimlikSicher(ids);
  for (const u of ids) tok[u] = await tokenFuer(u);
});
test.after(async () => {
  await q('DELETE FROM risk_bayraklari WHERE kullanici_id=ANY($1)', [ids]);
  await q('DELETE FROM ilanlar WHERE user_id=ANY($1)', [ids]);
  if (zurueck) await zurueck();
  await q('DELETE FROM users WHERE id=ANY($1) AND test_verisi', [ids]);
  await pool.end();
});

test('Stückzahl: Grenzen, Teilverkauf, Ändern, letztes Stück schließt, wieder veröffentlichen', async () => {
  const [p, k] = ids;
  assert.strictEqual((await neu(p, { stok_adet: 11 })).body.kod, 'STOK_COK');
  assert.strictEqual((await neu(p, { stok_adet: 0 })).body.kod, 'STOK_GECERSIZ');
  assert.strictEqual((await neu(p, { stok_adet: '2.5' })).status, 400);
  let r = await neu(p, { stok_adet: 10 }); assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const u = r.body.ilan.uuid;
  r = await ruf(p, 'PUT', `/ilanlar/${u}/satildi`, { adet: 3 });
  assert.deepStrictEqual([r.body.kapandi, r.body.stok_adet, r.body.satilan_adet], [false, 7, 3]);
  const oeff = await (await fetch(BASIS + '/ilanlar/' + u)).json();
  const o = oeff.ilan || oeff; assert.deepStrictEqual([o.stok_adet, o.satilan_adet, o.ilan_durum], [7, 3, 'aktif']);
  assert.strictEqual((await ruf(p, 'PUT', `/ilanlar/${u}/satildi`, { adet: 8 })).status, 409);
  assert.strictEqual((await ruf(k, 'PATCH', `/ilanlar/${u}/stok`, { adet: 2 })).status, 404, 'fremdes İlan');
  assert.strictEqual((await ruf(p, 'PATCH', `/ilanlar/${u}/stok`, { adet: 2 })).body.stok_adet, 2);
  assert.strictEqual((await ruf(p, 'PATCH', `/ilanlar/${u}/stok`, { adet: 0 })).status, 400);
  assert.strictEqual((await ruf(p, 'PATCH', `/ilanlar/${u}/stok`, {})).status, 400);
  // gleichzeitig dreimal je 1 bei Bestand 2 → genau zwei Erfolge
  const par = await Promise.all([1, 2, 3].map(() => ruf(p, 'PUT', `/ilanlar/${u}/satildi`, { adet: 1 })));
  assert.strictEqual(par.filter((x) => x.status === 200).length, 2);
  const z = (await q('SELECT ilan_durum, stok_adet, satilan_adet FROM ilanlar WHERE uuid=$1', [u])).rows[0];
  assert.deepStrictEqual(z, { ilan_durum: 'satildi', stok_adet: 0, satilan_adet: 5 });
  assert.strictEqual((await ruf(p, 'PUT', `/ilanlar/${u}/yeniden`)).status, 200);
  assert.strictEqual((await q('SELECT stok_adet FROM ilanlar WHERE uuid=$1', [u])).rows[0].stok_adet, 1);
  // alte App ohne adet: alles verkauft
  assert.strictEqual((await ruf(p, 'PUT', `/ilanlar/${u}/satildi`, {})).body.kapandi, true);
  r = await neu(k, { stok_adet: 500 }); assert.strictEqual(r.status, 201, JSON.stringify(r.body));
});

test('Doppelt-Sperre: Foto+Titel fest, nur eines mit „Farklı ürün“', async () => {
  const [p] = ids; await leeren(p);
  const a = await neu(p, {}, 2); assert.strictEqual(a.status, 201);
  let r = await neu(p, {}, 2); assert.strictEqual(r.status, 409); assert.strictEqual(r.body.kod, 'TEKRAR_ILAN');
  assert.strictEqual(r.body.kesin, true); assert.strictEqual(r.body.ilan.uuid, a.body.ilan.uuid);
  assert.strictEqual((await neu(p, { farkli_urun: 1 }, 2)).status, 409, 'fest gesperrt');
  r = await neu(p, { baslik: '  test-f35 KITAP 2! ' }, 3); assert.strictEqual(r.status, 409); assert.strictEqual(r.body.kesin, false);
  assert.strictEqual((await neu(p, { baslik: 'TEST-F35 Kitap 2', farkli_urun: 1 }, 3)).status, 201);
  assert.strictEqual((await neu(p, { baslik: 'TEST-F35 anderes Buch' }, 4)).status, 201);
});

test('Tempo: parallele Flut → Pause, Markierung; nach Aufhebung wieder möglich; Löschen umgeht die Zählung nicht', async () => {
  const [p] = ids; await leeren(p);
  const rs = await Promise.all(Array.from({ length: 9 }, (_, i) => neu(p, {}, 20 + i)));
  assert.strictEqual(rs.filter((x) => x.status === 201).length, 6, JSON.stringify(rs.map((x) => [x.status, x.body.kod])));
  assert.ok(rs.filter((x) => x.status !== 201).every((x) => x.status === 429 && x.body.kod === 'ILAN_DURAKLATILDI'));
  assert.strictEqual((await q(`SELECT count(*)::int c FROM risk_bayraklari WHERE kullanici_id=$1 AND tip='hizli_ilan'`, [p])).rows[0].c, 1);
  await q('DELETE FROM ilanlar WHERE user_id=$1', [p]);
  assert.strictEqual((await neu(p, {}, 40)).body.kod, 'ILAN_DURAKLATILDI');
  await q('UPDATE users SET ilan_durak_bitis=NULL WHERE id=$1', [p]);
  await q(`UPDATE ilan_verme_kaydi SET olusturma=now()-interval '30 minutes' WHERE user_id=$1`, [p]);
  assert.strictEqual((await neu(p, {}, 41)).status, 201);
  await q(`INSERT INTO ilan_verme_kaydi(user_id, olusturma) SELECT $1, now()-interval '40 minutes' FROM generate_series(1,5)`, [p]);
  assert.strictEqual((await neu(p, {}, 42)).body.kod, 'ILAN_SAAT_SINIRI');
  await q(`UPDATE ilan_verme_kaydi SET olusturma=now()-interval '3 hours' WHERE user_id=$1`, [p]);
  await q(`INSERT INTO ilan_verme_kaydi(user_id, olusturma) SELECT $1, now()-interval '3 hours' FROM generate_series(1,20)`, [p]);
  assert.strictEqual((await neu(p, {}, 43)).body.kod, 'ILAN_GUN_SINIRI');
});

test('Obergrenze aktiver İlanlar gilt auch für „Yeniden yayınla“; Fehlschlag zählt nicht', async () => {
  const [p] = ids; await leeren(p);
  const s = (await q(`SELECT count(*)::int c FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif'`, [p])).rows[0].c;
  await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,ilan_durum,sehir,test_verisi) SELECT $1,$2,'TEST-F35 Menge '||g,'x',1,'aktif','Mersin',true FROM generate_series(1,$3::int) g`, [p, kat, 50 - s]);
  assert.strictEqual((await neu(p, {}, 60)).body.kod, 'ILAN_AKTIF_SINIRI');
  const { rows: [x] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,ilan_durum,sehir,test_verisi) VALUES($1,$2,'TEST-F35 pasif','x',1,'pasif','Mersin',true) RETURNING uuid`, [p, kat]);
  assert.strictEqual((await ruf(p, 'PUT', `/ilanlar/${x.uuid}/yeniden`)).body.kod, 'ILAN_AKTIF_SINIRI');
  assert.strictEqual((await q('SELECT count(*)::int c FROM ilan_verme_kaydi WHERE user_id=$1', [p])).rows[0].c, 0);
});

test('Google-Play-Prüfung: Nonce einmalig, Urteil, Pflicht sperrt gefälschten App-Header', async () => {
  const K = require('../src/lib/appKanit');
  const gut = (nonce) => ({ requestDetails: { requestPackageName: K.PAKET, nonce }, appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' }, deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] } });
  const n = K.nonceNeu(); assert.match(n, /^[A-Za-z0-9_-]{16,500}$/);
  const r = await K.kanitAl('x', async () => gut(n)); assert.ok(r.kanit);
  assert.strictEqual((await K.kanitAl('x', async () => gut(n))).grund, 'nonce', 'Wiederholung');
  assert.strictEqual((await K.kanitAl('x', async () => gut('falsch'))).grund, 'nonce');
  assert.strictEqual(K.nonceVerbrauche(K.nonceNeu(Date.now() - 6 * 60e3)), false, 'abgelaufen');
  assert.match(K.urteil({ ...gut(n), appIntegrity: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION' } }), /^app:/);
  assert.strictEqual(K.urteil({ ...gut(n), deviceIntegrity: {} }), 'cihaz');
  assert.strictEqual(K.urteil({ ...gut(n), requestDetails: { requestPackageName: 'x' } }), 'paket');
  const giris = (h) => fetch(BASIS + '/auth/giris', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kapbeni-Istemci': 'android/9.9.9', ...h },
    body: JSON.stringify({ email: 'f35-yok@test.kapbeni.com', sifre: 'falsch-123' }) }).then((x) => x.status);
  assert.strictEqual(await giris({ 'X-Kapbeni-Kanit-Test': '1' }), 403);
  assert.strictEqual(await giris({ 'X-Kapbeni-Kanit-Test': '1', 'X-Kapbeni-App-Kanit': tok[ids[0]] }), 403, 'Anmeldetoken ist kein App-Beweis');
  assert.strictEqual(await giris({ 'X-Kapbeni-Kanit-Test': '1', 'X-Kapbeni-App-Kanit': r.kanit }), 401);
  assert.strictEqual(await giris({}), 401, 'Schalter aus: wie bisher');
  assert.deepStrictEqual(await (await fetch(BASIS + '/app-kanit/nonce')).json(), { aktif: false });
});

test("Admin: Pause steht in Riskli Hesaplar, „İncelendi“ hebt sie auf; Grenzen in Sistem Ayarları", async () => {
  const k = ids[1]; await leeren(k);
  await q(`INSERT INTO ilan_verme_kaydi(user_id) SELECT $1 FROM generate_series(1,25)`, [k]);
  assert.strictEqual((await neu(k, {}, 70)).body.kod, "ILAN_DURAKLATILDI");
  const t = await adminGiris();
  const l = await adminApi("GET", "/riskli-hesaplar?test=1", { token: t });
  const z = (l.body || l).find((x) => x.id === k);
  assert.ok(z && z.hizli_ilan === 1 && z.ilan_durak_bitis, JSON.stringify(z));
  assert.strictEqual((await adminApi("PATCH", `/riskli-hesaplar/${k}/cozuldu`, { token: t, body: { sebep: "Test: incelendi" } })).status, 200);
  assert.strictEqual((await neu(k, {}, 70)).status, 201);
  const s = (await adminApi("GET", "/site-ayarlari/sistem", { token: t })).body;
  assert.ok(s.ilanSinir.some((x) => x.anahtar === "stok_max_bireysel" && x.standart === 10));
});
