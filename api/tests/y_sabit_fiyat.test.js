// ════════════════════════════════════════════════════════════════════════════
//  Stufe A (07, 02.12.2026): Sabit fiyat / Pazarlık, Kiralama-Preis, Detail.
//  - Teklif-API lehnt ab, wenn pazarlik=false oder teklife_acik=false (400).
//  - PUT haelt teklife_acik = pazarlik; Kiralama = fester Preis (beides false).
//  - Teslim şekli: "0"/"1" aus dem Formular wird richtig gelesen, beides aus = 400.
//  - Detail liefert satici_tc_kayitli, ana_kategori_slug, kein tc_no_hash.
//  Nur Testkonten (Elif = Verkäuferin, Ayşe 71 = Käuferin), nie users.id=1.
//  Eigene Testinserate, alles Angelegte wird entfernt.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
// Fix 20: Bereiche Araç/Emlak/Kiralama sind standardmäßig ausgeblendet – für diese Datei einblenden, danach Vorher-Zustand
let _bereichZurueck = null;
test.before(async () => { _bereichZurueck = await require('./_hilfe').bereicheAc(); });
test.after(async () => { if (_bereichZurueck) await _bereichZurueck(); });
const assert = require('node:assert');
const { api, tokenFuer, q, pool, kimlikSicher } = require('./_hilfe');

const KAEUFER = 71;
let SATICI, sabit, vhb, maxBildirim, kimlikZurueck;

async function ilanAnlegen(titel, pazarlik) {
  const i = (await q(`INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,sehir,ilce,pazarlik,teklife_acik)
    VALUES($1,3,$2,'Stufe-A-Test, wird sofort entfernt.',1000,'kullanilmis','aktif','İstanbul','Kadıköy',$3,true)
    RETURNING id, uuid`, [SATICI, titel, pazarlik])).rows[0];
  await q("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/test.jpg',0,true)", [i.id]);
  return i;
}

test.before(async () => {
  SATICI = (await q("SELECT id FROM users WHERE email='elif.koc@test.kapbeni.com' AND test_verisi")).rows[0].id;
  assert.ok(SATICI && SATICI !== 1 && KAEUFER !== 1);
  // Kimlik-Pflicht (Paket 26-K): beide Testkonten für den Lauf geprüft, danach exakt zurück
  kimlikZurueck = await kimlikSicher([SATICI, KAEUFER]);
  maxBildirim = (await q('SELECT coalesce(max(id),0)::int m FROM bildirimler')).rows[0].m;
  // „Altbestand“: pazarlik=false, teklife_acik=true (Standard der Spalte) -> muss trotzdem abgelehnt werden
  sabit = await ilanAnlegen('Test Stufe A sabit', false);
  vhb = await ilanAnlegen('Test Stufe A pazarlik', true);
});

test.after(async () => {
  try {
    for (const ilan of [sabit, vhb].filter(Boolean)) {
      const t = (await q('SELECT id FROM teklifler WHERE ilan_id=$1', [ilan.id])).rows.map((r) => String(r.id));
      await q("DELETE FROM musteri_olaylari WHERE olay='teklif' AND hedef_id = ANY($1)", [t]);
      await q("DELETE FROM musteri_olaylari WHERE olay='ilan_duzenle' AND hedef_id=$1", [String(ilan.uuid)]);
      await q("DELETE FROM audit_log WHERE olay='teklif.olustur' AND detay->>'ilan'=$1", [String(ilan.uuid)]).catch(() => {});
      await q('DELETE FROM teklifler WHERE ilan_id=$1', [ilan.id]);
      await require('../src/lib/meiliSync').deleteListing(String(ilan.uuid)).catch(() => {});
      await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2', [ilan.id, SATICI]);
    }
    await q('DELETE FROM bildirimler WHERE user_id = ANY($1) AND id>$2', [[SATICI, KAEUFER], maxBildirim]);
  } finally { if (kimlikZurueck) await kimlikZurueck(); await pool.end(); }
});

test('Teklif: Sabit fiyat -> 400, Pazarlık -> 201, ungültige Kennung -> 404', async () => {
  const tk = await tokenFuer(KAEUFER);
  const a = await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: sabit.uuid, teklif_fiyat: 900 } });
  assert.strictEqual(a.status, 400, JSON.stringify(a.body));
  assert.strictEqual(a.body.sabit_fiyat, true);
  const b = await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: vhb.uuid, teklif_fiyat: 900 } });
  assert.strictEqual(b.status, 201, JSON.stringify(b.body));
  assert.strictEqual((await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: vhb.uuid, teklif_fiyat: -5 } })).status, 400);
  assert.strictEqual((await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: 'kaputt', teklif_fiyat: 5 } })).status, 404);
  // teklife_acik=false sperrt auch bei pazarlik=true
  await q('UPDATE ilanlar SET teklife_acik=false WHERE id=$1', [vhb.id]);
  assert.strictEqual((await api('POST', '/teklifler', { token: tk, body: { ilan_uuid: vhb.uuid, teklif_fiyat: 950 } })).status, 400);
  await q('UPDATE ilanlar SET teklife_acik=true WHERE id=$1', [vhb.id]);
});

test('PUT: teklife_acik folgt pazarlik, Teslim şekli, Kiralama = fester Preis', async () => {
  const ts = await tokenFuer(SATICI);
  const put = (felder) => { const f = new FormData(); for (const [k, v] of Object.entries(felder)) f.append(k, v); return api('PUT', `/ilanlar/${vhb.uuid}`, { token: ts, form: f }); };
  const zeile = async () => (await q('SELECT pazarlik, teklife_acik, elden_teslim, kargo_var, kategori_id FROM ilanlar WHERE id=$1', [vhb.id])).rows[0];

  let r = await put({ pazarlik: '0', elden_teslim: '1', kargo_var: '0' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  let z = await zeile();
  assert.deepStrictEqual([z.pazarlik, z.teklife_acik, z.elden_teslim, z.kargo_var], [false, false, true, false]);

  r = await put({ pazarlik: '1' });
  z = await zeile();
  assert.deepStrictEqual([z.pazarlik, z.teklife_acik], [true, true]);

  r = await put({ elden_teslim: '0', kargo_var: '0' });
  assert.strictEqual(r.status, 400);

  // Kategorie Kiralama › Araç Kiralama: Pazarlık wird ignoriert
  const kira = (await q("SELECT id FROM kategoriler WHERE slug='kiralama-arac-kiralama'")).rows[0].id;
  r = await put({ kategori_id: String(kira), pazarlik: '1' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  z = await zeile();
  assert.deepStrictEqual([z.kategori_id, z.pazarlik, z.teklife_acik], [kira, false, false]);
});

test('Detail: Satıcı-T.C. nur als ja/nein, Hauptkategorie, Kategoriepfad', async () => {
  const r = await api('GET', `/ilanlar/${vhb.uuid}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(typeof r.body.satici_tc_kayitli, 'boolean');
  assert.strictEqual(typeof r.body.satici_aktif_ilan, 'number');
  assert.strictEqual(r.body.ana_kategori_slug, 'kiralama');
  assert.match(r.body.kategori_yolu, /^Kiralama › /);
  assert.ok(!('tc_no_hash' in r.body) && !('tc_maske' in r.body));
  assert.strictEqual(r.body.teklife_acik, false);
});
