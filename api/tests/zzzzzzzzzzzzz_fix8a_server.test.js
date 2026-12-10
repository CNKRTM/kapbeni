// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a (10.12.2026) – Server-Teil
//  K6  Video nur für Süper İlan: Upload ohne Süper abgelehnt (POST + PUT), Detail-API blendet das Video
//      ohne Süper aus (Eigentümer sieht es mit video_gizli), mit Süper sichtbar; Tagesjob löscht nur
//      Videos, die seit > 90 Tagen ohne Süper sind (direkt aufgerufen, nur an eigenen Testanzeigen).
//  E2  Einheitliche İlan-Nummer = ilan_no (Süper-Produktname, Bestellansicht)
//  E4  Strukturierter Produktname (urun) für die SPA
//  E5  Tageshöchstzahl benzer_super aus der Einstellung
//  E12 push-kayit-hatasi schreibt push_log (und wird weggeräumt), Admin-Deneme nur Quelltextprüfung
//  Testanzeigen gehören Testkonto 641 (test_verisi) und werden am Ende gelöscht. Kein Push an Geräte
//  (642 und 547 haben echte Geräte – werden nicht benutzt).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer, kimlikSicher } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const SATICI = 641;   // e2e2 (test_verisi)
const MARKE = 'FIX8A-SERVER-TEST';
const ilanIds = [];
let kimlikZurueck = null;
let pushLogAb = null;

