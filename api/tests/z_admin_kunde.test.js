// Stufe C2 (07, 02.12.2026): KPI-Dashboard, keine Vorabprüfung, Riskli İlanlar, Gizle/Göster,
// Şikayet nur markieren, Hinweise an Kunden, Sperrgrund erst nach Passwort, Sichtbarkeit parked.
// Nur Testkonten (Elif Koç 78 = Verkäuferin, Ayşe 71) und Test-Admins (test_verisi). Nie users.id=1.
// Alles Angelegte wird wieder entfernt.
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { api, tokenFuer, adminApi, q, pool, testAdminOturum, testAdminAufraeumen, kimlikSicher } = require('./_hilfe');

const UP = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const SRC = path.join(__dirname, '..', 'src');
const TITEL = 'TEST-C2 Riskli Agent bitte ignorieren';

// Fix 3: über _hilfe.testAdminOturum (merkt Vorher-Zustand und eigene Sitzung)
async function sitzung(email) { const s = await testAdminOturum(email); return { id: s.id, rolId: s.rolId, token: s.token }; }

let SUP, DES, MUH, SATICI, MUSTERI_NO, ilan, maxBildirim, maxUyari, kimlikZurueck;
const angelegt = [];   // uuids aus POST /ilanlar

test.before(async () => {
  SUP = await sitzung('ui-test-admin@test.kapbeni.com');
  DES = await sitzung('destek-test@test.kapbeni.com');
  MUH = await sitzung('muhasebe-test@test.kapbeni.com');
  const u = (await q("SELECT id, musteri_no FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0];
  SATICI = u.id; MUSTERI_NO = u.musteri_no;
  assert.ok(SATICI && SATICI !== 1);
  // Kimlik-Pflicht (Paket 26-K): Elif und Ayşe (71, Şikayet) für den Lauf geprüft, danach exakt zurück
  kimlikZurueck = await kimlikSicher([SATICI, 71]);
  maxBildirim = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  maxUyari = (await q('SELECT coalesce(max(id),0)::int m FROM kullanici_uyarilar')).rows[0].m;
  ilan = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,ai_score,ai_karar,ai_not)
    VALUES($1,3,$2,'Riskli-Test, wird sofort entfernt.',900,'kullanilmis','aktif','İstanbul','Kadıköy',12,'reddedildi','Test: düşük güven')
    RETURNING id, uuid`, [SATICI, TITEL])).rows[0];
});

test.after(async () => {
  try {
    const tok = await tokenFuer(SATICI);
    for (const uuid of angelegt) {
      await api('DELETE', `/ilanlar/${uuid}`, { token: tok });
      await q('DELETE FROM medya_isleri WHERE ilan_uuid=$1', [uuid]);
      const a = (await q('DELETE FROM ilan_arsiv WHERE ilan_uuid=$1 RETURNING musteri_no', [uuid])).rows[0];
      if (a?.musteri_no) fs.rmSync(path.join(UP, 'archiv', a.musteri_no, uuid), { recursive: true, force: true });
      await q("DELETE FROM musteri_olaylari WHERE hedef_id=$1", [uuid]);
      await q("DELETE FROM audit_log WHERE detay::text LIKE $1", ['%' + uuid + '%']);
    }
    await q('DELETE FROM sikayet WHERE ilan_uuid=$1', [ilan.uuid]);
    await q("DELETE FROM musteri_olaylari WHERE hedef_id=$1", [ilan.uuid]);
    await q('DELETE FROM ilanlar WHERE id=$1', [ilan.id]);
    await q('DELETE FROM bildirimler WHERE user_id=$1 AND id>$2', [SATICI, maxBildirim]);
    await q('DELETE FROM kullanici_uyarilar WHERE kullanici_id=$1 AND id>$2', [SATICI, maxUyari]);
  } finally {
    if (kimlikZurueck) await kimlikZurueck().catch((e) => console.error('kimlikZurueck', e.message));
    await testAdminAufraeumen();   // Fix 3: nur eigene Sitzungen zu, nur selbst aktivierte Test-Admins zurück
    await pool.end();
  }
});

test('KPI-Dashboard: Kacheln je Recht, Suchbegriffe aus arama_log', async () => {
  const s = await adminApi('GET', '/dashboard/kpi?gun=30', { token: SUP.token });
  assert.strictEqual(s.status, 200);
  for (const k of ['musteriler', 'kimlik', 'ilan_durum', 'ilan_kategori', 'arama_top', 'arama_sifir', 'personel', 'kayit_gunluk'])
    assert.ok(s.body[k] != null, 'fehlt: ' + k);
  assert.strictEqual(s.body.kayit_gunluk.length, 30);
  // Seit v1.56.0 zählen Test-İlanlar mit nur KI-Markierung nicht mehr in riskli_ilan (eigener Block) → nur Typ prüfen
  assert.ok(typeof s.body.riskli_ilan === 'number' && s.body.riskli_ilan >= 0);
  const m = await adminApi('GET', '/dashboard/kpi?gun=7', { token: MUH.token });
  assert.strictEqual(m.status, 200);
  assert.strictEqual(m.body.ilan_durum, undefined, 'Muhasebe ohne ilanlar:oku');
  assert.strictEqual(m.body.arama_top, undefined);
  assert.strictEqual(m.body.sikayet_acik, undefined);
  assert.ok(m.body.musteriler, 'Muhasebe hat musteriler:oku');
  const kaputt = await adminApi('GET', "/dashboard/kpi?gun=1;DROP", { token: SUP.token });
  assert.strictEqual(kaputt.body.gun, 7, 'nur Whitelist-Zeiträume');
});

test('Keine Vorabprüfung: neues İlan sofort aktif und öffentlich', async () => {
  const src = fs.readFileSync(path.join(SRC, 'routes', 'ilanlar.js'), 'utf8');
  // Seit Paket 26-K: aktif sofort für geprüfte Kimlik, sonst „kimlik_bekliyor“ – nie eine Vorab-Moderation
  assert.match(src, /const ilan_durum = kimlikBekleme\.dogrulandiMi\(req\.user\) \? 'aktif' : 'kimlik_bekliyor';/);
  assert.ok(!/ilan_durum = 'moderasyonda'/.test(src), 'keine Vorabprüfung');
  assert.ok(!/incelemeye alındı/.test(src), 'kein „incelemeye alındı“ mehr');
  const tok = await tokenFuer(SATICI);
  const f = new FormData();
  for (const [k, v] of Object.entries({ baslik: 'TEST-C2 Sofort online', aciklama: 'Automatischer Test, wird sofort gelöscht.', fiyat: '250',
    kategori_id: '3', sehir: 'İstanbul', ilce: 'Kadıköy', durum: 'kullanilmis' })) f.append(k, v);
  f.append('fotograflar', new Blob([await sharp({ create: { width: 600, height: 400, channels: 3, background: '#457b9d' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'x.jpg');
  const r = await api('POST', '/ilanlar', { token: tok, form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  angelegt.push(r.body.ilan.uuid);
  assert.strictEqual(r.body.ilan.ilan_durum, 'aktif');
  assert.strictEqual(r.body.mesaj, 'İlanınız yayında!');
  assert.strictEqual(r.body.ai_sonuc, undefined, 'KI-Ergebnis geht nicht an den Kunden');
  assert.strictEqual((await api('GET', `/ilanlar/${r.body.ilan.uuid}`)).status, 200, 'öffentlich erreichbar');
});

test('Riskli İlanlar: Liste, Rechte, Gizle → unsichtbar + Hinweis, Göster, Sorun yok', async () => {
  let r = await adminApi('GET', '/riskli-ilanlar', { token: DES.token });
  assert.strictEqual(r.status, 200);
  // Seit v1.56.0 stehen Test-İlanlar mit KI-Markierung im eigenen Block `test` statt in `riskli`
  assert.ok([...r.body.riskli, ...(r.body.test || [])].some((x) => x.uuid === ilan.uuid), 'Test-İlan in der Liste');
  assert.ok(Array.isArray(r.body.bekleyen));
  assert.strictEqual((await adminApi('GET', '/riskli-ilanlar', { token: MUH.token })).status, 403);
  assert.strictEqual((await adminApi('POST', `/ilanlar/${ilan.uuid}/gizle`, { token: MUH.token, body: { sebep: 'x' } })).status, 403);
  assert.strictEqual((await adminApi('POST', `/ilanlar/${ilan.uuid}/gizle`, { token: DES.token, body: {} })).status, 400, 'Sebep Pflicht');
  assert.strictEqual((await adminApi('POST', '/ilanlar/kein-uuid/gizle', { token: DES.token, body: { sebep: 'x' } })).status, 404);

  r = await adminApi('POST', `/ilanlar/${ilan.uuid}/gizle`, { token: DES.token, body: { sebep: 'Test: kurallara aykırı' } });
  assert.strictEqual(r.status, 200);
  const z = (await q('SELECT ilan_durum, gizli_oncesi_durum, gizli_sebep FROM ilanlar WHERE id=$1', [ilan.id])).rows[0];
  assert.deepStrictEqual([z.ilan_durum, z.gizli_oncesi_durum], ['gizli', 'aktif']);
  assert.strictEqual((await api('GET', `/ilanlar/${ilan.uuid}`)).status, 404, 'öffentlich weg');
  const tok = await tokenFuer(SATICI);
  assert.strictEqual((await api('GET', `/ilanlar/${ilan.uuid}`, { token: tok })).status, 200, 'Eigentümer sieht es');
  assert.strictEqual((await api('PUT', `/ilanlar/${ilan.id}/yeniden`, { token: tok })).status, 404, 'Eigentümer kann gizli nicht selbst freischalten');
  assert.strictEqual((await api('POST', `/ilanlar/${ilan.uuid}/uzat`, { token: tok })).status, 409);
  const b = (await q("SELECT * FROM bildirimler WHERE user_id=$1 AND id>$2 AND kaynak_id=$3", [SATICI, maxBildirim, ilan.id])).rows;
  assert.ok(b.some((x) => /kaldırıldı/.test(x.baslik) && /kurallara aykırı/.test(x.icerik)), 'Hinweis an den Eigentümer');
  const log = (await q("SELECT count(*)::int n FROM admin_log WHERE olay='ilan.gizle' AND hedef_id=$1", [ilan.uuid])).rows[0].n;
  assert.strictEqual(log, 1);
  r = await adminApi('GET', '/riskli-ilanlar', { token: SUP.token });
  assert.ok(r.body.gizli.some((x) => x.uuid === ilan.uuid) && !r.body.riskli.some((x) => x.uuid === ilan.uuid));

  r = await adminApi('POST', `/ilanlar/${ilan.uuid}/goster`, { token: SUP.token });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.ilan_durum, 'aktif');
  assert.strictEqual((await api('GET', `/ilanlar/${ilan.uuid}`)).status, 200);
  assert.strictEqual((await adminApi('POST', `/ilanlar/${ilan.uuid}/goster`, { token: SUP.token })).status, 409);

  // Göster setzt admin_kontrol_at → nicht mehr riskant. Für „Sorun yok“ wieder markieren.
  await q("UPDATE ilanlar SET admin_kontrol_at=NULL, ai_karar='reddedildi' WHERE id=$1", [ilan.id]);
  r = await adminApi('POST', `/ilanlar/${ilan.uuid}/sorun-yok`, { token: DES.token });
  assert.strictEqual(r.status, 200);
  r = await adminApi('GET', '/riskli-ilanlar', { token: SUP.token });
  assert.ok(!r.body.riskli.some((x) => x.uuid === ilan.uuid), 'nach „Sorun yok“ nicht mehr in der Liste');
});

test('Şikayet: nur markieren (keine Auto-Sperre), PATCH mit Whitelist und optional Gizle', async () => {
  const src = fs.readFileSync(path.join(SRC, 'routes', 'sikayet.js'), 'utf8');
  assert.ok(!/UPDATE ilanlar SET yayin_durum='askida'/.test(src), 'keine Auto-Sperre');
  assert.ok(!/subject: 'İlanınız Askıya/.test(src), 'keine „askıya alındı“-Mail');
  const s = (await q(`INSERT INTO sikayet(ilan_uuid, sikayet_eden, sikayet_tipi, aciklama) VALUES($1,71,'diger','Test C2') RETURNING id`, [ilan.uuid])).rows[0];
  await q('UPDATE ilanlar SET admin_kontrol_at=NULL WHERE id=$1', [ilan.id]);
  let r = await adminApi('GET', '/riskli-ilanlar', { token: SUP.token });
  // Test-İlanlar stehen seit v1.56.0 ggf. im Block `test`
  assert.ok([...r.body.riskli, ...(r.body.test || [])].find((x) => x.uuid === ilan.uuid)?.sikayet_acik === 1, 'offene Şikayet markiert das İlan');
  assert.strictEqual((await adminApi('PATCH', `/ilan-sikayet/${s.id}`, { token: DES.token, body: { durum: 'x; drop' } })).status, 400);
  assert.strictEqual((await adminApi('PATCH', '/ilan-sikayet/abc', { token: DES.token, body: { durum: 'incelendi' } })).status, 400);
  assert.strictEqual((await adminApi('PATCH', `/ilan-sikayet/${s.id}`, { token: MUH.token, body: { durum: 'incelendi' } })).status, 403);
  r = await adminApi('PATCH', `/ilan-sikayet/${s.id}`, { token: DES.token, body: { durum: 'incelendi', gizle_sebep: 'Test: şikayet haklı' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await q('SELECT durum FROM sikayet WHERE id=$1', [s.id])).rows[0].durum, 'incelendi');
  assert.strictEqual((await q('SELECT ilan_durum FROM ilanlar WHERE id=$1', [ilan.id])).rows[0].ilan_durum, 'gizli');
  await adminApi('POST', `/ilanlar/${ilan.uuid}/goster`, { token: SUP.token });
});

test('Hinweis an Kunden: Uyarı → kullanici_uyarilar + Bildirim, Liste in der Akte', async () => {
  assert.strictEqual((await adminApi('POST', `/musteriler/${MUSTERI_NO}/uyari`, { token: DES.token, body: { neden: 'x' } })).status, 403, 'Destek: musteriler nur oku');
  assert.strictEqual((await adminApi('POST', `/musteriler/${MUSTERI_NO}/uyari`, { token: SUP.token, body: { neden: '' } })).status, 400);
  const r = await adminApi('POST', `/musteriler/${MUSTERI_NO}/uyari`, { token: SUP.token, body: { neden: 'Test: lütfen ilan fotoğraflarını güncelleyin.' } });
  assert.strictEqual(r.status, 200);
  const l = await adminApi('GET', `/musteriler/${MUSTERI_NO}/uyarilar`, { token: DES.token });
  assert.strictEqual(l.status, 200);
  assert.ok(l.body.uyarilar.some((x) => /fotoğraflarını/.test(x.neden) && x.tip === 'uyari'));
  const b = (await q("SELECT count(*)::int n FROM bildirimler WHERE user_id=$1 AND id>$2 AND tip='admin_uyari'", [SATICI, maxBildirim])).rows[0].n;
  assert.strictEqual(b, 1);
});

test('Login: Sperrgrund erst nach richtigem Passwort; parked-Konten wie askida unsichtbar', async () => {
  const r = await api('POST', '/auth/giris', { testHost: true, body: { email: 'burak.sahin@test.kapbeni.com', password: 'falsch-' + Date.now() } });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.sebep, undefined, 'kein Sperrgrund ohne Passwort');
  const oe = fs.readFileSync(path.join(SRC, 'lib', 'oeffentlich.js'), 'utf8');
  assert.match(oe, /'parked'/);
  const { oeffentlichSql } = require('../src/lib/oeffentlich');
  const n = (await q(`SELECT count(*)::int n FROM ilanlar i JOIN users u ON u.id=i.user_id WHERE u.durum='parked' AND ${oeffentlichSql('i')}`)).rows[0].n;
  assert.strictEqual(n, 0, 'keine öffentlichen İlanlar geparkter Konten');
});

test('Kimlik-Übersicht: nur Maske, kein Hash', async () => {
  const r = await adminApi('GET', '/kimlik?durum=kayitli', { token: DES.token });
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.kullanicilar.length >= 1);
  const t = JSON.stringify(r.body);
  assert.ok(!/tc_no_hash/.test(t) && !/[0-9a-f]{64}/.test(t), 'kein Hash in der Antwort');
  assert.strictEqual((await adminApi('GET', '/kimlik', { token: MUH.token })).status, 403);
});
