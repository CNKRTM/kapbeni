// ════════════════════════════════════════════════════════════════════════════
//  Stufe G2 (09, 02.12.2026): Kurumsal = „Kayıtlı satıcı“.
//  Kayıt mit Pflichtangaben (falsche VKN, fehlende Adresse → 400), Ergänzen im
//  Hesabım → Abzeichen, Änderungsverlauf, öffentliche Künye (TCKN maskiert),
//  Admin „Kurumsal kontrol“. Eigenes Konto @test.kapbeni.com, sofort als Test
//  markiert und am Ende samt Verlauf/Ereignissen gelöscht. Nie users.id=1.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { api, tokenFuer, q, pool, adminApi, adminGiris, testTc, kimlikSicher } = require('./_hilfe');
const { vknGecerli, tcknGecerli } = require('../src/lib/dogrula');

const MAIL = `kurumsal-g2-${Date.now()}@test.kapbeni.com`;
let uid, uuid, adminWarAktiv;
const PW = crypto.randomBytes(12).toString('base64url') + 'A1';   // nie ausgegeben

function testVkn() {
  for (;;) {
    const basis = '9' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    for (let z = 0; z < 10; z++) if (vknGecerli(basis + z)) return basis + z;
  }
}
function falscheVkn(v) { return v.slice(0, 9) + ((Number(v[9]) + 1) % 10); }

test.before(async () => {
  adminWarAktiv = (await q('SELECT aktif FROM admin_users WHERE id=3 AND test_verisi')).rows[0]?.aktif;
  await q('UPDATE admin_users SET aktif=true WHERE id=3 AND test_verisi');
});

test.after(async () => {
  try {
    if (uid) {
      assert.notStrictEqual(uid, 1);
      await q('DELETE FROM musteri_olaylari WHERE user_id=$1', [uid]);
      await q('DELETE FROM kullanici_girisler WHERE user_id=$1', [uid]).catch(() => {});
      await q("DELETE FROM audit_log WHERE user_id=$1", [uid]).catch(() => {});
      await q('DELETE FROM users WHERE id=$1 AND test_verisi', [uid]);   // Verlauf geht per CASCADE mit
    }
    if (!adminWarAktiv) await q('UPDATE admin_users SET aktif=false WHERE id=3 AND test_verisi');
  } finally { await pool.end(); }
});

const vkn = testVkn();
const basis = () => ({
  email: MAIL, password: PW, firma_adi: 'Test Ticaret Ltd. Şti. (G2-Test)', isletme_turu: 'sirket', vkn,
  vergi_dairesi: 'Kadıköy', ticari_adres: 'Test Mah. Örnek Sok. No 1, Kadıköy/İstanbul', isletme_telefon: '0212 555 01 00',
  yetkili_kisi: 'Test Yetkili', tc_no: testTc(Date.now() % 1e8), dogum_yili: 1980, ticaret_sicil_no: 'TEST-000001',
});

test('v1.60 Formatregeln (lib/kurumsal, ohne Kayıt-Limit): Unvan mit Rechtsform, Adresse, Vergi dairesi, Telefon +90', () => {
  const kl = require('../src/lib/kurumsal');
  const alan = (b) => kl.dogrula({ isletme_turu: 'sirket', ...b }).alan || null;
  assert.strictEqual(alan({ firma_adi: 'Aşçıbaşı Lokantası' }), 'firma_adi');
  assert.strictEqual(alan({ firma_adi: 'Örnek Gıda A. Ş.' }), null);
  assert.strictEqual(alan({ firma_adi: 'Örnek Ticaret Ltd. Şti.' }), null);
  assert.strictEqual(kl.dogrula({ isletme_turu: 'esnaf', firma_adi: 'Ahmet Yılmaz – Yılmaz Elektrik' }).alan || null, null);
  assert.strictEqual(alan({ ticari_adres: 'Kadıköy İstanbul Türkiye' }), 'ticari_adres');
  assert.strictEqual(alan({ ticari_adres: 'Moda Cad. No 5, Kadıköy/İstanbul' }), null);
  assert.strictEqual(alan({ vergi_dairesi: '123' }), 'vergi_dairesi');
  assert.strictEqual(alan({ vergi_dairesi: 'Muratpaşa VD' }), null);
  assert.strictEqual(alan({ isletme_telefon: '0112 123 45 67' }), 'isletme_telefon');
  assert.strictEqual(kl.dogrula({ isletme_telefon: '+90 532 123 45 67' }).werte.isletme_telefon, '+905321234567');
  assert.strictEqual(kl.dogrula({ isletme_telefon: '444 12 34' }).werte.isletme_telefon, '4441234');
});

