// ════════════════════════════════════════════════════════════════════════════
//  Stufe G3 (09, 02.12.2026): Betrugsschutz ohne güvence/Zahlung.
//  Muster-Warnungen im Chat, Engelle (Nachricht/Konversation/Teklif gesperrt),
//  Şikayet aus dem Chat, Stundenbremse für neue Konten, doppelte Fotos,
//  Admin „Riskli Hesaplar“. Nur Testkonten, nie users.id=1; alles wird entfernt.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { api, tokenFuer, q, pool, adminApi, adminGiris, tcSicher, kimlikSicher, TESTKONTO } = require('./_hilfe');
const { tara } = require('../src/lib/dolandiricilik');

const KAEUFER = 71;
const UP = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
let SATICI, ilan, satUuid, kaeuferUuid, maxBildirim, maxSikayet, maxRisk, neu, adminWarAktiv;
const zurueck = []; const angelegt = [];

test.before(async () => {
  SATICI = (await q("SELECT id FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0].id;
  assert.ok(SATICI !== 1 && TESTKONTO !== 1);
  satUuid = (await q('SELECT uuid FROM users WHERE id=$1', [SATICI])).rows[0].uuid;
  kaeuferUuid = (await q('SELECT uuid FROM users WHERE id=$1', [KAEUFER])).rows[0].uuid;
  maxBildirim = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  maxSikayet = (await q('SELECT coalesce(max(id),0)::int m FROM sikayet')).rows[0].m;
  maxRisk = (await q('SELECT coalesce(max(id),0)::int m FROM risk_bayraklari')).rows[0].m;
  ilan = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik)
    VALUES($1,3,'Test Dolandırıcılık zzzz','Betrugsschutz-Test, wird sofort entfernt.',700,'kullanilmis','aktif','İstanbul','Kadıköy',true,true)
    RETURNING id, uuid`, [SATICI])).rows[0];
  // frisches Testkonto (< 7 Tage) für die Stundenbremse
  neu = (await q(`INSERT INTO users(email, password_hash, ad, soyad, test_verisi) VALUES($1,'!','Test','Yeni',true) RETURNING id, uuid`,
    [`g3-yeni-${Date.now()}@test.kapbeni.com`])).rows[0];
  // Kimlik-Pflicht (Paket 26-K): beteiligte Testkonten für den Lauf geprüft; Rückgabe läuft in after über `zurueck`
  zurueck.push(await kimlikSicher([SATICI, KAEUFER, TESTKONTO, neu.id]));
  adminWarAktiv = (await q('SELECT aktif FROM admin_users WHERE id=3 AND test_verisi')).rows[0]?.aktif;
  await q('UPDATE admin_users SET aktif=true WHERE id=3 AND test_verisi');
});

test.after(async () => {
  try {
    await q('DELETE FROM kullanici_engeller WHERE engelleyen = ANY($1) OR engellenen = ANY($1)', [[SATICI, KAEUFER, neu.id]]);
    await q('DELETE FROM sikayet WHERE id>$1 AND sikayet_eden = ANY($2)', [maxSikayet, [SATICI, KAEUFER, neu.id]]);
    await q('DELETE FROM risk_bayraklari WHERE id>$1', [maxRisk]);
    const ilanIds = [ilan.id];
    const k = (await q('SELECT id FROM konusmalar WHERE ilan_id = ANY($1)', [ilanIds])).rows.map((r) => r.id);
    if (k.length) {
      const m = (await q('SELECT id FROM mesajlar WHERE konusma_id = ANY($1)', [k])).rows.map((r) => String(r.id));
      await q("DELETE FROM musteri_olaylari WHERE olay='mesaj' AND hedef_id = ANY($1)", [m]);
      await q("DELETE FROM audit_log WHERE olay='mesaj.tehlikeli' AND hedef_id::text = ANY($1)", [m]).catch(() => {});
      await q('DELETE FROM mesajlar WHERE konusma_id = ANY($1)', [k]);
      await q('DELETE FROM konusmalar WHERE id = ANY($1)', [k]);
    }
    await q("DELETE FROM musteri_olaylari WHERE user_id = ANY($1) AND olay IN ('engelle','sikayet') AND created_at > NOW() - INTERVAL '1 hour'", [[SATICI, KAEUFER]]);
    await q("DELETE FROM audit_log WHERE olay IN ('kullanici.engelle','kullanici.engel_kaldir') AND user_id = ANY($1) AND created_at > NOW() - INTERVAL '1 hour'", [[SATICI, KAEUFER]]).catch(() => {});
    await q('DELETE FROM teklifler WHERE ilan_id=$1', [ilan.id]);
    await q('DELETE FROM bildirimler WHERE user_id = ANY($1) AND id>$2', [[SATICI, KAEUFER, TESTKONTO], maxBildirim]);
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [ilan.id, SATICI]);
    // per API angelegte Foto-İlanlar samt Archiv
    for (const [uuid, uid] of angelegt) {
      const t = await tokenFuer(uid).catch(() => null);
      if (t) await api('DELETE', `/ilanlar/${uuid}`, { token: t });
      await q('DELETE FROM medya_isleri WHERE ilan_uuid=$1', [uuid]);
      const a = (await q('DELETE FROM ilan_arsiv WHERE ilan_uuid=$1 RETURNING musteri_no', [uuid])).rows[0];
      if (a?.musteri_no) { fs.rmSync(path.join(UP, 'archiv', a.musteri_no, uuid), { recursive: true, force: true }); try { fs.rmdirSync(path.join(UP, 'archiv', a.musteri_no)); } catch {} }
      await q("DELETE FROM musteri_olaylari WHERE hedef_id=$1", [uuid]);
    }
    await q('DELETE FROM mesajlar WHERE gonderen_id=$1', [neu.id]);
    await q('DELETE FROM musteri_olaylari WHERE user_id=$1', [neu.id]);
    await q('DELETE FROM users WHERE id=$1 AND test_verisi', [neu.id]);
    for (const z of zurueck) await z();
    if (!adminWarAktiv) await q('UPDATE admin_users SET aktif=false WHERE id=3 AND test_verisi');
  } finally { await pool.end(); }
});

test('Muster: IBAN, Kapora, Link, Telefon, Kodu, WhatsApp – kapbeni.com und Alltag nicht', () => {
  assert.strictEqual(tara('IBAN TR12 0006 4000 0011 2345 6789 01').tur, 'pesin_odeme');
  assert.strictEqual(tara('Önce kapora gönder').tur, 'pesin_odeme');
  assert.strictEqual(tara('Bilgi için www.ornek-site.xyz').tur, 'iletisim_yonlendirme');
  assert.strictEqual(tara('0532 123 45 67 numaradan ara').tur, 'iletisim_yonlendirme');
  assert.strictEqual(tara('Telefonuna gelen SMS kodunu yazar mısın').tur, 'sahte_odeme');
  assert.strictEqual(tara('WhatsApp tan yaz').tur, 'iletisim_yonlendirme');
  assert.strictEqual(tara('kapbeni.com/#/ilan/abc bak').tehlikeli, false);
  assert.strictEqual(tara('Yarın 14:00 Kadıköy olur mu? Fiyat 2500').tehlikeli, false);
});

let kid;
test('Chat: Kapora-Nachricht wird markiert, leere Nachricht 400', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  const k = await api('POST', '/mesajlar/konusma', { token: tk, body: { ilan_uuid: ilan.uuid } });
  assert.strictEqual(k.status, 200); kid = k.body.id;
  assert.strictEqual((await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: tk, body: { metin: '   ' } })).status, 400);
  const r = await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: ts, body: { metin: 'Ayırmam için önce 500 TL kapora gönder (Test)' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.uyari?.tur, 'pesin_odeme');
  const m = (await api('GET', `/mesajlar/konusma/${kid}`, { token: tk })).body.pop();
  assert.strictEqual(m.tehlikeli, true);
  assert.strictEqual(m.tehlike_turu, 'pesin_odeme');
  const b = (await q("SELECT icerik FROM bildirimler WHERE user_id=$1 AND id>$2 AND tip='mesaj'", [KAEUFER, maxBildirim])).rows[0];
  assert.ok(b && /şüpheli içerik/.test(b.icerik) && !/kapora/i.test(b.icerik), 'Benachrichtigung ohne Nachrichtentext');
});

test('Engelle: Nachricht, neue Konversation und Teklif gesperrt; Liste; aufheben', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  assert.strictEqual((await api('POST', '/engel', { token: ts, body: { kullanici_id: satUuid } })).status, 400);
  assert.strictEqual((await api('POST', '/engel', { token: ts, body: { kullanici_id: 'xyz' } })).status, 404);
  assert.strictEqual((await api('POST', '/engel', { token: ts, body: { kullanici_id: kaeuferUuid } })).status, 201);
  let r = await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: tk, body: { metin: 'Merhaba? (Test)' } });
  assert.strictEqual(r.status, 403); assert.strictEqual(r.body.engelli, true);
  // auch der Blockierende kann nicht schreiben (beide Richtungen)
  assert.strictEqual((await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: ts, body: { metin: 'x (Test)' } })).status, 403);
  assert.strictEqual((await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: ilan.uuid, teklif_fiyat: 600 } })).status, 403);
  const liste = (await api('GET', '/mesajlar/konusmalar', { token: ts })).body.find((x) => x.id === kid);
  assert.strictEqual(liste.engelledim, true); assert.strictEqual(liste.karsi_uuid, kaeuferUuid);
  assert.strictEqual((await api('GET', '/mesajlar/konusmalar', { token: tk })).body.find((x) => x.id === kid).engellendim, true);
  const e = (await api('GET', '/engel', { token: ts })).body.engellenenler;
  assert.ok(e.some((x) => x.id === kaeuferUuid));
  assert.strictEqual((await api('DELETE', `/engel/${kaeuferUuid}`, { token: ts })).body.kaldirildi, true);
  r = await api('POST', `/mesajlar/konusma/${kid}/mesaj`, { token: tk, body: { metin: 'Tekrar merhaba (Test)' } });
  assert.strictEqual(r.status, 200);
});

test('Şikayet aus dem Chat: gemeldet wird das Gegenüber; Käufer-Meldung zählt nicht am İlan', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  const vorher = (await q('SELECT coalesce(sikayet_sayisi,0)::int s FROM ilanlar WHERE id=$1', [ilan.id])).rows[0].s;
  assert.strictEqual((await api('POST', '/sikayet', { token: tk, body: { konusma_id: kid, sikayet_tipi: 'quatsch' } })).status, 400);
  assert.strictEqual((await api('POST', '/sikayet', { token: tk, body: { konusma_id: kid, sikayet_tipi: 'dolandiricilik', aciklama: 'Kapora istedi (Test)' } })).status, 200);
  let s = (await q('SELECT sikayet_edilen_id, ilan_uuid FROM sikayet WHERE konusma_id=$1 AND sikayet_eden=$2', [kid, KAEUFER])).rows[0];
  assert.strictEqual(s.sikayet_edilen_id, SATICI);
  assert.strictEqual((await q('SELECT sikayet_sayisi::int s FROM ilanlar WHERE id=$1', [ilan.id])).rows[0].s, vorher + 1);
  assert.strictEqual((await api('POST', '/sikayet', { token: ts, body: { konusma_id: kid, sikayet_tipi: 'taciz' } })).status, 200);
  s = (await q('SELECT sikayet_edilen_id FROM sikayet WHERE konusma_id=$1 AND sikayet_eden=$2', [kid, SATICI])).rows[0];
  assert.strictEqual(s.sikayet_edilen_id, KAEUFER);
  assert.strictEqual((await q('SELECT sikayet_sayisi::int s FROM ilanlar WHERE id=$1', [ilan.id])).rows[0].s, vorher + 1);
  // fremde Konversation → 404
  const tf = await tokenFuer(TESTKONTO);
  assert.strictEqual((await api('POST', '/sikayet', { token: tf, body: { konusma_id: kid, sikayet_tipi: 'diger' } })).status, 404);
});

test('Stundenbremse: neues Konto nach 30 Nachrichten → 429 + Risiko-Markierung; alte Konten frei', async () => {
  // 30 Nachrichten der letzten Stunde direkt anlegen (Konversation des neuen Kontos mit dem Testinserat)
  const k = (await q('INSERT INTO konusmalar(ilan_id,alici_id,satici_id) VALUES($1,$2,$3) RETURNING id', [ilan.id, neu.id, SATICI])).rows[0].id;
  await q(`INSERT INTO mesajlar(konusma_id,gonderen_id,metin) SELECT $1,$2,'Test '||g FROM generate_series(1,30) g`, [k, neu.id]);
  const t = await tokenFuer(neu.id);
  const r = await api('POST', `/mesajlar/konusma/${k}/mesaj`, { token: t, body: { metin: 'noch eine (Test)' } });
  assert.strictEqual(r.status, 429); assert.strictEqual(r.body.limit, 'mesaj');
  assert.ok((await q("SELECT 1 FROM risk_bayraklari WHERE kullanici_id=$1 AND tip='limit'", [neu.id])).rows.length);
  // dasselbe Konto 8 Tage alt → frei
  await q("UPDATE users SET created_at=NOW()-INTERVAL '8 days' WHERE id=$1", [neu.id]);
  assert.strictEqual((await api('POST', `/mesajlar/konusma/${k}/mesaj`, { token: t, body: { metin: 'jetzt geht es (Test)' } })).status, 200);
});

// Je Lauf ein eigenes Motiv (Lage/Größe/Farbe zufällig): Reste früherer Läufe mit demselben Bild (z. B. İlanlar 824/825)
// würden sonst schon das erste Foto als foto_tekrar markieren (Fix 3, 09.12.2026).
async function testFoto() {
  const z = (n) => Math.floor(Math.random() * n);
  const x = 100 + z(700), y = 100 + z(500), w = 300 + z(500), h = 200 + z(400);
  const farbe = '#' + [z(200), z(200), z(200)].map((c) => c.toString(16).padStart(2, '0')).join('');
  return sharp({ create: { width: 1600, height: 1200, channels: 3, background: farbe } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e63946"/><circle cx="${1500 - x}" cy="${1100 - y}" r="${80 + z(150)}" fill="#f1faee"/><text x="800" y="650" font-size="140" text-anchor="middle" fill="#fff">G3 ${Date.now()}</text></svg>`) }])
    .jpeg({ quality: 88 }).toBuffer();
}
async function fotoIlan(uid, foto) {
  const token = await tokenFuer(uid);
  const kat = (await q("SELECT id FROM kategoriler WHERE slug='antika'")).rows[0].id;
  const f = new FormData();
  for (const [k, v] of Object.entries({ baslik: 'Test Foto Tekrar zzzz', aciklama: 'Automatischer Test doppelter Fotos, wird sofort gelöscht.', fiyat: '100',
    kategori_id: String(kat), sehir: 'Aksaray', ilce: 'Merkez', durum: 'kullanilmis' })) f.append(k, v);
  f.append('fotograflar', new Blob([foto], { type: 'image/jpeg' }), 'foto.jpg');
  const r = await api('POST', '/ilanlar', { token, form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  angelegt.push([r.body.ilan.uuid, uid]);
  return r.body.ilan;
}

test('Doppelte Fotos: gleiches Bild auf zweitem Konto → foto_tekrar; Hash gespeichert', async () => {
  zurueck.push(await tcSicher(TESTKONTO), await tcSicher(SATICI));
  const foto = await testFoto();
  const a = await fotoIlan(TESTKONTO, foto);
  const f1 = (await q('SELECT sha256, dhash FROM ilan_fotograflar WHERE ilan_id=$1', [a.id])).rows[0];
  assert.match(f1.sha256, /^[0-9a-f]{64}$/); assert.match(f1.dhash, /^[0-9a-f]{16}$/);
  assert.strictEqual((await q("SELECT count(*)::int c FROM risk_bayraklari WHERE ilan_id=$1", [a.id])).rows[0].c, 0);
  const b = await fotoIlan(SATICI, foto);
  const r = (await q("SELECT kullanici_id, tip FROM risk_bayraklari WHERE ilan_id=$1", [b.id])).rows;
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].kullanici_id, SATICI); assert.strictEqual(r[0].tip, 'foto_tekrar');
});

