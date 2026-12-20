// ════════════════════════════════════════════════════════════════════════════
//  Suche (Stufe B, 07, 02.12.2026) — serverseitig über Meilisearch,
//  Rückfall auf Postgres, wenn Meili nicht antwortet.
//
//  GET /api/arama           Treffer + Facetten mit Zählern + Seiten
//    q, kategori (Slug, inkl. Unterkategorien), il, ilce, min, max,
//    durum (a,b), videolu=1, marka, oz_<alan>=w1|w2 (Auswahl), ozmin_<alan>, ozmax_<alan>,
//    siralama = onerilen | en-yeni | ucuz | pahali, sayfa, limit (≤ 48), log=1 (Begriff protokollieren)
//  GET /api/arama/oneri     Vorschläge beim Tippen: Begriffe, Kategorien, İlanlar (Bild + Preis)
//
//  Antwort: { ilanlar, toplam, sayfa, toplamSayfa, facetler, istatistik, alanlar, kaynak }
//  Facetten sind „disjunktiv“ (wie Amazon/eBay): Die Zähler einer Gruppe mit aktivem Filter
//  zählen ohne diesen Filter, damit man weitere Werte dazuwählen kann.
// ════════════════════════════════════════════════════════════════════════════
const express = require('express')
const router = express.Router()
const { ilanlarIndex } = require('../lib/meili')
const { query } = require('../db/pool')
const { oeffentlichSql } = require('../lib/oeffentlich')
const bereich = require('../lib/bereich')   // Fix 20
const { superSql } = require('../lib/superIlan')   // Sitzung 21
const { falten, SYNONYME, logBegriff, praefixErsatz } = require('../lib/aramaMetin')
const ozellik = require('../lib/ozellik')

const ALAN_RE = /^[a-z0-9_]{1,60}$/
const SAYI = (v) => { const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null }
const metin = (v, max = 100) => String(v == null ? '' : v).trim().slice(0, max)

// ── Kategorien (Namen, Kette) und filterbare Felder je Kategorie, 5 min Cache ──
let katCache = { zeit: 0, bySlug: new Map() }
async function kategorien() {
  if (Date.now() - katCache.zeit < 5 * 60 * 1000 && katCache.bySlug.size) return katCache.bySlug
  // Fix 18: es_anlamlar (Suchwörter) und level für die Kategorievorschläge
  const { rows } = await query('SELECT id, ad, slug, ust_id, level, es_anlamlar FROM kategoriler WHERE aktif=true')
  const byId = new Map(rows.map((r) => [r.id, r]))
  const bySlug = new Map()
  for (const r of rows) bySlug.set(r.slug, { ...r, ust: r.ust_id ? byId.get(r.ust_id) || null : null, kinder: rows.filter((x) => x.ust_id === r.id).map((x) => x.id) })
  katCache = { zeit: Date.now(), bySlug }
  return bySlug
}
const alanCache = new Map()
/** Filterbare Felder (secim/sayi) der Kategorie samt direkter Unterkategorien (Felder hängen oft an den Gruppen). */
async function alanlarFuer(slug) {
  if (!slug || bereich.gizliSlug(slug)) return []   // Fix 20: keine Filter für ausgeblendete Bereiche
  const c = alanCache.get(slug)
  if (c && Date.now() - c.zeit < 5 * 60 * 1000) return c.liste
  const k = (await kategorien()).get(slug)
  if (!k) return []
  const ids = [k.id, ...k.kinder.slice(0, 16)]
  const m = new Map()
  for (const id of ids) {
    for (const t of await ozellik.tanimlarGetir(id)) {
      if (t.tip !== 'secim' && t.tip !== 'sayi') continue
      const da = m.get(t.alan_adi)
      if (!da) m.set(t.alan_adi, { alan_adi: t.alan_adi, etiket: t.etiket, tip: t.tip, secenekler: [...(t.secenekler || [])] })
      else if (da.tip === 'secim') for (const s of t.secenekler || []) if (!da.secenekler.includes(s)) da.secenekler.push(s)
    }
  }
  const liste = [...m.values()]
  alanCache.set(slug, { zeit: Date.now(), liste })
  return liste
}