test('Kayıt: falsche VKN, Şirket mit TCKN, fehlende Adresse → 400 mit Feld', async () => {
  let r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), vkn: falscheVkn(vkn) } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'vkn');
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), vkn: testTc(12345678) } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'vkn');
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), ticari_adres: '' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'ticari_adres');
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), isletme_telefon: '123' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'isletme_telefon');
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), kep_adresi: 'firma@gmail.com' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'kep_adresi');
  // Fix 11 (N3): Sicil ist bei der Kayıt Pflicht (wie für „Kayıtlı satıcı“)
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis(), ticaret_sicil_no: '' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'ticaret_sicil_no');
  assert.strictEqual((await q('SELECT count(*)::int c FROM users WHERE email=$1', [MAIL])).rows[0].c, 0);
});

test('Kayıt gültig: noch kein Abzeichen (Kimlik fehlt), Verlauf „kayit“', async () => {
  const r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: basis() });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const u = (await q('SELECT id, uuid, kayitli_satici, isletme_telefon, isletme_eposta FROM users WHERE email=$1', [MAIL])).rows[0];
  uid = u.id; uuid = u.uuid;
  await q('UPDATE users SET test_verisi=true WHERE id=$1', [uid]);
  assert.strictEqual(u.kayitli_satici, false);
  assert.strictEqual(u.isletme_telefon, '+902125550100');
  assert.strictEqual(u.isletme_eposta, MAIL);
  const g = (await q("SELECT alan FROM kurumsal_bilgi_gecmisi WHERE user_id=$1 AND degistiren='kayit'", [uid])).rows.map((x) => x.alan);
  assert.ok(g.includes('vkn') && g.includes('firma_adi'));
  const t = await tokenFuer(uid);
  const a = (await api('GET', '/ayarlar', { token: t })).body;
  // P14: keine T.C. bei der Kayıt → auch die Kimlik des Yetkili fehlt („tc“, kommt über die App)
  assert.deepStrictEqual(a.kurumsal_eksikler.map((x) => x.alan), ['tc']);
  for (const k of ['password_hash', 'tc_hmac', 'tc_no_hash', 'token_version']) assert.ok(!(k in a), `${k} darf nicht ausgeliefert werden`);
  const p = (await api('GET', `/satici/${uuid}/profil`)).body;
  assert.strictEqual(p.kayitli_satici, false);
  assert.ok(p.kunye.satirlar.length > 0);
  // Kimlik-Prüfung wie Admin test-dogrula (eigenes Konto, wird am Ende gelöscht) → vollständig.
  // Fix 11 (N2): Der DB-Trigger setzt das Abzeichen schon bei der Kimlik-Änderung, ohne Speichern der Firmendaten.
  await kimlikSicher(uid);
  assert.deepStrictEqual((await api('GET', '/ayarlar', { token: t })).body.kurumsal_eksikler.map((x) => x.alan), []);
  assert.strictEqual((await q('SELECT kayitli_satici FROM users WHERE id=$1', [uid])).rows[0].kayitli_satici, true);
});

