// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8b, Phase 1 (10.12.2026)
//  K9.3  Suchverlauf als zusätzlicher Auslöser für „Favorilerime ve son aramalarıma benzer Süper İlanlar“:
//        speichern nur mit Zustimmung, Kandidaten aus Suchen (gleiche Ausschlüsse/Grenzen), 30 Tage,
//        Widerruf löscht sofort, Texte in 7 Sprachen, METIN_SURUM v2.
//  8a-1  Video-/Posterdateien ohne aktives Süper nicht direkt abrufbar (Signatur für den Eigentümer, Range/206).
//  8a-3  Adress-Typ (teslimat = İletişim, fatura) wird gespeichert und zurückgegeben.
//  Auswahl-Tests in EINER Transaktion mit ROLLBACK (Testkonten 641/562). API-Tests nur mit 641 (test_verisi),
//  alter Zustand wird exakt wiederhergestellt; Testanzeige, Testdatei und Adressen werden weggeräumt.
//  Kein Push an Geräte (Attrappen).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
// Fix 20: Bereiche Araç/Emlak/Kiralama sind standardmäßig ausgeblendet; die Datei nimmt die ersten freien Kategorien
// (oft Araba/Motosiklet) – für diese Datei einblenden, danach Vorher-Zustand
let _bereichZurueck = null;
test.before(async () => { _bereichZurueck = await require('./_hilfe').bereicheAc(); });
test.after(async () => { if (_bereichZurueck) await _bereichZurueck(); });
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer, BASIS } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const ALICI = 641;    // e2e2-alici (test_verisi)
const SATICI = 562;   // Testkonto mit geprüfter Kimlik (nur Eigentümer der Transaktions-İlanlar)
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const MARKE = 'FIX8B-P1-TEST';
const UPLOAD = '/var/www/kapbeni/uploads/ilanlar';

const bs = require('../src/lib/benzerSuper');
const pushMetin = require('../src/lib/pushMetin');

const ilanIds = [];
const dateien = [];
const adresIds = [];

