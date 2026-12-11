// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8b, Phase 3 (10.12.2026): K8 „Arka planı kaldır“ (nur Süper İlan)
//  - Server-Sperre: Upload der freigestellten Fassung nur mit aktivem Süper (sonst 403), nur Eigentümer (404)
//  - Original bleibt (orijinal_url) und lässt sich zurückholen (auch ohne Süper); Dateien werden sauber
//    aufgeräumt, das Original wird beim Bearbeiten nicht gelöscht; Fremde sehen orijinal_url nicht
//  - UI-Quelltext: Sperrhinweis, Modal, selbst gehostetes Modell (kein CDN), Texte in 7 Sprachen
//  Testanzeige gehört dem Testkonto 641 (test_verisi) und wird samt Dateien weggeräumt. Keine Pushes.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { q, pool, api, tokenFuer, kimlikSicher } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const EIGNER = 641;     // e2e2-alici (test_verisi)
const FREMD = 642;      // e2e2-satici (test_verisi)
const MARKE = 'FIX8B-P3-TEST';
const UPLOAD = '/var/www/kapbeni/uploads/ilanlar';
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];

let ilan = null;
const datei = (url) => path.join(UPLOAD, path.basename(url));
const klein = (url) => datei(url).replace(/_lg\.webp$/, '_sm.webp');

