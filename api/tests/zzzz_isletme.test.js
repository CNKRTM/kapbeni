// İşletme bilgilerini tamamla (v1.60): nur Kurumsal, İl/İlçe nur aus der Liste, Straße mit Nummer,
// Belgen (PDF/Bild, Inhalt geprüft, außerhalb /uploads), Löschen, Avatar 400 bei Nicht-Bild.
// Eigenes Testkonto (test_verisi), wird samt Dateien entfernt.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { api, tokenFuer, q, pool, BASIS, adminApi, adminGiris, ADMIN_BASIS, TEST_ADMIN_EMAIL, kimlikSicher } = require('./_hilfe');
let adminVorher;
const { BELGE_DIR } = require('../src/routes/isletme');

const MAIL = `isletme-${Date.now()}@test.kapbeni.com`;
let uid, tok, bireyselId;
test.before(async () => {
  uid = (await q(`INSERT INTO users(email,password_hash,ad,soyad,test_verisi,hesap_tipi,isletme_turu,firma_adi)
    VALUES($1,'!','İşletme','Test',true,'kurumsal','sirket','İşletme Test Ltd. Şti.') RETURNING id`, [MAIL])).rows[0].id;
  bireyselId = (await q(`INSERT INTO users(email,password_hash,ad,test_verisi) VALUES($1,'!','Bireysel Test',true) RETURNING id`, ['b-' + MAIL])).rows[0].id;
  // Kimlik-Pflicht (Paket 26-K): Belge-/Avatar-Upload braucht geprüfte Kimlik; eigenes Konto, wird am Ende gelöscht
  await kimlikSicher(uid);
  tok = await tokenFuer(uid);
});
test.after(async () => {
  await q('DELETE FROM musteri_belgeleri WHERE user_id=$1', [uid]);
  await q('DELETE FROM kurumsal_bilgi_gecmisi WHERE user_id=$1', [uid]);
  await q('DELETE FROM musteri_olaylari WHERE user_id = ANY($1)', [[uid, bireyselId]]);
  await q('DELETE FROM users WHERE id = ANY($1) AND test_verisi', [[uid, bireyselId]]);
  fs.rmSync(path.join(BELGE_DIR, String(uid)), { recursive: true, force: true });
  if (adminVorher === false) await q('UPDATE admin_users SET aktif=false WHERE email=$1 AND test_verisi', [TEST_ADMIN_EMAIL]);
  await pool.end();
});
const hoch = (tur, inhalt, name, typ) => { const f = new FormData(); f.append('dosya', new Blob([inhalt], { type: typ }), name); return api('POST', `/isletme/belge/${tur}`, { token: tok, form: f }); };

test('Nur Kurumsal; Eksik-Liste je İşletme türü', async () => {
  const b = await api('GET', '/isletme', { token: await tokenFuer(bireyselId) });
  assert.strictEqual(b.status, 403);
  const r = await api('GET', '/isletme', { token: tok });
  assert.strictEqual(r.status, 200);
  for (const e of ['il_ilce', 'adres', 'logo', 'mersis_no', 'imza_sirkuleri', 'ticaret_sicil']) assert.ok(r.body.eksik.includes(e), e);
});

