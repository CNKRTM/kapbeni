// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 11 (10.12.2026)
//  - N2: „Kayıtlı satıcı“ wird bei jeder Kimlik-Änderung neu berechnet (DB-Trigger trg_kayitli_satici),
//        JS-Regel (lib/kurumsal.kayitliMi) und SQL-Regel (kb_kayitli_satici_mi) stimmen überein
//  - N3: Ticaret/Esnaf sicil no (und bei Esnaf die Oda) sind bei der Kurumsal-Kayıt Pflicht
//  - N11: admin_log speichert Datumswerte als ISO-Text statt {}
//  - N1/N12: GET /isletme meldet die fehlende Kimlik, GET /adresler zeigt die Firmenadresse als Fatura-Adresse
//  Eigenes Testkonto (@test.kapbeni.com, test_verisi), am Ende samt Verlauf gelöscht. Nie users.id=1.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { q, pool, api, tokenFuer, testTc } = require('./_hilfe');
const kurumsal = require('../src/lib/kurumsal');
const { vknGecerli } = require('../src/lib/dogrula');

const MAIL = `fix11-${Date.now()}@test.kapbeni.com`;
let uid;

function testVkn() {
  for (;;) {
    const basis = '8' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    for (let z = 0; z < 10; z++) if (vknGecerli(basis + z)) return basis + z;
  }
}
const VKN = testVkn();

test.before(async () => {
  const pw = '$2b$10$' + crypto.randomBytes(40).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 53);   // unbrauchbarer Hash
  uid = (await q(`INSERT INTO users (email, password_hash, ad, soyad, test_verisi, hesap_tipi, isletme_turu, firma_adi, vergi_dairesi, vkn,
      ticaret_sicil_no, ticari_adres, isletme_telefon, isletme_eposta, yetkili_kisi, sehir, ilce, tc_dogrulama_durumu, kayitli_satici)
    VALUES ($1,$2,'Fix11','Test',true,'kurumsal','sirket','TEST Fix11 Ticaret Ltd. Şti.','Kadıköy',$3,'TEST-F11',
      'Test Mah. Örnek Sok. No 1, Kadıköy / İstanbul','+902125550111',$1,'Fix11 Yetkili','İstanbul','Kadıköy','yok', true) RETURNING id`,
  [MAIL, pw, VKN])).rows[0].id;
  assert.notStrictEqual(uid, 1);
});

test.after(async () => {
  try {
    if (uid && uid !== 1) {
      await q('DELETE FROM musteri_olaylari WHERE user_id=$1', [uid]).catch(() => {});
      await q('DELETE FROM audit_log WHERE user_id=$1', [uid]).catch(() => {});
      await q('DELETE FROM users WHERE id=$1 AND test_verisi', [uid]);   // Verlauf per CASCADE
    }
  } finally { await pool.end(); }
});

const zustand = async () => (await q('SELECT kayitli_satici, kayitli_satici_at FROM users WHERE id=$1', [uid])).rows[0];

test('N2: Trigger beim Anlegen – ohne Kimlik kein Abzeichen, auch wenn true mitgeschickt wird', async () => {
  const { rows } = await q("SELECT tgname FROM pg_trigger WHERE tgrelid='users'::regclass AND tgname='trg_kayitli_satici'");
  assert.strictEqual(rows.length, 1, 'Trigger fehlt');
  const z = await zustand();
  assert.strictEqual(z.kayitli_satici, false);
  assert.strictEqual(z.kayitli_satici_at, null);
});

