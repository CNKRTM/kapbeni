// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a (10.12.2026) – İlan-ver-Assistent.
//
//  - K1: Zuschnitt zeigt zuerst das vollständige Foto (Standard „Orijinal“, kein festes 4:3)
//  - K2: „KI ile açıklama öner“ → „YZ ile açıklama öner“, kein TR-„KI“ mehr in der Oberfläche
//  - K3: GET /api/ilanlar/son-konum (İl/İlçe der neuesten eigenen Anzeige, sonst Profil) + Vorbelegung
//  - K4: bei jedem Foto Wahl Kamera/Galerie (App)
//  - K6: Video-Feld gesperrt ohne aktives Süper („Video, Süper İlan'a özeldir.“)
//  - K7: geprüfte Kimlik → keine Kimlik-Karte, Titel „Yayınla“, Untertitel ohne „ve kimlik“
//  - E7: „Daha fazla“-Pille verdeckt Beschreibung/Vorschau nicht mehr
//  Vor allem Quelltext-Prüfungen. Der API-Fall liest nur (Testkonto 641), legt nichts an.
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
const SPRACHEN = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const KONTO = 641;   // e2e2-alici (test_verisi), nur lesen

const sell = lies(SRC, 'components', 'SellModal.tsx');
const kirp = lies(SRC, 'components', 'kb', 'FotoKirp.tsx');