// ── Anfrage → Filter-Beschreibung (für Meili UND Postgres) ──────────────────
function specAus(qp) {
  const s = {
    q: metin(qp.q, 120),
    kat: metin(qp.kategori || qp.kategori_slug, 120),
    il: metin(qp.il || qp.sehir, 60),
    ilce: metin(qp.ilce, 60),
    min: qp.min !== undefined && qp.min !== '' ? SAYI(qp.min) : null,
    max: qp.max !== undefined && qp.max !== '' ? SAYI(qp.max) : null,
    durum: String(qp.durum || '').split(',').map((x) => x.trim()).filter((x) => ozellik.DURUM_KODLARI.includes(x)),
    videolu: qp.videolu === '1' || qp.videolu === 'true',
    marka: metin(qp.marka, 80),
    // Fix 9 (G2): Satıcı tipi (bireysel | kurumsal), sonst kein Filter
    saticiTipi: ['bireysel', 'kurumsal'].includes(String(qp.satici_tipi || '')) ? String(qp.satici_tipi) : '',
    oz: {}, ozAralik: {},
    siralama: ({ 'en-yeni': 'en-yeni', latest: 'en-yeni', ucuz: 'ucuz', 'en-dusuk': 'ucuz', priceAsc: 'ucuz',
      pahali: 'pahali', 'en-yuksek': 'pahali', priceDesc: 'pahali' })[qp.siralama] || 'onerilen',
    sayfa: Math.max(1, Math.min(200, parseInt(qp.sayfa, 10) || 1)),
    limit: Math.max(1, Math.min(48, parseInt(qp.limit, 10) || 24)),
  }
  for (const [k, v] of Object.entries(qp)) {
    let m
    if ((m = /^oz_(.+)$/.exec(k)) && ALAN_RE.test(m[1])) {
      const w = String(v).split('|').map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, 20)
      if (w.length) s.oz[m[1]] = w
    } else if ((m = /^oz(min|max)_(.+)$/.exec(k)) && ALAN_RE.test(m[2])) {
      const n = SAYI(v)
      if (n != null) s.ozAralik[m[2]] = { ...(s.ozAralik[m[2]] || {}), [m[1]]: n }
    }
  }
  return s
}

// ── Meilisearch ─────────────────────────────────────────────────────────────
const zit = (v) => `"${String(v).replace(/["\\]/g, '')}"`
/** Filter je Gruppe; Schlüssel = Gruppe (für disjunktive Facetten). */
function meiliGruppen(s) {
  const g = {}
  if (s.kat) g.kat = [`kat = ${zit(s.kat)}`]
  if (s.il) g.sehir = [`sehir_n = ${zit(falten(s.il))}`]
  if (s.ilce) g.ilce = [`ilce_n = ${zit(falten(s.ilce))}`]
  const f = []
  if (s.min != null) f.push(`fiyat >= ${s.min}`)
  if (s.max != null) f.push(`fiyat <= ${s.max}`)
  if (f.length) g.fiyat = f
  if (s.durum.length) g.durum = [`durum IN [${s.durum.map(zit).join(', ')}]`]
  // K6 (Fix 8a): Video zählt nur bei laufendem Süper (has_video im Index ist schon so gesetzt, Ablaufzeit hier zusätzlich)
  if (s.videolu) g.video = require('../lib/videoSuper').yalnizSuper() ? [`has_video = true AND super = true AND super_bitis > ${Date.now()}`] : ['has_video = true']
  if (s.marka) g.marka = [`marka = ${zit(s.marka)}`]
  if (s.saticiTipi) g.satici = [`satici_tipi = ${zit(s.saticiTipi)}`]
  for (const [a, w] of Object.entries(s.oz)) g['oz:' + a] = [`oz.${a} IN [${w.map(zit).join(', ')}]`]
  for (const [a, r] of Object.entries(s.ozAralik)) {
    const x = []
    if (r.min != null) x.push(`oz.${a} >= ${r.min}`)
    if (r.max != null) x.push(`oz.${a} <= ${r.max}`)
    if (x.length) g['ozr:' + a] = x
  }
  return g
}
// Fix 20: ausgeblendete Bereiche (lib/bereich.js) über die Wurzel-Kategorie ausschließen; der Index selbst bleibt vollständig
// Fix 29: verkaufte İlanlar nur, solange lib/ornekVitrin.satildiSichtbar() (Admin-Schalter + Grenze echter İlanlar)
const basisFilter = () => [require('../lib/ornekVitrin').satildiSichtbar() ? 'ilan_durum IN ["aktif", "satildi"]' : 'ilan_durum = "aktif"',
  bereich.meiliFilter(),
  // Fix 31 (Punkt 2): İlanlar der Test-Suite nur in der Testinstanz (Dokumente ohne Feld suite gelten als echt)
  require('../lib/oeffentlich').testInstanz() ? '' : 'suite != true'].filter(Boolean).join(' AND ')
