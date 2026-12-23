// ════════════════════════════════════════════════════════════════════════════
//  Fix 29 (Burak 20.12.2026): Örnek-Vitrin, Austausch-Automatik, Satıldı sichtbar + gesperrt,
//  Rückfrage „Ürününü sattın mı? / Ürünü aldın mı?“, Örnek-Süper.
//  Alle İlanlar legt der Test selbst an (test_verisi=true, Titel „TEST fix29 …“) und räumt sie samt
//  Teklif/Konversation/Bildirim/Satış-Kaydı wieder weg. Die Muster-İlanlar auf Staging werden nie
//  verbraucht: degisimLauf läuft nur mit { ilanIds, ornekIds } (eigene İlanlar), satildiSoru.lauf mit nurIlanIds.
//  Konten: Verkäufer 72, Käufer 71 (Kimlik für die Dauer per kimlikSicher), Konto 15 ohne Kimlik für die
//  Sichtbarkeitsprüfung. Nie id 1, keine echten Kunden.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer, kimlikSicher } = require('./_hilfe');
const ov = require('../src/lib/ornekVitrin');
const ss = require('../src/lib/satildiSoru');
const { oeffentlichSql } = require('../src/lib/oeffentlich');

const SATICI = 72, ALICI = 71, OHNE_KIMLIK = 15;
const SPA = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const angelegt = [];          // ilan ids
let kimlikZurueck = null;
let kat = null;

