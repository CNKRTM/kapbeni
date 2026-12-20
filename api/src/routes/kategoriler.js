const router = require('express').Router();
const { query } = require('../db/pool');
const bereich = require('../lib/bereich');   // Fix 20: ausgeblendete Bereiche (Araç, Emlak, Kiralama)
// Fix 31 (Punkt 2): Kategorien, die die Test-Suite anlegt (kategoriler.suite_verisi, DB-Trigger kb_suite_isaretle),
// sind öffentlich nie zu sehen (Baum, flache Liste, Übersetzungen). Nur die Testinstanz sieht sie.
const suiteKatSql = () => (require('../lib/oeffentlich').testInstanz() ? '' : ' AND COALESCE(suite_verisi,false)=false');

// Verschachtelte Kategorie-Struktur (bis 4 Ebenen, Fix 18) — Mega-Menü
// Ebene 1 → altKategoriler (Ebene 2) → detaylar (Ebene 3) → cocuklar (Ebene 4, nur wenn vorhanden).
// Fix 18: es = Suchwörter (kategoriler.es_anlamlar, nur wenn vorhanden). Prüffälle (kontrol) sind inaktiv
// und erscheinen erst nach Freischaltung im Admin.
//
// Jeder Knoten traegt zwei Zaehler aktiver Inserate:
//   adet         — inklusive aller Unterkategorien (das, was in der UI steht)
//   adet_direkt  — nur Inserate mit genau dieser kategori_id
// Beide werden bei jedem Aufruf frisch aus ilanlar gezaehlt; es gibt keine
// gepflegte Zaehlerspalte, die veralten koennte. Kategorien ohne Inserate
// liefern 0, neu angelegte Kategorien erscheinen automatisch.
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, ad, slug, COALESCE(icon, ikon) AS icon,
              COALESCE(parent_id, ust_id) AS parent_id,
              COALESCE(level, CASE WHEN ust_id IS NULL THEN 1 ELSE 2 END) AS level,
              COALESCE(sort_order, sira) AS sort_order,
              (COALESCE(yeni, false) AND (yeni_bitis IS NULL OR yeni_bitis >= CURRENT_DATE)) AS yeni,  -- Stufe C3: Ablauf
              COALESCE(yakinda, false) AS yakinda,  -- 03.12.2026: Etikett „Yakında“ (geht vor „Yeni“)
              ceviriler,                            -- Paket E: Namen automatisch angelegter Kategorien (de/en/ar/ru/uk/az)
              es_anlamlar                           -- Fix 18: Suchwörter (TR, mit ASCII-Varianten)
       FROM kategoriler WHERE aktif=true${suiteKatSql()}
       ORDER BY COALESCE(sort_order, sira), id`
    );
    // Direkte Zaehlung je kategori_id — ein Query, unabhaengig von der Baumtiefe.
    const { rows: cnt } = await query(
      `SELECT kategori_id, COUNT(*)::int AS n
       FROM ilanlar
       WHERE ${require('../lib/oeffentlich').oeffentlichSql('ilanlar')}${require('../lib/oeffentlich').suiteSql('ilanlar')} AND kategori_id IS NOT NULL
       GROUP BY kategori_id`
    );
    const direkt = new Map(cnt.map(c => [c.kategori_id, c.n]));

    const byId = new Map();
    rows.forEach(r => { r.altKategoriler = []; r.detaylar = []; r.cocuklar = []; byId.set(r.id, r); });
    const ana = [];
    for (const r of rows) {
      // Fix 20: Hauptkategorien ausgeblendeter Bereiche samt Teilbaum weglassen (Schalter im Admin, Standard aus)
      if (r.level === 1 && !bereich.gizliSlug(r.slug)) ana.push(r);
    }
    // Ebenen zuordnen
    for (const r of rows) {
      if (r.level === 2 && byId.has(r.parent_id)) byId.get(r.parent_id).altKategoriler.push(r);
    }
    for (const r of rows) {
      if (r.level === 3 && byId.has(r.parent_id)) byId.get(r.parent_id).detaylar.push(r);
      if (r.level === 4 && byId.has(r.parent_id)) byId.get(r.parent_id).cocuklar.push(r);
    }
    // Rekursive Summe: eigene Inserate + alle Kinder. Von unten nach oben, damit
    // ein Inserat unter "Fren & Debriyaj" auch bei "Araba" mitgezaehlt wird.
    const summe = (node) => {
      const eigen = direkt.get(node.id) || 0;
      const kinder = [...(node.altKategoriler || []), ...(node.detaylar || []), ...(node.cocuklar || [])]
        .reduce((s, k) => s + summe(k), 0);
      node.adet_direkt = eigen;
      node.adet = eigen + kinder;
      return node.adet;
    };
    ana.forEach(summe);

    // Ausgabeform: ana -> {id,ad,slug,icon,adet, altKategoriler:[{...,adet, detaylar:[{...,adet, cocuklar?:[…]}]}]}
    const es = (x) => (x.es_anlamlar && x.es_anlamlar.length ? { es: x.es_anlamlar } : {});
    const sirala = (a) => a.sort((x,y)=>(x.sort_order||0)-(y.sort_order||0) || String(x.ad).localeCompare(String(y.ad), 'tr'));
    const out = ana
      .sort((a,b) => (a.sort_order||0)-(b.sort_order||0))
      .map(a => ({
        id: a.id, ad: a.ad, slug: a.slug, icon: a.icon, ...(a.ceviriler ? { ceviriler: a.ceviriler } : {}), ...es(a),
        // yeni: neue Hauptkategorie (Etikett „Yeni“ in der UI), Spalte kategoriler.yeni
        yeni: a.yeni,
        // yakinda: Etikett „Yakında“ statt „Yeni“ (Spalte kategoriler.yakinda); die Kategorie bleibt nutzbar
        yakinda: a.yakinda,
        adet: a.adet, adet_direkt: a.adet_direkt,
        altKategoriler: sirala(a.altKategoriler)
          .map(al => ({
            id: al.id, ad: al.ad, slug: al.slug, ...(al.ceviriler ? { ceviriler: al.ceviriler } : {}), ...es(al),
            adet: al.adet, adet_direkt: al.adet_direkt,
            detaylar: sirala(al.detaylar)
              .map(d => ({ id: d.id, ad: d.ad, slug: d.slug, ...(d.ceviriler ? { ceviriler: d.ceviriler } : {}), ...es(d), adet: d.adet, adet_direkt: d.adet_direkt,
                ...(d.cocuklar.length ? { cocuklar: sirala(d.cocuklar).map(c => ({ id: c.id, ad: c.ad, slug: c.slug, ...(c.ceviriler ? { ceviriler: c.ceviriler } : {}), ...es(c), adet: c.adet, adet_direkt: c.adet_direkt })) } : {}) })),
          })),
        // Fix 18: das alte Doppelfeld alt_kategoriler (Rohdaten, ~1 MB bei ~2100 Kategorien) entfällt;
        // es wurde von keiner Oberfläche mehr gelesen (SPA, App-SPA und Admin nutzen altKategoriler).
      }));
    // Fix 20: kürzer cachen, damit ein Umschalten im Admin schnell ankommt
    res.set('Cache-Control', 'public, max-age=10');
    res.json(out);
  } catch (e) { res.status(500).json({ hata: e.message }); }
});

// Flache Liste (für Dropdowns/Wizard) — optional ?level=1|2|3|4, ?parent=<id>
router.get('/flat', async (req, res) => {
  try {
    const { level, parent } = req.query;
    const cond = ['aktif=true' + suiteKatSql()]; const params = []; let p = 1;
    if (level)  { cond.push(`COALESCE(level, CASE WHEN ust_id IS NULL THEN 1 ELSE 2 END)=$${p++}`); params.push(+level); }
    if (parent) { cond.push(`COALESCE(parent_id, ust_id)=$${p++}`); params.push(+parent); }
    const { rows } = await query(
      `SELECT id, ad, slug, COALESCE(icon,ikon) AS icon, COALESCE(parent_id,ust_id) AS parent_id,
              COALESCE(level, CASE WHEN ust_id IS NULL THEN 1 ELSE 2 END) AS level,
              (COALESCE(yeni, false) AND (yeni_bitis IS NULL OR yeni_bitis >= CURRENT_DATE)) AS yeni,
              COALESCE(yakinda, false) AS yakinda
       FROM kategoriler WHERE ${cond.join(' AND ')} ORDER BY COALESCE(sort_order,sira), id`, params);
    res.json(rows.filter((r) => !bereich.gizliId(r.id)));   // Fix 20
  } catch (e) { res.status(500).json({ hata: e.message }); }
});

// P9 (08.12.2026): Übersetzungen aus dem Admin für tk() der Website (lib/dil.ts).
// Form { "<türkischer Text>": { de, en, ar, ru, uk, az } } für Merkmals-Etiketten und Kategorienamen.
// Die DB-Werte gehen den statischen Sprachdateien (i18n/<dil>/katalog.ts) vor.
router.get('/katalog-ceviri', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT etiket AS tr, ceviriler FROM kategori_ozellik_tanimlari WHERE ceviriler IS NOT NULL
       UNION ALL SELECT ad, ceviriler FROM kategoriler WHERE ceviriler IS NOT NULL AND aktif=true${suiteKatSql()}`);
    const out = {};
    for (const r of rows) if (r.tr && r.ceviriler && typeof r.ceviriler === 'object' && !out[r.tr]) out[r.tr] = r.ceviriler;
    res.set('Cache-Control', 'public, max-age=60');
    res.json(out);
  } catch (e) { res.status(500).json({ hata: 'Çeviriler alınamadı' }); }
});

// e-Devlet Gate-Check
router.get('/:slug/e-devlet-gerekli', async (req,res)=>{
  const { query } = require('../db/pool');
  const jwt=require('jsonwebtoken');
  const { rows } = await query('SELECT e_devlet_gerekli FROM kategoriler WHERE slug=$1',[req.params.slug]);
  let dogrulandi=false;
  try{ const t=req.headers.authorization?.split(' ')[1]; if(t){ const id=jwt.verify(t,process.env.JWT_SECRET).id;
    const u=await query('SELECT e_devlet_dogrulandi FROM users WHERE id=$1',[id]); dogrulandi=!!u.rows[0]?.e_devlet_dogrulandi; } }catch{}
  res.json({ gerekli: !!rows[0]?.e_devlet_gerekli, user_dogrulandi: dogrulandi });
});

module.exports = router;