const filterAus = (g, ohne = []) => [basisFilter(), ...Object.entries(g).filter(([k]) => !ohne.includes(k)).flatMap(([, v]) => v)].join(' AND ')

const RUECKGABE = ['uuid', 'baslik', 'aciklama', 'fiyat', 'kategori_ad', 'kategori_slug', 'sehir', 'ilce', 'ana_foto',
  'durum', 'created_at', 'oz', 'has_video', 'pazarlik', 'satici_ad', 'one_cikan', 'test_verisi', 'satici_puan_ort', 'satici_puan_say',
  'super', 'super_bitis', 'satici_tipi', 'ilan_durum', 'ornek_vitrin']
const hitZuIlan = (h) => ({
  uuid: h.uuid, baslik: h.baslik, fiyat: h.fiyat, kategori_ad: h.kategori_ad, kategori_slug: h.kategori_slug,
  sehir: h.sehir, ilce: h.ilce, ana_foto: h.ana_foto, durum: h.durum, created_at: h.created_at,
  ozellik_degerleri: h.oz || null, has_video: !!h.has_video && (!require('../lib/videoSuper').yalnizSuper() || (!!h.super && Number(h.super_bitis) > Date.now())), pazarlik: !!h.pazarlik, ad: h.satici_ad || '',
  aciklama: String(h.aciklama || '').slice(0, 200), one_cikan: h.one_cikan || 0, test_verisi: !!h.test_verisi,
  // Sitzung 21: Süper nur, solange das Enddatum im Dokument in der Zukunft liegt (Index wird beim Ablauf ohnehin nachgezogen)
  super: !!h.super && Number(h.super_bitis) > Date.now(),
  satici_puan_ort: h.satici_puan_ort ?? null, satici_puan_say: h.satici_puan_say || 0,
  satici_tipi: h.satici_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel',
  ilan_durum: h.ilan_durum === 'satildi' ? 'satildi' : 'aktif', ornek_vitrin: !!h.ornek_vitrin,   // Fix 29
})

