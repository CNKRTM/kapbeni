// ════════════════════════════════════════════════════════════════════════════
//  Fix 20 (12.12.2026, Burak): Bereiche Araç, Emlak und Kiralama ausblenden – nicht entfernen.
//  Burak: „sie sollen wieder eingeblendet werden wenn das geklärt ist … nur ausblenden an front ui und auf der app“.
//
//  Je Bereich ein Schalter in site_ayarlari (Standard 0 = ausgeblendet, fehlender Schlüssel = 0):
//    bereich_arac_goster      → Vasıta: Hauptkategorien „Araba“, „Motosiklet“ und „Diğer Araçlar“ (Fix 20.1) samt allen
//                               Unterkategorien (auch Kiralık Araçlar)
//    bereich_emlak_goster     → „Emlak“ (slug emlak), Satılık, Kiralık und Günlük Kiralık (Gesetz 7464)
//    bereich_kiralama_goster  → „Kiralama“ (slug kiralama), auch Araç Kiralama und Günlük Kiralık
//  Admin: Kategoriler › „Bölüm görünürlüğü“ (admin/kategori.js, admin_log kategori.bolum).
//
//  Steht ein Schalter auf 0:
//   - /api/kategoriler (+ /flat) liefert den Teilbaum nicht → Startseite, Menü, Keşfet, Filter, İlan ver (Web und App)
//   - oeffentlichSql() zählt İlanlar des Bereichs als nicht öffentlich → Listen, Zähler, Süper, Mağaza, OG, Detail
//   - Suche: Meili-Filter ana_kat NOT IN […] und PG-Rückfall über oeffentlichSql; Vorschläge ohne diese Kategorien
//   - Slider-Folien mit Kategorie/Link in den Bereich werden nicht ausgeliefert
//   - YZ: Kategorien des Bereichs gelten als inaktiv (keine Wahl, keine Elternstelle) und sind Sperrbereich für die
//     Neuanlage (kein Ausweichen auf neue Kategorien wie „Gayrimenkul“ oder „Otomobil“)
//   - POST/PUT /api/ilanlar lehnt Kategorien des Bereichs ab (403 kod bereich_kapali)
//  Daten, Kategorien und Code bleiben unverändert; Schalter auf 1 stellt alles wie vorher her (inkl. „Yakında“).
//  Der Meili-Index bleibt vollständig (meiliSync nutzt oeffentlichSql ohne Bereichsprüfung), damit nach dem
//  Einschalten nichts neu aufgebaut werden muss.
// ════════════════════════════════════════════════════════════════════════════
const { query } = require('../db/pool');

/** Feste Liste der Bereiche: Wurzel-Slugs (Ebene 1) und Admin-Bezeichnung (Türkisch). */
const BEREICHE = [
  { kod: 'arac', anahtar: 'bereich_arac_goster', sluglar: ['araba', 'motosiklet', 'diger-araclar'],
    ad: 'Araç / Vasıta (Araba, Motosiklet, Diğer Araçlar)',
    aciklama: 'Araba, Motosiklet ve Diğer Araçlar ana kategorileri ve tüm alt kategorileri (Kiralık Araçlar dahil)' },
  { kod: 'emlak', anahtar: 'bereich_emlak_goster', sluglar: ['emlak'], ad: 'Emlak',
    aciklama: 'Satılık, kiralık ve günlük kiralık (7464 sayılı Kanun) dahil tüm emlak kategorileri' },
  { kod: 'kiralama', anahtar: 'bereich_kiralama_goster', sluglar: ['kiralama'], ad: 'Kiralama',
    aciklama: 'Kiralık araç, ev/konut (günlük kiralık dahil) ve diğer tüm kiralama kategorileri' },
];
const ANAHTARLAR = BEREICHE.map((b) => b.anahtar);