test.after(async () => {
  if (ilan) {
    for (const f of fs.readdirSync(UPLOAD)) if (f.startsWith(`${ilan.uuid}_`)) { try { fs.unlinkSync(path.join(UPLOAD, f)); } catch { /* weg */ } }
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2 AND test_verisi', [ilan.id, EIGNER]);
  }
  await q('DELETE FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2 AND test_verisi', [EIGNER, MARKE + '%']);
  const { rows: [r] } = await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2', [EIGNER, MARKE + '%']);
  assert.strictEqual(r.n, 0, 'aufgeräumt');
  if (ilan) assert.strictEqual(fs.readdirSync(UPLOAD).filter((f) => f.startsWith(`${ilan.uuid}_`)).length, 0, 'keine Dateireste');
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

async function bild(farbe) {
  return sharp({ create: { width: 640, height: 480, channels: 3, background: farbe } }).jpeg().toBuffer();
}
function form(buf, typ = 'image/jpeg', name = 'arka-plan.jpg') {
  const fd = new FormData();
  fd.append('foto', new Blob([buf], { type: typ }), name);
  return fd;
}
const superSetzen = (an) => q(`UPDATE ilanlar SET boost_type=$2, boost_bitis=$3 WHERE id=$1 AND user_id=$4`,
  [ilan.id, an ? 'super' : null, an ? new Date(Date.now() + 86400000) : null, EIGNER]);
const fotoZeile = async () => (await q('SELECT * FROM ilan_fotograflar WHERE ilan_id=$1', [ilan.id])).rows[0];

test('Migration: ilan_fotograflar.orijinal_url und arka_plan_at', async () => {
  const { rows } = await q(`SELECT column_name FROM information_schema.columns WHERE table_name='ilan_fotograflar'
    AND column_name IN ('orijinal_url','arka_plan_at')`);
  assert.strictEqual(rows.length, 2);
  assert.ok(fs.existsSync(path.join(ROOT, 'api', 'migrations', '20261210_fix8b_3.sql')));
});

test('Server-Sperre, Freistellen, Original zurückholen, Dateien', async () => {
  const { rows: [k] } = await q("SELECT id FROM kategoriler WHERE slug='antika'");
  ({ rows: [ilan] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi)
    VALUES($1,$2,$3,100,'Ankara','aktif','canli',true) RETURNING id, uuid`, [EIGNER, k.id, `${MARKE} Monitor`]));
  ilan.uuid = String(ilan.uuid);
  const orig = `/uploads/ilanlar/${ilan.uuid}_0_lg.webp`;
  fs.writeFileSync(datei(orig), await sharp(await bild('#336699')).webp().toBuffer());
  fs.writeFileSync(klein(orig), await sharp(await bild('#336699')).resize(240).webp().toBuffer());
  await q('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,$2,0,true)', [ilan.id, orig]);
  const f0 = await fotoZeile();
  const pfad = `/ilanlar/${ilan.uuid}/fotograflar/${f0.id}`;
  const tok = await tokenFuer(EIGNER);
  const fremd = await tokenFuer(FREMD);
  const weiss = await bild('#ffffff');

  // ohne Anmeldung 401, fremdes Konto 404, ohne Süper 403 (nichts geändert, keine neue Datei)
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { form: form(weiss) })).status, 401);
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: fremd, form: form(weiss) })).status, 404);
  const vorher = fs.readdirSync(UPLOAD).filter((f) => f.startsWith(`${ilan.uuid}_`)).length;
  const red = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss) });
  assert.strictEqual(red.status, 403);
  assert.strictEqual(red.body.kod, 'arka_plan_super_gerekli');
  assert.match(red.body.hata, /Süper İlan'a özeldir/);
  assert.strictEqual((await fotoZeile()).url, orig);
  assert.strictEqual(fs.readdirSync(UPLOAD).filter((f) => f.startsWith(`${ilan.uuid}_`)).length, vorher);
  // abgelaufenes Süper zählt nicht
  await q("UPDATE ilanlar SET boost_type='super', boost_bitis=now() - interval '1 minute' WHERE id=$1", [ilan.id]);
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss) })).status, 403);

  // mit aktivem Süper: falsches Format 400, Bild 200
  await superSetzen(true);
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(Buffer.from('kein bild'), 'image/jpeg') })).status, 400);
  const ok = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss) });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  const f1 = await fotoZeile();
  assert.notStrictEqual(f1.url, orig);
  assert.strictEqual(f1.orijinal_url, orig);
  assert.ok(f1.arka_plan_at);
  assert.ok(fs.existsSync(datei(f1.url)) && fs.existsSync(klein(f1.url)), 'neue Fassung lg+sm');
  assert.ok(fs.existsSync(datei(orig)) && fs.existsSync(klein(orig)), 'Original bleibt');
  const { rows: au } = await q("SELECT 1 FROM audit_log WHERE olay='ilan.arka_plan' AND hedef_id::text=$1", [String(ilan.id)]);
  assert.ok(au.length >= 1, 'audit_log');

  // Eigentümer sieht orijinal_url im Detail
  const det = await api('GET', `/ilanlar/${ilan.uuid}`, { token: tok });
  assert.strictEqual(det.status, 200);
  assert.strictEqual(det.body.fotograflar[0].orijinal_url, orig);

  // zweites Freistellen: Original bleibt das erste, vorige Fassung wird gelöscht
  const ok2 = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(await bild('#fafafa'), 'image/jpeg') });
  assert.strictEqual(ok2.status, 200);
  const f2 = await fotoZeile();
  assert.strictEqual(f2.orijinal_url, orig);
  assert.ok(!fs.existsSync(datei(f1.url)) && !fs.existsSync(klein(f1.url)), 'vorige Fassung weg');

  // Bearbeiten (PUT) braucht die Kimlik (Paket 26-K): für die Dauer kurz setzen, danach exakt zurück
  const kimlikZurueck = await kimlikSicher(EIGNER);
  try {
  // Bearbeiten (PUT) mit dem Foto in der Liste löscht das Original nicht
  const put = await api('PUT', `/ilanlar/${ilan.uuid}`, { token: tok, body: { sirala: JSON.stringify([f2.url]) } });
  assert.strictEqual(put.status, 200, JSON.stringify(put.body));
  assert.ok(fs.existsSync(datei(orig)), 'Original nach PUT noch da');

  // Original zurückholen geht auch ohne Süper; fremd 404; zweimal → 400
  await superSetzen(false);
  assert.strictEqual((await api('POST', `${pfad}/orijinal`, { token: fremd, body: {} })).status, 404);
  const geri = await api('POST', `${pfad}/orijinal`, { token: tok, body: {} });
  assert.strictEqual(geri.status, 200, JSON.stringify(geri.body));
  const f3 = await fotoZeile();
  assert.strictEqual(f3.url, orig);
  assert.strictEqual(f3.orijinal_url, null);
  assert.strictEqual(f3.arka_plan_at, null);
  assert.ok(!fs.existsSync(datei(f2.url)), 'freigestellte Fassung weg');
  assert.ok(fs.existsSync(datei(orig)), 'Original da');
  assert.strictEqual((await api('POST', `${pfad}/orijinal`, { token: tok, body: {} })).status, 400);

  // Foto entfernen nimmt das Original mit: erst freistellen, dann per PUT durch ein neues ersetzen
  await superSetzen(true);
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss) })).status, 200);
  const f4 = await fotoZeile();
  const fd = new FormData();
  fd.append('fotograflar', new Blob([await bild('#884422')], { type: 'image/jpeg' }), 'neu.jpg');
  fd.append('sirala', JSON.stringify(['#yeni:0']));
  const put2 = await api('PUT', `/ilanlar/${ilan.uuid}`, { token: tok, form: fd });
  assert.strictEqual(put2.status, 200, JSON.stringify(put2.body));
  assert.ok(!fs.existsSync(datei(f4.url)) && !fs.existsSync(datei(orig)), 'freigestellte Fassung und Original weg');
  } finally { await kimlikZurueck(); await superSetzen(false); }
  const { rows: [kz] } = await q('SELECT tc_dogrulama_durumu FROM users WHERE id=$1', [EIGNER]);
  assert.notStrictEqual(kz.tc_dogrulama_durumu, 'dogrulandi', 'Kimlik zurückgesetzt');
});

test('Öffentliche Detailantwort ohne orijinal_url (Quelltext) und Archiv/Kontolöschung mit Original', () => {
  const r = lies(ROOT, 'api', 'src', 'routes', 'ilanlar.js');
  assert.match(r, /istEigentuemer \? foto : foto\.map\(\(\{ orijinal_url, arka_plan_at, /);   // Fix 17: + Vormerkung
  assert.match(r, /WHERE url=\$1 OR orijinal_url=\$1/);
  assert.match(r, /if \(!z\.super_aktif && !bekleyen\) return res\.status\(403\)\.json\(ARKA_PLAN_RED\)/);   // Fix 17: bekleyen=1 merkt vor
  assert.match(lies(ROOT, 'api', 'src', 'lib', 'ilanArsiv.js'), /f\.orijinal_url/);
  assert.match(lies(ROOT, 'api', 'src', 'lib', 'hesapSilme.js'), /RETURNING url, orijinal_url/);
});

test('UI: Sperrhinweis, Modal, Vorteilsliste, selbst gehostetes Modell', () => {
  const sm = lies(SRC, 'components', 'SellModal.tsx');
  assert.match(sm, /const arkaPlanErlaubt = superAktiv \|\| superPlan !== ''/);   // Fix 17: auch bei Süper-Wahl beim Einstellen
  assert.match(sm, /data-testid="iv-arka-plan-super"/);
  assert.match(sm, /Süper İlan'a özel/);   // Fix 17: Schalter mit Schloss statt Hinweiszeile
  assert.match(sm, /data-testid="iv-ap-orijinal"/);   // Fix 17: „Orijinal arka plan“ ersetzt den Zurück-Knopf
  assert.match(sm, /<ArkaPlanModal /);
  assert.match(lies(SRC, 'App.tsx'), /fotoDetay:/);
  const modal = lies(SRC, 'components', 'kb', 'ArkaPlanModal.tsx');
  assert.match(modal, /\/fotograflar\/\$\{foto!?\.id\}\/arka-plan/);
  for (const k of ["'once'", "'sonra'", "'secim'", 'useGeriKapat']) assert.ok(modal.includes(k), k);
  const lib = lies(SRC, 'lib', 'arkaPlan.ts');
  assert.match(lib, /\/vendor\/mediapipe\//);
  assert.match(lib, /\/modeller\/arka-plan\/magic_touch\.tflite/);
  assert.match(lib, /await import\('@mediapipe\/tasks-vision'\)/, 'lazy geladen');
  assert.match(lib, /registerPlugin<KapBeniArkaPlanPlugin>\('KapBeniArkaPlan'\)/);
  assert.doesNotMatch(lib, /https?:\/\/(?!www\.)/, 'kein CDN');
  const pkg = JSON.parse(lies(ROOT, 'Kapbeni_Prod', 'src', 'package.json'));
  assert.strictEqual(pkg.dependencies['@mediapipe/tasks-vision'], '0.10.21', '1.x sendet Nutzungsdaten an Google');
  assert.match(lies(ROOT, 'Kapbeni_Prod', 'src', 'vite.config.ts'), /vision_wasm_internal\.wasm/);
  const modell = path.join(ROOT, 'Kapbeni_Prod', 'src', 'public', 'modeller', 'arka-plan', 'magic_touch.tflite');
  assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(modell)).digest('hex'),
    'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25');
  const sv = lies(SRC, 'components', 'kb', 'SuperVorteile.tsx');
  assert.match(sv, /'Fotoğrafın arka planını kaldır', aciklama:/);
  assert.doesNotMatch(sv, /yakinda: true/);
});

test('Texte in 7 Sprachen, keine verbotenen Wörter', () => {
  const de = lies(SRC, 'i18n', 'de', 'fix8b_p3.ts');
  const schluessel = [...de.matchAll(/^ {2}("(?:[^"\\]|\\.)*"):/gm)].map((m) => JSON.parse(m[1]));
  assert.ok(schluessel.length >= 30);
  const tsx = lies(SRC, 'components', 'kb', 'ArkaPlanModal.tsx') + lies(SRC, 'components', 'SellModal.tsx') + lies(SRC, 'components', 'kb', 'SuperVorteile.tsx');
  // Fix 17: „Orijinali geri yükle“ und die Hinweiszeile ersetzt der Schalter Orijinal/Beyaz (Schlüssel bleiben für Server-Meldungen)
  for (const k of ['Arka planı kaldır', 'Arka planı kaldır ve kaydet']) {
    assert.ok(schluessel.includes(k), k); assert.ok(tsx.includes(k), k);
  }
  for (const d of DILLER) {
    const s = lies(SRC, 'i18n', d, 'fix8b_p3.ts');
    for (const k of schluessel) assert.ok(s.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
    assert.doesNotMatch(s.toLowerCase(), /güvence|güvenli ödeme|treuhand|kargo takibi|ilan incelenir/);
  }
});
