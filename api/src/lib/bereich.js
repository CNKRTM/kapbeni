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
let _st = { durum: Object.fromEntries(BEREICHE.map((b) => [b.kod, false])), gizliKok: BEREICHE.flatMap((b) => b.sluglar),
  ids: new Set(), slugs: new Set(), geladen: false, t: 0 };
let _laeuft = null;

/** Liest Schalter und Kategorien des ausgeblendeten Teils neu (höchstens ein Lauf gleichzeitig). */
async function yenile() {
  if (_laeuft) return _laeuft;
  _laeuft = (async () => {
    try {
      const { rows } = await query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [ANAHTARLAR]);
      const w = Object.fromEntries(rows.map((r) => [r.anahtar, String(r.deger || '').trim()]));
      const durum = Object.fromEntries(BEREICHE.map((b) => [b.kod, w[b.anahtar] === '1']));
      const gizliKok = BEREICHE.filter((b) => !durum[b.kod]).flatMap((b) => b.sluglar);
      let ids = new Set(), slugs = new Set();
      if (gizliKok.length) {
        const { rows: k } = await query(`SELECT k.id, k.slug FROM kategoriler k JOIN kategoriler r ON r.id = k.yol[1]
          WHERE r.slug = ANY($1)`, [gizliKok]);
        ids = new Set(k.map((x) => x.id)); slugs = new Set(k.map((x) => x.slug));
      }
      _st = { durum, gizliKok, ids, slugs, geladen: true, t: Date.now() };
    } catch (e) { console.warn('[bereich] yenile:', e.message); }
    finally { _laeuft = null; }
    return _st;
  })();
  return _laeuft;
}
// Alle 5 s nachladen: der Admin läuft in einem eigenen Prozess (:3002) und schaltet über die DB.
// Nur in den Server-Prozessen (API src/index.js, Admin server.js). In Skripten und Testprozessen hielte der
// Takt den DB-Pool dauerhaft offen (Prozess endet nie); dort gilt der Standard (alles aus) bzw. yenile().
const SERVER_DATEI = /(?:[\/]src[\/]index|[\/]admin[\/]server)\.js$/;
const SERVER = SERVER_DATEI.test((require.main && require.main.filename) || '') || SERVER_DATEI.test(process.env.pm_exec_path || '');
if (SERVER) {
  yenile();
  const iv = setInterval(yenile, 5000); if (iv.unref) iv.unref();
}

/** Aktueller Stand { arac: bool, emlak: bool, kiralama: bool } (true = sichtbar). */
const durum = () => ({ ..._st.durum });
/** Wurzel-Slugs der ausgeblendeten Bereiche. */
const gizliKokler = () => [..._st.gizliKok];
/** Liegt die Kategorie (id) in einem ausgeblendeten Bereich? */
const gizliId = (id) => id != null && _st.ids.has(Number(id));
/** Liegt die Kategorie (slug) in einem ausgeblendeten Bereich? */
const gizliSlug = (slug) => !!slug && (_st.slugs.has(String(slug)) || _st.gizliKok.includes(String(slug)));

/** Frische Prüfung für Schreibwege (İlan anlegen/ändern): Bereich der Kategorie oder null. */
async function kategoriBereich(kategoriId) {
  if (kategoriId == null || kategoriId === '' || isNaN(Number(kategoriId))) return null;
  await yenile();
  const { rows } = await query(`SELECT r.slug FROM kategoriler k JOIN kategoriler r ON r.id = k.yol[1] WHERE k.id = $1`, [Number(kategoriId)]);
  const kok = rows[0] && rows[0].slug;
  const b = kok && BEREICHE.find((x) => x.sluglar.includes(kok));
  return b && !_st.durum[b.kod] ? b.kod : null;
}

/** SQL-Zusatz für oeffentlichSql(): İlanlar ausgeblendeter Bereiche sind nicht öffentlich. Slugs sind feste Konstanten. */
function sql(a = 'i') {
  const k = _st.gizliKok;
  if (!k.length) return '';
  return `
    AND NOT EXISTS (SELECT 1 FROM kategoriler gbk JOIN kategoriler gbr ON gbr.id = gbk.yol[1]
      WHERE gbk.id=${a}.kategori_id AND gbr.slug IN (${k.map((s) => `'${s.replace(/[^a-z0-9-]/g, '')}'`).join(',')}))`;
}

/** Meili-Filterzusatz (ana_kat = Wurzel-Slug) oder ''. */
function meiliFilter() {
  const k = _st.gizliKok;
  return k.length ? `ana_kat NOT IN [${k.map((s) => JSON.stringify(s)).join(', ')}]` : '';
}

/** Sperrbegriff eines ausgeblendeten Bereichs im Text? Rückgabe Bereichskod oder null (YZ-Neuanlage). */
function sperrBegriff(...texte) {
  const t = ' ' + texte.map(falten).filter(Boolean).join(' ') + ' ';
  for (const b of BEREICHE) {
    if (_st.durum[b.kod]) continue;
    if ((SPERRWOERTER[b.kod] || []).some((w) => t.includes(' ' + w + ' '))) return b.kod;
  }
  return null;
}

/** Nur für Tests: Stand direkt setzen bzw. sofort neu laden. */
const _test = { yenile, stand: () => _st };

module.exports = { BEREICHE, ANAHTARLAR, SPERRWOERTER, yenile, durum, gizliKokler, gizliId, gizliSlug, kategoriBereich, sql, meiliFilter, sperrBegriff, falten, _test };