async function testIlan(o = {}) {
  const { rows: [k] } = await q("SELECT id FROM kategoriler WHERE slug='antika'");
  const { rows: [r] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi, boost_type, boost_bitis)
    VALUES($1,$2,$3,100,'Ankara','aktif','canli',true,$4,$5) RETURNING id, uuid, ilan_no`,
  [SATICI, k.id, `${MARKE} ${o.ad || ''}`.trim(), o.super ? 'super' : null, o.super ? new Date(Date.now() + 86400000) : null]);
  ilanIds.push(r.id);
  return { ...r, uuid: String(r.uuid) };
}
async function videoSetzen(il, gizliTage = null) {
  await q(`UPDATE ilanlar SET has_video=true, video_durum='tamam', video_url=$2, video_poster_url=$3,
      video_gizli_at = CASE WHEN $4::int IS NULL THEN NULL ELSE now() - make_interval(days => $4::int) END
    WHERE id=$1 AND user_id=$5`,
  [il.id, `/uploads/ilanlar/${il.uuid}_video_f8atest.mp4`, `/uploads/ilanlar/${il.uuid}_poster_f8atest.webp`, gizliTage, SATICI]);
}

test.before(async () => {
  kimlikZurueck = await kimlikSicher([SATICI]);
  pushLogAb = (await q('SELECT COALESCE(max(id),0)::bigint AS m FROM push_log')).rows[0].m;
});

test.after(async () => {
  if (ilanIds.length) {
    await q('DELETE FROM video_silme_log WHERE ilan_id = ANY($1::int[])', [ilanIds]);
    await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND user_id=$2 AND test_verisi', [ilanIds, SATICI]);
  }
  await q(`DELETE FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2 AND test_verisi`, [SATICI, MARKE + '%']);
  await q("DELETE FROM medya_r2 WHERE key LIKE '%_f8atest.%'").catch(() => {});
  await q("DELETE FROM push_log WHERE user_id=$1 AND durum='kayit_hatasi' AND id > $2", [SATICI, pushLogAb]);
  const { rows: [r] } = await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2', [SATICI, MARKE + '%']);
  assert.strictEqual(r.n, 0, 'Testanzeigen weggeräumt');
  if (kimlikZurueck) await kimlikZurueck();
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

const yalniz = async () => require('../src/lib/videoSuper').yalnizSuperFrisch();

test('K6: Video-Upload ohne Süper abgelehnt (PUT an eigene Anzeige, POST neue Anzeige)', async (t) => {
  if (!(await yalniz())) return t.skip('Schalter video_yalniz_super ist aus');
  const il = await testIlan({ ad: 'upload' });
  const token = await tokenFuer(SATICI);
  const f = new FormData();
  f.append('video', new Blob([Buffer.from('kein echtes video')], { type: 'video/mp4' }), 'v.mp4');
  const r = await api('PUT', `/ilanlar/${il.uuid}`, { token, form: f });
  assert.strictEqual(r.status, 403, JSON.stringify(r.body));
  assert.strictEqual(r.body.kod, 'video_super_gerekli');
  const { rows: [nach] } = await q('SELECT has_video, video_url, video_durum FROM ilanlar WHERE id=$1', [il.id]);
  assert.ok(!nach.has_video && !nach.video_url && !nach.video_durum, 'nichts geschrieben');

  const { rows: [k] } = await q("SELECT id FROM kategoriler WHERE slug='antika'");
  const g = new FormData();
  for (const [a, v] of Object.entries({ baslik: `${MARKE} post`, aciklama: 'Automatischer Test, nichts wird angelegt.', fiyat: '100',
    kategori_id: String(k.id), sehir: 'Ankara', durum: 'kullanilmis' })) g.append(a, v);
  g.append('video', new Blob([Buffer.from('kein echtes video')], { type: 'video/mp4' }), 'v.mp4');
  const p = await api('POST', '/ilanlar', { token, form: g });
  assert.strictEqual(p.status, 403, JSON.stringify(p.body));
  assert.strictEqual(p.body.kod, 'video_super_gerekli');
  const { rows: [c] } = await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1 AND baslik=$2', [SATICI, `${MARKE} post`]);
  assert.strictEqual(c.n, 0, 'kein İlan angelegt');
});

test('K6: Detail-API – ohne Süper ausgeblendet (Eigentümer mit video_gizli), mit Süper sichtbar', async (t) => {
  if (!(await yalniz())) return t.skip('Schalter video_yalniz_super ist aus');
  const il = await testIlan({ ad: 'detay' });
  await videoSetzen(il);
  const fremd = await api('GET', `/ilanlar/${il.uuid}?medya=1`);
  assert.strictEqual(fremd.status, 200, JSON.stringify(fremd.body));
  assert.strictEqual(fremd.body.has_video, false);
  assert.strictEqual(fremd.body.video_url, null);
  assert.strictEqual(fremd.body.video_poster_url, null);

  const token = await tokenFuer(SATICI);
  const eigen = (await api('GET', `/ilanlar/${il.uuid}`, { token })).body;
  assert.ok(eigen.video_url, 'Eigentümer sieht sein Video');
  assert.strictEqual(eigen.video_gizli, true);
  assert.strictEqual(eigen.super_aktif, false);
  assert.strictEqual(eigen.video_yukleme_izni, false);
  assert.ok(eigen.video_silinme_tarihi, 'Löschdatum angegeben');
  const benim = (await api('GET', '/ilanlar/benim', { token })).body.ilanlar.find((x) => x.id === il.id);
  assert.strictEqual(benim.video_gizli, true);

  // Süper nur an DIESER Testanzeige setzen → sichtbar, ohne an den Daten etwas zu löschen
  await q("UPDATE ilanlar SET boost_type='super', boost_bitis=now() + interval '1 day' WHERE id=$1 AND user_id=$2", [il.id, SATICI]);
  const mit = (await api('GET', `/ilanlar/${il.uuid}?medya=1`)).body;
  assert.strictEqual(mit.has_video, true);
  assert.match(mit.video_url, /_video_f8atest\.mp4$/);
  const eigen2 = (await api('GET', `/ilanlar/${il.uuid}`, { token })).body;
  assert.strictEqual(eigen2.video_gizli, false);
  assert.strictEqual(eigen2.video_yukleme_izni, true);

  // Süper abgelaufen → wieder ausgeblendet, Video in der DB unverändert
  await q("UPDATE ilanlar SET boost_bitis=now() - interval '1 minute' WHERE id=$1 AND user_id=$2", [il.id, SATICI]);
  assert.strictEqual((await api('GET', `/ilanlar/${il.uuid}?medya=1`)).body.video_url, null);
  const { rows: [db] } = await q('SELECT video_url FROM ilanlar WHERE id=$1', [il.id]);
  assert.ok(db.video_url, 'nicht gelöscht, nur ausgeblendet');
});

test('K6: öffentliche Feldliste blendet ohne Süper aus (lib/oeffentlich)', async (t) => {
  if (!(await yalniz())) return t.skip('Schalter aus');
  const { oeffentlichListe } = require('../src/lib/oeffentlich');
  const ohne = oeffentlichListe({ id: 1, has_video: true, video_url: '/x.mp4', video_poster_url: '/p.webp', super: false });
  assert.strictEqual(ohne.has_video, false); assert.strictEqual(ohne.video_url, null);
  const mit = oeffentlichListe({ id: 1, has_video: true, video_url: '/x.mp4', super: true });
  assert.strictEqual(mit.has_video, true); assert.strictEqual(mit.video_url, '/x.mp4');
  // ohne Feld super (Favoriten: i.*) entscheidet boost_type/boost_bitis
  const fav = oeffentlichListe({ id: 1, has_video: true, video_url: '/x.mp4', boost_type: 'super', boost_bitis: new Date(Date.now() + 60000) });
  assert.strictEqual(fav.has_video, true);
});

test('K6: Tagesjob – nur Videos > 90 Tage ohne Süper werden gelöscht (mit Protokoll)', async () => {
  const vs = require('../src/lib/videoSuper');
  const alt = await testIlan({ ad: 'cron alt' });
  const jung = await testIlan({ ad: 'cron jung' });
  const sup = await testIlan({ ad: 'cron super', super: true });
  const neu = await testIlan({ ad: 'cron neu' });
  await videoSetzen(alt, 91);
  await videoSetzen(jung, 10);
  await videoSetzen(sup, 200);   // aktives Süper rettet auch ein altes Datum
  await videoSetzen(neu, null);  // noch ohne Zeitpunkt
  const nur = [alt.id, jung.id, sup.id, neu.id];

  const z = await vs.gizliZeitPflegen({ nurIds: nur });
  assert.strictEqual(z.temizlenen, 1, 'Süper → video_gizli_at geleert');
  assert.strictEqual(z.isaretlenen, 1, 'neues Video ohne Süper bekommt Zeitpunkt');
  const s = await vs.eskiVideolariSil({ nurIds: nur, meili: false });
  assert.strictEqual(s.silinen, 1);

  const { rows } = await q('SELECT id, video_url, has_video, video_gizli_at FROM ilanlar WHERE id = ANY($1::int[])', [nur]);
  const m = new Map(rows.map((r) => [r.id, r]));
  assert.strictEqual(m.get(alt.id).video_url, null); assert.strictEqual(m.get(alt.id).has_video, false);
  assert.ok(m.get(jung.id).video_url, '10 Tage: bleibt');
  assert.ok(m.get(sup.id).video_url, 'Süper: bleibt'); assert.strictEqual(m.get(sup.id).video_gizli_at, null);
  assert.ok(m.get(neu.id).video_url && m.get(neu.id).video_gizli_at, 'neu: bleibt, Zeitpunkt gesetzt');
  const { rows: log } = await q('SELECT ilan_id, user_id, sebep FROM video_silme_log WHERE ilan_id = ANY($1::int[])', [nur]);
  assert.deepStrictEqual(log.map((x) => x.ilan_id), [alt.id]);
  assert.strictEqual(log[0].user_id, SATICI);
  // Quelltext: Job im Cron-Plan, nicht in der Testinstanz
  const cron = lies(ROOT, 'api', 'src', 'lib', 'cron.js');
  assert.match(cron, /plan\('video_super'/);
  assert.match(lies(ROOT, 'api', 'src', 'index.js'), /if \(!TEST_INSTANZ\)[^\n]*lib\/cron/);
});

test('E2/E4: Süper-Produktname mit ilan_no, strukturierte Felder urun', async () => {
  const il = await testIlan({ ad: 'e2' });
  const S = require('../src/lib/superIlan');
  const { rows: [f] } = await q("SELECT kod FROM super_fiyatlar WHERE aktif AND tur='bireysel' ORDER BY sira, id LIMIT 1");
  if (f) {
    const h = await S.hesaplaSuper(pool, { id: SATICI, hesap_tipi: 'bireysel' }, { ilan_id: il.id, kod: f.kod });
    assert.ok(h.urun_adi.includes(`(İlan No ${il.ilan_no})`), h.urun_adi);
    assert.strictEqual(String(h.snapshot.ilan_no), String(il.ilan_no));
  }
  const PS = require('../src/lib/paketSiparis');
  const g = PS.kundeGorunum({ kalem_tipi: 'super', urun_adi: 'Kap Beni Süper İlan 1 gün (İlan No 10000001)', urun_snapshot: { gun: 1, ilan_no: 10000001 }, ilan_no_guncel: 11111 });
  assert.deepStrictEqual(g.urun, { tip: 'super', gun: 1, ilan_no: 11111 });
  assert.strictEqual(g.urun_adi, 'Kap Beni Süper İlan 1 gün (İlan No 10000001)', 'gespeicherter Text unverändert');
  assert.strictEqual(PS.kundeGorunum({ kalem_tipi: 'super', urun_snapshot: { gun: 7, ilan_no: 5 } }).urun.ilan_no, 5, 'Rückfall Snapshot');
  assert.strictEqual(PS.kundeGorunum({ kalem_tipi: 'paket', urun_snapshot: {} }).urun, null);
  // Detailseite zeigt ilan_no (nur gelesen) und die SPA baut den Namen über lib/urunAdi.ts
  assert.match(lies(SRC, 'pages', 'Details.tsx'), /data\.ilan_no/);
  assert.match(lies(SRC, 'pages', 'Dashboard.tsx'), /urunAdi\(s\)/);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const tx = lies(SRC, 'i18n', d, 'fix8a_server.ts');
    for (const k of ['Kap Beni Süper İlan {g} gün (İlan No {no})', 'Günde en fazla {n} bildirim, gece gönderilmez.'])
      assert.ok(tx.includes(JSON.stringify(k)), `${d}: ${k}`);
    assert.ok(!/güvence|güvenli ödeme|Treuhand|Kargo takibi|ilan incelenir/i.test(tx), `${d}: verbotene Begriffe`);
  }
});

test('E5: push-tercih liefert benzer_super.gunluk_max aus der Einstellung', async () => {
  const token = await tokenFuer(SATICI);
  const r = await api('GET', '/bildirimler/push-tercih', { token });
  assert.strictEqual(r.status, 200);
  const a = await require('../src/lib/benzerSuper').ayarlar();
  assert.strictEqual(r.body.benzer_super.gunluk_max, a.gunluk_max);
  const src = lies(SRC, 'components', 'kb', 'BildirimAyarlari.tsx');
  assert.match(src, /benzer_super\?\.gunluk_max/);
  assert.ok(!src.includes('Günde en fazla 2 bildirim'), 'fester Text entfernt');
});

test('E12: push-kayit-hatasi schreibt push_log (1× je 10 min)', async () => {
  const token = await tokenFuer(SATICI);
  const r = await api('POST', '/bildirimler/push-kayit-hatasi', { token, body: { hata: 'FIX8A test ' + 'x'.repeat(300), app_surum: '9.9.9', platform: 'android' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.ok, true);
  if (r.body.kaydedildi) {
    const { rows } = await q("SELECT hata, olay, platform FROM push_log WHERE user_id=$1 AND durum='kayit_hatasi' AND id > $2", [SATICI, pushLogAb]);
    assert.strictEqual(rows.length, 1);
    assert.ok(rows[0].hata.length <= 200 && rows[0].hata.startsWith('FIX8A test'));
    assert.strictEqual(rows[0].olay, 'kayit-hatasi:9.9.9');
  }
  const r2 = await api('POST', '/bildirimler/push-kayit-hatasi', { token, body: { hata: 'zweiter' } });
  assert.strictEqual(r2.body.kaydedildi, false, 'Sperre 10 min');
  assert.strictEqual((await api('POST', '/bildirimler/push-kayit-hatasi', { body: { hata: 'x' } })).status, 401);
});

test('E12: Admin – Deneme-Endpunkt, Diagnose, Login-Log (nur Quelltext, kein Push)', () => {
  const u = lies(ROOT, 'admin', 'uygulama.js');
  assert.match(u, /app\.post\('\/admin\/api\/uygulama\/push\/deneme', adminAuth/);
  assert.match(u, /Y\.darf\(req, 'uygulama', 'duzenle'\)/);
  assert.match(u, /< 15000\)/);
  assert.match(u, /zorla: true, olay: 'deneme-admin:' \+ userId/);
  assert.match(u, /olay: 'uygulama\.push_deneme'/);
  assert.match(u, /kayit_hatasi/);
  assert.match(u, /kanal_gruplari/);
  const h = lies(ROOT, 'admin', 'public', 'index.html');
  assert.match(h, /function pushDenemeGonder/);
  assert.match(h, /Kayıtlı cihaz yok:<\/b>/);
  assert.match(lies(ROOT, 'admin', 'server.js'), /olay: 'admin\.giris', modul: 'oturum', aksiyon: 'giris'/);
});
