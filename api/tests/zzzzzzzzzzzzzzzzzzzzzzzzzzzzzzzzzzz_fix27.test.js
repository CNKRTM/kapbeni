// ════════════════════════════════════════════════════════════════════════════
//  Fix 27 (20.12.2026, GO Burak „Variante A“):
//   1. Bildirim/Push „Süper İlan süren bitti / yarın bitiyor“ → /#/ilan/<uuid>?super=uzat (+ Migration alter Meldungen),
//      Glocke zeigt bei nicht mehr öffentlichem İlan den Hinweis (ilan_kapali)
//   2. Musterkarte „Süper İlan nasıl görünür?“ mit echtem Foto, alles als „Örnek“ gekennzeichnet
//   3. Push-Tipp-Listener beim App-Start, Link gemerkt und nach Login angewendet
//   4a. FCM-Push mit Produktbild (_lg, absolute https-Adresse) aus ilanId/kaynak
//  Schreibt nur Bildirimler des Testkontos 15 (räumt sie weg); İlanlar werden nur gelesen. Konten 1/547/548 unberührt.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer, TESTKONTO } = require('./_hilfe');
const { oeffentlichSql } = require('../src/lib/oeffentlich');

const ROOT = path.join(__dirname, '..', '..');
const SPA = path.join(ROOT, 'Kapbeni_Prod', 'src');
const lies = (...p) => fs.readFileSync(path.join(SPA, 'src', ...p), 'utf8');
const MIGRATION = path.join(__dirname, '..', 'migrations', '20270106_01_fix27_super_bildirim_link.sql');
const ALT_LINK = '/#/paketler?tip=bireysel';
const angelegt = [];

/** Öffentliches Test-İlan mit eigenem Foto unter /uploads/ilanlar (nur lesen) */
async function testIlanMitFoto() {
  const { rows } = await q(`SELECT i.id, i.uuid::text AS uuid, f.url FROM ilanlar i
      JOIN users u ON u.id=i.user_id JOIN ilan_fotograflar f ON f.ilan_id=i.id
     WHERE i.test_verisi AND u.test_verisi AND u.id <> ALL(ARRAY[1,547,548]) AND ${oeffentlichSql('i')}
       AND f.url LIKE '/uploads/ilanlar/%.webp'
     ORDER BY f.ana_foto DESC, f.sira LIMIT 1`);
  assert.ok(rows[0], 'Test-İlan mit Foto vorhanden');
  return rows[0];
}
async function bildirimAnlegen(tip, link, kaynakId) {
  const { rows } = await q(`INSERT INTO bildirimler(user_id, tip, baslik, icerik, link, kaynak_tip, kaynak_id)
    VALUES($1,$2,'TEST fix27','TEST fix27',$3,'ilan',$4) RETURNING id`, [TESTKONTO, tip, link, kaynakId]);
  angelegt.push(rows[0].id);
  return rows[0].id;
}

test.after(async () => {
  try { if (angelegt.length) await q('DELETE FROM bildirimler WHERE id = ANY($1) AND user_id=$2', [angelegt, TESTKONTO]); }
  finally { await pool.end(); await require('../src/db/pool').pool.end().catch(() => {}); }
});

test('1: Süper-Cron verlinkt das İlan mit ?super=uzat (beide Meldungen)', () => {
  const S = require('../src/lib/superIlan');
  assert.strictEqual(S.superUzatLink('0b4c1a2e-1111-4222-8333-944455556666'), '/#/ilan/0b4c1a2e-1111-4222-8333-944455556666?super=uzat');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'superIlan.js'), 'utf8');
  const cron = src.slice(src.indexOf('async function cronLauf'), src.indexOf('// Fix 17: vorgemerkte'));
  assert.strictEqual((cron.match(/link: superUzatLink\(r\.uuid\)/g) || []).length, 2, 'super_yarin und super_bitti');
  assert.ok(!cron.includes(ALT_LINK), 'kein Link mehr auf die Preisseite');
  assert.match(cron, /RETURNING i\.id, i\.uuid/);
  assert.match(cron, /RETURNING id, uuid, baslik/);
});

