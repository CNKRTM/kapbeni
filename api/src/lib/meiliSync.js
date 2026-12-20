// ════════════════════════════════════════════════════════════════════════════
//  Meilisearch-Index „ilanlar“ (Stufe B, 07, 02.12.2026)
//  - syncListing(uuid) entscheidet selbst: öffentlich sichtbar → in den Index,
//    sonst → raus. Damit reicht an JEDER Stelle, die ein İlan ändert (Anlegen,
//    Bearbeiten, Status, Admin, Ablauf, Sperre), ein Aufruf von syncListing.
//  - Nur öffentliche Felder: Inhalt des İlan, Kategorie, İl/İlçe, Anzeigename.
//    Keine user_id, keine Telefonnummer, keine E-Mail.
//  - *_n-Felder sind türkisch gefaltet (lib/aramaMetin.falten); durchsucht werden
//    nur diese, die Eingabe wird genauso gefaltet.
// ════════════════════════════════════════════════════════════════════════════
const { ilanlarIndex, meili } = require('./meili')
// Echter DB-Helper dieses Servers: src/db/pool.js exportiert { query, pool, auditLog }
const pool = require('../db/pool')
const { oeffentlichSql } = require('./oeffentlich')
// Fix 20: Index ohne Bereichsprüfung (lib/bereich.js) – ausgeblendete Bereiche filtert die Suche zur Abfragezeit
const { falten, SYNONYME } = require('./aramaMetin')
const { superSql } = require('./superIlan')

// Ein SELECT für Einzel-Sync und Neuaufbau. Kategoriekette bis 4 Ebenen (Fix 18: über kategoriler.yol).
// Kategorie (Ebene 2) → Merkmal cinsiyet (Fix 18, Burak: Kadın/Erkek/Çocuk bleibt Ebene UND Filter).
// Ein ausdrücklich gesetztes Merkmal cinsiyet geht vor.
// Werte = Optionen des bestehenden Merkmals cinsiyet an Giyim & Aksesuar (Kadın, Erkek, Unisex, Çocuk)
const CINSIYET_KAT = { 'kadin-giyim': 'Kadın', 'erkek-giyim': 'Erkek', 'kiz-cocuk': 'Çocuk', 'erkek-cocuk': 'Çocuk' }
const DOC_SELECT = `
  SELECT i.uuid, i.baslik, i.aciklama, i.fiyat, i.kategori_id, i.sehir, i.ilce, i.durum, i.created_at,
         i.pazarlik, i.has_video, i.boost_bitis, ${superSql('i')} AS super_aktif, i.test_verisi,
         i.ilan_durum, i.ornek_vitrin,
         -- Fix 29: verkaufte İlanlar bleiben im Index (Schild „Satıldı“); ob sie erscheinen, entscheidet die Suche
         (${oeffentlichSql('i', { bereich: false, satildi: true })}${require('./oeffentlich').listeSql('i', { suite: false })}) AS sichtbar,
         COALESCE(i.suite_verisi,false) AS suite_verisi,   -- Fix 31: Suite-İlanlar nur für die Testinstanz
         kb_gorunen_ad(u) AS u_ad, NULL::text AS u_soyad, u.satici_puan_ort AS u_sp_ort, u.satici_puan_say AS u_sp_say,
         u.hesap_tipi AS u_tip,
         k.ad AS kategori_ad, k.slug AS kategori_slug,
         (SELECT json_agg(json_build_object('s', z.slug, 'a', z.ad) ORDER BY array_position(k.yol, z.id) DESC)
            FROM kategoriler z WHERE z.id = ANY(k.yol)) AS kette,
         (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS ana_foto,
         (SELECT json_agg(json_build_object('a', t.alan_adi, 'v', v.deger, 't', t.tip))
            FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id
           WHERE v.ilan_id=i.id) AS oz_liste
    FROM ilanlar i
    LEFT JOIN users u ON u.id=i.user_id
    LEFT JOIN kategoriler k ON k.id=i.kategori_id`

