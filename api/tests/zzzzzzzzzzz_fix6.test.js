// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 6 (09.12.2026) – Push mit Produktvorschau „Favorilerime benzer Süper İlanlar“
//  und die beiden Felder im İlan-Assistenten (Marke-Pfeil, Model-Platzhalter).
//
//  - Schalter standardmäßig AUS, ohne Zustimmung keine Sendung (Push, Glocke, Auswahl)
//  - Auswahl-Logik und Ausschlüsse, Tageshöchstzahl, Ruhezeiten, keine Wiederholung
//  - API Hesabım: Zustimmung/Widerruf mit Zeitstempel und Nachweis (bildirim_izin_log)
//  - FCM-Nachricht mit Bild, Push-Texte in 7 Sprachen, Glocke-Vorlagen
//  Auswahl-Tests laufen in EINER Transaktion mit ROLLBACK (Testkonten 641/562, eigene Test-İlanlar
//  nur innerhalb der Transaktion) – es bleibt nichts in der DB. Push/Glocke im Lauf sind Attrappen.
//  Der API-Test schaltet 641 kurz an und wieder aus und stellt den alten Zustand exakt wieder her.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const ALICI = 641;    // e2e2-alici (test_verisi)
const SATICI = 562;   // Testkonto mit geprüfter Kimlik (nur als Eigentümer der Transaktions-İlanlar)

const bs = require('../src/lib/benzerSuper');
const push = require('../src/lib/push');
const bildirim = require('../src/lib/bildirim');
const pushMetin = require('../src/lib/pushMetin');

test.after(async () => { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); });

// ── Schalter / Zustimmung ───────────────────────────────────────────────────
test('Schalter: Spalte Standard AUS, niemand ist ohne eigene Zustimmung angeschaltet', async () => {
  const { rows: [c] } = await q(`SELECT column_default, is_nullable FROM information_schema.columns
    WHERE table_name='users' AND column_name='push_benzer_super'`);
  assert.strictEqual(c.column_default, 'false');
  assert.strictEqual(c.is_nullable, 'NO');
  // Jede eingeschaltete Zustimmung hat einen Nachweis (letzter Log-Eintrag = true)
  const { rows } = await q(`SELECT u.id FROM users u WHERE u.push_benzer_super AND NOT EXISTS (
      SELECT 1 FROM bildirim_izin_log l WHERE l.user_id=u.id AND l.izin='benzer_super' AND l.deger
        AND l.created_at = (SELECT max(created_at) FROM bildirim_izin_log WHERE user_id=u.id AND izin='benzer_super'))`);
  assert.deepStrictEqual(rows, [], 'eingeschaltet ohne Nachweis');
});

test('Ohne Zustimmung: keine Push (kapali), kein Glocken-Eintrag, kein Empfänger', async () => {
  const { rows: [u] } = await q('SELECT push_benzer_super FROM users WHERE id=$1', [ALICI]);
  assert.strictEqual(u.push_benzer_super, false, 'Testkonto 641 ist aus');
  const s = await push.gonderDetay(ALICI, { tur: 'oneri', baslik: 'x', icerik: 'y', olay: 'fix6-test-ohne-zustimmung' });
  assert.strictEqual(s.durum, 'kapali');
  assert.strictEqual(s.gonderildi, 0);
  const vorher = (await q('SELECT count(*)::int n FROM bildirimler WHERE user_id=$1', [ALICI])).rows[0].n;
  const id = await bildirim.gonder({ userId: ALICI, tip: bs.BILDIRIM_TIP, baslik: bs.BASLIK_TR, icerik: '"x"', push: false });
  assert.strictEqual(id, null);
  assert.strictEqual((await q('SELECT count(*)::int n FROM bildirimler WHERE user_id=$1', [ALICI])).rows[0].n, vorher);
  const ids = await bs.alicilar(2, [ALICI]);
  assert.deepStrictEqual(ids, []);
});