test('Adres: İl/İlçe nur aus der Liste, Straße mit Nummer, MERSİS 16 Ziffern', async () => {
  let r = await api('PUT', '/isletme/adres', { token: tok, body: { il: 'Atlantis', ilce: 'Kadıköy', sokak: 'Moda Cad. No 5' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'il');
  r = await api('PUT', '/isletme/adres', { token: tok, body: { il: 'istanbul', ilce: 'Çankaya', sokak: 'Moda Cad. No 5' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'ilce');
  r = await api('PUT', '/isletme/adres', { token: tok, body: { il: 'İstanbul', ilce: 'Kadıköy', sokak: 'Moda Caddesi' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'sokak');
  r = await api('PUT', '/isletme/adres', { token: tok, body: { il: 'İstanbul', ilce: 'Kadıköy', sokak: 'Caferağa Mah. Moda Cad. No: 12', mersis_no: '123' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'mersis_no');
  r = await api('PUT', '/isletme/adres', { token: tok, body: { il: 'istanbul', ilce: 'kadıköy', sokak: 'Caferağa Mah. Moda Cad. No: 12', mersis_no: '0123456789012345' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.ticari_adres, 'Caferağa Mah. Moda Cad. No: 12, Kadıköy / İstanbul');
  const u = (await q('SELECT sehir, ilce, ticari_adres, mersis_no FROM users WHERE id=$1', [uid])).rows[0];
  assert.deepStrictEqual([u.sehir, u.ilce, u.mersis_no], ['İstanbul', 'Kadıköy', '0123456789012345']);
  const g = await api('GET', '/isletme', { token: tok });
  assert.strictEqual(g.body.sokak, 'Caferağa Mah. Moda Cad. No: 12');
  assert.ok(!g.body.eksik.includes('il_ilce') && !g.body.eksik.includes('adres') && !g.body.eksik.includes('mersis_no'));
});

test('Belgen: PDF und Bild ok, falscher Inhalt 400, Ersetzen, Löschen, nicht öffentlich', async () => {
  let r = await hoch('imza_sirkuleri', '%PDF-1.4\n%test\n', 'imza.pdf', 'application/pdf');
  assert.strictEqual(r.status, 201);
  const pfad1 = (await q('SELECT dosya_url FROM musteri_belgeleri WHERE id=$1', [r.body.belge.id])).rows[0].dosya_url;
  assert.ok(fs.existsSync(path.join(BELGE_DIR, pfad1)));
  assert.ok(!path.join(BELGE_DIR, pfad1).includes('/uploads/'), 'liegt außerhalb von /uploads');
  r = await hoch('ticaret_sicil', 'kein pdf', 'gazete.pdf', 'application/pdf');   // MIME gelogen
  assert.strictEqual(r.status, 400);
  r = await hoch('unbekannt', '%PDF-1.4', 'x.pdf', 'application/pdf');
  assert.strictEqual(r.status, 400);
  // Ersetzen: alte wartende Datei weg
  r = await hoch('imza_sirkuleri', '%PDF-1.4\n%neu\n', 'imza2.pdf', 'application/pdf');
  assert.strictEqual(r.status, 201);
  assert.ok(!fs.existsSync(path.join(BELGE_DIR, pfad1)), 'alte Datei ersetzt');
  assert.strictEqual((await q("SELECT count(*)::int c FROM musteri_belgeleri WHERE user_id=$1 AND tur='imza_sirkuleri'", [uid])).rows[0].c, 1);
  // Bild (1×1 PNG) wird neu kodiert
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  r = await hoch('ticaret_sicil', png, 'gazete.png', 'image/png');
  assert.strictEqual(r.status, 201);
  const g = await api('GET', '/isletme', { token: tok });
  assert.ok(!g.body.eksik.includes('imza_sirkuleri') && !g.body.eksik.includes('ticaret_sicil'));
  assert.ok(g.body.belgeler.every((b) => !('dosya_url' in b)), 'Pfad geht nicht an den Browser');
  // Admin: „Görüntüle“ über den Kurzzeit-Link (Route + Rechtezuordnung), manipuliertes Token → 403
  const no = (await q('SELECT musteri_no FROM users WHERE id=$1', [uid])).rows[0].musteri_no;
  // y_admin_rollen schaltet die Test-Admins am Ende ab → hier selbst einschalten, Zustand in after() zurück
  adminVorher = (await q('SELECT aktif FROM admin_users WHERE email=$1 AND test_verisi', [TEST_ADMIN_EMAIL])).rows[0]?.aktif;
  await q('UPDATE admin_users SET aktif=true WHERE email=$1 AND test_verisi', [TEST_ADMIN_EMAIL]);
  const at = await adminGiris();
  const ab = await adminApi('GET', `/musteriler/${no}/belgeler`, { token: at });
  assert.strictEqual(ab.status, 200);
  const imza = ab.body.belgeler.find((b) => b.tur === 'imza_sirkuleri');
  assert.ok(imza?.dosya_link && imza.dosya_url === true, 'Link statt Pfad');
  const dl = await fetch(`${ADMIN_BASIS}/${imza.dosya_link}`);
  assert.strictEqual(dl.status, 200);
  assert.match(Buffer.from(await dl.arrayBuffer()).toString('latin1'), /^%PDF-/);
  assert.strictEqual((await fetch(`${ADMIN_BASIS}/${imza.dosya_link}x`)).status, 403);
  // öffentlich nicht erreichbar
  const pub = await fetch(BASIS.replace(/\/api$/, '') + '/uploads/belgeler/' + uid + '/');
  assert.notStrictEqual(pub.status, 200);
  r = await api('DELETE', `/isletme/belge/${g.body.belgeler[0].id}`, { token: tok });
  assert.strictEqual(r.status, 200);
  r = await api('DELETE', `/isletme/belge/${g.body.belgeler[0].id}`, { token: tok });
  assert.strictEqual(r.status, 404);
});

test('Avatar: Nicht-Bild → 400 ohne Fehlertext-Leck', async () => {
  const f = new FormData(); f.append('avatar', new Blob(['kein bild'], { type: 'image/jpeg' }), 'a.jpg');
  const r = await api('POST', '/users/avatar', { token: tok, form: f });
  assert.strictEqual(r.status, 400);
  assert.match(r.body.hata, /Görsel okunamadı/);
});