async function ilan(o = {}) {
  const { rows: [r] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, aciklama, fiyat, sehir, ilan_durum, yayin_durum, test_verisi,
      pazarlik, teklife_acik, ornek_vitrin, ornek_super, boost_type, boost_bitis, created_at)
    VALUES($1,$2,$3,'TEST fix29',$4,'Ankara',$5,'canli',true,true,true,$6,$7,$8,$9, now() - make_interval(mins => $10)) RETURNING id, uuid::text AS uuid`,
  [o.user || SATICI, o.kat || kat.id, 'TEST fix29 ' + (o.ad || 'ilan'), o.fiyat || 1000, o.durum || 'aktif',
    !!o.ornek, !!o.ornekSuper, o.super ? 'super' : null, o.super ? (o.ornekSuper ? ov.ORNEK_SUPER_BITIS : new Date(Date.now() + 86400000)) : null,
    o.alterMin || 0]);
  await q("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/test.jpg',0,true)", [r.id]);
  angelegt.push(r.id);
  return r;
}
const durumVon = async (id) => (await q('SELECT ilan_durum, ornek_super, boost_type, ornek_vitrin_ende_at, alici_id FROM ilanlar WHERE id=$1', [id])).rows[0];

test.before(async () => {
  kimlikZurueck = await kimlikSicher([SATICI, ALICI]);
  // leere Kategorie unter Elektronik (sichtbarer Bereich), damit die Liste nur unsere İlanlar zeigt
  const { rows: [k] } = await q(`SELECT k.id, k.slug FROM kategoriler k
     WHERE k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug='elektronik')] AND k.id <> (SELECT id FROM kategoriler WHERE slug='elektronik')
       AND NOT EXISTS (SELECT 1 FROM ilanlar i WHERE i.kategori_id=k.id)
       AND NOT EXISTS (SELECT 1 FROM kategoriler c WHERE c.ust_id=k.id)
     ORDER BY k.id LIMIT 1`);
  assert.ok(k, 'leere Elektronik-Unterkategorie');
  kat = k;
  // Fragen-Anlässe ab 10 Tagen vorher zulassen (Migration setzt den Start auf „jetzt“)
  ss._baslangicSetze(new Date(Date.now() - 10 * 86400000));
});

test.after(async () => {
  try {
    if (angelegt.length) {
      const { rows } = await q('SELECT uuid::text u FROM ilanlar WHERE id = ANY($1)', [angelegt]);
      await q(`DELETE FROM bildirimler WHERE kaynak_tip='ilan' AND kaynak_id = ANY($1)`, [angelegt]);
      await q(`DELETE FROM bildirimler WHERE tip='satis' AND user_id=$1 AND icerik LIKE '%TEST fix29%'`, [ALICI]);
      await q('DELETE FROM satis_kayitlari WHERE ilan_id = ANY($1)', [angelegt]).catch(() => {});
      await q('DELETE FROM mesajlar WHERE konusma_id IN (SELECT id FROM konusmalar WHERE ilan_id = ANY($1))', [angelegt]);
      await q('DELETE FROM konusmalar WHERE ilan_id = ANY($1)', [angelegt]);
      await q('DELETE FROM teklifler WHERE ilan_id = ANY($1)', [angelegt]);
      await q('DELETE FROM ilan_takipciler WHERE ilan_id = ANY($1)', [angelegt]).catch(() => {});
      await q('DELETE FROM sepet WHERE ilan_id = ANY($1)', [angelegt]).catch(() => {});
      await q('DELETE FROM ilanlar WHERE id = ANY($1) AND test_verisi', [angelegt]);
      const { deleteListing } = require('../src/lib/meiliSync');
      for (const r of rows) await deleteListing(r.u).catch(() => {});
    }
  } finally {
    if (kimlikZurueck) await kimlikZurueck();
    await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
  }
});

test('1: Örnek ist ohne Kimlik sichtbar (Detail + Sichtbarkeitsregel), normale İlan desselben Kontos nicht', async () => {
  const { rows: [u] } = await q('SELECT tc_dogrulama_durumu d FROM users WHERE id=$1 AND test_verisi', [OHNE_KIMLIK]);
  assert.ok(u && u.d !== 'dogrulandi', 'Konto 15 ohne geprüfte Kimlik');
  const o = await ilan({ user: OHNE_KIMLIK, ad: 'ornek ohne kimlik', ornek: true });
  const n = await ilan({ user: OHNE_KIMLIK, ad: 'normal ohne kimlik' });
  const { rows } = await q(`SELECT i.id FROM ilanlar i WHERE i.id = ANY($1) AND ${oeffentlichSql('i', { bereich: false })}`, [[o.id, n.id]]);
  assert.deepStrictEqual(rows.map((r) => r.id), [o.id], 'nur die Örnek-İlan ist öffentlich');
  const d = await api('GET', `/ilanlar/${o.uuid}`);
  assert.strictEqual(d.status, 200);
  const il = d.body.ilan || d.body;
  assert.strictEqual(il.ornek_vitrin, true);
  assert.notStrictEqual(il.satici_tc_dogrulandi, true, 'kein Kimlik-Häkchen');
  assert.strictEqual((await api('GET', `/ilanlar/${n.uuid}`)).status, 404, 'normale İlan ohne Kimlik bleibt unsichtbar');
});

test('4: API-Sperre ornek_ilan für Mesaj, Teklif, Kauf, Değerlendirme, Takip', async () => {
  const o = await ilan({ ad: 'ornek sperre', ornek: true });
  const tok = await tokenFuer(ALICI);
  const pruef = (r, was) => { assert.strictEqual(r.status, 403, `${was}: ${JSON.stringify(r.body)}`); assert.strictEqual(r.body.kod, 'ornek_ilan', was); };
  pruef(await api('POST', '/mesajlar/konusma', { token: tok, body: { ilan_uuid: o.uuid } }), 'konusma');
  pruef(await api('POST', '/teklifler', { token: tok, body: { ilan_uuid: o.uuid, teklif_fiyat: 900 } }), 'teklif');
  pruef(await api('POST', '/sepet', { token: tok, body: { ilan_uuid: o.uuid } }), 'sepet');
  pruef(await api('POST', '/degerlendirme', { token: tok, body: { ilan_uuid: o.uuid, puan: 5, degerlendirilen_id: SATICI } }), 'degerlendirme');
  pruef(await api('POST', `/ilanlar/${o.id}/takip`, { token: tok }), 'takip');
  // bestehende Konversation (z. B. von vor der Markierung) → keine neue Nachricht
  const { rows: [k] } = await q('INSERT INTO konusmalar(ilan_id, alici_id, satici_id) VALUES($1,$2,$3) RETURNING id', [o.id, ALICI, SATICI]);
  pruef(await api('POST', `/mesajlar/konusma/${k.id}/mesaj`, { token: tok, body: { metin: 'TEST fix29 merhaba' } }), 'mesaj');
  assert.strictEqual((await q('SELECT count(*)::int n FROM mesajlar WHERE konusma_id=$1', [k.id])).rows[0].n, 0);
});

test('9: Satıldı – keine neue Konversation/Teklif/Kauf/Takip (ilan_satildi), bestehende Konversation bleibt', async () => {
  const s = await ilan({ ad: 'satildi sperre', durum: 'satildi' });
  const tok = await tokenFuer(ALICI);
  const pruef = (r, was) => { assert.strictEqual(r.status, 403, `${was}: ${JSON.stringify(r.body)}`); assert.strictEqual(r.body.kod, 'ilan_satildi', was); };
  pruef(await api('POST', '/mesajlar/konusma', { token: tok, body: { ilan_uuid: s.uuid } }), 'konusma neu');
  pruef(await api('POST', '/teklifler', { token: tok, body: { ilan_uuid: s.uuid, teklif_fiyat: 900 } }), 'teklif');
  pruef(await api('POST', '/sepet', { token: tok, body: { ilan_uuid: s.uuid } }), 'sepet');
  pruef(await api('POST', `/ilanlar/${s.id}/takip`, { token: tok }), 'takip');
  const { rows: [k] } = await q('INSERT INTO konusmalar(ilan_id, alici_id, satici_id) VALUES($1,$2,$3) RETURNING id', [s.id, ALICI, SATICI]);
  const r = await api('POST', '/mesajlar/konusma', { token: tok, body: { ilan_uuid: s.uuid } });
  assert.strictEqual(r.status, 200, 'bestehende Konversation wird geöffnet');
  assert.strictEqual(Number((r.body.konusma || r.body).id), k.id);
});

test('9: Satıldı in Listen hinter den verfügbaren; Schalter/Grenze blenden aus (Testkopf)', async (t) => {
  if (process.env.KAPBENI_TEST_INSTANZ !== '1') return t.skip('nur in der Testinstanz (X-KB-Test-Satildi)');
  const s = await ilan({ ad: 'liste satildi', durum: 'satildi', alterMin: 0 });
  const a = await ilan({ ad: 'liste aktif', alterMin: 60 });   // älter, steht trotzdem vorn
  const liste = async (v) => {
    const r = await api('GET', `/ilanlar?kategori=${encodeURIComponent(kat.slug)}&limit=50`, { headers: { 'X-KB-Test-Satildi': v } });
    assert.strictEqual(r.status, 200);
    const arr = Array.isArray(r.body) ? r.body : (r.body.ilanlar || r.body.data || []);
    return arr.map((x) => String(x.uuid || x.id));
  };
  const g = await liste('goster');
  assert.ok(g.includes(s.uuid) && g.includes(a.uuid), JSON.stringify(g));
  assert.ok(g.indexOf(a.uuid) < g.indexOf(s.uuid), 'verfügbar vor Satıldı');
  const h = await liste('gizle');
  assert.ok(h.includes(a.uuid) && !h.includes(s.uuid), 'Satıldı ausgeblendet');
  // Grenze: Zähler echter İlanlar ≥ Schwelle → ausgeblendet (Testprozess, ohne Kopf)
  ov._test.setze({ satildiGoster: true, esik: 5, echt: 5 });
  assert.strictEqual(ov.satildiSichtbar(), false);
  ov._test.setze({ satildiGoster: true, esik: 1000, echt: 4 });
  assert.strictEqual(ov.satildiSichtbar(), true);
  ov._test.setze({ satildiGoster: false });
  assert.strictEqual(ov.satildiSichtbar(), false);
  ov._test.setze({ satildiGoster: true });
});

test('5/17: Ablösung 1:1 (älteste Örnek zuerst, Süper nimmt Örnek-Süper), je İlan genau einmal, ohne Örnek nichts', async () => {
  const oA = await ilan({ ad: 'ornek A alt', ornek: true, alterMin: 300 });
  const oS = await ilan({ ad: 'ornek super', ornek: true, ornekSuper: true, super: true, alterMin: 400 });
  const oB = await ilan({ ad: 'ornek B neu', ornek: true, alterMin: 100 });
  const ornekIds = [oA.id, oS.id, oB.id];
  const r1 = await ilan({ ad: 'echt 1' });
  let o = await ov.degisimLauf({ ilanIds: [r1.id], ornekIds });
  assert.strictEqual(o.gezaehlt, 1); assert.strictEqual(o.ausgeblendet, 1);
  assert.strictEqual((await durumVon(oA.id)).ilan_durum, 'pasif', 'älteste normale Örnek geht zuerst');
  assert.ok((await durumVon(oA.id)).ornek_vitrin_ende_at);
  assert.strictEqual((await durumVon(oS.id)).ilan_durum, 'aktif', 'Örnek-Süper bleibt vor normalen Örnek');
  // zweiter Lauf: r1 zählt nicht erneut
  o = await ov.degisimLauf({ ilanIds: [r1.id], ornekIds });
  assert.strictEqual(o.gezaehlt, 0); assert.strictEqual((await durumVon(oB.id)).ilan_durum, 'aktif');
  // echtes Süper: zählt normal (oB weg) und nimmt dem Örnek-Süper das Süper (bleibt sichtbar)
  const r2 = await ilan({ ad: 'echt super', super: true });
  o = await ov.degisimLauf({ ilanIds: [r2.id], ornekIds });
  assert.strictEqual(o.gezaehlt, 1); assert.strictEqual(o.super_gezaehlt, 1); assert.strictEqual(o.super_beendet, 1);
  assert.strictEqual((await durumVon(oB.id)).ilan_durum, 'pasif');
  const s = await durumVon(oS.id);
  assert.strictEqual(s.ilan_durum, 'aktif'); assert.strictEqual(s.ornek_super, false); assert.strictEqual(s.boost_type, null);
  // keine Örnek mehr verfügbar → gezählt, nichts ausgeblendet; Satıldı zählt nie
  const r3 = await ilan({ ad: 'echt 3' });
  const r4 = await ilan({ ad: 'echt satildi', durum: 'satildi' });
  o = await ov.degisimLauf({ ilanIds: [r3.id, r4.id], ornekIds: [oA.id, oB.id] });
  assert.strictEqual(o.gezaehlt, 1, 'nur die verfügbare zählt'); assert.strictEqual(o.ausgeblendet, 0);
  assert.strictEqual((await q('SELECT vitrin_ausgleich_at FROM ilanlar WHERE id=$1', [r4.id])).rows[0].vitrin_ausgleich_at, null);
});

test('5: Testdaten zählen nie als echt; Cron ohne Testscope rührt Test-İlanlar nicht an', async () => {
  const t1 = await ilan({ ad: 'kein echt' });
  const { rows: [n] } = await q(`SELECT count(*)::int n FROM ilanlar i WHERE i.id=$1 AND ${ov.echtSql('i')}`, [t1.id]);
  assert.strictEqual(n.n, 0);
  // Süper-Cron ignoriert Örnek (keine Ablauf-Bildirimler)
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'superIlan.js'), 'utf8');
  const cron = src.slice(src.indexOf('async function cronLauf'));
  assert.ok((cron.match(/ornek_vitrin/g) || []).length >= 2, 'cronLauf schließt Örnek aus');
});

test('11–13: angenommenes Teklif → Fragen; Käufer „aldım“ → Verkäufer gefragt, ohne Antwort bleibt online', async () => {
  const L = await ilan({ ad: 'soru teklif' });
  await q(`INSERT INTO teklifler(ilan_id, alici_id, satici_id, teklif_fiyat, status, guncellendi_at)
    VALUES($1,$2,$3,900,'kabul', now() - interval '4 days')`, [L.id, ALICI, SATICI]);
  let o = await ss.lauf({ nurIlanIds: [L.id] });
  assert.strictEqual(o.teklif, 2, JSON.stringify(o));
  o = await ss.lauf({ nurIlanIds: [L.id] });
  assert.strictEqual(o.teklif, 0, 'je Anlass nur einmal');
  const tA = await tokenFuer(ALICI), tS = await tokenFuer(SATICI);
  const fa = (await api('GET', `/satildi-soru/ilan/${L.uuid}`, { token: tA })).body.sorular;
  assert.strictEqual(fa.length, 1); assert.strictEqual(fa[0].rol, 'alici');
  const { rows: [b] } = await q(`SELECT link FROM bildirimler WHERE user_id=$1 AND tip='satildi_soru' AND kaynak_id=$2`, [ALICI, L.id]);
  assert.strictEqual(b.link, `/#/ilan/${L.uuid}?satildi=sor`);
  // fremde Frage beantworten → 404
  assert.strictEqual((await api('POST', `/satildi-soru/${fa[0].id}/cevap`, { token: tS, body: { cevap: 'evet' } })).status, 404);
  const r = await api('POST', `/satildi-soru/${fa[0].id}/cevap`, { token: tA, body: { cevap: 'evet' } });
  assert.strictEqual(r.body.durum, 'alici_bildirdi');
  assert.strictEqual((await durumVon(L.id)).ilan_durum, 'aktif', 'Käufer allein ändert nichts sofort');
  const fs1 = (await api('GET', `/satildi-soru/ilan/${L.uuid}`, { token: tS })).body.sorular;
  assert.strictEqual(fs1[0].rol, 'satici'); assert.strictEqual(fs1[0].alici_bildirdi, true);
  assert.ok((await q(`SELECT 1 FROM bildirimler WHERE user_id=$1 AND tip='satildi_alici' AND kaynak_id=$2`, [SATICI, L.id])).rows[0]);
  // 23.12.2026: keine 48-Std.-Automatik mehr – ohne Antwort des Verkäufers bleibt die Anzeige online
  await q(`UPDATE satildi_sorulari SET cevap_at = now() - interval '49 hours' WHERE ilan_id=$1 AND rol='alici'`, [L.id]);
  o = await ss.lauf({ nurIlanIds: [L.id] });
  assert.strictEqual((await durumVon(L.id)).ilan_durum, 'aktif', 'nach 49 h weiter online');
  assert.strictEqual((await api('POST', `/satildi-soru/${fs1[0].id}/cevap`, { token: tS, body: { cevap: 'evet' } })).body.durum, 'satildi');
  const d = await durumVon(L.id);
  assert.strictEqual(d.ilan_durum, 'satildi'); assert.strictEqual(d.alici_id, ALICI);
  assert.strictEqual((await q('SELECT count(*)::int n FROM satildi_sorulari WHERE ilan_id=$1 AND kapandi_at IS NULL', [L.id])).rows[0].n, 0);
});