// Sperrbegriffe für die YZ-Neuanlage (gefaltet: Kleinschrift ohne türkische Sonderzeichen). Greifen nur,
// solange der jeweilige Bereich ausgeblendet ist. Nur ganze Wörter/Wortgruppen (kein Präfix: „oto“ ≠ „otomatik“).
const SPERRWOERTER = {
  arac: ['araba', 'arabalar', 'otomobil', 'otomobiller', 'oto', 'otomotiv', 'arac', 'araclar', 'vasita', 'vasitalar', 'binek arac',
    'suv', 'pickup', 'kamyonet', 'minivan', 'car', 'cars', 'vehicle', 'vehicles', 'auto', 'autos',
    // Fix 20.1: Motosiklet und Diğer Araçlar gehören zu Vasıta
    'motosiklet', 'motosikletler', 'motorsiklet', 'motorcycle', 'motorrad', 'kamyon', 'kamyonlar', 'otobus', 'karavan',
    'tekne', 'tekneler', 'motorlu arac', 'motorlu araclar'],
  emlak: ['emlak', 'gayrimenkul', 'konut', 'konutlar', 'daire', 'daireler', 'villa', 'arsa', 'tarla', 'mustakil ev', 'rezidans', 'apart',
    'devre mulk', 'gunluk kiralik', 'real estate', 'immobilie', 'immobilien', 'wohnung', 'apartment'],
  kiralama: ['kiralama', 'kiralik', 'kiraliklar', 'gunluk kiralik', 'rent a car', 'rental', 'rentals', 'vermietung', 'mietwagen'],
};

const falten = (s) => String(s || '').toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// ── Zwischenspeicher (synchron lesbar, weil oeffentlichSql() synchron ist) ───────────────────────────
// Vor dem ersten Laden gilt: alles ausgeblendet (Standard 0) – lieber kurz zu wenig zeigen als zu viel.
// Fix 26: Kategorien werden je Wurzel für ALLE Bereiche geladen (kok: slug → { ids, slugs }), die Sicht
// (gizliKok/ids/slugs) wird daraus abgeleitet. So kann die Testinstanz je Anfrage eine andere Sicht nutzen,
// ohne die globalen Schalter umzustellen (siehe testGorunum unten).
const _aus = () => Object.fromEntries(BEREICHE.map((b) => [b.kod, false]));
let _basis = { durum: _aus(), kok: {}, geladen: false, t: 0 };

function ableiten(durum) {
  const gizliKok = BEREICHE.filter((b) => !durum[b.kod]).flatMap((b) => b.sluglar);
  const ids = new Set(), slugs = new Set();
  for (const s of gizliKok) {
    const k = _basis.kok[s];
    if (k) { for (const i of k.ids) ids.add(i); for (const x of k.slugs) slugs.add(x); }
  }
  return { durum, gizliKok, ids, slugs, geladen: _basis.geladen, t: _basis.t };
}
let _st = ableiten(_basis.durum);
let _laeuft = null;
const _sichten = new Map();     // Fix 26: Schlüssel „arac,emlak“ → abgeleitete Sicht (bis zum nächsten yenile)

// Fix 26 (13.12.2026): Einschaltverzögerung. Ein Schalter auf 1 wirkt erst, wenn er seit mindestens
// EIN_VERZOEGERUNG_S Sekunden steht (site_ayarlari.guncelleme). Ein kurzes 1→0 (z. B. der Admin-Test des
// Schalters) wird so nie für Besucher sichtbar. Ausschalten wirkt sofort.
const EIN_VERZOEGERUNG_S = 3;

