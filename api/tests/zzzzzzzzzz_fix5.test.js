// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 5 (09.12.2026) – Befunde aus dem Nachtest von Fix 4.
//  1 Cache-Parameter an selbst gepflegten CSS/JS-Verweisen (Web + Admin)
//  2 Gemeinsamer Favoritenstatus für alle Kartenlisten (Benzer/Diğer/Satıcı-Reihen)
//  3 Glocke: Bestellnummer ohne Umbruch, Titel 2 Zeilen, Schließen bei Hash-Navigation
//  4 App-Footer: Version ohne Umbruch
//  5 Assistent AR: Abstand Feldname ↔ „isteğe bağlı“
//  6 AR-Suchüberschrift: «…» mit isoliertem Begriff
//  7 Suche: jede öffentlich sichtbare Anzeige steht im Suchindex; 824/825 sind per Kimlik-Regel ausgeblendet
//  Schreibt nichts in die Datenbank und nichts in den Suchindex (nur lesend).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, ADMIN_BASIS } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const FRONT = path.join(ROOT, 'Kapbeni_Prod', 'src');
const SRC = path.join(FRONT, 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const FSI = '⁨', PDI = '⁩';

test.after(async () => { await pool.end(); });

// TypeScript-Quelle (auch TSX) nach CommonJS übersetzen und mit Attrappen für react laden
function tsLaden(datei, attrappen = {}) {
  let ts;
  try { ts = require(path.join(FRONT, 'node_modules', 'typescript')); } catch { return null; }
  const js = ts.transpileModule(fs.readFileSync(datei, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const m = { exports: {} };
  const req = (n) => { if (n in attrappen) return attrappen[n]; throw new Error('unerwarteter Import ' + n); };
  new Function('module', 'exports', 'require', js)(m, m.exports, req);
  return m.exports;
}
const jsxAttrappe = { jsx: (type, props, key) => ({ type, props, key }), jsxs: (type, props, key) => ({ type, props, key }) };

// ── 1. Cache ────────────────────────────────────────────────────────────────
test('Punkt 1: index.html-Verweise auf public-CSS/JS bekommen ?v=<VERSION> (Web), gehashte/externe bleiben', (t) => {
  const cfg = lies(FRONT, 'vite.config.ts');
  assert.match(cfg, /statischeVersion\(\)/, 'Plugin eingebunden');
  assert.match(cfg, /order: 'post'/);
  // Funktion versionParameter aus der Konfiguration herauslösen und prüfen
  const quelle = cfg.slice(cfg.indexOf('export function versionParameter'), cfg.indexOf('function statischeVersion'));
  const tmp = path.join(require('os').tmpdir(), `kpfix5-vp-${process.pid}.ts`);
  fs.writeFileSync(tmp, quelle);
  let V;
  try { V = tsLaden(tmp); } finally { fs.unlinkSync(tmp); }
  if (!V) return t.skip('typescript nicht installiert');
  const html = lies(FRONT, 'index.html');
  const aus = V.versionParameter(html, '1.2.3');
  assert.ok(aus.includes('href="/vendor/tabler-icons/ti-filled-alias.css?v=1.2.3"'), 'Alias-CSS versioniert');
  assert.ok(aus.includes('href="/vendor/tabler-icons/tabler-icons.min.css?v=1.2.3"'), 'Tabler-CSS versioniert');
  assert.ok(aus.includes('src="/src/main.tsx"'), 'Einstieg unverändert');
  // Jeder selbst gepflegte .css/.js-Verweis hat danach einen Parameter
  const ohne = [...aus.matchAll(/(?:href|src)="(\/(?!\/)[^"]+\.(?:css|js))"/g)].map((m) => m[1]).filter((p) => !p.startsWith('/assets/'));
  assert.deepStrictEqual(ohne, [], 'kein unversionierter Verweis');
  assert.strictEqual(V.versionParameter('<script src="/assets/index-abc.js"></script>', '9'), '<script src="/assets/index-abc.js"></script>', 'gehasht bleibt');
  assert.strictEqual(V.versionParameter('<link href="/x.css?h=1">', '9'), '<link href="/x.css?h=1">', 'schon mit Parameter');
  assert.strictEqual(V.versionParameter('<link href="//cdn.example/x.css">', '9'), '<link href="//cdn.example/x.css">', 'extern bleibt');
});

test('Punkt 1: Admin bindet moderasyon-admin.js mit ?v=<VERSION> ein (Server setzt die Nummer)', async () => {
  const html = lies(ROOT, 'admin', 'public', 'index.html');
  const lokale = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(?!https?:|\/\/|data:|#)([^"]+\.(?:css|js)[^"]*)"/g)].map((m) => m[1]);
  assert.ok(lokale.length >= 1);
  for (const v of lokale) assert.match(v, /\?v=__APP_VERSION__$/, v);
  // Laufender Admin (Test- oder Staging-Instanz): Platzhalter ersetzt
  const r = await fetch(`${ADMIN_BASIS.replace(/\/api$/, '')}`).catch(() => null);
  if (r && r.ok) {
    const s = await r.text();
    assert.match(s, /moderasyon-admin\.js\?v=\d+\.\d+\.\d+/);
    assert.ok(!s.includes('__APP_VERSION__'));
  }
});

// ── 2. Favoritenstatus ──────────────────────────────────────────────────────
test('Punkt 2: gemeinsamer Favoritenstatus (lib/favoriDurum) – ProductCard liest ihn, App meldet ihn', (t) => {
  let abo = null;
  const F = tsLaden(path.join(SRC, 'lib', 'favoriDurum.ts'), { react: { useSyncExternalStore: (a) => { abo = a; return null; } } });
  if (!F) return t.skip('typescript nicht installiert');
  assert.strictEqual(F.istFavori(null, '870', true), true, 'ohne Meldung: Rückfall listing.isFavorite');
  assert.strictEqual(F.istFavori(null, '870', false), false);
  assert.strictEqual(F.istFavori(new Set(['870']), '870', false), true, 'Benzer-Karte ohne isFavorite → gefüllt');
  assert.strictEqual(F.istFavori(new Set(['870']), '864', true), false, 'gemeinsamer Status gewinnt');
  assert.strictEqual(F.istFavori(new Set(), '870', true), false, 'abgemeldet/leer → leer');
  // Hörer werden bei Änderung benachrichtigt
  F.useFavoriIds();
  let n = 0;
  const weg = abo(() => n++);
  F.favoriIdsSetze(new Set(['1']));
  F.favoriIdsSetze(new Set(['1', '2']));
  weg();
  F.favoriIdsSetze(new Set());
  assert.strictEqual(n, 2);

  const karte = lies(SRC, 'components', 'ProductCard.tsx');
  assert.match(karte, /const favIds = useFavoriIds\(\)/);
  assert.match(karte, /const isFav = istFavori\(favIds, listing\.id, listing\.isFavorite\)/);
  assert.match(lies(SRC, 'App.tsx'), /useEffect\(\(\) => \{ favoriIdsSetze\(favIds\) \}, \[favIds\]\)/);
  // Benzer-/Diğer-/Satıcı-Reihen nutzen ProductCard (also denselben Status)
  const benzer = lies(SRC, 'components', 'BenzerIlanlar.tsx');
  assert.match(benzer, /<ProductCard/);
  // Kein Herz mehr, das nur aus listing.isFavorite liest
  assert.doesNotMatch(karte, /const isFav = listing\.isFavorite/);
});

// ── 3./4. Umbruchschutz ─────────────────────────────────────────────────────
test('Punkt 3+4: umbruchSchutz setzt KB-Nummern und Versionen in nowrap-Spans', (t) => {
  const K = tsLaden(path.join(SRC, 'components', 'kb', 'KeinUmbruch.tsx'), { 'react/jsx-runtime': jsxAttrappe });
  if (!K) return t.skip('typescript nicht installiert');
  const teile = K.umbruchSchutz('Siparişiniz ⁦KB-000406⁩ iade edildi: 28,56 ₺');
  assert.ok(Array.isArray(teile));
  const spans = teile.filter((x) => typeof x === 'object');
  assert.strictEqual(spans.length, 1);
  assert.strictEqual(spans[0].props.children, 'KB-000406');
  assert.strictEqual(spans[0].props.style.whiteSpace, 'nowrap');
  assert.strictEqual(teile.map((x) => (typeof x === 'string' ? x : x.props.children)).join(''), 'Siparişiniz ⁦KB-000406⁩ iade edildi: 28,56 ₺', 'Text unverändert');
  assert.strictEqual(K.umbruchSchutz('Süper İlan iptal edildi'), 'Süper İlan iptal edildi', 'ohne Kennung bleibt String');
  const v = K.umbruchSchutz('Uygulama 0.12.1-testhost (41) · Web 1.109.1', K.VERSION_RE).filter((x) => typeof x === 'object').map((x) => x.props.children);
  assert.deepStrictEqual(v, ['0.12.1-testhost (41)', '1.109.1']);
  const iade = K.umbruchSchutz('Ref KB-IADE-12').filter((x) => typeof x === 'object').map((x) => x.props.children);
  assert.deepStrictEqual(iade, ['KB-IADE-12']);
});

test('Punkt 3: Glocke – Titel 2 Zeilen statt truncate, Umbruchschutz, schließt bei hashchange', () => {
  const z = lies(SRC, 'components', 'BildirimZili.tsx');
  assert.match(z, /line-clamp-2 break-words[^"`]*`\} data-testid="bildirim-baslik">\{umbruchSchutz\(bildirimCevir\(b\.baslik\)\)\}/);
  assert.match(z, /\{umbruchSchutz\(bildirimCevir\(b\.icerik\)\)\}/);
  assert.doesNotMatch(z, /text-sm truncate/);
  assert.match(z, /window\.addEventListener\('hashchange', hash\)/);
  assert.match(z, /window\.removeEventListener\('hashchange', hash\)/);
});

test('Punkt 4: Versionsanzeige (Footer, Hesabım) mit Umbruchschutz', () => {
  assert.match(lies(SRC, 'components', 'kb', 'SurumEtiketi.tsx'), /umbruchSchutz\(surumMetni\(s\), VERSION_RE\)/);
  assert.match(lies(SRC, 'pages', 'Dashboard.tsx'), /umbruchSchutz\(surumMetni\(surum\), VERSION_RE\)/);
});

// ── 5. AR-Etikett ───────────────────────────────────────────────────────────
test('Punkt 5: „isteğe bağlı“ mit echtem Leerzeichen und richtungsneutralem Abstand', () => {
  const css = lies(SRC, 'styles', 'kb.css');
  assert.match(css, /\.kb-ivm \.iv-opt\{[^}]*margin-inline-start:3px[^}]*unicode-bidi:isolate/);
  assert.match(css, /\.kb-f \.opt\{[^}]*margin-inline-start:3px/);
  assert.match(css, /\.kb-ivm \.iv-req\{[^}]*margin-inline-start:4px/);
  assert.doesNotMatch(css, /\.kb-ivm \.iv-opt\{[^}]*margin-left/);
  assert.doesNotMatch(css, /\.kb-f \.opt\{[^}]*margin-left/);
  assert.match(lies(SRC, 'components', 'SellModal.tsx'), /<>\{' '\}<span className="iv-opt">\{t\('isteğe bağlı'\)\}<\/span><\/>/);
  for (const f of [['components', 'AuthModal.tsx'], ['components', 'SuperKasse.tsx']]) {   // PackagesModal seit Fix 12 entfernt
    assert.match(lies(SRC, ...f), /<>\{' '\}<span className="opt">\{t\('isteğe bağlı'\)\}<\/span><\/>/, f.join('/'));
  }
  // Übersetzung AR vorhanden
  assert.match(lies(SRC, 'i18n', 'ar', 'ilanver.ts'), /'isteğe bağlı': 'اختياري'/);
});

// ── 6. Suchüberschrift AR ───────────────────────────────────────────────────
test('Punkt 6: suchZitat – AR «…» mit FSI-isoliertem Begriff, sonst “…”; Discover/CanliArama nutzen es', (t) => {
  const B = tsLaden(path.join(SRC, 'lib', 'bidi.ts'));
  if (!B) return t.skip('typescript nicht installiert');
  assert.strictEqual(B.suchZitat('Foto Tekrar', true), '«' + FSI + 'Foto Tekrar' + PDI + '»');
  assert.strictEqual(B.suchZitat('Foto Tekrar', false), '“Foto Tekrar”');
  const d = lies(SRC, 'pages', 'Discover.tsx');
  assert.match(d, /l: suchZitat\(searchTerm, rtl\(\)\)/);
  assert.match(d, /t\('“\{q\}” için sonuçlar', \{ q: wertIsole\(searchTerm, rtl\(\)\) \}\)/);
  assert.match(d, /t\('“\{q\}” için ilan bulunamadı', \{ q: wertIsole\(searchTerm, rtl\(\)\) \}\)/);
  assert.doesNotMatch(d, /`“\$\{searchTerm\}”`/);
  assert.match(lies(SRC, 'components', 'kb', 'CanliArama.tsx'), /\{ q: wertIsole\(text\.trim\(\), rtl\(\)\) \}/);
  // AR-Vorlage setzt «{q}»: mit isoliertem Begriff stehen die Guillemets richtig
  assert.match(lies(SRC, 'i18n', 'ar', 'ilan.ts'), /'“\{q\}” için sonuçlar': 'نتائج «\{q\}»'/);
});

// ── 7. Suche ────────────────────────────────────────────────────────────────
test('Punkt 7: jede öffentlich sichtbare Anzeige steht im Suchindex (Meili)', async (t) => {
  const { meili } = require('../src/lib/meili');
  const { oeffentlichSql } = require('../src/lib/oeffentlich');
  const ist = new Set();
  try {
    for (let off = 0; ; off += 1000) {
      const d = await meili('GET', `/indexes/ilanlar/documents?fields=uuid&limit=1000&offset=${off}`);
      const res = (d && d.results) || [];
      res.forEach((x) => ist.add(String(x.uuid)));
      if (res.length < 1000) break;
    }
  } catch (e) { return t.skip('Meilisearch nicht erreichbar: ' + e.message); }
  // Eben erst angelegte/geänderte İlanlar (parallel laufende Tests) ausnehmen
  const soll = await q(`SELECT i.id, i.uuid::text AS uuid FROM ilanlar i WHERE ${oeffentlichSql('i')}
                         AND COALESCE(i.updated_at, i.created_at) < now() - interval '2 minutes'`);
  const fehlt = soll.rows.filter((r) => !ist.has(r.uuid)).map((r) => r.id);
  assert.deepStrictEqual(fehlt, [], 'öffentliche İlanlar fehlen im Index');
});

test('Punkt 7: 824/825 sind absichtlich nicht öffentlich (Kimlik des Verkäufers nicht geprüft, Paket 26-K)', async (t) => {
  const r = await q(`SELECT i.id, i.ilan_durum, i.yayin_durum, u.tc_dogrulama_durumu, COALESCE(i.ornek_vitrin,false) AS ornek,
                            ${require('../src/lib/oeffentlich').oeffentlichSql('i')} AS sichtbar
                       FROM ilanlar i JOIN users u ON u.id=i.user_id WHERE i.id IN (824, 825) ORDER BY i.id`);
  if (r.rows.length !== 2) return t.skip('İlanlar 824/825 nicht vorhanden');
  const zorunlu = require('../src/services/tcDogrulama').zorunlu();
  for (const row of r.rows) {
    // Fix 29: Örnek-Vitrin-İlanlar sind von der Kimlik-Regel ausgenommen (Schild „Örnek“, Mesaj/Teklif gesperrt)
    if (zorunlu && row.tc_dogrulama_durumu !== 'dogrulandi' && !row.ornek) {
      assert.strictEqual(row.sichtbar, false, `${row.id}: unsichtbar wegen Kimlik-Regel`);
    } else if (row.ilan_durum === 'aktif' && !['askida', 'sona_erdi', 'kaldirildi'].includes(row.yayin_durum)) {
      assert.strictEqual(row.sichtbar, true, `${row.id}: veröffentlicht → muss sichtbar sein`);
    }
  }
});
