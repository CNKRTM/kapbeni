// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 13 (10.12.2026)
//  - Süper-Hak (Admin-Kontingent) in der App einlösbar – ohne Geldfluss, Kimlik/Besitz/Rest bleiben Pflicht
//  - Startaktion 0 TL aus der App erlaubt (kaynak 'app'), Kauf mit Betrag aus der App weiter 403
//  - aktive Aktion hat immer ein Ende (Trigger in der DB, auch bei SQL; Ableitung beim Lesen als Rückfall)
//  - Kampagnen-Bestellungen: saglayici 'kampanya' (Check), nicht in Zahlungsberichten
//  - i18n fix13.ts in 6 Sprachen, türkische Anführungszeichen statt ‚…‘/„…“ in TR-Schlüsseln
//  Nur Testkonto 641 (bireysel). Temporäre Kimlik über kimlikSicher (exakt zurück).
//  Kampagnen-Ayarlar werden vorher gemerkt und am Ende exakt zurückgeschrieben (Schalter bleibt AUS).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, adminApi, tokenFuer, kimlikSicher, testAdminOturum, TEST_ADMIN_EMAIL } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const BIREYSEL = 641;
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const MARKE = 'FIX13-TEST';
const ONAY = { mesafeli_satis: true, on_bilgilendirme: true, cayma_feragat: true };   // Fix 24: Pflicht-Haken Cayma
const APP = { 'X-Kapbeni-Istemci': 'android/0.20.0' };
const A = { acik: 'kampanya_ucretsiz_acik', baslangic: 'kampanya_ucretsiz_baslangic', bitis: 'kampanya_ucretsiz_bitis', max_aktif: 'kampanya_super_max_aktif' };

const KA = require('../src/lib/kampanya');
const SI = require('../src/lib/superIlan');

const ilanIds = [];
const sipIds = [];
const kontIds = [];
let kimlikZurueck = null;
let ayarVorher = null;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