async function meiliSuche(s, alanlar, strategie = 'all') {
  const g = meiliGruppen(s)
  const qn = falten(s.q)
  const sort0 = s.siralama === 'en-yeni' ? ['created_at:desc'] : s.siralama === 'ucuz' ? ['fiyat:asc'] : s.siralama === 'pahali' ? ['fiyat:desc'] : []
  // Fix 29: verfügbare immer vor verkauften (nur nötig, solange verkaufte überhaupt erscheinen)
  const sort = require('../lib/ornekVitrin').satildiSichtbar() ? ['satildi:asc', ...sort0] : (sort0.length ? sort0 : undefined)
  const ozSecim = alanlar.filter((a) => a.tip === 'secim').map((a) => 'oz.' + a.alan_adi)
  const ozSayi = alanlar.filter((a) => a.tip === 'sayi').map((a) => 'oz.' + a.alan_adi)
  // Facette → Gruppe, deren eigener Filter beim Zählen weggelassen wird
  const disj = { sehir: ['sehir', 'ilce'], ilce: ['ilce'], durum: ['durum'], satici_tipi: ['satici'] }
  for (const a of alanlar) if (a.tip === 'secim') disj['oz.' + a.alan_adi] = ['oz:' + a.alan_adi]
  const facets = ['kat', 'ana_kat', 'sehir', 'durum', 'has_video', 'fiyat', 'satici_tipi', ...ozSecim, ...ozSayi]
  if (s.il) facets.push('ilce')
  // Erst alle Wörter verlangen (genaue Zähler); findet das nichts, gelockert (Wörter von hinten weglassen)
  const haupt = { q: qn, filter: filterAus(g), facets, page: s.sayfa, hitsPerPage: s.limit, attributesToRetrieve: RUECKGABE, matchingStrategy: strategie }
  if (sort) haupt.sort = sort
  const extra = []
  for (const [feld, gruppen] of Object.entries(disj)) {
    if (!facets.includes(feld) || !g[gruppen[0]]) continue
    extra.push({ feld, q: { q: qn, filter: filterAus(g, gruppen), facets: [feld], limit: 0, matchingStrategy: strategie } })
  }
  const antwort = await ilanlarIndex.multiSearch([haupt, ...extra.map((e) => e.q)])
  const [r, ...rest] = antwort.results || []
  if (strategie === 'all' && !r.totalHits && qn.includes(' ')) {
    const locker = await meiliSuche(s, alanlar, 'last')
    return { ...locker, gevsek: locker.toplam > 0 }
  }
  // E-Fix #12: angefangenes Wort → passender Synonym-Schlüssel („lap“ → „laptop“ → dizüstü)
  if (!r.totalHits && !s._praefix) {
    const alt = praefixErsatz(qn)
    if (alt) {
      const e = await meiliSuche({ ...s, q: alt, _praefix: true }, alanlar, strategie)
      if (e.toplam > 0) return e
    }
  }
  const fd = { ...(r.facetDistribution || {}) }
  extra.forEach((e, i) => { fd[e.feld] = (rest[i] && rest[i].facetDistribution && rest[i].facetDistribution[e.feld]) || {} })
  const fs = r.facetStats || {}
  const oz = {}, ozStat = {}
  for (const f of ozSecim) if (fd[f]) oz[f.slice(3)] = fd[f]
  for (const f of ozSayi) if (fs[f]) ozStat[f.slice(3)] = fs[f]
  return {
    ilanlar: (r.hits || []).map(hitZuIlan),
    toplam: r.totalHits || 0,
    sayfa: r.page || s.sayfa,
    toplamSayfa: r.totalPages || 0,
    facetler: { kat: fd.kat || {}, ana_kat: fd.ana_kat || {}, sehir: fd.sehir || {}, ilce: fd.ilce || {}, durum: fd.durum || {},
      videolu: (fd.has_video && fd.has_video.true) || 0, satici_tipi: fd.satici_tipi || {}, oz },
    istatistik: { fiyat: fs.fiyat || null, oz: ozStat },
    kaynak: 'meili',
  }
}

// ── Postgres-Rückfall (gleiche Filter, Facetten ohne Disjunktion) ────────────
// Fix 9 (G2): Satıcı tipi des İlan-Eigentümers (bireysel | kurumsal), gleiche Regel wie meiliSync
const SATICI_TIPI_SQL = `(SELECT CASE WHEN u.hesap_tipi='kurumsal' THEN 'kurumsal' ELSE 'bireysel' END FROM users u WHERE u.id=i.user_id)`
const FOLD = (x) => `translate(lower(translate(COALESCE(${x},''),'İI','ii')),'çğıöşüâîû','cgiosuaiu')`
const PG_FROM = `FROM ilanlar i
  LEFT JOIN kategoriler k ON k.id=i.kategori_id
  LEFT JOIN kategoriler k2 ON k2.id=k.ust_id`