/** Liest Schalter und Kategorien aller Bereiche neu (höchstens ein Lauf gleichzeitig). */
async function yenile() {
  if (_laeuft) return _laeuft;
  _laeuft = (async () => {
    try {
      const { rows } = await query(`SELECT anahtar, deger,
          (guncelleme IS NOT NULL AND guncelleme > now() - make_interval(secs => $2)) AS frisch
        FROM site_ayarlari WHERE anahtar = ANY($1)`, [ANAHTARLAR, EIN_VERZOEGERUNG_S]);
      const w = Object.fromEntries(rows.map((r) => [r.anahtar, String(r.deger || '').trim() === '1' && !r.frisch]));
      const durum = Object.fromEntries(BEREICHE.map((b) => [b.kod, !!w[b.anahtar]]));
      const { rows: k } = await query(`SELECT k.id, k.slug, r.slug AS kok FROM kategoriler k JOIN kategoriler r ON r.id = k.yol[1]
        WHERE r.slug = ANY($1)`, [BEREICHE.flatMap((b) => b.sluglar)]);
      const kok = {};
      for (const x of k) { const e = kok[x.kok] || (kok[x.kok] = { ids: new Set(), slugs: new Set() }); e.ids.add(x.id); e.slugs.add(x.slug); }
      _basis = { durum, kok, geladen: true, t: Date.now() };
      _st = ableiten(durum);
      _sichten.clear();
    } catch (e) { console.warn('[bereich] yenile:', e.message); }
    finally { _laeuft = null; }
    return _st;
  })();
  return _laeuft;
}
// Alle 5 s nachladen: der Admin läuft in einem eigenen Prozess (:3002) und schaltet über die DB.
// Nur in den Server-Prozessen (API src/index.js, Admin server.js). In Skripten und Testprozessen hielte der
// Takt den DB-Pool dauerhaft offen (Prozess endet nie); dort gilt der Standard (alles aus) bzw. yenile().
const SERVER_DATEI = /(?:[\/]src[\/](?:index|aktarimMotoru)|[\/]admin[\/]server)\.js$/;
const SERVER = SERVER_DATEI.test((require.main && require.main.filename) || '') || SERVER_DATEI.test(process.env.pm_exec_path || '');
if (SERVER) {
  yenile();
  const iv = setInterval(yenile, 5000); if (iv.unref) iv.unref();
}

// ── Fix 26 (13.12.2026): Sicht nur für Testanfragen, globale Schalter bleiben unberührt ──────────────
// Früher schalteten Tests bereich_*_goster für ihre Dauer auf 1 → in dieser Zeit sahen echte Besucher von
// Staging Araç, Emlak und Kiralama. Jetzt:
//  - Testinstanz (KAPBENI_TEST_INSTANZ=1, eigener Port, nur 127.0.0.1): Kopf „X-KB-Test-Bereich: arac,emlak“
//    (oder „yok“ = keiner sichtbar) gilt für genau diese Anfrage (AsyncLocalStorage). Die öffentliche API
//    (pm2, ohne KAPBENI_TEST_INSTANZ) und Anfragen über Cloudflare (cf-connecting-ip) ignorieren den Kopf.
//  - Testprozess selbst (kein Server): _test.lokal(['arac', …]) für direkt aufgerufene Bibliotheken.
const { AsyncLocalStorage, AsyncResource } = require('async_hooks');
const _ctx = new AsyncLocalStorage();
const TEST_KOPF = 'x-kb-test-bereich';
let _lokal = null;              // nur Nicht-Server-Prozesse: Set sichtbarer Kods oder null

function sichtFuer(set) {
  const key = [...set].sort().join(',');
  let v = _sichten.get(key);
  if (!v) { v = ableiten(Object.fromEntries(BEREICHE.map((b) => [b.kod, set.has(b.kod)]))); _sichten.set(key, v); }
  return v;
}
/** Aktuelle Sicht: Testanfrage/Testprozess-Override, sonst die globalen Schalter. */
function aktuell() {
  const o = _ctx.getStore() || _lokal;
  return o ? sichtFuer(o) : _st;
}
const kodsAus = (wert) => new Set(String(wert || '').split(',').map((s) => s.trim()).filter((k) => BEREICHE.some((b) => b.kod === k)));
const LOOPBACK = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;