test.after(async () => {
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

test('K2: „YZ ile açıklama öner“ statt „KI“, Übersetzungen in 6 Sprachen', () => {
  assert.ok(sell.includes("t('YZ ile açıklama öner')"), 'Knopf in SellModal');
  assert.ok(lies(SRC, 'components', 'HizliIlanModal.tsx').includes("t('YZ ile açıklama öner')"), 'Hinweis in HızlıIlanModal');
  // Kein TR-Oberflächentext mit „KI“ als Abkürzung mehr (SPA-Komponenten/Seiten, Admin-Seite, Entegrasyon-Text)
  const kiTr = /t\(\s*['"][^'"]*\bKI\b/;
  for (const d of ['components', 'pages']) {
    const dir = path.join(SRC, d);
    const dateien = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(String(f)));
    for (const f of dateien) assert.ok(!kiTr.test(lies(dir, String(f))), `kein t('…KI…') in ${d}/${f}`);
  }
  const admin = lies(ROOT, 'admin', 'public', 'index.html');
  assert.ok(!/KI güven|KI moderasyon|KI kontrol|KI NOTU|KI işareti|KI tarafından|desen\/KI/.test(admin), 'Admin ohne „KI“');
  assert.ok(admin.includes('YZ güven'), 'Admin zeigt „YZ güven“');
  assert.ok(!lies(ROOT, 'api', 'src', 'lib', 'entegrasyon.js').includes('KI-Moderation'), 'Entegrasyon-Text ohne „KI“');
  for (const l of SPRACHEN) {
    const alt = lies(SRC, 'i18n', l, 'ilanver.ts');
    assert.ok(!alt.includes('KI ile açıklama öner'), `${l}: alter Schlüssel entfernt`);
    const neu = lies(SRC, 'i18n', l, 'fix8a_ilanver.ts');
    for (const k of ['YZ ile açıklama öner', "Video, Süper İlan'a özeldir.", 'Kategori, bilgiler, fotoğraflar ve fiyat.', 'Orijinal', 'Kırpma oranı'])
      assert.ok(neu.includes(JSON.stringify(k)), `${l}: Übersetzung für „${k}“`);
  }
});

test('K1: Zuschnitt startet mit dem vollständigen Original, kein erzwungenes 4:3', () => {
  assert.ok(!/const ORAN = 4 \/ 3/.test(kirp), 'kein festes ORAN mehr');
  assert.ok(/useState<OranArt>\('orijinal'\)/.test(kirp), 'Standard „orijinal“');
  assert.ok(/bild\.w \/ bild\.h/.test(kirp), 'Rahmen folgt dem Seitenverhältnis des Fotos');
  assert.ok(/if \(unveraendert\) \{ onFertig\(datei\)/.test(kirp), 'unverändert = Originaldatei');
});

test('K4: Kamera oder Galerie bei jedem Foto (App), Kamerafoto geht durch den Zuschnitt', () => {
  assert.ok(sell.includes('capture="environment" hidden onChange={(e) => void kameraFotoSecildi(e)}'), 'Kamera-Eingabe im Foto-Schritt');
  assert.ok(/IST_APP \? setFotoKaynak/.test(sell), 'Klick auf „Fotoğraf ekle“ öffnet in der App die Wahl');
  assert.ok(sell.includes('data-testid="iv-foto-kaynak"'), 'Wahl Kamera/Galerie');
  assert.ok(/<FotoKirp datei=\{fotoKirp\}/.test(sell), 'Zuschnitt für Kamerafotos');
});

test('K6: Video gesperrt ohne aktives Süper (beim Neuanlegen immer)', () => {
  assert.ok(/const videoErlaubt = bearbeiten && !!vorgabe\?\.superAktif/.test(sell), 'Bedingung');
  assert.ok(sell.includes(`t("Video, Süper İlan'a özeldir.")`), 'Sperrhinweis');
  assert.ok(sell.includes('data-testid="iv-video-kilitli"'), 'gesperrter Knopf');
  assert.ok(/videoErlaubt \? video : null/.test(sell), 'ohne Süper wird kein Video gesendet');
  assert.ok(/superAktif: d\.super === true/.test(lies(SRC, 'App.tsx')), 'Bearbeiten übernimmt `super` aus der Detail-API');
});

test('K7: geprüfte Kimlik → keine Kimlik-Karte, Titel „Yayınla“, Untertitel ohne Kimlik', () => {
  assert.ok(/kimlikOk \? t\('Yayınla'\) : t\('Kimlik ve yayın'\)/.test(sell), 'Titel');
  assert.ok(/\{!kimlikOk && <div className="iv-tcb">/.test(sell), 'Karte nur ohne Kimlik');
  assert.ok(!sell.includes('data-testid="iv-kimlik-ok"'), 'kein „Kimliğin doğrulandı ✓“ im Schritt 5');
  assert.ok(sell.includes("t('Kategori, bilgiler, fotoğraflar ve fiyat.')"), 'Untertitel');
  assert.ok(sell.includes('data-f="kural"') && sell.includes('yalnızca alıcı ve satıcıyı buluşturan bir platformdur'), 'Bestätigung und Plattform-Hinweis bleiben');
});

test('E7: „Daha fazla“ nicht über Beschreibung/Vorschau, in Schritt 5 aus', () => {
  assert.ok(/schritt !== 4 && <KbMehrHinweis[^>]*frei="[^"]*#iv_aciklama/.test(sell));
});

test('K3: Vorbelegung İl/İlçe im Assistenten', () => {
  assert.ok(sell.includes("ve.get<{ il: string | null; ilce: string | null }>('/ilanlar/son-konum')"), 'Abruf');
  assert.ok(/user\?\.sehir/.test(sell), 'Rückfall Profil');
  assert.ok(sell.includes("t('Konumu kullan')"), '„Konumu kullan“ bleibt');
});

test('K3: GET /ilanlar/son-konum – neueste eigene Anzeige, sonst Profil; ohne Token 401', async () => {
  const ohne = await api('GET', '/ilanlar/son-konum');
  assert.strictEqual(ohne.status, 401);
  const { rows: [ilan] } = await q(`SELECT sehir, ilce FROM ilanlar WHERE user_id=$1 AND COALESCE(TRIM(sehir),'')<>''
     ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 1`, [KONTO]);
  const { rows: [u] } = await q('SELECT sehir, ilce FROM users WHERE id=$1', [KONTO]);
  const tok = await tokenFuer(KONTO);
  const r = await api('GET', '/ilanlar/son-konum', { token: tok });
  assert.strictEqual(r.status, 200);
  if (ilan) {
    assert.strictEqual(r.body.kaynak, 'ilan');
    assert.strictEqual(r.body.il, ilan.sehir.trim());
    assert.strictEqual(r.body.ilce, (ilan.ilce || '').trim() || null);
  } else if ((u?.sehir || '').trim()) {
    assert.strictEqual(r.body.kaynak, 'profil');
    assert.strictEqual(r.body.il, u.sehir.trim());
  } else {
    assert.strictEqual(r.body.il, null);
  }
});