function pgWhere(s) {
  const w = [require('../lib/oeffentlich').listeSichtbarSql('i') + require('../lib/oeffentlich').listeSql('i')]; const p = []   // Fix 29
  const add = (v) => { p.push(v); return '$' + p.length }
  for (const wort of falten(s.q).split(' ').filter(Boolean).slice(0, 8)) {
    const varianten = [wort, ...(SYNONYME[wort] || [])]
    const text = `(${FOLD('i.baslik')}||' '||${FOLD('i.aciklama')}||' '||${FOLD('k.ad')}||' '||${FOLD('k2.ad')}||' '||
      COALESCE((SELECT string_agg(${FOLD('v.deger')},' ') FROM ilan_ozellik_degerleri v WHERE v.ilan_id=i.id),''))`
    w.push('(' + varianten.map((x) => `${text} LIKE ${add('%' + x + '%')}`).join(' OR ') + ')')
  }
  // Fix 18: Kategorie samt Unterkategorien bis Ebene 4 (kategoriler.yol)
  if (s.kat) { const x = add(s.kat); w.push(`k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug=${x})]`) }
  if (s.il) w.push(`${FOLD('i.sehir')} = ${add(falten(s.il))}`)
  if (s.ilce) w.push(`${FOLD('i.ilce')} = ${add(falten(s.ilce))}`)
  if (s.min != null) w.push(`i.fiyat >= ${add(s.min)}`)
  if (s.max != null) w.push(`i.fiyat <= ${add(s.max)}`)
  if (s.durum.length) w.push(`i.durum = ANY(${add(s.durum)})`)
  if (s.videolu) w.push(require('../lib/videoSuper').videoSql('i'))   // K6
  if (s.saticiTipi) w.push(`${SATICI_TIPI_SQL} = ${add(s.saticiTipi)}`)   // Fix 9 (G2)
  const ozE = (alan, bed) => `EXISTS (SELECT 1 FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id
      WHERE v.ilan_id=i.id AND t.alan_adi=${add(alan)} AND ${bed})`
  if (s.marka) w.push(ozE('marka', `lower(v.deger)=lower(${add(s.marka)})`))
  for (const [a, vals] of Object.entries(s.oz)) w.push(ozE(a, `v.deger = ANY(${add(vals)})`))
  for (const [a, r] of Object.entries(s.ozAralik)) {
    const num = `(CASE WHEN v.deger ~ '^-?[0-9]+([.,][0-9]+)?$' THEN replace(v.deger,',','.')::numeric END)`
    const b = []
    if (r.min != null) b.push(`${num} >= ${add(r.min)}`)
    if (r.max != null) b.push(`${num} <= ${add(r.max)}`)
    if (b.length) w.push(ozE(a, b.join(' AND ')))
  }
  return { where: w.join(' AND '), params: p }
}