test('1: Migration biegt alte Süper-Meldungen um, fremde Typen bleiben', async () => {
  const ilan = await testIlanMitFoto();
  const b1 = await bildirimAnlegen('super_bitti', ALT_LINK, ilan.id);
  const b2 = await bildirimAnlegen('super_yarin', ALT_LINK, ilan.id);
  const b3 = await bildirimAnlegen('benzer_super', ALT_LINK, ilan.id);
  await q(fs.readFileSync(MIGRATION, 'utf8'));
  const { rows } = await q('SELECT id, link FROM bildirimler WHERE id = ANY($1) ORDER BY id', [[b1, b2, b3]]);
  const l = Object.fromEntries(rows.map((r) => [r.id, r.link]));
  assert.strictEqual(l[b1], `/#/ilan/${ilan.uuid}?super=uzat`);
  assert.strictEqual(l[b2], `/#/ilan/${ilan.uuid}?super=uzat`);
  assert.strictEqual(l[b3], ALT_LINK, 'benzer_super unverändert');
  // idempotent
  await q(fs.readFileSync(MIGRATION, 'utf8'));
  const { rows: [n] } = await q("SELECT count(*)::int AS n FROM bildirimler WHERE tip IN ('super_yarin','super_bitti') AND link=$1 AND kaynak_tip='ilan' AND kaynak_id IN (SELECT id FROM ilanlar)", [ALT_LINK]);
  assert.strictEqual(n.n, 0, 'keine alten Süper-Links mit vorhandenem İlan mehr');
});

test('1: Glocke – Süper-Meldung mit Bild; İlan weg → ilan_kapali', async () => {
  const ilan = await testIlanMitFoto();
  const { rows: [m] } = await q('SELECT COALESCE(max(id),0)+100000 AS id FROM ilanlar');
  const offen = await bildirimAnlegen('super_bitti', `/#/ilan/${ilan.uuid}?super=uzat`, ilan.id);
  const weg = await bildirimAnlegen('super_yarin', '/#/ilan/00000000-0000-4000-8000-000000000000?super=uzat', m.id);
  const r = await api('GET', '/bildirimler?limit=50', { token: await tokenFuer(TESTKONTO) });
  assert.strictEqual(r.status, 200);
  const liste = r.body.bildirimler;
  const a = liste.find((b) => b.id === offen);
  const b = liste.find((x) => x.id === weg);
  assert.ok(a && b, 'beide Meldungen in der Liste');
  assert.strictEqual(a.ilan_kapali, false);
  assert.ok(a.resim && /_sm\.webp$/.test(a.resim), 'Vorschaubild _sm');
  assert.strictEqual(a.link, `/#/ilan/${ilan.uuid}?super=uzat`);
  assert.strictEqual(b.ilan_kapali, true, 'gelöschtes İlan → Hinweis statt toter Seite');
});

test('4a: FCM-Nachricht mit Bild (notification, android, apns)', () => {
  const push = require('../src/lib/push');
  const url = 'https://kapbeni.com/uploads/ilanlar/x_0_lg.webp';
  const m = push.mesajOlustur({ token: 't', baslik: 'B', icerik: 'I', link: '/#/mesajlar/1', tur: 'mesajlar', kanal: 'kb_mesajlar_v1', olay: 'mesaj:1', ses: 'kapbeni', resim: url });
  assert.strictEqual(m.notification.image, url);
  assert.strictEqual(m.android.notification.image, url);
  assert.strictEqual(m.apns.fcm_options.image, url);
  assert.strictEqual(m.data.link, '/#/mesajlar/1');
  const ohne = push.mesajOlustur({ token: 't', baslik: 'B', icerik: 'I', link: '/', tur: 'hesap', kanal: 'kb_hesap_v1', resim: '/uploads/ilanlar/x.webp' });
  assert.ok(!('image' in ohne.notification), 'nur https');
});