test('API Hesabım: GET liefert aus, PUT an/aus mit Zeitstempel und Nachweis, ungültig → 400', async () => {
  const { rows: [alt] } = await q('SELECT push_benzer_super, push_benzer_super_at FROM users WHERE id=$1', [ALICI]);
  const START = (await q('SELECT now() AS t')).rows[0].t;
  const tok = await tokenFuer(ALICI);
  try {
    const g = await api('GET', '/bildirimler/push-tercih', { token: tok });
    assert.strictEqual(g.status, 200);
    assert.strictEqual(g.body.benzer_super.acik, false);
    const bad = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { benzer_super: 'evet' } });
    assert.strictEqual(bad.status, 400);
    const an = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { benzer_super: true, kaynak: 'web', dil: 'de' } });
    assert.strictEqual(an.status, 200);
    assert.strictEqual(an.body.benzer_super.acik, true);
    assert.ok(an.body.benzer_super.zaman, 'Zeitstempel');
    // Andere Schalter ändern die Zustimmung nicht
    const t2 = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { ses: 'kapbeni' } });
    assert.strictEqual(t2.body.benzer_super.acik, true);
    const aus = await api('PUT', '/bildirimler/push-tercih', { token: tok, body: { benzer_super: false, kaynak: 'app' } });
    assert.strictEqual(aus.body.benzer_super.acik, false);
    const { rows: log } = await q(`SELECT deger, kaynak, dil, metin_surum FROM bildirim_izin_log
      WHERE user_id=$1 AND izin='benzer_super' AND created_at >= $2 ORDER BY id`, [ALICI, START]);
    assert.deepStrictEqual(log.map((l) => [l.deger, l.kaynak]), [[true, 'web'], [false, 'app']]);
    assert.strictEqual(log[0].dil, 'de');
    assert.strictEqual(log[0].metin_surum, bs.METIN_SURUM);
  } finally {
    await q(`DELETE FROM bildirim_izin_log WHERE user_id=$1 AND izin='benzer_super' AND created_at >= $2`, [ALICI, START]);
    await q('UPDATE users SET push_benzer_super=$2, push_benzer_super_at=$3 WHERE id=$1', [ALICI, alt.push_benzer_super, alt.push_benzer_super_at]);
  }
  const { rows: [neu] } = await q('SELECT push_benzer_super, push_benzer_super_at FROM users WHERE id=$1', [ALICI]);
  assert.strictEqual(neu.push_benzer_super, false);
  assert.strictEqual(String(neu.push_benzer_super_at), String(alt.push_benzer_super_at));
});

