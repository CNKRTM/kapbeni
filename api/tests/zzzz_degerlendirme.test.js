// ════════════════════════════════════════════════════════════════════════════
//  Stufe G1 (09, 02.12.2026): Bewertungen Käufer <-> Verkäufer.
//  Berechtigung nur nach echter Interaktion, eine Bewertung je İlan und Paar,
//  einmal antworten, Şikayet, Durchschnitt in users.*_puan_*, Satıldı mit
//  Käuferauswahl, Admin gizle/göster. Nur Testkonten, nie users.id=1;
//  alles Angelegte wird entfernt (admin_log bleibt als Protokoll stehen).
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const { api, tokenFuer, q, pool, adminApi, adminGiris, kimlikSicher } = require('./_hilfe');

const KAEUFER = 71;   // Ayşe Yılmaz (Seed-Testkunde)
const FREMD = 72;     // Testkonto ohne Interaktion
let kimlikZurueck, SATICI, ilan, satUuid, kaeuferUuid, maxBildirim, adminWarAktiv;

test.before(async () => {
  SATICI = (await q("SELECT id FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0].id;
  assert.ok(SATICI && SATICI !== 1);
  const u = (await q('SELECT id, uuid, test_verisi FROM users WHERE id = ANY($1)', [[SATICI, KAEUFER, FREMD]])).rows;
  assert.ok(u.length === 3 && u.every((x) => x.test_verisi));
  satUuid = u.find((x) => x.id === SATICI).uuid;
  kaeuferUuid = u.find((x) => x.id === KAEUFER).uuid;
  maxBildirim = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  // Kimlik-Pflicht (Paket 26-K): bleibt bestehen; Testkonten gelten nur für diesen Lauf als geprüft (wie Admin „test-dogrula“)
  kimlikZurueck = await kimlikSicher([SATICI, KAEUFER, FREMD]);
  ilan = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik)
    VALUES($1,3,'Test Değerlendirme zzzz','Bewertungs-Test, wird sofort entfernt.',900,'kullanilmis','aktif','İstanbul','Kadıköy',true,true)
    RETURNING id, uuid`, [SATICI])).rows[0];
  adminWarAktiv = (await q('SELECT aktif FROM admin_users WHERE id=3 AND test_verisi')).rows[0]?.aktif;
  await q('UPDATE admin_users SET aktif=true WHERE id=3 AND test_verisi');
});

test.after(async () => {
  try {
    const d = (await q('SELECT id FROM degerlendirmeler WHERE ilan_id=$1', [ilan.id])).rows.map((r) => r.id);
    if (d.length) {
      await q("DELETE FROM musteri_olaylari WHERE olay='degerlendirme' AND hedef_id = ANY($1)", [d.map(String)]);
      await q("DELETE FROM audit_log WHERE hedef_tip='degerlendirme' AND hedef_id::text = ANY($1)", [d.map(String)]).catch(() => {});
      await q('DELETE FROM degerlendirmeler WHERE id = ANY($1)', [d]);
    }
    const k = (await q('SELECT id FROM konusmalar WHERE ilan_id=$1', [ilan.id])).rows.map((r) => r.id);
    if (k.length) {
      const m = (await q('SELECT id FROM mesajlar WHERE konusma_id = ANY($1)', [k])).rows.map((r) => String(r.id));
      await q("DELETE FROM musteri_olaylari WHERE olay='mesaj' AND hedef_id = ANY($1)", [m]);
      await q('DELETE FROM mesajlar WHERE konusma_id = ANY($1)', [k]);
      await q('DELETE FROM konusmalar WHERE id = ANY($1)', [k]);
    }
    await q("DELETE FROM musteri_olaylari WHERE olay='ilan_satildi' AND user_id=$1 AND hedef_id=$2", [SATICI, String(ilan.id)]).catch(() => {});
    // Satış kaydı dieses Testinserats (seit Paket B von Satıldı angelegt), sonst bleibt er mit ilan_id=NULL stehen
    await q('DELETE FROM satis_kayitlari WHERE ilan_id=$1 AND satici_id=$2', [ilan.id, SATICI]).catch((e) => console.error('satis_kayitlari:', e.message));
    await q("DELETE FROM audit_log WHERE hedef_tip='ilan' AND hedef_id::text=$1::text AND olay LIKE 'ilan.%'", [ilan.id]).catch(() => {});
    await q('DELETE FROM bildirimler WHERE user_id = ANY($1) AND id>$2', [[SATICI, KAEUFER, FREMD], maxBildirim]);
    await require('../src/lib/meiliSync').deleteListing(String(ilan.uuid)).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [ilan.id, SATICI]);
    const dg = require('../src/lib/degerlendirme');
    for (const id of [SATICI, KAEUFER]) await dg.puanGuncelle(id).catch(() => {});
    if (!adminWarAktiv) await q('UPDATE admin_users SET aktif=false WHERE id=3 AND test_verisi');
  } finally {
    if (kimlikZurueck) await kimlikZurueck().catch((e) => console.error('kimlik zurück:', e.message));
    await pool.end();
  }
});

let dgId;

test('ohne Interaktion: 403, kein Eintrag in Bekleyen', async () => {
  const tk = await tokenFuer(KAEUFER), tf = await tokenFuer(FREMD);
  const r = await api('POST', '/degerlendirme', { token: tk, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: satUuid, puan: 5 } });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.body.uygun_degil, true);
  const b = (await api('GET', '/degerlendirme/bekleyen', { token: tf })).body.bekleyen;
  assert.ok(!b.some((x) => x.ilan_uuid === ilan.uuid));
  // Selbstbewertung und ungültiger Puan
  const ts = await tokenFuer(SATICI);
  assert.strictEqual((await api('POST', '/degerlendirme', { token: ts, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: satUuid, puan: 4 } })).status, 400);
  assert.strictEqual((await api('POST', '/degerlendirme', { token: tk, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: satUuid, puan: 6 } })).status, 400);
});

test('nur eine Seite schreibt: noch nicht berechtigt; beide Seiten: berechtigt', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  const k = await api('POST', '/mesajlar/konusma', { token: tk, body: { ilan_uuid: ilan.uuid } });
  assert.strictEqual(k.status, 200);
  await api('POST', `/mesajlar/konusma/${k.body.id}/mesaj`, { token: tk, body: { metin: 'Merhaba, ürün duruyor mu? (Test)' } });
  let b = (await api('GET', '/degerlendirme/bekleyen', { token: tk })).body.bekleyen;
  assert.ok(!b.some((x) => x.ilan_uuid === ilan.uuid), 'einseitige Nachricht reicht nicht');
  await api('POST', `/mesajlar/konusma/${k.body.id}/mesaj`, { token: ts, body: { metin: 'Evet, duruyor. (Test)' } });
  b = (await api('GET', '/degerlendirme/bekleyen', { token: tk })).body.bekleyen;
  const e = b.find((x) => x.ilan_uuid === ilan.uuid);
  assert.ok(e, 'Käufer sieht die Bewertung als offen');
  assert.strictEqual(e.karsi_rol, 'satici');
  assert.strictEqual(e.karsi_id, satUuid);
  assert.strictEqual(e.kaynak, 'mesaj');
  const bs = (await api('GET', '/degerlendirme/bekleyen', { token: ts })).body.bekleyen;
  const es = bs.find((x) => x.ilan_uuid === ilan.uuid);
  assert.ok(es && es.karsi_rol === 'alici' && es.karsi_id === kaeuferUuid);
});

test('Satıldı: Käufer nur aus den Kandidaten, Satış kaydı (kaynak „satis“)', async () => {
  const ts = await tokenFuer(SATICI), tk = await tokenFuer(KAEUFER);
  const a = await api('GET', `/ilanlar/${ilan.uuid}/alici-adaylari`, { token: ts });
  assert.strictEqual(a.status, 200);
  assert.ok(a.body.adaylar.some((x) => x.id === kaeuferUuid));
  assert.strictEqual((await api('GET', `/ilanlar/${ilan.uuid}/alici-adaylari`, { token: tk })).status, 404);
  const fremdUuid = (await q('SELECT uuid FROM users WHERE id=$1', [FREMD])).rows[0].uuid;
  assert.strictEqual((await api('PUT', `/ilanlar/${ilan.uuid}/satildi`, { token: ts, body: { alici_id: fremdUuid } })).status, 400);
  const s = await api('PUT', `/ilanlar/${ilan.uuid}/satildi`, { token: ts, body: { alici_id: kaeuferUuid } });
  assert.strictEqual(s.status, 200);
  assert.strictEqual(s.body.alici_secildi, true);
  const row = (await q('SELECT ilan_durum, alici_id, satildi_at FROM ilanlar WHERE id=$1', [ilan.id])).rows[0];
  assert.strictEqual(row.ilan_durum, 'satildi');
  assert.strictEqual(row.alici_id, KAEUFER);
  assert.ok(row.satildi_at);
  const e = (await api('GET', '/degerlendirme/bekleyen', { token: tk })).body.bekleyen.find((x) => x.ilan_uuid === ilan.uuid);
  // Seit Paket B (v1.78) legt Satıldı mit Käufer einen Satış kaydı an; der hat Vorrang (kaynak 'satis')
  assert.strictEqual(e.kaynak, 'satis');
  const sk = (await q('SELECT kaynak, durum, alici_id FROM satis_kayitlari WHERE ilan_id=$1', [ilan.id])).rows;
  assert.ok(sk.length === 1 && sk[0].durum === 'onaylandi' && sk[0].alici_id === KAEUFER);
  // Seit Paket B kommt der Hinweis als Bildirim-Typ 'satis' („Satıcıyı değerlendirebilirsin“)
  const bil = (await q("SELECT baslik, link FROM bildirimler WHERE user_id=$1 AND id>$2 AND tip='satis'", [KAEUFER, maxBildirim])).rows;
  assert.ok(bil.length >= 1, 'Käufer bekommt den Hinweis zum Bewerten');
  assert.strictEqual(bil[0].link, '/#/panel/degerlendirmeler');
});

test('Bewerten, doppelt 409, Durchschnitt, Profil, Antwort einmal', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  const r = await api('POST', '/degerlendirme', { token: tk, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: satUuid, puan: 4, yorum: 'İletişim hızlıydı, ürün anlatıldığı gibi. (Test)' } });
  assert.strictEqual(r.status, 201);
  dgId = r.body.id;
  // Fix-2 Punkt 6: zweite Bewertung desselben Paars zum selben İlan → 409 (Dialog zeigt „schon bewertet“)
  const dop = await api('POST', '/degerlendirme', { token: tk, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: satUuid, puan: 1 } });
  assert.strictEqual(dop.status, 409);
  assert.match(String(dop.body.hata), /zaten değerlendirdiniz/);
  assert.strictEqual((await q('SELECT count(*)::int c FROM degerlendirmeler WHERE ilan_id=$1 AND degerlendiren=$2', [ilan.id, KAEUFER])).rows[0].c, 1);
  // Paket B: gegenseitig + blind – bis die Gegenseite bewertet, bleibt die Bewertung 'bekliyor' und zählt nicht
  assert.strictEqual(r.body.gorunur, false);
  assert.strictEqual((await q('SELECT durum FROM degerlendirmeler WHERE id=$1', [dgId])).rows[0].durum, 'bekliyor');
  const sv = (await q('SELECT satici_puan_say FROM users WHERE id=$1', [SATICI])).rows[0].satici_puan_say;
  // Gegenrichtung: Verkäufer bewertet Käufer als alıcı → beide 'yayinda'
  const r2 = await api('POST', '/degerlendirme', { token: ts, body: { ilan_uuid: ilan.uuid, degerlendirilen_id: kaeuferUuid, puan: 5 } });
  assert.strictEqual(r2.status, 201);
  assert.strictEqual(r2.body.gorunur, true);
  assert.strictEqual((await q('SELECT durum FROM degerlendirmeler WHERE id=$1', [dgId])).rows[0].durum, 'yayinda');
  const u = (await q('SELECT satici_puan_ort, satici_puan_say FROM users WHERE id=$1', [SATICI])).rows[0];
  assert.ok(u.satici_puan_say === sv + 1 && Number(u.satici_puan_ort) > 0);
  const ku = (await q('SELECT alici_puan_say FROM users WHERE id=$1', [KAEUFER])).rows[0];
  assert.ok(ku.alici_puan_say >= 1);
  // Bekleyen ist leer für dieses İlan
  assert.ok(!(await api('GET', '/degerlendirme/bekleyen', { token: tk })).body.bekleyen.some((x) => x.ilan_uuid === ilan.uuid));
  // Öffentliches Profil + Liste
  const p = (await api('GET', `/degerlendirme/kullanici/${satUuid}?rol=satici`)).body;
  assert.ok(p.ozet.satici.say >= 1);
  const z = p.degerlendirmeler.find((x) => x.id === dgId);
  assert.ok(z && z.puan === 4 && z.rol === 'satici');
  assert.ok(!('degerlendiren' in z) || typeof z.degerlendiren !== 'number', 'keine internen user.id');
  // Verdiklerim / Aldıklarım
  assert.ok((await api('GET', '/degerlendirme/benim?tur=verdiklerim', { token: tk })).body.degerlendirmeler.some((x) => x.id === dgId));
  assert.ok((await api('GET', '/degerlendirme/benim?tur=aldiklarim', { token: ts })).body.degerlendirmeler.some((x) => x.id === dgId));
  // Antwort: nur Bewerteter, nur einmal
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/cevap`, { token: tk, body: { cevap: 'x' } })).status, 409);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/cevap`, { token: ts, body: { cevap: 'Teşekkürler! (Test)' } })).status, 200);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/cevap`, { token: ts, body: { cevap: 'nochmal' } })).status, 409);
  // Detail-API liefert Puan des Verkäufers, aber keine alici_id
  const det = (await api('GET', `/ilanlar/${ilan.uuid}`, { token: ts })).body;
  assert.ok(!('alici_id' in det));
});