test('4a: Bildadresse für FCM – _lg, absolut, aus ilanId und kaynak', async () => {
  const bild = require('../src/lib/bild');
  assert.strictEqual(bild.buyukUrl('/uploads/ilanlar/a_0_sm.webp'), '/uploads/ilanlar/a_0_lg.webp');
  assert.strictEqual(bild.buyukUrl('/uploads/ilanlar/a_0_lg.webp'), '/uploads/ilanlar/a_0_lg.webp');
  assert.strictEqual(bild.buyukUrl('https://x.y/a.jpg'), null);
  assert.match(bild.mutlakUrl('/uploads/ilanlar/a_0_lg.webp'), /^https:\/\/[^/]+\/uploads\/ilanlar\/a_0_lg\.webp$/);
  assert.strictEqual(bild.mutlakUrl('javascript:alert(1)'), null);
  const push = require('../src/lib/push');
  const ilan = await testIlanMitFoto();
  const r1 = await push.fcmResim({ ilanId: ilan.id });
  assert.match(r1, /^https:\/\/[^\s]+\/uploads\/ilanlar\/[^/]+\.webp$/, 'Mesaj (ilanId)');
  assert.ok(!/_sm\.webp$/.test(r1), 'nicht die kleine Variante');
  assert.strictEqual(r1, bild.mutlakUrl(bild.buyukUrl(ilan.url) || ilan.url));
  assert.strictEqual(await push.fcmResim({ kaynak: { tip: 'ilan', id: ilan.id } }), r1, 'Süper (kaynak ilan)');
  const { rows: [t] } = await q(`SELECT t.id FROM teklifler t JOIN ilanlar i ON i.id=t.ilan_id JOIN ilan_fotograflar f ON f.ilan_id=i.id
     WHERE i.test_verisi AND f.url LIKE '/uploads/ilanlar/%' LIMIT 1`);
  if (t) assert.match(await push.fcmResim({ kaynak: { tip: 'teklif', id: t.id } }), /^https:\/\/.+\.webp$/, 'Teklif (kaynak teklif)');
  assert.strictEqual(await push.fcmResim({}), null, 'ohne Bezug kein Bild');
  const { rows: [m] } = await q('SELECT COALESCE(max(id),0)+100000 AS id FROM ilanlar');
  assert.strictEqual(await push.fcmResim({ ilanId: m.id }), null, 'gelöschtes İlan → ohne Bild');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'push.js'), 'utf8');
  assert.match(src, /const resim = o\.resim \|\| await fcmResim\(o\);/);
  assert.match(src, /olay: o\.olay, ses, resim \}\);/);
  // Mesaj-Pushes geben ilanId mit
  const mesaj = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'mesajlar.js'), 'utf8');
  assert.ok((mesaj.match(/ilanId: k(\[0\])?\.ilan_id/g) || []).length >= 3);
});