test('13: Verkäufer „Evet, sattım“ → sofort Satıldı (Käufer aus dem Teklif); „Hâlâ satışta“ beendet den Anlass', async () => {
  const L = await ilan({ ad: 'soru evet' });
  await q(`INSERT INTO teklifler(ilan_id, alici_id, satici_id, teklif_fiyat, status, guncellendi_at)
    VALUES($1,$2,$3,900,'kabul', now() - interval '4 days')`, [L.id, ALICI, SATICI]);
  await ss.lauf({ nurIlanIds: [L.id] });
  const tS = await tokenFuer(SATICI);
  const f = (await api('GET', `/satildi-soru/ilan/${L.uuid}`, { token: tS })).body.sorular[0];
  assert.strictEqual((await api('POST', `/satildi-soru/${f.id}/cevap`, { token: tS, body: { cevap: 'evet' } })).body.durum, 'satildi');
  const d = await durumVon(L.id);
  assert.strictEqual(d.ilan_durum, 'satildi'); assert.strictEqual(d.alici_id, ALICI);

  // Konversation mit Nachrichten beider Seiten, 3 Tage still → Fragen; Verkäufer „Hâlâ satışta“
  const K = await ilan({ ad: 'soru konusma' });
  const { rows: [k] } = await q('INSERT INTO konusmalar(ilan_id, alici_id, satici_id) VALUES($1,$2,$3) RETURNING id', [K.id, ALICI, SATICI]);
  await q(`INSERT INTO mesajlar(konusma_id, gonderen_id, metin, created_at) VALUES($1,$2,'TEST fix29 a', now() - interval '5 days'),
    ($1,$3,'TEST fix29 b', now() - interval '4 days')`, [k.id, ALICI, SATICI]);
  const o = await ss.lauf({ nurIlanIds: [K.id] });
  assert.strictEqual(o.konusma, 2, JSON.stringify(o));
  const fk = (await api('GET', `/satildi-soru/ilan/${K.uuid}`, { token: tS })).body.sorular[0];
  assert.strictEqual((await api('POST', `/satildi-soru/${fk.id}/cevap`, { token: tS, body: { cevap: 'satista' } })).body.durum, 'satista');
  assert.strictEqual((await durumVon(K.id)).ilan_durum, 'aktif');
  assert.deepStrictEqual((await api('GET', `/satildi-soru/ilan/${K.uuid}`, { token: await tokenFuer(ALICI) })).body.sorular, [], 'Käufer-Frage zum Anlass zu');
  // nur einseitige Konversation → keine Frage
  const E = await ilan({ ad: 'soru einseitig' });
  const { rows: [k2] } = await q('INSERT INTO konusmalar(ilan_id, alici_id, satici_id) VALUES($1,$2,$3) RETURNING id', [E.id, ALICI, SATICI]);
  await q(`INSERT INTO mesajlar(konusma_id, gonderen_id, metin, created_at) VALUES($1,$2,'TEST fix29 c', now() - interval '5 days')`, [k2.id, ALICI]);
  assert.strictEqual((await ss.lauf({ nurIlanIds: [E.id] })).konusma, 0);
});