async function pgSuche(s, alanlar) {
  const { where, params } = pgWhere(s)
  const order0 = s.siralama === 'en-yeni' ? 'i.created_at DESC' : s.siralama === 'ucuz' ? 'i.fiyat ASC, i.created_at DESC'
    : s.siralama === 'pahali' ? 'i.fiyat DESC, i.created_at DESC'
    : `(${superSql('i')}) DESC, i.created_at DESC`
  const order = `${require('../lib/oeffentlich').satildiSiraSql('i')}, ${order0}`   // Fix 29
  const n = params.length
  const { rows } = await query(`SELECT i.uuid, i.baslik, left(i.aciklama, 200) AS aciklama, i.fiyat, k.ad AS kategori_ad, k.slug AS kategori_slug,
      i.sehir, i.ilce, i.durum, i.created_at, ${require('../lib/videoSuper').videoSql('i')} AS has_video, i.pazarlik, i.test_verisi, ${superSql('i')} AS super,
      i.ilan_durum, i.ornek_vitrin,
      (CASE WHEN ${superSql('i')} THEN 3 ELSE 0 END) AS one_cikan,
      (SELECT kb_gorunen_ad(u) FROM users u WHERE u.id=i.user_id) AS ad,
      ${require('../lib/degerlendirme').kartPuanSql('i')},
      (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS ana_foto,
      (SELECT json_object_agg(t.alan_adi, v.deger) FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id
        WHERE v.ilan_id=i.id) AS ozellik_degerleri
    ${PG_FROM} WHERE ${where} ORDER BY ${order} LIMIT $${n + 1} OFFSET $${n + 2}`, [...params, s.limit, (s.sayfa - 1) * s.limit])
  const sub = `SELECT i.id, i.sehir, i.ilce, i.durum, ${require('../lib/videoSuper').videoSql('i')} AS has_video, i.fiyat, ${SATICI_TIPI_SQL} AS satici_tipi, (SELECT array_agg(z.slug) FROM kategoriler z WHERE z.id = ANY(k.yol)) ss ${PG_FROM} WHERE ${where}`
  const [cnt, kat, sehir, ilce, durum, fiyat, stip] = await Promise.all([
    query(`SELECT count(*)::int c, count(*) FILTER (WHERE has_video)::int v FROM (${sub}) f`, params),
    query(`SELECT s, count(*)::int c FROM (${sub}) f CROSS JOIN LATERAL unnest(ss) s WHERE s IS NOT NULL GROUP BY s`, params),
    query(`SELECT sehir s, count(*)::int c FROM (${sub}) f WHERE sehir IS NOT NULL AND sehir<>'' GROUP BY 1`, params),
    s.il ? query(`SELECT ilce s, count(*)::int c FROM (${sub}) f WHERE ilce IS NOT NULL AND ilce<>'' GROUP BY 1`, params) : { rows: [] },
    query(`SELECT durum s, count(*)::int c FROM (${sub}) f WHERE durum IS NOT NULL GROUP BY 1`, params),
    query(`SELECT min(fiyat)::float mn, max(fiyat)::float mx FROM (${sub}) f`, params),
    query(`SELECT satici_tipi s, count(*)::int c FROM (${sub}) f GROUP BY 1`, params),
  ])
  const obj = (r) => Object.fromEntries(r.rows.map((x) => [x.s, x.c]))
  const katO = obj(kat)
  const anaO = {}
  const kats = await kategorien()
  for (const [slug, c] of Object.entries(katO)) { const k = kats.get(slug); if (k && !k.ust_id) anaO[slug] = c }
  const oz = {}
  const secim = alanlar.filter((a) => a.tip === 'secim').map((a) => a.alan_adi)
  if (secim.length) {
    const r = await query(`SELECT t.alan_adi a, v.deger d, count(DISTINCT f.id)::int c FROM (${sub}) f
        JOIN ilan_ozellik_degerleri v ON v.ilan_id=f.id JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id
       WHERE t.alan_adi = ANY($${n + 1}) GROUP BY 1, 2`, [...params, secim])
    for (const x of r.rows) (oz[x.a] = oz[x.a] || {})[x.d] = x.c
  }
  const toplam = cnt.rows[0].c
  return {
    ilanlar: rows.map(require('../lib/oeffentlich').ornekMaske),
    toplam, sayfa: s.sayfa, toplamSayfa: Math.ceil(toplam / s.limit),
    facetler: { kat: katO, ana_kat: anaO, sehir: obj(sehir), ilce: obj(ilce), durum: obj(durum), videolu: cnt.rows[0].v, satici_tipi: obj(stip), oz },
    istatistik: { fiyat: fiyat.rows[0].mn != null ? { min: fiyat.rows[0].mn, max: fiyat.rows[0].mx } : null, oz: {} },
    kaynak: 'postgres',
  }
}

// Protokoll ohne Personendaten: nur Begriff (gefaltet), Trefferzahl, Zeit. Keine user_id, keine IP.
function protokolliere(q, treffer) {
  const b = logBegriff(q)
  if (!b) return
  query('INSERT INTO arama_log(begriff, treffer_sayisi) VALUES($1,$2)', [b, treffer | 0]).catch((e) => console.error('[arama_log]', e.message))
}

