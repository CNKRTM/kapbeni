// ════════════════════════════════════════════════════════════════════════════
//  Fix 17 (11.12.2026): Schalter „Orijinal arka plan / Beyaz arka plan“ schon beim Einstellen,
//  sichtbar für alle, ohne Süper gesperrt; Weiß vor dem Süper wird vorgemerkt und beim Aktivieren
//  des Süper übernommen (superIlan.superUzat). Dazu die einheitliche Auswahl-Optik (grün + Häkchen).
//  Testanzeige gehört dem Testkonto 641 (test_verisi) und wird samt Dateien weggeräumt. Keine Pushes.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { q, pool, api, tokenFuer } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const EIGNER = 641;
const FREMD = 642;
const MARKE = 'FIX17-TEST';
const UPLOAD = '/var/www/kapbeni/uploads/ilanlar';
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const SI = require('../src/lib/superIlan');
const AP = require('../src/lib/arkaPlanBekleyen');
const srcPool = require('../src/db/pool').pool;

let ilan = null;
const datei = (url) => path.join(UPLOAD, path.basename(url));
const klein = (url) => datei(url).replace(/_lg\.webp$/, '_sm.webp');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test.after(async () => {
  if (ilan) {
    for (const f of fs.readdirSync(UPLOAD)) if (f.startsWith(`${ilan.uuid}_`)) { try { fs.unlinkSync(path.join(UPLOAD, f)); } catch { /* weg */ } }
    await q('DELETE FROM super_hareketleri WHERE ilan_id=$1', [ilan.id]);
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2 AND test_verisi', [ilan.id, EIGNER]);
  }
  await q('DELETE FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2 AND test_verisi', [EIGNER, MARKE + '%']);
  const { rows: [r] } = await q('SELECT count(*)::int n FROM ilanlar WHERE user_id=$1 AND baslik LIKE $2', [EIGNER, MARKE + '%']);
  assert.strictEqual(r.n, 0, 'aufgeräumt');
  if (ilan) assert.strictEqual(fs.readdirSync(UPLOAD).filter((f) => f.startsWith(`${ilan.uuid}_`)).length, 0, 'keine Dateireste');
  await pool.end(); await srcPool.end().catch(() => {});
});

const bild = (farbe) => sharp({ create: { width: 640, height: 480, channels: 3, background: farbe } }).jpeg().toBuffer();
function form(buf, felder = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(felder)) fd.append(k, v);
  fd.append('foto', new Blob([buf], { type: 'image/jpeg' }), 'arka-plan.jpg');
  return fd;
}
const fotoZeile = async () => (await q('SELECT * FROM ilan_fotograflar WHERE ilan_id=$1', [ilan.id])).rows[0];
const superAus = () => q('UPDATE ilanlar SET boost_type=NULL, boost_bitis=NULL WHERE id=$1 AND user_id=$2', [ilan.id, EIGNER]);
const superAn = () => q("UPDATE ilanlar SET boost_type='super', boost_bitis=now() + interval '1 day' WHERE id=$1 AND user_id=$2", [ilan.id, EIGNER]);

test('Migration: arka_plan_bekleyen_url/_at', async () => {
  const { rows } = await q(`SELECT column_name FROM information_schema.columns WHERE table_name='ilan_fotograflar'
    AND column_name IN ('arka_plan_bekleyen_url','arka_plan_bekleyen_at')`);
  assert.strictEqual(rows.length, 2);
  assert.ok(fs.existsSync(path.join(ROOT, 'api', 'migrations', '20261211_fix17_arka_plan_bekleyen.sql')));
});