const zahl = (v) => { const n = Number(String(v).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null }

function toDoc(i) {
  // Kategoriekette von unten nach oben; ana_kat = oberste Ebene
  const kette = Array.isArray(i.kette) ? i.kette.filter((x) => x && x.s).map((x) => [x.s, x.a])
    : [[i.kategori_slug, i.kategori_ad], [i.k2_slug, i.k2_ad], [i.k3_slug, i.k3_ad]].filter((x) => x[0])
  const oz = {}
  const ozText = []
  for (const e of i.oz_liste || []) {
    if (!e || !e.a || e.v == null || e.v === '') continue
    if (e.t === 'sayi') { const n = zahl(e.v); oz[e.a] = n == null ? String(e.v) : n }
    else { oz[e.a] = String(e.v); if (e.t === 'secim') ozText.push(String(e.v)) }
  }
  if (oz.cinsiyet == null) { const c = kette.map((x) => CINSIYET_KAT[x[0]]).find(Boolean); if (c) oz.cinsiyet = c }
  const marka = oz.marka != null ? String(oz.marka) : ''
  const satici = [i.u_ad, i.u_soyad].filter(Boolean).join(' ')
  // Rang für „Önerilen“: Süper zuerst (Sitzung 21: einzige Wahrheit boost_type='super' AND boost_bitis > now())
  const istSuper = !!i.super_aktif
  const oneCikan = istSuper ? 3 : 0
  return {
    uuid: String(i.uuid),
    baslik: i.baslik || '',
    aciklama: String(i.aciklama || '').slice(0, 2000),
    fiyat: Number(i.fiyat) || 0,
    kategori_id: i.kategori_id != null ? String(i.kategori_id) : '',
    kategori_slug: i.kategori_slug || '',
    kategori_ad: i.kategori_ad || '',
    kat: kette.map((x) => x[0]),
    ana_kat: kette.length ? kette[kette.length - 1][0] : '',
    sehir: i.sehir || '',
    ilce: i.ilce || '',
    sehir_n: falten(i.sehir),
    ilce_n: falten(i.ilce),
    ana_foto: i.ana_foto || '',
    ilan_durum: i.ilan_durum === 'satildi' ? 'satildi' : 'aktif',
    satildi: i.ilan_durum === 'satildi' ? 1 : 0,   // Fix 29: Sortierung verfügbare vor verkauften
    ornek_vitrin: !!i.ornek_vitrin,               // Fix 29: Schild „Örnek“, Puan ausgeblendet
    marka,
    durum: i.durum || '',
    oz,
    pazarlik: !!i.pazarlik,
    // K6 (Fix 8a): Video nur bei aktivem Süper im Index (Ablauf/Kauf ziehen den Index ohnehin nach)
    has_video: !!i.has_video && (!require('./videoSuper').yalnizSuper() || !!i.super_aktif),
    // D3: Muster-İlan (Etikett „Örnek“)
    test_verisi: !!i.test_verisi,
    // Fix 31: von der Test-Suite angelegt – die öffentliche Suche blendet es aus (routes/arama.js basisFilter)
    suite: !!i.suite_verisi,
    satici_ad: satici,
    // G1: Verkäuferschnitt für die Sterne auf der Karte (nur wenn ≥ 1 Bewertung)
    satici_puan_ort: i.u_sp_say > 0 && !i.ornek_vitrin ? Number(i.u_sp_ort) : null,
    satici_puan_say: i.ornek_vitrin ? 0 : (Number(i.u_sp_say) || 0),
    // Fix 9 (G2): Satıcı tipi für Kartenabzeichen „Kurumsal satıcı“ und Filter (bireysel | kurumsal)
    satici_tipi: i.u_tip === 'kurumsal' ? 'kurumsal' : 'bireysel',
    one_cikan: oneCikan,
    super: istSuper,
    super_bitis: istSuper && i.boost_bitis ? new Date(i.boost_bitis).getTime() : 0,
    created_at: i.created_at ? new Date(i.created_at).getTime() : Date.now(),
    // Suchfelder (gefaltet)
    baslik_n: falten(i.baslik),
    kategori_n: falten(kette.map((x) => x[1]).join(' ')),
    oz_n: falten([marka, ...ozText].join(' ')),
    aciklama_n: falten(String(i.aciklama || '').slice(0, 2000)),
  }
}

// Ein einzelnes İlan (per uuid) neu holen: sichtbar → indexieren, sonst entfernen. Wirft nie.
async function syncListing(uuidOrRow) {
  const uuid = typeof uuidOrRow === 'string' ? uuidOrRow : uuidOrRow && uuidOrRow.uuid
  if (!uuid) return
  try {
    const r = await pool.query(`${DOC_SELECT} WHERE i.uuid::text=$1`, [String(uuid)])
    const row = r.rows[0]
    if (!row || !row.sichtbar) { await deleteListing(uuid); return }
    await ilanlarIndex.addDocuments([toDoc(row)])
  } catch (err) {
    console.error('[Meili] syncListing:', err.message)
  }
}

/** Alle İlanlar eines Nutzers nachziehen (Sperre/Entsperren im Admin). */
async function syncNutzer(userId) {
  try {
    const { rows } = await pool.query('SELECT uuid FROM ilanlar WHERE user_id=$1', [userId])
    for (const r of rows) await syncListing(String(r.uuid))
  } catch (err) { console.error('[Meili] syncNutzer:', err.message) }
}

async function deleteListing(uuid) {
  try { await ilanlarIndex.deleteDocument(String(uuid)) }
  catch (err) { if (!/404/.test(err.message)) console.error('[Meili] delete:', err.message) }
}

// Index-Einstellungen (idempotent). Durchsucht werden nur die gefalteten Felder.
const EINSTELLUNGEN = {
  searchableAttributes: ['baslik_n', 'oz_n', 'kategori_n', 'aciklama_n'],
  filterableAttributes: ['kat', 'ana_kat', 'kategori_slug', 'kategori_id', 'sehir', 'sehir_n', 'ilce', 'ilce_n',
    'fiyat', 'durum', 'marka', 'has_video', 'pazarlik', 'ilan_durum', 'oz', 'created_at', 'super', 'super_bitis', 'satici_tipi', 'suite'],
  sortableAttributes: ['created_at', 'fiyat', 'one_cikan', 'super', 'super_bitis', 'satildi'],
  // Gewählte Sortierung (Fiyat ↑/↓, En yeni) gilt streng; ohne Sortierung („Önerilen“) zählen Relevanz,
  // danach Hervorhebung und Aktualität (auch bei leerer Suche). Treffer enthalten immer alle Wörter
  // (matchingStrategy 'all' in routes/arama.js), deshalb darf 'sort' vorn stehen.
  rankingRules: ['sort', 'words', 'typo', 'proximity', 'attribute', 'exactness', 'one_cikan:desc', 'created_at:desc'],
  typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 7 } },
  synonyms: SYNONYME,
  faceting: { maxValuesPerFacet: 200, sortFacetValuesBy: { '*': 'count' } },
  pagination: { maxTotalHits: 5000 },
}
async function einstellungenSetzen() {
  try { await meili('PATCH', '/indexes/ilanlar/settings', EINSTELLUNGEN) }
  catch (err) { console.error('[Meili] settings:', err.message) }
}