// Fix 8b (K9.3): angemeldeter Nutzer aus einem mitgeschickten Token (optional, ohne DB-Abfrage; die Suche bleibt öffentlich)
function istegeBagliKullaniciId(req) {
  try {
    const h = String(req.headers.authorization || '')
    if (!h.startsWith('Bearer ')) return null
    const d = require('jsonwebtoken').verify(h.slice(7), process.env.JWT_SECRET)
    return d && d.kaynak === 'api' && Number.isInteger(d.id) ? { id: d.id, tv: d.tv || 0 } : null
  } catch { return null }
}

// Suchverlauf für „son aramalarıma benzer Süper İlanlar“: speichert lib/benzerSuper.aramaKaydet nur, wenn das Konto
// dem Schalter zugestimmt hat (sonst nichts). Begriff gefaltet wie arama_log (ohne Telefonnummern/E-Mail).
async function gecmisKaydet(req, s) {
  const k = istegeBagliKullaniciId(req)
  if (!k) return
  const begriff = logBegriff(s.q)
  if (!begriff) return
  let kategoriId = null
  if (s.kat) { try { const k = (await kategorien()).get(s.kat); if (k) kategoriId = k.id } catch { /* ohne Kategorie */ } }
  await require('../lib/benzerSuper').aramaKaydet(k.id, { begriff, kategoriId, sehir: s.il || null, min: s.min, max: s.max, tv: k.tv })
}

// GET /api/arama
router.get('/', async (req, res) => {
  const s = specAus(req.query)
  let alanlar = []
  try { alanlar = await alanlarFuer(s.kat) } catch (e) { console.error('[Arama] alanlar:', e.message) }
  let erg
  try { erg = await meiliSuche(s, alanlar) }
  catch (err) {
    console.error('[Arama] Meili nicht erreichbar, Postgres-Rückfall:', err.message)
    try { erg = await pgSuche(s, alanlar) }
    catch (e2) { console.error('[Arama] Postgres:', e2.message); return res.status(500).json({ hata: 'Arama yapılamadı' }) }
  }
  if (req.query.log === '1' && s.q && s.sayfa === 1) protokolliere(s.q, erg.toplam)
  // Fix 8b: gecmis=1 (Keşfet, Seite 1 mit Begriff) bzw. log=1 → persönlicher Suchverlauf, nur mit Zustimmung
  if ((req.query.gecmis === '1' || req.query.log === '1') && s.q && s.sayfa === 1) gecmisKaydet(req, s).catch(() => {})
  res.json({ ...erg, alanlar })
})