test('Admin: Riskli Hesaplar listet Signale, Ayrıntı, incelendi nur mit Sebep', async () => {
  const t = await adminGiris();
  const l = await adminApi('GET', '/riskli-hesaplar?test=1', { token: t });
  assert.strictEqual(l.status, 200);
  const s = l.body.find((x) => x.id === SATICI);
  assert.ok(s && s.dol_sikayet >= 1 && s.foto_tekrar >= 1 && s.tehlikeli_mesaj >= 1 && s.puan > 0);
  const d = await adminApi('GET', `/riskli-hesaplar/${SATICI}`, { token: t });
  assert.strictEqual(d.status, 200);
  assert.ok(d.body.bayraklar.some((x) => x.tip === 'foto_tekrar'));
  assert.ok(d.body.mesajlar.length >= 1 && d.body.sikayetler.length >= 1);
  assert.strictEqual((await adminApi('PATCH', `/riskli-hesaplar/${SATICI}/cozuldu`, { token: t, body: {} })).status, 400);
  const c = await adminApi('PATCH', `/riskli-hesaplar/${SATICI}/cozuldu`, { token: t, body: { sebep: 'Test: incelendi' } });
  assert.strictEqual(c.status, 200); assert.ok(c.body.kapatilan >= 1);
  assert.ok((await q("SELECT 1 FROM admin_log WHERE olay='risk.incelendi' AND hedef_id::text=$1", [String(SATICI)])).rows.length);
  await adminApi('POST', '/cikis', { token: t });
});