async function ayarSetzen(w) {
  for (const [k, v] of Object.entries(w))
    await q('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, String(v)]);
  KA.onbellekSil();
}
const ayar = async (k) => (await q('SELECT deger FROM site_ayarlari WHERE anahtar=$1', [k])).rows[0]?.deger ?? null;
const heute = () => KA.bugun();
const tagPlus = (n) => { const d = new Date(`${heute()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function testIlan(baslik) {
  const { rows: [i] } = await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik,test_verisi)
    VALUES($1,3,$2,'Örnek veri: Fix 13 Test, wird sofort entfernt.',1500,'az_kullanilmis','aktif','İstanbul','Kadıköy',true,true,true) RETURNING id, uuid`,
  [BIREYSEL, `${MARKE} ${baslik}`]);
  ilanIds.push(i.id);
  return i;
}

test.before(async () => {
  const u = (await q('SELECT id, test_verisi, hesap_tipi FROM users WHERE id=$1', [BIREYSEL])).rows[0];
  assert.ok(u && u.test_verisi, 'nur Testkonto'); assert.notStrictEqual(u.hesap_tipi, 'kurumsal');
  ayarVorher = (await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)`, [KA.ANAHTAR])).rows;
  kimlikZurueck = await kimlikSicher([BIREYSEL]);
});

test.after(async () => {
  try { await aufraeumen(); } finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});
async function aufraeumen() {
  // Kampagne exakt zurück – Schalter zuerst (sonst füllt der Trigger ein geleertes Ende wieder auf)
  const alt = Object.fromEntries((ayarVorher || []).map((r) => [r.anahtar, r.deger]));
  for (const k of KA.ANAHTAR) if (k in alt) await q('UPDATE site_ayarlari SET deger=$2, guncelleme=now() WHERE anahtar=$1', [k, alt[k]]);
  KA.onbellekSil();
  const sids = (await q(`SELECT id FROM paket_siparisleri WHERE user_id=$2 AND (id = ANY($1::int[]) OR (kampanya AND created_at > now() - interval '2 hours'))`,
    [sipIds, BIREYSEL])).rows.map((r) => r.id);
  if (sids.length) {
    const ks = (await q('SELECT id FROM super_kontingent WHERE siparis_id = ANY($1)', [sids])).rows.map((r) => r.id);
    if (ks.length) { await q('DELETE FROM super_hareketleri WHERE kontingent_id = ANY($1)', [ks]); await q('DELETE FROM super_kontingent WHERE id = ANY($1)', [ks]); }
    await q('DELETE FROM super_hareketleri WHERE siparis_id = ANY($1)', [sids]);
    await q('DELETE FROM siparis_olaylari WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM siparis_onaylari WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM siparis_kalemleri WHERE siparis_id = ANY($1)', [sids]).catch(() => {});
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1) AND test_verisi', [sids]);
  }
  if (kontIds.length) {
    await q('DELETE FROM super_hareketleri WHERE kontingent_id = ANY($1::int[])', [kontIds]);
    await q('DELETE FROM super_kontingent WHERE id = ANY($1::int[]) AND test_verisi', [kontIds]);
  }
  if (ilanIds.length) {
    await q('DELETE FROM super_hareketleri WHERE ilan_id = ANY($1::int[])', [ilanIds]);
    const uu = (await q('SELECT uuid FROM ilanlar WHERE id = ANY($1::int[])', [ilanIds])).rows.map((r) => String(r.uuid));
    await q('DELETE FROM musteri_olaylari WHERE user_id=$1 AND hedef_id = ANY($2::text[])', [BIREYSEL, ilanIds.map(String)]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND test_verisi', [ilanIds]);
    for (const u of uu) await require('../src/lib/meiliSync').deleteListing(u).catch(() => {});
  }
  if (kimlikZurueck) { await kimlikZurueck(); kimlikZurueck = null; }
}

// ── 1. Süper-Hak in der App ──────────────────────────────────────────────────
test('App: Admin-Kontingent einlösen ohne Geld (X-Kapbeni-Istemci android), Besitz und Rest geprüft', async () => {
  await ayarSetzen({ [A.acik]: '0' });
  const { token } = await testAdminOturum(TEST_ADMIN_EMAIL);
  const mno = (await q('SELECT musteri_no FROM users WHERE id=$1', [BIREYSEL])).rows[0].musteri_no;
  const r = await adminApi('POST', '/super/kontingent', { token, body: { musteri_no: mno, birim: 1, gun: 30, birim_gun: 7, sebep: 'Fix 13 Test: App-Einlösung' } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body)); kontIds.push(r.body.id);
  const t = await tokenFuer(BIREYSEL);
  const i = await testIlan('App-Hak');
  // fremdes İlan: nicht einlösbar
  const fremd = (await q(`SELECT uuid FROM ilanlar WHERE user_id <> $1 AND ilan_durum='aktif' AND test_verisi LIMIT 1`, [BIREYSEL])).rows[0];
  if (fremd) {
    const f = await api('POST', '/super/kontingent-kullan', { token: t, headers: APP, body: { ilan_id: fremd.uuid } });
    assert.ok(f.status >= 400 && f.status < 500, `fremdes İlan → ${f.status}`);
  }
  const gwVor = (await q('SELECT coalesce(max(id),0)::int m FROM paket_siparisleri')).rows[0].m;
  const ku = await api('POST', '/super/kontingent-kullan', { token: t, headers: APP, body: { ilan_id: i.uuid } });
  assert.strictEqual(ku.status, 200, JSON.stringify(ku.body)); assert.strictEqual(ku.body.birim_kalan, 0);
  const il = (await q(`SELECT boost_type, boost_bitis > now() + interval '6 days' AS lang FROM ilanlar WHERE id=$1`, [i.id])).rows[0];
  assert.strictEqual(il.boost_type, 'super'); assert.ok(il.lang);
  assert.strictEqual((await q('SELECT coalesce(max(id),0)::int m FROM paket_siparisleri')).rows[0].m, gwVor, 'keine Bestellung, kein Geld');
  // Rest aufgebraucht → kein zweites Mal
  const i2 = await testIlan('App-Hak 2');
  const n2 = await api('POST', '/super/kontingent-kullan', { token: t, headers: APP, body: { ilan_id: i2.uuid } });
  assert.ok(n2.status >= 400 && n2.status < 500, `ohne Rest → ${n2.status}`);
  // Kimlik-Pflicht bleibt: ohne Kimlik 403
  await q(`UPDATE users SET tc_dogrulama_durumu='yok', tc_dogrulandi=false WHERE id=$1`, [BIREYSEL]);
  const ok = await api('POST', '/super/kontingent-kullan', { token: t, headers: APP, body: { ilan_id: i2.uuid } });
  assert.strictEqual(ok.status, 403, JSON.stringify(ok.body));
  await kimlikZurueck(); kimlikZurueck = await kimlikSicher([BIREYSEL]);
});

// ── 1b. App: Kauf mit Betrag gesperrt, Startaktion 0 TL erlaubt ──────────────
test('App: Kauf mit Betrag 403 (web:true), Startaktion 0 TL 201 mit kaynak app und saglayici kampanya', async () => {
  await ayarSetzen({ [A.acik]: '0' });
  const t = await tokenFuer(BIREYSEL);
  const i = await testIlan('App-Kampagne');
  const r1 = await api('POST', '/super/siparis', { token: t, headers: APP, body: { ilan_id: i.uuid, kod: 'super_7', onaylar: ONAY } });
  assert.strictEqual(r1.status, 403, JSON.stringify(r1.body)); assert.strictEqual(r1.body.web, true);
  await ayarSetzen({ [A.acik]: '1', [A.baslangic]: heute(), [A.bitis]: tagPlus(90), [A.max_aktif]: '5' });
  const r2 = await api('POST', '/super/siparis', { token: t, headers: APP, body: { ilan_id: i.uuid, kod: 'super_7', onaylar: ONAY } });
  assert.strictEqual(r2.status, 201, JSON.stringify(r2.body)); assert.strictEqual(r2.body.kampanya, true); assert.strictEqual(r2.body.odeme_url, null);
  const s = (await q('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [r2.body.siparis_no])).rows[0];
  sipIds.push(s.id);
  assert.deepStrictEqual([s.kaynak, s.saglayici, s.saglayici_mod, Number(s.toplam), s.fatura_durum], ['app', 'kampanya', 'kampanya', 0, 'yok']);
  // Web-Bestellung der Aktion ebenfalls saglayici 'kampanya'
  const i2 = await testIlan('Web-Kampagne');
  const r3 = await api('POST', '/super/siparis', { token: t, body: { ilan_id: i2.uuid, kod: 'super_1', onaylar: ONAY } });
  assert.strictEqual(r3.status, 201, JSON.stringify(r3.body));
  const s3 = (await q('SELECT id, kaynak, saglayici FROM paket_siparisleri WHERE siparis_no=$1', [r3.body.siparis_no])).rows[0];
  sipIds.push(s3.id);
  assert.deepStrictEqual([s3.kaynak, s3.saglayici], ['web', 'kampanya']);
  await ayarSetzen({ [A.acik]: '0' });
});

// ── 3. Aktion ohne Ende ──────────────────────────────────────────────────────
test('Trigger: Aktion per SQL ohne Datum eingeschaltet → Start heute, Ende +3 Monate; Ende leeren → wieder gefüllt', async () => {
  await ayarSetzen({ [A.acik]: '0', [A.baslangic]: '', [A.bitis]: '' });
  await q(`UPDATE site_ayarlari SET deger='1' WHERE anahtar=$1`, [A.acik]);
  assert.strictEqual(await ayar(A.baslangic), heute());
  assert.strictEqual(await ayar(A.bitis), KA.ayEkle(heute(), 3));
  // Start gesetzt, Ende geleert, während an → Start + 3 Monate
  await ayarSetzen({ [A.baslangic]: tagPlus(-10) });
  await q(`UPDATE site_ayarlari SET deger='' WHERE anahtar=$1`, [A.bitis]);
  assert.strictEqual(await ayar(A.bitis), KA.ayEkle(tagPlus(-10), 3));
  // ungültiges Ende zählt als leer
  await q(`UPDATE site_ayarlari SET deger='bald' WHERE anahtar=$1`, [A.bitis]);
  assert.strictEqual(await ayar(A.bitis), KA.ayEkle(tagPlus(-10), 3));
  // aus: nichts wird erzwungen
  await ayarSetzen({ [A.acik]: '0' });
  await q(`UPDATE site_ayarlari SET deger='' WHERE anahtar=$1`, [A.bitis]);
  assert.strictEqual(await ayar(A.bitis), '');
  const d = await KA.durum(pool, { frisch: true });
  assert.strictEqual(d.aktif, false);
  const tr = (await q(`SELECT 1 FROM pg_trigger WHERE tgname='trg_kampanya_bitis' AND NOT tgisinternal`)).rows.length;
  assert.strictEqual(tr, 1);
});

test('Ableitung beim Lesen: aktive Aktion ohne gespeichertes Ende → Ende = Start (bzw. Einschalten) + 3 Monate', async () => {
  const fake = (rows) => ({ query: async () => ({ rows }) });
  const z = new Date('2026-12-10T09:00:00Z');
  let d = await KA.durum(fake([{ anahtar: A.acik, deger: '1', guncelleme: z }, { anahtar: A.baslangic, deger: '2026-11-30', guncelleme: z }]), { frisch: true, simdi: z });
  assert.deepStrictEqual([d.bitis, d.bitis_turetildi, d.aktif], ['2027-02-28', true, true]);
  d = await KA.durum(fake([{ anahtar: A.acik, deger: '1', guncelleme: z }]), { frisch: true, simdi: z });
  assert.deepStrictEqual([d.bitis, d.bitis_turetildi], ['2027-03-10', true]);
  d = await KA.durum(fake([{ anahtar: A.acik, deger: '1', guncelleme: z }, { anahtar: A.bitis, deger: '2026-12-31', guncelleme: z }]), { frisch: true, simdi: z });
  assert.deepStrictEqual([d.bitis, d.bitis_turetildi], ['2026-12-31', false]);
  KA.onbellekSil();
});

// ── 4. saglayici ─────────────────────────────────────────────────────────────
test('saglayici: Check (kampanya → saglayici kampanya), Bestand stimmt, Berichte ohne Kampagne', async () => {
  const c = (await q(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname='paket_siparisleri_kampanya_saglayici_check'`)).rows[0];
  assert.ok(c && /kampanya/.test(c.d), 'Check vorhanden');
  assert.strictEqual((await q(`SELECT count(*)::int n FROM paket_siparisleri WHERE kampanya AND saglayici <> 'kampanya'`)).rows[0].n, 0);
  const fin = lies(ROOT, 'admin', 'finans.js');
  const muh = lies(ROOT, 'admin', 'muhasebe.js');
  assert.ok((fin.match(/saglayici <> 'kampanya'/g) || []).length >= 2, 'finans.js: Ödemeler/iyzico ohne Kampagne');
  assert.ok((muh.match(/saglayici <> 'kampanya'/g) || []).length >= 2, 'muhasebe.js: Umsatz ohne Kampagne');
  const sk = lies(SRC, 'components', 'SuperKasse.tsx');
  assert.match(sk, /adimLeiste/); assert.match(sk, /'Onay'/);
});