// GET /api/arama/oneri?q= — Vorschläge beim Tippen (kein Protokoll)
router.get('/oneri', async (req, res) => {
  const q = metin(req.query.q, 80)
  const qn = falten(q)
  if (qn.length < 2) return res.json({ begriffe: [], kategoriler: [], ilanlar: [] })
  const kats = await kategorien().catch(() => new Map())
  let ilanlar = [], anaKat = {}, titel = [], kaynak = 'meili'
  try {
    const r = await ilanlarIndex.search(qn, { filter: basisFilter(), limit: 6, facets: ['ana_kat'],
      attributesToRetrieve: [...RUECKGABE, 'baslik_n'] })
    let hits = r.hits || [], fd = r.facetDistribution
    // E-Fix #12: nichts gefunden → angefangenes Wort über den Synonym-Schlüssel versuchen
    const alt = !hits.length && praefixErsatz(qn)
    if (alt) {
      const r2 = await ilanlarIndex.search(alt, { filter: basisFilter(), limit: 6, facets: ['ana_kat'],
        attributesToRetrieve: [...RUECKGABE, 'baslik_n'] })
      if ((r2.hits || []).length) { hits = r2.hits; fd = r2.facetDistribution }
    }
    ilanlar = hits.map(hitZuIlan)
    titel = hits.map((h) => h.baslik_n || falten(h.baslik))
    anaKat = (fd && fd.ana_kat) || {}
  } catch (err) {
    kaynak = 'postgres'
    try {
      const s = specAus({ q, limit: '6' })
      const e = await pgSuche(s, [])
      ilanlar = e.ilanlar; anaKat = e.facetler.ana_kat; titel = ilanlar.map((x) => falten(x.baslik))
    } catch (e2) { console.error('[Arama/oneri]', e2.message) }
  }
  // Begriffe: Wortfolgen aus Treffer-Titeln, die mit der Eingabe beginnen, + häufige Suchen (mind. 2×, mit Treffern)
  const begriffe = []
  const woerter = qn.split(' ')
  const letztes = woerter[woerter.length - 1]
  const vorne = woerter.slice(0, -1).join(' ')
  for (const t of titel) {
    const tw = t.split(' ')
    for (let i = 0; i < tw.length; i++) {
      if (!tw[i].startsWith(letztes) || tw[i].length < 2) continue
      const vorschlag = [vorne, tw[i], tw[i + 1] && tw[i + 1].length > 1 ? tw[i + 1] : ''].filter(Boolean).join(' ')
      if (!begriffe.includes(vorschlag) && vorschlag !== qn) begriffe.push(vorschlag)
      break
    }
  }
  try {
    const { rows } = await query(`SELECT begriff FROM arama_log WHERE begriff LIKE $1 AND treffer_sayisi>0 AND zaman > now()-interval '90 days'
      GROUP BY begriff HAVING count(*)>=2 ORDER BY count(*) DESC LIMIT 4`, [qn.replace(/[%_]/g, '') + '%'])
    for (const r of rows) if (!begriffe.includes(r.begriff) && r.begriff !== qn && !bereich.sperrBegriff(r.begriff)) begriffe.push(r.begriff)
  } catch { /* Tabelle fehlt (vor der Migration) — egal */ }
  const kategoriler = Object.entries(anaKat).filter(([slug]) => !bereich.gizliSlug(slug)).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([slug, adet]) => ({ slug, ad: (kats.get(slug) || {}).ad || slug, adet }))
  // Kategorien, deren Name zur Eingabe passt (auch ohne İlanlar, z. B. „kiralik daire“ → Kiralık Daire)
  // Wortanfang zählt („tel“ → Telefon, nicht Otel); Hauptkategorien vor Gruppen vor Unterpunkten
  const passt = (name) => {
    const t = falten(name).split(' ')
    return woerter.every((w) => [w, ...(SYNONYME[w] || [])].some((x) => t.some((y) => y.startsWith(x))))
  }
  // Fix 18: auch über Suchwörter der Kategorie (es_anlamlar, z. B. „matkap“ → Elektrikli Matkap), bis Ebene 4
  const tiefe = (k) => (k.level || (k.ust ? (k.ust.ust_id ? 3 : 2) : 1))
  const byIdK = new Map([...kats.values()].map((x) => [x.id, x]))
  const katAdlari = [...kats.values()].filter((k) => !bereich.gizliSlug(k.slug)).filter((k) => passt(k.ad) || (k.es_anlamlar || []).some((e) => passt(e)))
    .sort((a, b) => (passt(b.ad) - passt(a.ad)) || (tiefe(a) - tiefe(b))).slice(0, 3).map((k) => {
      const yol = []; let x = k.ust_id ? byIdK.get(k.ust_id) : null; let n = 0
      while (x && n++ < 4) { yol.unshift(x.ad); x = x.ust_id ? byIdK.get(x.ust_id) : null }
      return { slug: k.slug, ad: k.ad, yol: yol.slice(-2).join(' › ') }
    })
  res.json({ begriffe: begriffe.slice(0, 5), kategoriler, kategoriAdlari: katAdlari, ilanlar, kaynak })
})

module.exports = router
module.exports._intern = { specAus, meiliGruppen, filterAus, pgWhere, pgSuche, meiliSuche, alanlarFuer }