/** Express-Middleware: nur in der Testinstanz, nur von 127.0.0.1, nie über Cloudflare. */
function testGorunum(req, res, next) {
  if (process.env.KAPBENI_TEST_INSTANZ !== '1') return next();
  const v = req.headers[TEST_KOPF];
  if (v == null || req.headers['cf-connecting-ip'] || !LOOPBACK.test((req.socket && req.socket.remoteAddress) || '')) return next();
  _ctx.run(kodsAus(v), () => {
    // Body-Parser wie multer rufen next() aus Stream-Ereignissen des Sockets auf (anderer Async-Kontext).
    // emit an diesen Kontext binden, damit die Sicht bis zum Ende der Anfrage gilt.
    try { req.emit = AsyncResource.bind(req.emit, 'kbTestBereich', req); } catch { /* ältere Node-Version */ }
    next();
  });
}

/** Aktueller Stand { arac: bool, emlak: bool, kiralama: bool } (true = sichtbar). */
const durum = () => ({ ...aktuell().durum });
/** Wurzel-Slugs der ausgeblendeten Bereiche. */
const gizliKokler = () => [...aktuell().gizliKok];
/** Liegt die Kategorie (id) in einem ausgeblendeten Bereich? */
const gizliId = (id) => id != null && aktuell().ids.has(Number(id));
/** Liegt die Kategorie (slug) in einem ausgeblendeten Bereich? */
const gizliSlug = (slug) => { const a = aktuell(); return !!slug && (a.slugs.has(String(slug)) || a.gizliKok.includes(String(slug))); };

/** Frische Prüfung für Schreibwege (İlan anlegen/ändern): Bereich der Kategorie oder null. */
async function kategoriBereich(kategoriId) {
  if (kategoriId == null || kategoriId === '' || isNaN(Number(kategoriId))) return null;
  await yenile();
  const { rows } = await query(`SELECT r.slug FROM kategoriler k JOIN kategoriler r ON r.id = k.yol[1] WHERE k.id = $1`, [Number(kategoriId)]);
  const kok = rows[0] && rows[0].slug;
  const b = kok && BEREICHE.find((x) => x.sluglar.includes(kok));
  return b && !aktuell().durum[b.kod] ? b.kod : null;
}

/** SQL-Zusatz für oeffentlichSql(): İlanlar ausgeblendeter Bereiche sind nicht öffentlich. Slugs sind feste Konstanten. */
function sql(a = 'i') {
  const k = aktuell().gizliKok;
  if (!k.length) return '';
  return `
    AND NOT EXISTS (SELECT 1 FROM kategoriler gbk JOIN kategoriler gbr ON gbr.id = gbk.yol[1]
      WHERE gbk.id=${a}.kategori_id AND gbr.slug IN (${k.map((s) => `'${s.replace(/[^a-z0-9-]/g, '')}'`).join(',')}))`;
}

/** Meili-Filterzusatz (ana_kat = Wurzel-Slug) oder ''. */
function meiliFilter() {
  const k = aktuell().gizliKok;
  return k.length ? `ana_kat NOT IN [${k.map((s) => JSON.stringify(s)).join(', ')}]` : '';
}

/** Sperrbegriff eines ausgeblendeten Bereichs im Text? Rückgabe Bereichskod oder null (YZ-Neuanlage). */
function sperrBegriff(...texte) {
  const t = ' ' + texte.map(falten).filter(Boolean).join(' ') + ' ';
  const d = aktuell().durum;
  for (const b of BEREICHE) {
    if (d[b.kod]) continue;
    if ((SPERRWOERTER[b.kod] || []).some((w) => t.includes(' ' + w + ' '))) return b.kod;
  }
  return null;
}

/** Nur für Tests: sofort neu laden, Stand lesen; lokal(kods|null) = Sicht im Testprozess (nie in Server-Prozessen). */
const _test = {
  yenile, stand: () => aktuell(), basis: () => _st, EIN_VERZOEGERUNG_S, TEST_KOPF,
  lokal(kods) { if (SERVER) throw new Error('bereich._test.lokal nur außerhalb der Server-Prozesse'); _lokal = kods == null ? null : new Set(kods); },
};

module.exports = { BEREICHE, ANAHTARLAR, SPERRWOERTER, yenile, durum, gizliKokler, gizliId, gizliSlug, kategoriBereich, sql, meiliFilter, sperrBegriff, falten, testGorunum, _test };