test.after(async () => {
  for (const d of dateien) { try { fs.unlinkSync(d); } catch { /* weg */ } }
  if (ilanIds.length) await q('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND user_id=$2 AND test_verisi', [ilanIds, ALICI]);
  await q('DELETE FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2 AND test_verisi', [ALICI, MARKE + '%']);
  if (adresIds.length) await q('DELETE FROM adresler WHERE id = ANY($1::int[]) AND kullanici_id=$2', [adresIds, ALICI]);
  const { rows: [r] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2) i,
    (SELECT count(*)::int FROM arama_gecmisi WHERE user_id=$1) a, (SELECT push_benzer_super FROM users WHERE id=$1) an`, [ALICI, MARKE + '%']);
  assert.deepStrictEqual(r, { i: 0, a: 0, an: false }, 'aufgeräumt');
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

// ── Schema ──────────────────────────────────────────────────────────────────
test('Migration: arama_gecmisi mit user_id, benzer_super_gonderim.kaynak, adresler.tip mit CHECK', async () => {
  const { rows } = await q(`SELECT table_name, column_name, column_default FROM information_schema.columns
    WHERE (table_name='arama_gecmisi') OR (table_name='benzer_super_gonderim' AND column_name='kaynak') OR (table_name='adresler' AND column_name='tip')`);
  const sp = rows.map((r) => `${r.table_name}.${r.column_name}`);
  for (const c of ['arama_gecmisi.user_id', 'arama_gecmisi.begriff', 'arama_gecmisi.kategori_id', 'arama_gecmisi.created_at',
    'benzer_super_gonderim.kaynak', 'adresler.tip']) assert.ok(sp.includes(c), c);
  const { rows: ch } = await q(`SELECT conname FROM pg_constraint WHERE conname IN ('adresler_tip_chk','benzer_super_gonderim_kaynak_chk')`);
  assert.strictEqual(ch.length, 2);
  // arama_log bleibt ohne Personenbezug
  const { rows: al } = await q(`SELECT column_name FROM information_schema.columns WHERE table_name='arama_log'`);
  assert.ok(!al.some((c) => /user|ip/.test(c.column_name)), 'arama_log ohne user_id/IP');
  assert.strictEqual(bs.METIN_SURUM, 'v2-2026-12-10');
});

// ── Speichern nur mit Zustimmung, Auswahl aus Suchen (Transaktion) ──────────
test('Suchverlauf: ohne Zustimmung nichts gespeichert; mit Zustimmung je Begriff eine Zeile, höchstens 20, Kandidat aus Suche', async () => {
  const c = await pool.connect();
  const db = { query: (s, p) => c.query(s, p) };
  try {
    await c.query('BEGIN');
    const { rows: [k] } = await c.query(`SELECT id FROM kategoriler WHERE id NOT IN (SELECT kategori_id FROM ilanlar WHERE kategori_id IS NOT NULL)
      ORDER BY id LIMIT 1`);
    const { rows: [k2] } = await c.query(`SELECT id FROM kategoriler WHERE id NOT IN (SELECT kategori_id FROM ilanlar WHERE kategori_id IS NOT NULL)
      AND id <> $1 ORDER BY id LIMIT 1`, [k.id]);
    const ilanRoh = async (o) => (await c.query(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi, boost_type, boost_bitis)
      VALUES($1,$2,$3,$4,$5,'aktif','canli',true,$6,$7) RETURNING id`,
    [o.user || SATICI, o.kat || k.id, o.ad, o.fiyat, o.sehir || 'Ankara', o.super === false ? null : 'super',
      o.super === false ? null : new Date(Date.now() + 86400000)])).rows[0].id;
    // Fix 28: Listen zeigen Testdaten nur mit Foto – jedes Testİlan bekommt ein Platzhalterfoto
    const ilan = async (o) => { const id = await ilanRoh(o);
      await c.query("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/test.jpg',0,true)", [id]); return id };
    await c.query('DELETE FROM favoriler WHERE user_id=$1', [ALICI]);   // nur innerhalb der Transaktion
    await c.query('DELETE FROM arama_gecmisi WHERE user_id=$1', [ALICI]);

    // Ohne Zustimmung: nicht gespeichert, kein Empfänger
    await c.query('UPDATE users SET push_benzer_super=false WHERE id=$1', [ALICI]);
    assert.strictEqual(await bs.aramaKaydet(ALICI, { begriff: 'zqx kamera' }, db), false);
    assert.strictEqual((await c.query('SELECT count(*)::int n FROM arama_gecmisi WHERE user_id=$1', [ALICI])).rows[0].n, 0);

    await c.query('UPDATE users SET push_benzer_super=true WHERE id=$1', [ALICI]);
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), [], 'ohne Favoriten und Suchen kein Empfänger');
    // Falsche token_version (abgemeldete Sitzung) speichert nicht
    assert.strictEqual(await bs.aramaKaydet(ALICI, { begriff: 'zqx kamera', tv: 987654 }, db), false);
    assert.strictEqual(await bs.aramaKaydet(ALICI, { begriff: 'x' }, db), false, 'zu kurz');
    assert.strictEqual(await bs.aramaKaydet(ALICI, { begriff: 'zqx kamera', kategoriId: k.id, min: 100, max: 2000 }, db), true);
    assert.strictEqual(await bs.aramaKaydet(ALICI, { begriff: 'zqx kamera', kategoriId: k.id, min: 100, max: 2000 }, db), true, 'Wiederholung');
    assert.strictEqual((await c.query('SELECT count(*)::int n FROM arama_gecmisi WHERE user_id=$1', [ALICI])).rows[0].n, 1, 'eine Zeile je Begriff');
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), [ALICI], 'Suche allein reicht als Auslöser');

    // Kandidaten
    const A = await ilan({ ad: 'ZQX Kamera Profi', fiyat: 900, sehir: 'İzmir' });
    await ilan({ ad: 'ZQX Kamera zu teuer', fiyat: 5000 });                    // über max_fiyat
    await ilan({ ad: 'ZQX Objektiv', fiyat: 900 });                            // Wort „kamera“ fehlt
    await ilan({ ad: 'ZQX Kamera andere Kategorie', fiyat: 900, kat: k2.id });  // andere Kategorie
    await ilan({ ad: 'ZQX Kamera eigen', fiyat: 900, user: ALICI });            // eigene
    await ilan({ ad: 'ZQX Kamera ohne Süper', fiyat: 900, super: false });      // kein Süper
    const a1 = await bs.adayBul(ALICI, db);
    assert.ok(a1, 'Kandidat gefunden');
    assert.strictEqual(a1.id, A);
    assert.strictEqual(a1.kaynak, 'arama');
    assert.strictEqual(a1.kaynak_ilan_id, null);

    // Lauf mit Attrappen: Titel „Aramana benzer Süper İlan“, Push-Vorlage _a, kaynak=arama
    await c.query(`INSERT INTO site_ayarlari(anahtar, deger) VALUES('benzer_super_gunluk_max','1') ON CONFLICT(anahtar) DO UPDATE SET deger='1'`);
    const gesendet = [];
    const attrappen = {
      db,
      bildirim: { gonder: async (x) => { gesendet.push({ glocke: x }); return null; } },
      push: { gonderDetay: async (uid, x) => { gesendet.push({ push: x, uid }); return { durum: 'yapilandirilmamis', gonderildi: 0 }; } },
    };
    const o1 = await bs.lauf({ ...attrappen, nurIds: [ALICI], zorlaSaat: true });
    assert.strictEqual(o1.gonderilen, 1);
    const g = gesendet.find((x) => x.glocke).glocke, p = gesendet.find((x) => x.push).push;
    assert.strictEqual(g.baslik, 'Aramana benzer Süper İlan');
    assert.match(g.icerik, /^"ZQX Kamera Profi" · 900 TL · İzmir$/);
    assert.strictEqual(p.metin.anahtar, 'benzer_super_a_f_s');
    const { rows: [gz] } = await c.query('SELECT kaynak, kaynak_ilan_id FROM benzer_super_gonderim WHERE user_id=$1 AND ilan_id=$2', [ALICI, A]);
    assert.deepStrictEqual(gz, { kaynak: 'arama', kaynak_ilan_id: null });
    // Tageshöchstzahl erreicht, keine Wiederholung
    assert.deepStrictEqual(await bs.alicilar(1, [ALICI], db), []);
    assert.strictEqual(await bs.adayBul(ALICI, db), null, 'A nicht wiederholt, sonst keiner passend');

    // Favorit mit Preis schlägt Suche (Rangfolge), beide Quellen in einer Auswahl
    const F = await ilan({ ad: 'Fav Quelle', fiyat: 1000, super: false, kat: k2.id });
    const B = await ilan({ ad: 'Benzer Fav Ankara', fiyat: 1100, kat: k2.id });
    await c.query('INSERT INTO favoriler(user_id, ilan_id) VALUES($1,$2)', [ALICI, F]);
    const a2 = await bs.adayBul(ALICI, db);
    assert.strictEqual(a2.id, B, 'Favorit (gleiche Stadt, nächster Preis) vor Suche');
    assert.strictEqual(a2.kaynak, 'favori');
    assert.strictEqual(a2.kaynak_ilan_id, F);

    // 30 Tage: alte Suche zählt nicht und wird gelöscht
    await c.query('DELETE FROM favoriler WHERE user_id=$1', [ALICI]);
    await c.query(`UPDATE arama_gecmisi SET created_at = now() - interval '31 days' WHERE user_id=$1`, [ALICI]);
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), [], 'alte Suche kein Auslöser');
    const t = await bs.aramaTemizle(db);
    assert.ok(t.eski >= 1);
    assert.strictEqual((await c.query('SELECT count(*)::int n FROM arama_gecmisi WHERE user_id=$1', [ALICI])).rows[0].n, 0);

    // Höchstens 20 je Nutzer
    for (let i = 0; i < 23; i++) await bs.aramaKaydet(ALICI, { begriff: `zqx begriff ${i}` }, db);
    assert.strictEqual((await c.query('SELECT count(*)::int n FROM arama_gecmisi WHERE user_id=$1', [ALICI])).rows[0].n, bs.ARAMA_MAX);
    // Reste ohne Zustimmung räumt der Cron weg
    await c.query('UPDATE users SET push_benzer_super=false WHERE id=$1', [ALICI]);
    const t2 = await bs.aramaTemizle(db);
    assert.ok(t2.izinsiz >= bs.ARAMA_MAX);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
  const { rows: [r] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE baslik LIKE 'ZQX %') ilan,
    (SELECT count(*)::int FROM arama_gecmisi WHERE user_id=$1) a, (SELECT push_benzer_super FROM users WHERE id=$1) an`, [ALICI]);
  assert.deepStrictEqual(r, { ilan: 0, a: 0, an: false });
});

// ── API: Suche speichert nur angemeldet + mit Zustimmung; Widerruf löscht ───
test('API: /arama?gecmis=1 speichert nur mit Token UND Zustimmung, Widerruf löscht sofort, Nachweis v2', async () => {
  const { rows: [alt] } = await q('SELECT push_benzer_super, push_benzer_super_at FROM users WHERE id=$1', [ALICI]);
  assert.strictEqual(alt.push_benzer_super, false);
  const START = (await q('SELECT now() AS t')).rows[0].t;
  const tok = await tokenFuer(ALICI);
  const zahl = async () => (await q('SELECT count(*)::int n FROM arama_gecmisi WHERE user_id=$1', [ALICI])).rows[0].n;
  const warte = () => new Promise((r) => setTimeout(r, 400));   // Speichern läuft nach der Antwort
  try {
    // Ohne Zustimmung: nichts
    assert.strictEqual((await api('GET', '/arama?q=fix8b%20zqxtest&gecmis=1', { token: tok })).status, 200);
    await warte(); assert.strictEqual(await zahl(), 0, 'ohne Zustimmung nicht gespeichert');
    const an = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { benzer_super: true, kaynak: 'web', dil: 'tr' } });
    assert.strictEqual(an.body.benzer_super.acik, true);
    // Ohne Token: nichts (Suche bleibt öffentlich)
    assert.strictEqual((await api('GET', '/arama?q=fix8b%20zqxtest&gecmis=1')).status, 200);
    await warte(); assert.strictEqual(await zahl(), 0, 'ohne Anmeldung nicht gespeichert');
    // Ohne gecmis/log: nichts
    await api('GET', '/arama?q=fix8b%20zqxtest', { token: tok });
    await warte(); assert.strictEqual(await zahl(), 0, 'ohne gecmis=1 nicht gespeichert');
    // Mit Token + Zustimmung: gespeichert (gefaltet, Telefonnummer entfernt)
    await api('GET', '/arama?q=F%C4%B0X8B%20Zqxtest%2005321234567&gecmis=1&min=10&max=500', { token: tok });
    await warte();
    const { rows } = await q('SELECT begriff, min_fiyat::int AS mn, max_fiyat::int AS mx FROM arama_gecmisi WHERE user_id=$1', [ALICI]);
    assert.strictEqual(rows.length, 1);
    assert.match(rows[0].begriff, /^fix8b zqxtest/);
    assert.ok(!/\d{7,}/.test(rows[0].begriff), 'keine Telefonnummer gespeichert');
    assert.deepStrictEqual([rows[0].mn, rows[0].mx], [10, 500]);
    // Seite 2 speichert nicht erneut (Zeitstempel bleibt)
    // Widerruf → sofort gelöscht
    const aus = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { benzer_super: false, kaynak: 'web' } });
    assert.strictEqual(aus.body.benzer_super.acik, false);
    assert.strictEqual(await zahl(), 0, 'Widerruf löscht alle Suchen');
    const { rows: log } = await q(`SELECT deger, metin_surum FROM bildirim_izin_log WHERE user_id=$1 AND izin='benzer_super' AND created_at >= $2 ORDER BY id`, [ALICI, START]);
    assert.deepStrictEqual(log.map((l) => [l.deger, l.metin_surum]), [[true, 'v2-2026-12-10'], [false, 'v2-2026-12-10']]);
  } finally {
    await q('DELETE FROM arama_gecmisi WHERE user_id=$1', [ALICI]);
    await q(`DELETE FROM bildirim_izin_log WHERE user_id=$1 AND izin='benzer_super' AND created_at >= $2`, [ALICI, START]);
    await q('UPDATE users SET push_benzer_super=$2, push_benzer_super_at=$3 WHERE id=$1', [ALICI, alt.push_benzer_super, alt.push_benzer_super_at]);
  }
});

// ── Texte ───────────────────────────────────────────────────────────────────
test('Texte: Push-Vorlagen benzer_super_a in 7 Sprachen, Schalter/Hinweis/Glocke in 6 Übersetzungen, keine verbotenen Wörter', () => {
  const basliklar = new Set();
  for (const ek of ['', '_f', '_s', '_f_s']) {
    for (const d of ['tr', ...DILLER]) {
      const r = pushMetin.metin('benzer_super_a' + ek, { ilan: 'XQ', fiyat: '1 TL', sehir: 'YQ' }, d);
      assert.ok(r && r.baslik && r.icerik.includes('XQ'), `${d}${ek}`);
      if (ek.includes('_s')) assert.ok(r.icerik.includes('YQ'), `${d}${ek} Stadt`);
      if (ek === '') basliklar.add(r.baslik);
    }
  }
  assert.strictEqual(basliklar.size, 7, 'Titel je Sprache');
  assert.strictEqual(pushMetin.metin('benzer_super_a', { ilan: 'X' }, 'tr').baslik, 'Aramana benzer Süper İlan');
  assert.notStrictEqual(pushMetin.metin('benzer_super', { ilan: 'X' }, 'tr').baslik, 'Aramana benzer Süper İlan');
  const quelle = lies(__dirname, '..', 'src', 'lib', 'pushMetin.js');
  assert.match(quelle, /BENZER_ARAMA_BASLIK/);
  for (const d of ['tr', ...DILLER]) assert.match(quelle, new RegExp(`\\b${d}: '`), d);
  const ba = lies(SRC, 'components', 'kb', 'BildirimAyarlari.tsx');
  assert.match(ba, /t\('Favorilerime ve son aramalarıma benzer Süper İlanlar'\)/);
  assert.match(ba, /en fazla 30 gün saklanır; kapattığında hemen silinir/);
  const H = 'Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.';
  assert.ok(lies(SRC, 'components', 'kb', 'SuperVorteile.tsx').includes(`'${H}'`));
  assert.ok(lies(SRC, 'pages', 'Paketler.tsx').includes(`t('${H}')`));
  assert.ok(lies(SRC, 'lib', 'bildirimMetin.ts').includes('"Aramana benzer Süper İlan"'));
  const keys = ['Favorilerime ve son aramalarıma benzer Süper İlanlar',
    'Açarsan, favorilerine eklediğin ilanlara ve son aramalarına benzeyen Süper İlanları (aynı kategoriden, mümkünse yakınından ve benzer fiyatta) ürün görseliyle bildirim olarak alırsın.',
    'Bunun için son aramaların (arama kelimesi, kategori, şehir ve fiyat aralığı) hesabında en fazla 30 gün saklanır; kapattığında hemen silinir.',
    H, 'Adres kaydedilemedi.', 'Geçersiz adres türü.', 'Adres bulunamadı.'];
  const alles = [];
  for (const d of DILLER) {
    const s = lies(SRC, 'i18n', d, 'fix8b_p1.ts');
    for (const k of keys) assert.ok(s.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
    alles.push(s.replace(/^\/\/.*$/gm, ''));
    assert.ok(lies(SRC, 'i18n', d, 'bildirim.ts').includes('"Aramana benzer Süper İlan":'), `${d}: Glocken-Titel`);
  }
  for (const w of [/güvence/i, /güvenli ödeme/i, /garanti/i, /Garantie/i, /guarantee/i, /Treuhand/i, /escrow/i, /Kargo takibi/i]) assert.doesNotMatch(alles.join('\n') + keys.join('\n'), w);
  // Keşfet schickt gecmis, API-Client setzt den Parameter nur mit Begriff auf Seite 1
  assert.match(lies(SRC, 'pages', 'Discover.tsx'), /aramaYap\(searchTerm, filtre, 1, LIMIT, log, true\)/);
  assert.match(lies(SRC, 'api', 'arama.ts'), /if \(gecmis && q\.trim\(\) && sayfa === 1\) p\.set\('gecmis', '1'\)/);
  // Cron und Kontolöschung
  assert.match(lies(__dirname, '..', 'src', 'lib', 'cron.js'), /plan\('arama_gecmisi', '5 4 \* \* \*'/);
  assert.match(lies(__dirname, '..', 'src', 'lib', 'hesapSilme.js'), /DELETE FROM arama_gecmisi WHERE user_id=\$1/);
});