test('N2: Kimlik per SQL erteilen → Abzeichen, bekliyor/yok → weg, direktes Setzen wird zurückgenommen', async () => {
  await q(`UPDATE users SET tc_dogrulama_durumu='dogrulandi', tc_dogrulandi=true, tc_dogrulama_referans='test:fix11' WHERE id=$1 AND test_verisi`, [uid]);
  let z = await zustand();
  assert.strictEqual(z.kayitli_satici, true);
  assert.ok(z.kayitli_satici_at);
  const g = (await q(`SELECT eski, yeni, degistiren FROM kurumsal_bilgi_gecmisi WHERE user_id=$1 AND alan='kayitli_satici' ORDER BY id`, [uid])).rows;
  assert.deepStrictEqual(g.map((x) => [x.eski, x.yeni, x.degistiren]), [['false', 'true', 'sistem']]);

  // Nur eingetippte T.C. (bekliyor) zählt seit 26-K nicht als Kimlik
  await q(`UPDATE users SET tc_dogrulama_durumu='bekliyor', tc_dogrulandi=false WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
  await q(`UPDATE users SET tc_dogrulama_durumu='dogrulandi', tc_dogrulandi=true WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
  // Zurücksetzen wie nach einem Test (yok/false/NULL/NULL) → Abzeichen weg (Befund N2 bei Konto 981)
  await q(`UPDATE users SET tc_dogrulama_durumu='yok', tc_dogrulandi=false, tc_dogrulama_zamani=NULL, tc_dogrulama_referans=NULL WHERE id=$1 AND test_verisi`, [uid]);
  z = await zustand();
  assert.strictEqual(z.kayitli_satici, false);
  assert.strictEqual(z.kayitli_satici_at, null);
  // Direktes Setzen ohne Grundlage greift nicht
  await q('UPDATE users SET kayitli_satici=true WHERE id=$1 AND test_verisi', [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
});

test('N2: Pflichtfeld und VKN-Prüfziffer wirken im Trigger wie in lib/kurumsal', async () => {
  await q(`UPDATE users SET tc_dogrulama_durumu='dogrulandi', tc_dogrulandi=true WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
  await q(`UPDATE users SET ticaret_sicil_no=NULL WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
  await q(`UPDATE users SET ticaret_sicil_no='TEST-F11' WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
  const falsch = VKN.slice(0, 9) + ((Number(VKN[9]) + 1) % 10);
  await q(`UPDATE users SET vkn=$2 WHERE id=$1 AND test_verisi`, [uid, falsch]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
  // Şirket mit 11-stelliger TCKN → nein; Şahıs mit TCKN → ja
  const tckn = testTc(12345678);
  await q(`UPDATE users SET vkn=$2 WHERE id=$1 AND test_verisi`, [uid, tckn]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
  await q(`UPDATE users SET isletme_turu='sahis' WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
  // Esnaf braucht die Oda
  await q(`UPDATE users SET isletme_turu='esnaf' WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, false);
  await q(`UPDATE users SET oda_adi='Test Odası' WHERE id=$1 AND test_verisi`, [uid]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
  await q(`UPDATE users SET isletme_turu='sirket', vkn=$2, oda_adi=NULL WHERE id=$1 AND test_verisi`, [uid, VKN]);
  assert.strictEqual((await zustand()).kayitli_satici, true);
});

test('N2: JS-Regel und SQL-Regel stimmen für alle Konten überein, gespeicherte Werte sind richtig (lesend)', async () => {
  const { rows } = await q(`SELECT u.*, kb_kayitli_satici_mi(u) AS sql_regel FROM users u WHERE u.id NOT IN (1, 547, 548)`);
  const abweichung = rows.filter((u) => kurumsal.kayitliMi(u) !== u.sql_regel).map((u) => u.id);
  assert.deepStrictEqual(abweichung, [], 'JS/SQL weichen ab');
  const falsch = rows.filter((u) => !!u.kayitli_satici !== u.sql_regel).map((u) => u.id);
  assert.deepStrictEqual(falsch, [], 'gespeichertes kayitli_satici falsch');
});

test('N1/N12: GET /isletme meldet fehlende Kimlik, GET /adresler zeigt die Firmenadresse als Fatura-Adresse', async () => {
  await q(`UPDATE users SET tc_dogrulama_durumu='yok', tc_dogrulandi=false, tc_dogrulama_referans=NULL WHERE id=$1 AND test_verisi`, [uid]);
  const tok = await tokenFuer(uid);
  const i = await api('GET', '/isletme', { token: tok });
  assert.strictEqual(i.status, 200);
  assert.strictEqual(i.body.kimlik_tamam, false);
  assert.ok(i.body.eksik.includes('kimlik'));
  assert.ok(!i.body.eksik.includes('ticaret_sicil_no'));
  assert.strictEqual(i.body.ticaret_sicil_no, 'TEST-F11');
  const a = await api('GET', '/adresler', { token: tok });
  assert.strictEqual(a.status, 200);
  const f = a.body[0];
  assert.ok(f && f.kaynak === 'kurumsal' && f.tip === 'fatura' && f.id === null, JSON.stringify(f));
  assert.strictEqual(f.adres_satiri, 'Test Mah. Örnek Sok. No 1');
  assert.deepStrictEqual([f.ilce, f.il], ['Kadıköy', 'İstanbul']);
  // Belge-Upload ohne Kimlik bleibt gesperrt (Kimlik-Pflicht 26-K), mit verständlichem Code
  const b = await api('POST', '/isletme/belge/imza_sirkuleri', { token: tok, body: {} });
  assert.strictEqual(b.status, 403);
  assert.strictEqual(b.body.kod, 'KIMLIK_GEREKLI');
});

test('N3: Kurumsal-Kayıt ohne Sicil bzw. Esnaf ohne Oda → 400 mit Feld, kein Konto', async () => {
  const mail = `fix11-k-${Date.now()}@test.kapbeni.com`;
  const basis = { email: mail, password: crypto.randomBytes(12).toString('base64url') + 'A1', firma_adi: 'Test Fix11 Ltd. Şti.',
    isletme_turu: 'sirket', vkn: testVkn(), vergi_dairesi: 'Kadıköy', ticari_adres: 'Test Mah. Örnek Sok. No 2, Kadıköy/İstanbul',
    isletme_telefon: '0212 555 01 12', yetkili_kisi: 'Test Yetkili', dogum_yili: 1980 };
  let r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: basis });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.alan, 'ticaret_sicil_no');
  r = await api('POST', '/auth/kurumsal-kayit', { testHost: true, body: { ...basis, isletme_turu: 'esnaf', firma_adi: 'Test Yılmaz Elektrik', ticaret_sicil_no: 'E-1' } });
  assert.strictEqual(r.status, 400, JSON.stringify(r.body));
  assert.strictEqual(r.body.alan, 'oda_adi');
  assert.strictEqual((await q('SELECT count(*)::int c FROM users WHERE email=$1', [mail])).rows[0].c, 0);
});

test('N11: admin_log speichert Datumswerte als ISO-Text (auch verschachtelt), Geheimnisse weiter verdeckt', async () => {
  const gespeichert = [];
  const yetki = require('../../admin/yetki.js')({ db: { query: async (sql, p) => { gespeichert.push(p); return { rows: [] }; } }, clientIp: () => '127.0.0.1' });
  const d = new Date('2026-12-10T10:11:12.000Z');
  await yetki.adminLog(null, { olay: 'test.fix11', onceki: { bitis: d }, sonraki: { iptal_at: d, ic: { tarih: d, liste: [d] }, token: 'x', bos: new Date('x') } });
  assert.strictEqual(gespeichert.length, 1);
  const onceki = JSON.parse(gespeichert[0][8]);
  const sonraki = JSON.parse(gespeichert[0][9]);
  assert.strictEqual(onceki.bitis, '2026-12-10T10:11:12.000Z');
  assert.strictEqual(sonraki.iptal_at, '2026-12-10T10:11:12.000Z');
  assert.strictEqual(sonraki.ic.tarih, '2026-12-10T10:11:12.000Z');
  assert.deepStrictEqual(sonraki.ic.liste, ['2026-12-10T10:11:12.000Z']);
  assert.strictEqual(sonraki.token, '[gizli]');
  assert.strictEqual(sonraki.bos, null);
});