test('Şikayet: nicht eigene, einmal, Zähler', async () => {
  const tk = await tokenFuer(KAEUFER), ts = await tokenFuer(SATICI);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/sikayet`, { token: tk, body: { neden: 'hakaret' } })).status, 400);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/sikayet`, { token: ts, body: { neden: 'quatsch' } })).status, 400);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/sikayet`, { token: ts, body: { neden: 'yanlis_bilgi', aciklama: 'Test' } })).status, 201);
  assert.strictEqual((await api('POST', `/degerlendirme/${dgId}/sikayet`, { token: ts, body: { neden: 'hakaret' } })).status, 409);
  assert.strictEqual((await q('SELECT sikayet_sayisi FROM degerlendirmeler WHERE id=$1', [dgId])).rows[0].sikayet_sayisi, 1);
});

test('Admin: Liste/Filter, gizle nur mit Sebep, Puan neu, göster', async () => {
  const t = await adminGiris();
  const l = await adminApi('GET', '/degerlendirme?sikayetli=1&test=1', { token: t });
  assert.strictEqual(l.status, 200);
  assert.ok(l.body.degerlendirmeler.some((x) => x.id === dgId));
  const s = await adminApi('GET', `/degerlendirme/${dgId}/sikayetler`, { token: t });
  assert.strictEqual(s.status, 200);
  assert.strictEqual(s.body.length, 1);
  assert.strictEqual((await adminApi('PATCH', `/degerlendirme/${dgId}`, { token: t, body: { durum: 'gizli' } })).status, 400);
  assert.strictEqual((await adminApi('PATCH', '/degerlendirme/abc', { token: t, body: { durum: 'gizli', sebep: 'x' } })).status, 404);
  const vorher = (await q('SELECT satici_puan_say FROM users WHERE id=$1', [SATICI])).rows[0].satici_puan_say;
  assert.strictEqual((await adminApi('PATCH', `/degerlendirme/${dgId}`, { token: t, body: { durum: 'gizli', sebep: 'Test: gizleme' } })).status, 200);
  const d = (await q('SELECT durum, gizli_sebep FROM degerlendirmeler WHERE id=$1', [dgId])).rows[0];
  assert.strictEqual(d.durum, 'gizli');
  assert.strictEqual((await q('SELECT satici_puan_say FROM users WHERE id=$1', [SATICI])).rows[0].satici_puan_say, vorher - 1);
  assert.strictEqual((await q("SELECT durum FROM degerlendirme_sikayetleri WHERE degerlendirme_id=$1", [dgId])).rows[0].durum, 'incelendi');
  assert.ok((await q("SELECT 1 FROM admin_log WHERE olay='degerlendirme.gizle' AND hedef_id::text=$1", [String(dgId)])).rows.length);
  // öffentlich nicht mehr sichtbar
  const p = (await api('GET', `/degerlendirme/kullanici/${satUuid}`)).body;
  assert.ok(!p.degerlendirmeler.some((x) => x.id === dgId));
  assert.strictEqual((await adminApi('PATCH', `/degerlendirme/${dgId}`, { token: t, body: { durum: 'yayinda' } })).status, 200);
  assert.strictEqual((await q('SELECT satici_puan_say FROM users WHERE id=$1', [SATICI])).rows[0].satici_puan_say, vorher);
  await adminApi('POST', '/cikis', { token: t });
});