// ── Video-Dateischutz ───────────────────────────────────────────────────────
test('Video-Dateien: ohne Süper 404, mit Signatur des Eigentümers 200/206, mit Süper 200 und Range 206, private Cache', async (t) => {
  const vs = require('../src/lib/videoSuper');
  if (!(await vs.yalnizSuperFrisch())) return t.skip('Schalter video_yalniz_super ist aus');
  const { rows: [k] } = await q("SELECT id FROM kategoriler WHERE slug='antika'");
  const { rows: [il] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi)
    VALUES($1,$2,$3,100,'Ankara','aktif','canli',true) RETURNING id, uuid`, [ALICI, k.id, `${MARKE} video`]);
  ilanIds.push(il.id);
  const uuid = String(il.uuid);
  const name = `${uuid}_video_f8btest.mp4`, poster = `${uuid}_poster_f8btest.webp`;
  const daten = Buffer.alloc(4096, 7);
  for (const n of [name, poster]) { fs.writeFileSync(path.join(UPLOAD, n), daten); dateien.push(path.join(UPLOAD, n)); }
  await q(`UPDATE ilanlar SET has_video=true, video_durum='tamam', video_url=$2, video_poster_url=$3 WHERE id=$1 AND user_id=$4`,
    [il.id, `/uploads/ilanlar/${name}`, `/uploads/ilanlar/${poster}`, ALICI]);
  const HOST = BASIS.replace(/\/api\/?$/, '');
  const hol = (p, h = {}) => fetch(HOST + p, { headers: h });

  // ohne Süper: Video und Poster 404 (auch mit falscher Signatur), Fotos anderer Art unberührt
  assert.strictEqual((await hol(`/uploads/ilanlar/${name}`)).status, 404);
  assert.strictEqual((await hol(`/uploads/ilanlar/${poster}`)).status, 404);
  assert.strictEqual((await hol(`/uploads/ilanlar/${name}?vs=9999999999.${'A'.repeat(32)}`)).status, 404);
  const abgelaufen = vs.imzala(`/uploads/ilanlar/${name}`, Date.now() - 7 * 3600 * 1000);
  assert.strictEqual((await hol(abgelaufen)).status, 404, 'abgelaufene Signatur');
  // Eigentümer bekommt signierte URL über die Detail-API und kann abspielen (Range)
  const tok = await tokenFuer(ALICI);
  const eigen = (await api('GET', `/ilanlar/${uuid}?medya=1`, { token: tok })).body;
  assert.strictEqual(eigen.video_gizli, true);
  assert.match(eigen.video_url, /\?vs=\d+\.[A-Za-z0-9_-]{32}$/);
  const r1 = await hol(eigen.video_url, { Range: 'bytes=0-99' });
  assert.strictEqual(r1.status, 206);
  assert.match(r1.headers.get('content-range') || '', /^bytes 0-99\/4096$/);
  assert.match(r1.headers.get('cache-control') || '', /^private/);
  // Signatur gilt nur für diese Datei
  const fremd = eigen.video_url.replace(name, poster);
  assert.strictEqual((await hol(fremd)).status, 404);
  // Fremder sieht keine URL
  assert.strictEqual((await api('GET', `/ilanlar/${uuid}?medya=1`)).body.video_url ?? null, null);

  // mit aktivem Süper: frei abrufbar, Range 206, kein öffentlicher Cache
  await q(`UPDATE ilanlar SET boost_type='super', boost_bitis=now() + interval '1 day' WHERE id=$1 AND user_id=$2`, [il.id, ALICI]);
  const r2 = await hol(`/uploads/ilanlar/${name}`);
  assert.strictEqual(r2.status, 200);
  assert.match(r2.headers.get('cache-control') || '', /^private/);
  const r3 = await hol(`/uploads/ilanlar/${name}`, { Range: 'bytes=100-199' });
  assert.strictEqual(r3.status, 206);
  assert.strictEqual(Number(r3.headers.get('content-length')), 100);
  assert.strictEqual((await hol(`/uploads/ilanlar/${poster}`)).status, 200);
  // unbekanntes İlan → 404
  assert.strictEqual((await hol('/uploads/ilanlar/00000000-0000-4000-8000-000000000000_video_1.mp4')).status, 404);
});

// ── Adressen ────────────────────────────────────────────────────────────────
test('Adressen: Typ wird gespeichert, geladen, beim PUT ohne Typ behalten; ungültig 400; fremde Adresse 404', async () => {
  const tok = await tokenFuer(ALICI);
  const neu = await api('POST', '/adresler', { token: tok, body: { baslik: `${MARKE} Fatura`, adres_satiri: 'Test sk. 1', il: 'Ankara', ilce: 'Çankaya', tip: 'fatura' } });
  assert.strictEqual(neu.status, 200);
  adresIds.push(neu.body.id);
  assert.strictEqual(neu.body.tip, 'fatura');
  const std = await api('POST', '/adresler', { token: tok, body: { baslik: `${MARKE} Std`, adres_satiri: 'Test sk. 2' } });
  adresIds.push(std.body.id);
  assert.strictEqual(std.body.tip, 'teslimat', 'Standard İletişim (intern teslimat)');
  assert.strictEqual((await api('POST', '/adresler', { token: tok, body: { baslik: 'x', adres_satiri: 'y', tip: 'kargo' } })).status, 400);
  const liste = (await api('GET', '/adresler', { token: tok })).body;
  assert.strictEqual(liste.find((a) => a.id === neu.body.id).tip, 'fatura', 'GET liefert den Typ (Maske lädt ihn)');
  // PUT ohne Typ: bleibt fatura
  const p1 = await api('PUT', `/adresler/${neu.body.id}`, { token: tok, body: { baslik: `${MARKE} Fatura 2`, adres_satiri: 'Test sk. 3' } });
  assert.strictEqual(p1.status, 200);
  assert.strictEqual(p1.body.adres.tip, 'fatura');
  const p2 = await api('PUT', `/adresler/${neu.body.id}`, { token: tok, body: { baslik: `${MARKE} Fatura 2`, adres_satiri: 'Test sk. 3', tip: 'teslimat' } });
  assert.strictEqual(p2.body.adres.tip, 'teslimat');
  assert.strictEqual((await api('PUT', `/adresler/${neu.body.id}`, { token: tok, body: { baslik: 'a', adres_satiri: 'b', tip: 'xx' } })).status, 400);
  // Fremdes Konto (642) sieht/ändert die Adresse nicht
  const tok2 = await tokenFuer(642);
  assert.strictEqual((await api('PUT', `/adresler/${neu.body.id}`, { token: tok2, body: { baslik: 'a', adres_satiri: 'b' } })).status, 404);
  assert.ok(!(await api('GET', '/adresler', { token: tok2 })).body.some((a) => a.id === neu.body.id));
  assert.strictEqual((await api('PUT', '/adresler/abc', { token: tok, body: {} })).status, 404);
  // Maske sendet tip und lädt den gespeicherten Typ
  const st = lies(SRC, 'pages', 'Settings.tsx');
  assert.match(st, /tip: editAddress\.tip \|\| 'teslimat'/);
  assert.match(st, /setEditAddress\(addr\)/);
  for (const id of adresIds) assert.strictEqual((await api('DELETE', `/adresler/${id}`, { token: tok })).status, 200);
  adresIds.length = 0;
});