test('Weiß vor dem Süper: vormerken (202), beim Aktivieren übernehmen, Original zurück', async () => {
  const { rows: [k] } = await q("SELECT id FROM kategoriler WHERE slug='antika'");
  ({ rows: [ilan] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, fiyat, sehir, ilan_durum, yayin_durum, test_verisi)
    VALUES($1,$2,$3,100,'Ankara','aktif','canli',true) RETURNING id, uuid`, [EIGNER, k.id, `${MARKE} Lamba`]));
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

  // Server-Prüfung bleibt: ohne Süper und ohne bekleyen 403, fremd 404 (auch mit bekleyen)
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss) })).status, 403);
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: fremd, form: form(weiss, { bekleyen: '1' }) })).status, 404);

  // bekleyen=1 ohne Süper → 202, öffentliche url unverändert, Vormerkung mit Dateien
  const vm = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss, { bekleyen: '1', yerel: '1' }) });
  assert.strictEqual(vm.status, 202, JSON.stringify(vm.body));
  assert.strictEqual(vm.body.bekleyen, true);
  const f1 = await fotoZeile();
  assert.strictEqual(f1.url, orig);
  assert.ok(f1.arka_plan_bekleyen_url && f1.arka_plan_bekleyen_at);
  assert.ok(fs.existsSync(datei(f1.arka_plan_bekleyen_url)) && fs.existsSync(klein(f1.arka_plan_bekleyen_url)));
  // Eigentümer sieht die Vormerkung
  const det = await api('GET', `/ilanlar/${ilan.uuid}`, { token: tok });
  assert.strictEqual(det.body.fotograflar[0].arka_plan_bekleyen_url, f1.arka_plan_bekleyen_url);

  // zweite Vormerkung ersetzt die erste (alte Datei weg)
  const vm2 = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(await bild('#fefefe'), { bekleyen: '1' }) });
  assert.strictEqual(vm2.status, 202);
  const f2 = await fotoZeile();
  assert.notStrictEqual(f2.arka_plan_bekleyen_url, f1.arka_plan_bekleyen_url);
  assert.ok(!fs.existsSync(datei(f1.arka_plan_bekleyen_url)), 'alte Vormerkung weg');

  // Süper aktivieren (wie Kontingent/Zahlung) → Vormerkung wird übernommen
  const c = await srcPool.connect();
  let u;
  try { await c.query('BEGIN'); u = await SI.superUzat(c, ilan.id, 1, 'kontingent', { userId: EIGNER }); await c.query('COMMIT'); }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  assert.strictEqual(u.arka_plan, 1);
  const f3 = await fotoZeile();
  assert.strictEqual(f3.url, f2.arka_plan_bekleyen_url);
  assert.strictEqual(f3.orijinal_url, orig);
  assert.strictEqual(f3.arka_plan_bekleyen_url, null);
  assert.ok(f3.arka_plan_at);
  assert.ok(fs.existsSync(datei(orig)), 'Original bleibt');

  // Original zurück (geht immer)
  const geri = await api('POST', `${pfad}/orijinal`, { token: tok, body: {} });
  assert.strictEqual(geri.status, 200, JSON.stringify(geri.body));
  assert.strictEqual((await fotoZeile()).url, orig);
  assert.ok(!fs.existsSync(datei(f3.url)), 'freigestellte Fassung weg');

  // bei aktivem Süper wirkt bekleyen=1 sofort (200)
  const sofort = await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss, { bekleyen: '1' }) });
  assert.strictEqual(sofort.status, 200, JSON.stringify(sofort.body));
  const f4 = await fotoZeile();
  assert.strictEqual(f4.orijinal_url, orig);
  assert.strictEqual(f4.arka_plan_bekleyen_url, null);
  assert.strictEqual((await api('POST', `${pfad}/orijinal`, { token: tok, body: {} })).status, 200);

  // nur vorgemerkt → „Orijinal“ verwirft die Vormerkung
  await superAus();
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss, { bekleyen: '1' }) })).status, 202);
  const f5 = await fotoZeile();
  const weg = await api('POST', `${pfad}/orijinal`, { token: tok, body: {} });
  assert.strictEqual(weg.status, 200);
  const f6 = await fotoZeile();
  assert.strictEqual(f6.arka_plan_bekleyen_url, null);
  assert.strictEqual(f6.url, orig);
  assert.ok(!fs.existsSync(datei(f5.arka_plan_bekleyen_url)), 'Vormerkung-Datei weg');

  // Cron: Vormerkung ohne Süper nach 30 Tagen verworfen
  assert.strictEqual((await api('POST', `${pfad}/arka-plan`, { token: tok, form: form(weiss, { bekleyen: '1' }) })).status, 202);
  const f7 = await fotoZeile();
  await q("UPDATE ilan_fotograflar SET arka_plan_bekleyen_at=now() - interval '31 days' WHERE id=$1", [f7.id]);
  assert.ok((await AP.eskileriTemizle(30)) >= 1);
  assert.strictEqual((await fotoZeile()).arka_plan_bekleyen_url, null);
  assert.ok(!fs.existsSync(datei(f7.arka_plan_bekleyen_url)));
  await superAn(); await superAus();
  const { rows: au } = await q("SELECT 1 FROM audit_log WHERE olay='ilan.arka_plan_bekleyen' AND hedef_id::text=$1", [String(ilan.id)]);
  assert.ok(au.length >= 1, 'audit_log');
  await warte(10);
});

test('Quelltext: Fremde sehen keine Vormerkung, Aufräumen nimmt sie mit', () => {
  const r = lies(ROOT, 'api', 'src', 'routes', 'ilanlar.js');
  assert.match(r, /arka_plan_bekleyen_url, arka_plan_bekleyen_at, \.\.\.f \}\) => f\)/);
  assert.match(r, /OR arka_plan_bekleyen_url=\$1/);
  assert.match(r, /\[f\.url, f\.orijinal_url, f\.arka_plan_bekleyen_url\]/);
  assert.match(lies(ROOT, 'api', 'src', 'lib', 'ilanArsiv.js'), /f\.arka_plan_bekleyen_url, 2/);
  assert.match(lies(ROOT, 'api', 'src', 'lib', 'hesapSilme.js'), /x\.arka_plan_bekleyen_url/);
  assert.match(lies(ROOT, 'api', 'src', 'lib', 'superIlan.js'), /require\('\.\/arkaPlanBekleyen'\)\.uygula\(c, ilanId\)/);
});

test('UI: Schalter je Foto für alle, gesperrt ohne Süper, Süper-Wahl beim Einstellen, lokaler Modus', () => {
  const sm = lies(SRC, 'components', 'SellModal.tsx');
  for (const k of ['data-testid="iv-ap-schalter"', 'data-testid="iv-ap-orijinal"', 'data-testid="iv-ap-beyaz"', 'data-testid="iv-arka-plan-super"',
    'data-testid="iv-super-hak"', 'data-testid="iv-super-sec"', 'data-testid="iv-ap-ozet"', "t('Orijinal arka plan')", "t('Beyaz arka plan')",
    "t(\"Süper İlan'a özel\")", 'ti ti-lock', "fd.append('bekleyen', '1')", 'superApi.kontingentKullan(uuid)', 'onYerel=']) assert.ok(sm.includes(k), k);
  assert.match(sm, /const arkaPlanErlaubt = superAktiv \|\| superPlan !== ''/);
  // App: Süper-Wege nur ohne Geldfluss (Kontingent, Startaktion)
  assert.match(sm, /const satinYolu = !hakVar && \(!IST_APP \|\| kampanyaAktif\)/);
  // Handy-Durchklick: nach eingelöstem Süper-Hak keine Frage „Süper İlan'a çevirmek ister misiniz?“ mehr
  assert.match(sm, /SUPER_MAIL_APP && superPlan !== 'hak' &&/);
  const modal = lies(SRC, 'components', 'kb', 'ArkaPlanModal.tsx');
  assert.match(modal, /if \(onYerel\) \{ onYerel\(blob\); return \}/);
  assert.match(lies(SRC, 'App.tsx'), /arka_plan_bekleyen_url: f\.arka_plan_bekleyen_url/);
});

test('İl/İlçe/Marke: Tippen ersetzt den vorbelegten Wert (kein „İzmirAnkar“)', () => {
  const cb = lies(SRC, 'components', 'Combobox.tsx');
  assert.match(cb, /fokusWert\.current = value \|\| null/);
  assert.match(cb, /el\.select\(\)/);
  assert.match(cb, /if \(alt && v\.length > alt\.length && v\.includes\(alt\)\) v = v\.replace\(alt, ''\)/);
  // Nachbildung der Ersetzungsregel: Markierung griff nicht, Nutzer tippt „Ankar“ hinter „İzmir“
  const ersetze = (alt, v) => (alt && v.length > alt.length && v.includes(alt)) ? v.replace(alt, '') : v;
  assert.equal(ersetze('İzmir', 'İzmirAnkar'), 'Ankar');
  assert.equal(ersetze('İzmir', 'A'), 'A');           // Markierung griff: nur das Getippte
  assert.equal(ersetze('İzmir', 'İzmi'), 'İzmi');     // Löschen bleibt Löschen
});

test('Auswahl-Klasse kollidiert nicht mit der Abschnitts-Klasse kb-sec der Startseite', () => {
  const css = lies(SRC, 'styles', 'kb.css');
  // .kb-sec ist das <section>-Raster der Startseite; Auswahl-Regeln dürfen es nie treffen (Fix 17d)
  const regeln = css.match(/[^{}]*\{[^}]*\}/g) || [];
  for (const r of regeln) {
    const sel = r.slice(0, r.indexOf('{'));
    if (/\.kb-sec(?![-\w])/.test(sel)) assert.ok(!/display:inline-flex|border-radius|background|box-shadow/.test(r.slice(r.indexOf('{'))), 'kb-sec mit Auswahl-Stil: ' + sel.trim());
  }
  const sm = lies(SRC, 'components', 'SellModal.tsx');
  assert.ok(!sm.includes('className="kb-sec"'));
  assert.match(sm, /className="kb-wahl" data-testid="iv-ap-beyaz"/);
});

test('Fix 17e: Marken-Variante (rot) für Kategorie-Chips, Formular-Auswahl bleibt grün, Startkarte grün', () => {
  const css = lies(SRC, 'styles', 'kb.css');
  assert.match(css, /\.kb-wahl-marke\{--wahl-an:var\(--marke-an\)\}/);
  assert.match(css, /--marke-an:#D32F2F/);
  assert.match(css, /background:var\(--wahl-an,var\(--sec\)\);color:#fff;box-shadow:none/);
  assert.match(css, /\.kb-kchip\.on,\.kb-kchip\.on:hover\{background:var\(--wahl-an,var\(--sec\)\)/);
  // Kontrast Weiß auf Markenrot und Grün >= 4.5
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const f of ['#D32F2F', '#167A45']) assert.ok(1.05 / (lum(f) + 0.05) >= 4.5, f);
  assert.match(lies(SRC, 'components', 'kb', 'KategoriLeiste.tsx'), /className="kb-cats kb-wahl-marke"/);
  assert.match(lies(SRC, 'pages', 'Discover.tsx'), /className="kb-subcats kb-wahl-marke"/);
  const sm = lies(SRC, 'components', 'SellModal.tsx');
  assert.match(sm, /aria-pressed=\{yzKaynak\} aria-expanded=\{yzKaynak\}/);
  assert.match(css, /\.iv-basla-sec button\[aria-pressed="true"\]\{background:var\(--sec\);box-shadow:none\}/);
  // Formular-Container tragen die Marken-Variante nicht
  assert.ok(!sm.includes('kb-wahl-marke'));
});

test('Nachtrag 2: Kategorie-Chips, Unterkategorie-Pillen und Zustimmungs-Kästchen in der Auswahl-Optik', () => {
  const css = lies(SRC, 'styles', 'kb.css');
  const teil = css.slice(css.indexOf('Fix 17 Nachtrag 2'));
  assert.ok(teil.length > 100, 'Block fehlt');
  assert.match(teil, /\.kb-kchip\.on,\.kb-kchip\.on:hover\{background:var\(--wahl-an,var\(--sec\)\);color:#fff/);
  assert.match(teil, /\.kb-kchip,\.kb-kchip\.all\{background:#fff;color:var\(--ink\);box-shadow:inset 0 0 0 1px var\(--sec-line\)\}/);
  assert.match(teil, /\.kb-ivm \.iv-subs button\{background:#fff;color:var\(--ink\);box-shadow:inset 0 0 0 1px var\(--sec-line\)\}/);
  assert.match(teil, /\.kb-ivm \.iv-chk input:checked\{background:var\(--sec\)/);
  const kl = lies(SRC, 'components', 'kb', 'KategoriLeiste.tsx');
  assert.match(kl, /kb-kchip all\$\{!aktivHaupt \? ' on' : ''\}/);
  assert.match(kl, /aria-pressed=\{aktivHaupt === k\.id\}/);
});

test('Einheitliche Auswahl-Optik: grün mit weißer Schrift lesbar (WCAG AA), zentral in kb.css', () => {
  const css = lies(SRC, 'styles', 'kb.css');
  const m = css.match(/--sec:#([0-9A-Fa-f]{6})/);
  assert.ok(m, '--sec');
  const lum = (hex) => {
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const kontrast = 1.05 / (lum(m[1]) + 0.05);
  assert.ok(kontrast >= 4.5, `Kontrast ${kontrast.toFixed(2)}`);
  for (const k of ['.kb-chip.on', '.kb-fchip.on', '.kb-ivm .iv-ch.on', '.kb-ivm .iv-seg button[aria-checked="true"]', '.kb-spr-seg button[aria-pressed="true"]',
    '.kb-wahl[aria-checked="true"]', '.kb-spr-radio[aria-checked="true"]', 'button[role="switch"][aria-checked="true"]', '--sec-haken', '--sec-kasten'])
    assert.ok(css.includes(k), k);
  assert.match(css, /\.kb-ivm \.iv-seg::before\{display:none\}/);
  assert.ok(lies(SRC, 'components', 'kb', 'FotoKirp.tsx').includes('className="kb-wahl-dk"'));
});

test('Texte in 7 Sprachen, keine verbotenen Wörter', () => {
  const sm = lies(SRC, 'components', 'SellModal.tsx') + lies(SRC, 'components', 'kb', 'ArkaPlanModal.tsx');
  const de = lies(SRC, 'i18n', 'de', 'fix17.ts');
  const keys = [...de.matchAll(/^ {2}("(?:[^"\\]|\\.)*"):/gm)].map((x) => JSON.parse(x[1]));
  assert.ok(keys.length >= 30, `Schlüssel ${keys.length}`);
  for (const d of DILLER) {
    const f = lies(SRC, 'i18n', d, 'fix17.ts');
    for (const k of keys) assert.ok(f.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
  }
  for (const k of keys) assert.ok(sm.includes(k.replace(/'/g, "'")) || sm.includes(k), `genutzt: ${k}`);
  const alles = sm + DILLER.map((d) => lies(SRC, 'i18n', d, 'fix17.ts')).join('\n');
  for (const w of [/güvence/i, /güvenli ödeme/i, /treuhand/i, /kargo takibi/i, /ilan incelenir/i]) assert.ok(!w.test(alles), String(w));
});