test('1/3: SPA – ?super=uzat merken, Kasse öffnen; Push-Tipp beim Start', () => {
  const sup = lies('lib', 'super.ts');
  assert.match(sup, /export function superUzatLink\(/);
  assert.match(sup, /export function superUzatAl\(uuid: string, peek = false\)/);
  assert.match(sup, /sessionStorage\.setItem\(UZAT_KEY, uuid\)/);
  const app = lies('App.tsx');
  const git = app.slice(app.indexOf('const bildirimGit = (link: string) => {'), app.indexOf('const bildirimGitRef'));
  assert.match(git, /const uzat = superUzatLink\(link\)\s*\n\s*if \(uzat\) superUzatMerke\(uzat\)/);
  assert.ok((app.match(/superUzatLink\(window\.location\.hash\)/g) || []).length >= 3, 'Erst-Render, popstate, hashchange');
  assert.match(app, /window\.addEventListener\(PUSH_TIP, f\)/);
  assert.match(app, /if \(!isLoggedIn && linkHesapIster\(l\)\) \{ setShowAuthModal\(true\); return \}/);
  const kutu = lies('components', 'SuperSahipKutu.tsx');
  assert.match(kutu, /if \(!geladen \|\| !fiyatBereit \|\| !superUzatAl\(ilanId\)\) return/);
  assert.match(kutu, /if \(!IST_APP \|\| appUcretsiz\) superKasseAc\(\{ mod: 'bireysel', ilanId, ucretsiz: appUcretsiz \}\)/, 'Play-Regel: in der App nur ohne Geldfluss');
  const det = lies('pages', 'Details.tsx');
  assert.match(det, /Bu ilan yayında değil\. Süper İlan yalnızca yayındaki ilanlar için kullanılabilir\./);
  const push = lies('lib', 'push.ts');
  assert.strictEqual((push.match(/addListener\('pushNotificationActionPerformed'/g) || []).length, 1, 'genau ein Tipp-Listener');
  const dinle = push.slice(push.indexOf('export async function pushTipDinle'));
  assert.match(dinle, /addListener\('pushNotificationActionPerformed'/);
  assert.match(dinle, /pushPing\(\)/);
  const main = lies('main.tsx');
  assert.match(main, /izlemeBaslat\(\)\npushTipDinle\(\)/);
});

test('2: Musterkarte mit Foto, Örnek-Kennzeichnung, Texte in 6 Sprachen', () => {
  const p = lies('pages', 'Paketler.tsx');
  const karte = p.slice(p.indexOf('<section className="kb-spr-block">'), p.indexOf('<div className="kb-spr-yer">'));
  assert.match(karte, /<img src="\/super\/ornek-super-kart\.webp" alt="" loading="lazy" width=\{480\} height=\{480\}/);
  assert.match(karte, /aria-hidden="true"/);
  for (const w of ["t('Örnek')", "t('Örnek fiyat')", "t('Kablosuz kulaklık, az kullanılmış')", "t('Örnek görünüm. Gerçek bir ilan değildir.')", 'Kadıköy, İstanbul']) assert.ok(karte.includes(w), w);
  assert.ok(!/görüntülenme|favori|Görüntülenme/i.test(karte), 'keine Zahlen als Fakten');
  const bildPfad = path.join(SPA, 'public', 'super', 'ornek-super-kart.webp');
  const kopf = fs.readFileSync(bildPfad).subarray(0, 12).toString('latin1');
  assert.ok(kopf.startsWith('RIFF') && kopf.slice(8) === 'WEBP', 'WebP-Datei');
  assert.match(fs.readFileSync(path.join(SPA, 'BILDQUELLEN.md'), 'utf8'), /super\/ornek-super-kart\.webp .*1585771724684-38269d6639fd/);
  const schluessel = ['Bu ilan yayında değil. Süper İlan yalnızca yayındaki ilanlar için kullanılabilir.', 'Kablosuz kulaklık, az kullanılmış', 'Örnek fiyat', 'Örnek görünüm. Gerçek bir ilan değildir.'];
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const f = lies('i18n', d, 'fix27_super.ts');
    for (const k of schluessel) assert.ok(f.includes(`'${k}':`), `${d}: ${k}`);
  }
  // Sperrbegriffe (Plattformregel)
  const alle = [p, lies('components', 'SuperSahipKutu.tsx'), ...['de', 'en'].map((d) => lies('i18n', d, 'fix27_super.ts'))].join('\n');
  for (const v of ['güvence', 'güvenli ödeme', 'Treuhand', 'Kargo takibi', 'ilan incelenir']) assert.ok(!alle.toLowerCase().includes(v.toLowerCase()), v);
});