// ── Auswahl, Ausschlüsse, Tageshöchstzahl (Transaktion mit ROLLBACK) ────────
test('Auswahl: gleiche Kategorie, Stadt vor Preis, Preisband, alle Ausschlüsse, keine Wiederholung, Tageshöchstzahl', async () => {
  const c = await pool.connect();
  const db = { query: (s, p) => c.query(s, p) };
  try {
    await c.query('BEGIN');
    const { rows: [k] } = await c.query(`SELECT id FROM kategoriler WHERE id NOT IN (SELECT kategori_id FROM ilanlar WHERE kategori_id IS NOT NULL)
      ORDER BY id LIMIT 1`);
    const { rows: [k2] } = await c.query(`SELECT id FROM kategoriler WHERE id NOT IN (SELECT kategori_id FROM ilanlar WHERE kategori_id IS NOT NULL)
      AND id <> $1 ORDER BY id LIMIT 1`, [k.id]);
    const ilanRoh = async (o) => (await c.query(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi, boost_type, boost_bitis)
      VALUES($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING id`,
      [o.user || SATICI, o.kat || k.id, 'fix6 ' + o.ad, o.fiyat, o.sehir || 'Ankara', o.durum || 'aktif', o.yayin || 'canli',
        o.super === false ? null : 'super', o.super === false ? null : (o.bitis || new Date(Date.now() + 86400000))])).rows[0].id;
    // Fix 28: Listen zeigen Testdaten nur mit Foto – jedes Testİlan bekommt ein Platzhalterfoto
    const ilan = async (o) => { const id = await ilanRoh(o);
      await c.query("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/test.jpg',0,true)", [id]); return id };
    const F = await ilan({ ad: 'F favorit', fiyat: 1000, super: false });
    const A = await ilan({ ad: 'A izmir nah', fiyat: 1100, sehir: 'İzmir' });
    const B = await ilan({ ad: 'B ankara', fiyat: 3000 });
    await ilan({ ad: 'C zu teuer', fiyat: 5000 });                                 // > 4× → Preisband
    await ilan({ ad: 'D eigen', fiyat: 1000, user: ALICI });                         // eigene
    await ilan({ ad: 'E satildi', fiyat: 1000, durum: 'satildi' });                  // verkauft
    await ilan({ ad: 'G askida', fiyat: 1000, yayin: 'askida' });                    // gesperrt
    await ilan({ ad: 'H abgelaufen', fiyat: 1000, bitis: new Date(Date.now() - 3600000) });
    await ilan({ ad: 'K andere kat', fiyat: 1000, kat: k2.id });                     // andere Kategorie
    const I = await ilan({ ad: 'I schon favorit', fiyat: 1000 });                    // schon favorisiert
    const ohneKimlik = (await c.query("SELECT id FROM users WHERE test_verisi AND tc_dogrulama_durumu <> 'dogrulandi' AND id NOT IN (1,547,548,$1) ORDER BY id LIMIT 1", [ALICI])).rows[0];
    if (ohneKimlik && require('../src/services/tcDogrulama').zorunlu()) await ilan({ ad: 'J ohne kimlik', fiyat: 1000, user: ohneKimlik.id });
    await c.query('INSERT INTO favoriler(user_id, ilan_id) VALUES($1,$2),($1,$3)', [ALICI, F, I]);

    // Ohne Zustimmung: kein Empfänger
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), []);
    await c.query('UPDATE users SET push_benzer_super=true WHERE id=$1', [ALICI]);
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), [ALICI]);

    // Gleiche Stadt (Ankara wie Favorit) vor näherem Preis
    const a1 = await bs.adayBul(ALICI, db);
    assert.strictEqual(a1.id, B, 'B (gleiche Stadt) zuerst');
    assert.strictEqual(a1.kaynak_ilan_id, F);

    // Lauf mit Attrappen: Glocke + Push mit Bild/Link, Eintrag in benzer_super_gonderim
    await c.query(`INSERT INTO site_ayarlari(anahtar, deger) VALUES('benzer_super_gunluk_max','1')
      ON CONFLICT(anahtar) DO UPDATE SET deger='1'`);
    const gesendet = [];
    const attrappen = {
      db,
      bildirim: { gonder: async (x) => { gesendet.push({ glocke: x }); return null; } },
      push: { gonderDetay: async (uid, x) => { gesendet.push({ push: x, uid }); return { durum: 'yapilandirilmamis', gonderildi: 0 }; } },
    };
    const o1 = await bs.lauf({ ...attrappen, nurIds: [ALICI], zorlaSaat: true });
    assert.strictEqual(o1.gonderilen, 1);
    const g = gesendet.find((x) => x.glocke).glocke, p = gesendet.find((x) => x.push).push;
    assert.strictEqual(g.tip, 'benzer_super');
    assert.strictEqual(g.baslik, 'Favorine benzer Süper İlan');
    assert.match(g.icerik, /^"fix6 B ankara" · 3\.000 TL · Ankara$/);
    assert.match(g.link, /^\/#\/ilan\/[0-9a-f-]{36}$/);
    assert.strictEqual(p.tur, 'oneri');
    assert.strictEqual(p.metin.anahtar, 'benzer_super_f_s');
    assert.strictEqual(p.olay, `benzer_super:${B}`);

    // Tageshöchstzahl 1 erreicht → kein Empfänger mehr, ein zweiter Lauf sendet nichts
    assert.deepStrictEqual(await bs.alicilar(1, [ALICI], db), []);
    const o2 = await bs.lauf({ ...attrappen, nurIds: [ALICI], zorlaSaat: true });
    assert.strictEqual(o2.gonderilen, 0);
    // Höchstzahl 2 → nächster Kandidat A, B wird nicht wiederholt
    await c.query("UPDATE site_ayarlari SET deger='2' WHERE anahtar='benzer_super_gunluk_max'");
    const a2 = await bs.adayBul(ALICI, db);
    assert.strictEqual(a2.id, A, 'A als zweiter, B nicht wiederholt');
    const o3 = await bs.lauf({ ...attrappen, nurIds: [ALICI], zorlaSaat: true });
    assert.strictEqual(o3.gonderilen, 1);
    // Danach bleibt kein gültiger Kandidat (C, D, E, G, H, I, J, K ausgeschlossen)
    assert.strictEqual(await bs.adayBul(ALICI, db), null);
    assert.deepStrictEqual(await bs.alicilar(2, [ALICI], db), [], 'auch Tageshöchstzahl 2 erreicht');
    const { rows: gs } = await c.query('SELECT ilan_id FROM benzer_super_gonderim WHERE user_id=$1 ORDER BY id', [ALICI]);
    assert.deepStrictEqual(gs.map((x) => x.ilan_id), [B, A]);

    // Ayar 0 = aus
    await c.query("UPDATE site_ayarlari SET deger='0' WHERE anahtar='benzer_super_gunluk_max'");
    assert.strictEqual((await bs.lauf({ ...attrappen, zorlaSaat: true })).atlandi, 'kapali');
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
  // Nichts geblieben
  const { rows: [r] } = await q(`SELECT (SELECT count(*)::int FROM ilanlar WHERE baslik LIKE 'fix6 %') ilan,
    (SELECT count(*)::int FROM benzer_super_gonderim WHERE user_id=$1) gon,
    (SELECT push_benzer_super FROM users WHERE id=$1) an`, [ALICI]);
  assert.deepStrictEqual(r, { ilan: 0, gon: 0, an: false });
});

test('Ruhezeiten: 22–09 TSİ über Mitternacht, gleiche Stunden = keine Ruhezeit; Lauf in der Ruhezeit sendet nichts', async () => {
  assert.strictEqual(bs.sessizMi(22, 22, 9), true);
  assert.strictEqual(bs.sessizMi(3, 22, 9), true);
  assert.strictEqual(bs.sessizMi(8, 22, 9), true);
  assert.strictEqual(bs.sessizMi(9, 22, 9), false);
  assert.strictEqual(bs.sessizMi(21, 22, 9), false);
  assert.strictEqual(bs.sessizMi(13, 12, 14), true);
  assert.strictEqual(bs.sessizMi(5, 7, 7), false);
  // 01:00 TSİ = 22:00 UTC am Vortag
  assert.strictEqual(bs.tsiSaat(new Date('2026-12-09T22:00:00Z')), 1);
  const a = await bs.ayarlar();
  if (a.gunluk_max > 0 && a.sessiz_bas !== a.sessiz_bit) {
    const saatUtc = (a.sessiz_bas - 3 + 24) % 24;   // erste Ruhestunde TSİ (UTC+3)
    const o = await bs.lauf({ simdi: new Date(Date.UTC(2026, 11, 9, saatUtc, 30)), nurIds: [ALICI] });
    assert.strictEqual(o.atlandi, 'sessiz_saat');
  }
});

// ── Push-Nachricht, Texte ───────────────────────────────────────────────────
test('FCM-Nachricht: Bild für Android/iOS/allgemein, Deep Link, Kanal; ohne https kein Bild', () => {
  const m = push.mesajOlustur({ token: 't', baslik: 'B', icerik: 'I', link: '/#/ilan/abc', tur: 'oneri', kanal: push.TURLER.oneri.kanal,
    olay: 'benzer_super:1', ses: 'kapbeni', resim: 'https://kapbeni.com/uploads/ilanlar/x_lg.webp' });
  assert.strictEqual(m.notification.image, 'https://kapbeni.com/uploads/ilanlar/x_lg.webp');
  assert.strictEqual(m.android.notification.image, 'https://kapbeni.com/uploads/ilanlar/x_lg.webp');
  assert.strictEqual(m.apns.fcm_options.image, 'https://kapbeni.com/uploads/ilanlar/x_lg.webp');
  assert.strictEqual(m.apns.payload.aps['mutable-content'], 1);
  assert.strictEqual(m.data.link, '/#/ilan/abc');
  // Fix 16: eigener Kanal kb_oneri_v1 (ab App vc 51; ältere Geräte weiter kb_fiyat_v1, Test in fix16)
  assert.strictEqual(m.android.notification.channel_id, 'kb_oneri_v1', 'Kanal Öneriler')
  const ohne = push.mesajOlustur({ token: 't', baslik: 'B', icerik: 'I', tur: 'oneri', kanal: 'kb_fiyat_v1', ses: 'sessiz', resim: 'javascript:alert(1)' });
  assert.strictEqual(ohne.notification.image, undefined);
  assert.strictEqual(ohne.android.notification.image, undefined);
  assert.strictEqual(ohne.apns.fcm_options, undefined);
  assert.strictEqual(push.TURLER.oneri.kolon, 'push_benzer_super');
  // Bildadresse: eigene Uploads absolut, fremde nur https
  assert.match(bs.bildUrl('/uploads/ilanlar/a_lg.webp'), /^https:\/\/[^/]+\/uploads\/ilanlar\/a_lg\.webp$/);
  assert.strictEqual(bs.bildUrl('http://x/y.jpg'), null);
});

test('Push-Texte: Titel in 7 Sprachen, Nutzerinhalt unübersetzt, Preis nach Sprache, Varianten ohne Preis/Stadt', () => {
  const p = { ilan: 'Koltuk Takımı', fiyat: '1.500 TL', sehir: 'İzmir' };
  const erwartet = { tr: 'Favorine benzer Süper İlan', de: 'Süper İlan ähnlich wie dein Favorit', en: 'Süper İlan similar to your favourite',
    ar: 'Süper İlan مشابه لمفضلتك', ru: 'Süper İlan, похожее на ваше избранное', uk: 'Süper İlan, схоже на ваше обране', az: 'Seçilmişinizə bənzər Süper İlan' };
  for (const [d, t] of Object.entries(erwartet)) {
    const m = pushMetin.metin('benzer_super_f_s', p, d);
    assert.strictEqual(m.baslik, t, d);
    assert.ok(m.icerik.includes('Koltuk Takımı'), d + ': Titel unverändert');
    assert.ok(m.icerik.includes('İzmir'), d + ': Stadt unverändert');
    assert.ok(/1[.,   ]?500/.test(m.icerik.replace(/[⁦-⁩]/g, '')) || /١٬?٥٠٠/.test(m.icerik), d + ': Betrag');
  }
  assert.strictEqual(pushMetin.metin('benzer_super', { ilan: 'X' }, 'tr').icerik, '"X"');
  assert.strictEqual(pushMetin.metin('benzer_super_s', { ilan: 'X', sehir: 'Bursa' }, 'de').icerik, '„X“ · Bursa');
  // Backend-Text der Glocke = TR-Vorlage (Frontend übersetzt beim Anzeigen)
  const m = bs.metinler({ baslik: 'Masa', fiyat: '250.00', sehir: 'Bursa' });
  assert.strictEqual(m.icerik, '"Masa" · 250 TL · Bursa');
  assert.strictEqual(bs.metinler({ baslik: 'Masa', fiyat: null, sehir: '' }).metin.anahtar, 'benzer_super');
});

test('Glocke: Vorlagen im Frontend und in allen 6 Sprachdateien', () => {
  const ts = lies(SRC, 'lib', 'bildirimMetin.ts');
  for (const v of ['"Favorine benzer Süper İlan"', '"\\"{ilan}\\" · {fiyat} · {sehir}"', '"\\"{ilan}\\" · {fiyat}"', '"\\"{ilan}\\" · {sehir}"']) assert.ok(ts.includes(v), v);
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies(SRC, 'i18n', d, 'bildirim.ts');
    assert.ok(s.includes('"Favorine benzer Süper İlan":'), d);
  }
});

// ── Oberfläche: Schalter, Hinweise, Assistent ───────────────────────────────
test('Oberfläche: Schalter in Hesabım (Web+App), Hinweis beim Süper-Kauf, Texte in 6 Sprachen, keine verbotenen Wörter', () => {
  const ba = lies(SRC, 'components', 'kb', 'BildirimAyarlari.tsx');
  // Fix 8b (K9.3): Schaltertext v2 „… ve son aramalarıma …“ (Übersetzungen in fix8b_p1.ts)
  assert.match(ba, /t\('Favorilerime ve son aramalarıma benzer Süper İlanlar'\)/);
  assert.match(ba, /benzer_super: acik, kaynak: IST_APP \? 'app' : 'web'/);
  assert.match(ba, /on=\{!!tercih\?\.benzer_super\?\.acik\}/, 'nur an, wenn Server „acik“ meldet');
  const H_ALT = 'Süper İlanın, benzer ilanları favorilerine ekleyen ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.';
  // Fix 8b (K9.3): Hinweis um „veya yakın zamanda arayan“ ergänzt
  const H = 'Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.';
  // Fix 8a (K9): der Hinweis steht jetzt in der Vorteilsliste SuperVorteile, die SuperKasse einbindet
  const kasse = lies(SRC, 'components', 'SuperKasse.tsx'), vorteile = lies(SRC, 'components', 'kb', 'SuperVorteile.tsx');
  assert.ok(kasse.includes(`t('${H}')`) || (/SuperVorteile/.test(kasse) && (vorteile.includes(`'${H}'`))));
  assert.ok(lies(SRC, 'pages', 'Paketler.tsx').includes(`t('${H}')`));
  const tr = ['Öneriler', 'Favorilerime benzer Süper İlanlar', 'Açıldı: {tarih}', 'Kapatıldı: {tarih}', 'Tarayıcıda bu öneriler zil simgesinde görünür.', H_ALT];
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies(SRC, 'i18n', d, 'fix6.ts');
    for (const k of tr) assert.ok(s.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
  }
  // nur die neuen Texte (TR-Schlüssel + Übersetzungen) prüfen; keine Garantie, keine Zahlen
  const alles = [...tr, ...['de', 'en', 'ar', 'ru', 'uk', 'az'].map((d) => lies(SRC, 'i18n', d, 'fix6.ts'))].join('\n').replace(/^\/\/.*$/gm, '');
  for (const w of [/güvence/i, /güvenli ödeme/i, /garanti/i, /Garantie/i, /guarantee/i, /Treuhand/i, /escrow/i, /\d+\s*%/]) assert.doesNotMatch(alles, w);
});

test('Assistent: Combobox-Pfeil logisch am Ende (RTL), Platz für den Pfeil, Text-Felder auf schmalen Handys volle Breite', () => {
  const cb = lies(SRC, 'components', 'Combobox.tsx');
  assert.match(cb, /className=\{className \+ ' pe-9'\}/);
  assert.match(cb, /absolute end-2\.5 top-1\/2/);
  assert.doesNotMatch(cb, /absolute right-2\.5/);
  const css = lies(SRC, 'styles', 'kb.css');
  assert.match(css, /\.kb-ivm \.iv-cb\{[^}]*padding-inline:14px 38px/);
  assert.match(css, /@media \(max-width:520px\)\{\.kb-ivm \.iv-f\.w\.wt\{grid-column:1\/-1\}\}/);
  const sm = lies(SRC, 'components', 'SellModal.tsx');
  assert.ok((sm.match(/className=\{cls\(k\) \+ ' wt'\}/g) || []).length >= 2, 'Marke (serbest) und Textfeld (Model)');
});

test('Admin: Zähler/Ayar-Endpunkte, Erklärung, admin_log bei Änderungen', () => {
  const js = lies(ROOT, 'admin', 'uygulama.js');
  assert.match(js, /\/admin\/api\/uygulama\/benzer-super'/);
  assert.match(js, /\/admin\/api\/uygulama\/benzer-super\/ayar'/);
  assert.match(js, /adminLog\(req, \{ olay: 'uygulama\.benzer_super_ayar'/);
  assert.match(js, /gunluk_max: \[0, 2\]/);
  const html = lies(ROOT, 'admin', 'public', 'index.html');
  assert.ok(html.includes('İzin olmadan hiçbir şey gönderilmez.'));
  assert.ok(html.includes('alıcı başına ve gün başınadır'));
  assert.ok(html.includes('avukat onayı'));
});