test('12: höchstens 2 Erinnerungen im Abstand von 3 Tagen, danach Ruhe', async () => {
  const L = await ilan({ ad: 'soru erinnerung' });
  await q(`INSERT INTO teklifler(ilan_id, alici_id, satici_id, teklif_fiyat, status, guncellendi_at)
    VALUES($1,$2,$3,900,'kabul', now() - interval '4 days')`, [L.id, ALICI, SATICI]);
  await ss.lauf({ nurIlanIds: [L.id] });
  const zahl = async () => (await q(`SELECT count(*)::int n FROM bildirimler WHERE user_id=$1 AND tip='satildi_soru' AND kaynak_id=$2`, [SATICI, L.id])).rows[0].n;
  // Bildirim-Zeilen können zusammengefasst werden – maßgeblich ist sayi in satildi_sorulari
  const sayi = async () => (await q(`SELECT sayi, kapandi_at FROM satildi_sorulari WHERE ilan_id=$1 AND rol='satici'`, [L.id])).rows[0];
  assert.strictEqual((await sayi()).sayi, 1);
  assert.strictEqual((await ss.lauf({ nurIlanIds: [L.id] })).hatirlatma, 0, 'vor Ablauf von 3 Tagen keine Erinnerung');
  for (const erwartet of [2, 3]) {
    await q(`UPDATE satildi_sorulari SET son_soru_at = now() - interval '73 hours' WHERE ilan_id=$1`, [L.id]);
    const o = await ss.lauf({ nurIlanIds: [L.id] });
    assert.strictEqual(o.hatirlatma, 2, 'Verkäufer und Käufer');
    assert.strictEqual((await sayi()).sayi, erwartet);
  }
  await q(`UPDATE satildi_sorulari SET son_soru_at = now() - interval '73 hours' WHERE ilan_id=$1`, [L.id]);
  const o = await ss.lauf({ nurIlanIds: [L.id] });
  assert.strictEqual(o.hatirlatma, 0);
  const s = await sayi();
  assert.strictEqual(s.sayi, 3); assert.ok(s.kapandi_at, 'nach 2 Erinnerungen geschlossen');
  assert.ok((await zahl()) >= 1);
});