// ── 5./6. Texte ──────────────────────────────────────────────────────────────
test('i18n: fix13.ts in 6 Sprachen, keine deutschen Anführungszeichen in TR-Schlüsseln', () => {
  const tr = ['Ücretsiz Süper yap', 'Bu işlem uygulamada kullanılamıyor.', 'Onay'];
  for (const l of DILLER) {
    const s = lies(SRC, 'i18n', l, 'fix13.ts');
    for (const k of tr) assert.ok(s.includes(`"${k}":`), `${l}: ${k}`);
  }
  for (const l of DILLER) {
    for (const f of fs.readdirSync(path.join(SRC, 'i18n', l))) {
      for (const z of lies(SRC, 'i18n', l, f).split('\n')) {
        const m = z.match(/^\s*(["'])((?:\\.|(?!\1).)*)\1\s*:/);
        if (m) assert.ok(!/[‚„]/.test(m[2]), `${l}/${f}: Schlüssel mit ‚/„: ${m[2].slice(0, 60)}`);
      }
    }
    const az = fs.readdirSync(path.join(SRC, 'i18n', 'az')).map((f) => lies(SRC, 'i18n', 'az', f)).join('\n');
    assert.ok(!/„/.test(az.split('\n').filter((z) => !/^\s*\/\//.test(z)).join('\n')), 'AZ ohne „');
  }
  assert.ok(lies(SRC, 'pages', 'Paketler.tsx').includes('“Süper” etiketiyle'));
  assert.ok(!lies(SRC, 'pages', 'Paketler.tsx').includes('‚Süper‘'));
  // Geri al: Hinweis im Admin-Dialog
  assert.match(lies(ROOT, 'admin', 'public', 'index.html'), /kullanılmış birimlerle başlatılan Süper süreleri geri alınmaz/);
});

test('Ende: Kampagnen-Schalter steht wieder AUS', async () => {
  await aufraeumen();
  const d = await KA.durum(pool, { frisch: true });
  assert.notStrictEqual(d.durum, 'aktif');
  assert.strictEqual(await SI.kontingentOzet(pool, BIREYSEL), null);
  await bekle(10);
});