test('Hesabım: falsche VKN 400, Sicil ergänzen → Kayıtlı satıcı, Verlauf', async () => {
  const t = await tokenFuer(uid);
  let r = await api('PATCH', '/ayarlar', { token: t, body: { vkn: falscheVkn(vkn) } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.alan, 'vkn');
  // Sicil leeren → Abzeichen weg, wieder eintragen → zurück
  r = await api('PATCH', '/ayarlar', { token: t, body: { ticaret_sicil_no: '' } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.kayitli_satici, false);
  r = await api('PATCH', '/ayarlar', { token: t, body: { ticaret_sicil_no: 'TEST-000001', kep_adresi: 'testticaret@hs01.kep.tr' } });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.kayitli_satici, true);
  const u = (await q('SELECT kayitli_satici, kayitli_satici_at FROM users WHERE id=$1', [uid])).rows[0];
  assert.ok(u.kayitli_satici && u.kayitli_satici_at);
  const g = (await api('GET', '/ayarlar/kurumsal-gecmis', { token: t })).body.gecmis;
  assert.ok(g.some((x) => x.alan === 'ticaret_sicil_no' && x.yeni === 'TEST-000001' && x.degistiren === 'Siz'));
  assert.ok(g.some((x) => x.alan === 'kayitli_satici' && x.yeni === 'true'));
  // Pflichtfeld leeren → Abzeichen weg
  r = await api('PATCH', '/ayarlar', { token: t, body: { ticari_adres: '' } });
  assert.strictEqual(r.body.kayitli_satici, false);
  await api('PATCH', '/ayarlar', { token: t, body: { ticari_adres: 'Test Mah. Örnek Sok. No 1, Kadıköy/İstanbul' } });
  // hesap_tipi frei setzen geht nicht mehr ohne Verlauf
  r = await api('PATCH', '/ayarlar', { token: t, body: { hesap_tipi: 'bireysel' } });
  assert.strictEqual(r.status, 200);
  assert.ok((await q("SELECT 1 FROM kurumsal_bilgi_gecmisi WHERE user_id=$1 AND alan='hesap_tipi' AND yeni='bireysel'", [uid])).rows.length);
  assert.strictEqual((await q('SELECT kayitli_satici FROM users WHERE id=$1', [uid])).rows[0].kayitli_satici, false);
  r = await api('PATCH', '/ayarlar', { token: t, body: { hesap_tipi: 'kurumsal' } });
  assert.strictEqual(r.body.kayitli_satici, true);
});

test('Künye öffentlich: Şahıs mit TCKN maskiert, Detail-API kennt das Abzeichen', async () => {
  const t = await tokenFuer(uid);
  const tckn = testTc(87654321);
  assert.ok(tcknGecerli(tckn));
  let r = await api('PATCH', '/ayarlar', { token: t, body: { isletme_turu: 'sahis', vkn: tckn } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const p = (await api('GET', `/satici/${uuid}/profil`)).body;
  assert.strictEqual(p.kayitli_satici, true);
  const vz = p.kunye.satirlar.find((x) => /vergi no|T\.C\./i.test(x.etiket));
  // Seit vergiNoGoster: eine 11-stellige Nummer (TCKN beim Şahıs) erscheint gar nicht mehr; früher maskiert
  assert.ok(!vz || (vz.deger.startsWith('*********') && !vz.deger.includes(tckn.slice(0, 5))), JSON.stringify(vz));
  assert.ok(!JSON.stringify(p).includes(tckn), 'TCKN darf nicht im Profil stehen');
  assert.ok(!JSON.stringify(p).includes('Test Yetkili') || p.kunye.satirlar.some((x) => x.etiket === 'Yetkili kişi'));
  assert.strictEqual(p.yeni_uye, true);
  // zurück auf Şirket
  r = await api('PATCH', '/ayarlar', { token: t, body: { isletme_turu: 'sirket', vkn } });
  assert.strictEqual(r.status, 200);
});

test('Admin: Kurumsal kontrol listet Formatprüfung + Verlauf', async () => {
  const t = await adminGiris();
  const l = await adminApi('GET', `/kurumsal-kontrol?ara=${encodeURIComponent(MAIL)}`, { token: t });
  assert.strictEqual(l.status, 200);
  const u = l.body.kullanicilar.find((x) => x.id === uid);
  assert.ok(u && u.kayitli_satici === true);
  assert.strictEqual(u.kontrol.vkn, 'ok');
  assert.strictEqual(u.kontrol.tc, 'ok');
  const g = await adminApi('GET', `/kurumsal-kontrol/${uid}/gecmis`, { token: t });
  assert.strictEqual(g.status, 200);
  assert.ok(g.body.length >= 5);
  assert.strictEqual((await adminApi('GET', '/kurumsal-kontrol/abc/gecmis', { token: t })).status, 404);
  await adminApi('POST', '/cikis', { token: t });
});