test('14/15: keine Inhaltsanalyse; Texte in 7 Sprachen; UI-Bausteine vorhanden', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'satildiSoru.js'), 'utf8');
  assert.ok(!/m\.metin|mesajlar\.metin|\bmetin\b.*FROM mesajlar/.test(src), 'Nachrichtentexte werden nicht gelesen');
  const schluessel = ['Ürününü sattın mı?', 'Ürünü aldın mı?', 'Evet, sattım', 'Hâlâ satışta', 'Evet, aldım', 'Bu bir örnek ilandır. Sen de ilan ver!',
    'Süper İlanlar öne çıkarılan ilanlardır.', 'Buradaki ilanlar örnektir – sen de ilanını Süper yap.'];
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const f = fs.readFileSync(path.join(SPA, 'i18n', d, 'fix29.ts'), 'utf8');
    for (const k of schluessel) assert.ok(f.includes(`'${k}':`), `${d}: ${k}`);
    const b = fs.readFileSync(path.join(SPA, 'i18n', d, 'bildirim.ts'), 'utf8');
    assert.ok(b.includes('Ürününü sattın mı?'), `${d}: Bildirim-Vorlage`);
  }
  const det = fs.readFileSync(path.join(SPA, 'pages', 'Details.tsx'), 'utf8');
  for (const s of ['data-testid="ornek-kutu"', 'SatildiSoruKutu', 'kb-satildi-kutu']) assert.ok(det.includes(s), s);
  // Details.tsx nennt die Sperrbegriffe in alten Kommentaren – geprüft werden die neuen Bausteine
  const alle = [fs.readFileSync(path.join(SPA, 'components', 'kb', 'SatildiSoruKutu.tsx'), 'utf8'),
    fs.readFileSync(path.join(SPA, 'components', 'kb', 'SuperNot.tsx'), 'utf8'), src].join('\n').toLowerCase();
  for (const v of ['güvence', 'güvenli ödeme', 'treuhand', 'kargo takibi', 'ilan incelenir']) assert.ok(!alle.includes(v), v);
});