/** Alle sichtbaren İlanlar neu schreiben und Reste (nicht mehr sichtbar) entfernen. */
async function reindexAll() {
  try {
    await einstellungenSetzen()
    const r = await pool.query(`${DOC_SELECT} WHERE ${oeffentlichSql('i', { bereich: false, satildi: true })}${require('./oeffentlich').listeSql('i')}`)
    const docs = r.rows.map(toDoc)
    if (docs.length) {
      for (let k = 0; k < docs.length; k += 500) await ilanlarIndex.addDocuments(docs.slice(k, k + 500))
    }
    // Reste: Dokumente im Index, die nicht (mehr) sichtbar sind
    const soll = new Set(docs.map((d) => d.uuid))
    const ist = []
    for (let off = 0; ; off += 1000) {
      const d = await meili('GET', `/indexes/ilanlar/documents?fields=uuid&limit=1000&offset=${off}`)
      const res = (d && d.results) || []
      ist.push(...res.map((x) => String(x.uuid)))
      if (res.length < 1000) break
    }
    const weg = ist.filter((u) => !soll.has(u))
    if (weg.length) await meili('POST', '/indexes/ilanlar/documents/delete-batch', weg)
    console.log(`[Meili] Neuaufbau: ${docs.length} sichtbar, ${weg.length} Reste entfernt`)
    return { sichtbar: docs.length, entfernt: weg.length }
  } catch (err) {
    console.error('[Meili] reindexAll:', err.message)
    return { hata: err.message }
  }
}

module.exports = { syncListing, syncNutzer, deleteListing, reindexAll, einstellungenSetzen, toDoc }
