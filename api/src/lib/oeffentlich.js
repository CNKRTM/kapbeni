// ════════════════════════════════════════════════════════════════════════════
//  Wann ist ein İlan öffentlich sichtbar („online“)? Stufe B (07, 02.12.2026).
//  EINE Stelle für Liste, Suche, Süper, Kategorie-Zähler und den Meili-Index —
//  vorher prüfte jede Stelle etwas anderes (/boosted gar keinen Status).
//
//  Sichtbar = ilan_durum 'aktif'
//           UND yayin_durum nicht askida/sona_erdi/kaldirildi (Admin-Ausblenden, Şikayet-Sperre, Ablauf)
//           UND nicht geparkt (Ablauf über cron.js)
//           UND der Verkäufer ist nicht gesperrt (banlı/banli/askida/parked).
//  parked (Stufe C2): vom Admin „geparktes“ Konto — die Kundenakte zeigt es schon immer als
//  askıda (musteri.js ASKIDA), also gilt dieselbe Sperrlogik: İlanlar unsichtbar, „Askıyı kaldır“ holt sie zurück.
// ════════════════════════════════════════════════════════════════════════════
const GESPERRTE_NUTZER = `'banlı','banli','askida','parked'`

/** SQL-Bedingung für die Tabelle ilanlar mit dem Alias `a` (Standard i). */
// Paket 26-K (Burak 08.12.2026): İlanlar von Konten ohne geprüfte Kimlik sind unsichtbar, bis die Kimlik
// geprüft ist. Reine Abfragebedingung – an den İlanlar selbst wird nichts geändert (Bestand bleibt, wie er ist).
// Notschalter TC_DOGRULAMA_MODU=kapali hebt die Bedingung auf.
// Fix 29: Örnek-Vitrin-İlanlar (ornek_vitrin) sind ausgenommen – sie tragen immer das Schild „Örnek“,
// zeigen kein Kimlik-Häkchen und sind für Mesaj/Teklif/Kauf gesperrt (lib/ornekVitrin.js).
function kimlikSql(a) {
  if (!require('../services/tcDogrulama').zorunlu()) return ''
  return `
    AND (COALESCE(${a}.ornek_vitrin,false)
         OR EXISTS (SELECT 1 FROM users kdu WHERE kdu.id=${a}.user_id AND kdu.tc_dogrulama_durumu='dogrulandi'))`
}

// Fix 20: İlanlar in ausgeblendeten Bereichen (Araç, Emlak, Kiralama; lib/bereich.js) sind nicht öffentlich.
// { bereich: false } nur für den Meili-Index: der bleibt vollständig, die Suche filtert zur Abfragezeit.
// Fix 29: { satildi: true } lässt zusätzlich verkaufte İlanlar zu (nur Listen, siehe listeSichtbarSql).
function oeffentlichSql(a = 'i', { bereich = true, satildi = false } = {}) {
  return `(${satildi ? `${a}.ilan_durum IN ('aktif','satildi')` : `${a}.ilan_durum='aktif'`}
    AND COALESCE(${a}.yayin_durum,'canli') NOT IN ('askida','sona_erdi','kaldirildi')
    AND COALESCE(${a}.parked,false)=false
    AND NOT EXISTS (SELECT 1 FROM users gsp WHERE gsp.id=${a}.user_id AND gsp.durum IN (${GESPERRTE_NUTZER}))${kimlikSql(a)}${bereich ? require('./bereich').sql(a) : ''})`
}

// ════════════════════════════════════════════════════════════════════════════
//  P4 (07.12.2026): Feld-Whitelist für öffentliche İlan-Antworten.
//  Vorher gingen /api/ilanlar und /api/ilanlar/:id mit `i.*` hinaus (~108 Felder,
//  darunter ai_score, ai_not, ai_karar, sikayet_sayisi, admin_kontrol_*, gizli_*,
//  alici_id). Jetzt geht nur hinaus, was SPA und App (Capacitor = dieselbe SPA) lesen
//  (src/api/index.ts ilanZuListing, pages/Details.tsx, App.tsx). Neue Felder hier
//  ergänzen, sonst kommen sie nicht beim Browser an.
//  Eigentümer-Ansichten (/ilanlar/benim, Detail mit eigenem Token, Süper-Kasse)
//  nutzen diese Liste nicht.
//  test_verisi bleibt drin: Muster-İlanlar sind sichtbar und tragen das Etikett „Örnek“.
// ════════════════════════════════════════════════════════════════════════════

/** Spalten aus ilanlar, die öffentlich sein dürfen (Karte + Detail). */
const ILAN_FELDER = [
  'id', 'uuid', 'user_id', 'kategori_id', 'baslik', 'aciklama', 'fiyat', 'durum', 'ilan_durum',
  'sehir', 'ilce', 'il_id', 'ilce_id', 'kargo_var', 'elden_teslim', 'kargo_ucreti', 'kargo_ucreti_kime',
  'teslimat_elden', 'teslimat_kargo', 'goruntulenme', 'favori_sayisi', 'created_at', 'updated_at',
  'has_video', 'video_url', 'video_poster_url', 'video_durum', 'pazarlik', 'teklife_acik',
  'ilan_no', 'ilan_numarasi', 'boost_type', 'boost_bitis', 'test_verisi',
  'stok_adet', 'satilan_adet',   // Fix 35: „7 adet mevcut · 3 satıldı“
  'ornek_vitrin',   // Fix 29: Schild „Örnek“, Mesaj/Teklif/Kauf gesperrt
]
/** Zusatzfelder der Listen-Abfrage (Joins/Unterabfragen). */
const LISTE_EK = [
  'super', 'kategori_ad', 'kategori_slug', 'ad', 'soyad', 'satici_puan_ort', 'satici_puan_say',
  'ana_foto', 'ozellik_degerleri',
  'yayinda',   // Fix-Paket 2: nur die Favoritenliste liefert es (öffentlich sichtbar ja/nein)
  'satici_tipi',   // Fix 9 (G2): bireysel | kurumsal → Kartenabzeichen „Kurumsal satıcı“
]
/** Zusatzfelder der Detail-Abfrage (Verkäuferkasten, Kategoriepfad, Medien).
 *  satici_musteri_no bleibt öffentlich: Burak-Entscheidung F18 (Müşteri No in der Satıcı-Box, seit v1.11). */
const DETAY_EK = [
  ...LISTE_EK, 'satici_id', 'satici_uuid', 'avatar_url', 'hesap_tipi', 'firma_adi',
  'satici_tc_dogrulandi', 'satici_tc_durumu', 'satici_tc_kayitli', 'satici_musteri_no', 'satici_kayit_tarihi',
  'satici_telefon', 'satici_kayitli_satici', 'alici_puan_ort', 'alici_puan_say', 'satici_aktif_ilan',
  'ana_kategori_slug', 'kategori_yolu', 'kiralik_arac', 'fotograflar', 'ozellikler', 'durum_etiket',
]
const FOTO_FELDER = ['id', 'url', 'sira', 'ana_foto']   // ohne sha256/dhash (interne Dublettenprüfung)

function auswahl(row, felder) {
  const o = {}
  if (!row) return o
  for (const f of felder) if (Object.prototype.hasOwnProperty.call(row, f)) o[f] = row[f]
  return o
}

/** Eine İlan-Zeile für öffentliche Listen (Karte). */
// Fix-Paket 8a (K6): Video nur bei aktivem Süper – sonst Video-Felder leer (lib/videoSuper.js, ausgeblendet, nicht gelöscht).
// Für die Berechnung braucht ausblenden() super bzw. boost_type/boost_bitis aus der Rohzeile.
function videoFiltre(o, row) {
  if (!('has_video' in o) && !('video_url' in o)) return o
  const sicht = require('./videoSuper').ausblenden({ ...o, super: row.super, boost_type: row.boost_type, boost_bitis: row.boost_bitis })
  for (const k of ['has_video', 'video_url', 'video_poster_url', 'video_durum']) if (k in o) o[k] = sicht[k]
  return o
}

// Fix 29: Örnek-Vitrin zeigt keinen Puan und kein Kimlik-Häkchen des (Muster-)Verkäufers.
function ornekMaske(o) {
  if (!o || !o.ornek_vitrin) return o
  for (const k of ['satici_puan_ort', 'alici_puan_ort', 'satici_telefon']) if (k in o) o[k] = null
  for (const k of ['satici_puan_say', 'alici_puan_say']) if (k in o) o[k] = 0
  for (const k of ['satici_tc_dogrulandi', 'satici_tc_kayitli', 'satici_kayitli_satici']) if (k in o) o[k] = false
  if ('satici_tc_durumu' in o) o.satici_tc_durumu = 'yok'
  return o
}

function oeffentlichListe(row) {
  return ornekMaske(videoFiltre(auswahl(row, [...ILAN_FELDER, ...LISTE_EK]), row || {}))
}

/** Eine İlan-Zeile für die öffentliche Detailansicht (fremder Betrachter). */
function oeffentlichDetay(row) {
  const o = auswahl(row, [...ILAN_FELDER, ...DETAY_EK])
  if (Array.isArray(o.fotograflar)) o.fotograflar = o.fotograflar.map((f) => auswahl(f, FOTO_FELDER))
  return ornekMaske(videoFiltre(o, row || {}))
}

// Fix 28 (Burak 20.12.2026): Testdaten ohne Foto (z. B. kurzlebige İlanlar der automatischen Tests) erscheinen
// nicht in Listen, Suche und Süper-Leisten – sonst sieht man während eines Testlaufs graue „Medya işleniyor…“-Karten.
// Nur für Listen; Detailseite, Favoriten und Zähler bleiben unberührt. Echte İlanlar (test_verisi=false) nie betroffen.
// Fix 30 (Punkt 9, Burak 20.12.2026 „die Anzeigen ohne Bilder wegmachen“): Test- und Örnek-İlanlar brauchen
// mindestens ein ECHTES Foto. Reine ÖRNEK-Platzhalter aus lib/ornekGorsel (Dateiname <uuid>_ornek<n>_lg.webp, weiße
// Karte „Örnek görsel“) zählen nicht. Die Fix-30-Fotos heißen <uuid>_ornekfoto<n>_lg.webp und zählen als echtes Foto.
// Echte İlanlar (test_verisi=false, ornek_vitrin=false) sind nie betroffen.
const PLATZHALTER_RE = '_ornek[0-9]+_lg[.]webp$'
// Fix 31 (Punkt 2, Burak 20.12.2026): Was die Test-Suite anlegt (ilanlar.suite_verisi, gesetzt vom DB-Trigger
// kb_suite_isaretle, sobald die Verbindung application_name 'kapbeni-suite…' trägt – Testinstanz und Testprozesse),
// erscheint öffentlich nie in Listen, Suche, Süper-Leisten, Startseite und Kategorie-Zählern. Nur die Testinstanz
// (KAPBENI_TEST_INSTANZ=1) sieht diese İlanlar, damit die Tests weiter ihre eigenen Daten prüfen können.
const testInstanz = () => process.env.KAPBENI_TEST_INSTANZ === '1'
function suiteSql(a = 'i') {
  return testInstanz() ? '' : ` AND COALESCE(${a}.suite_verisi,false)=false`
}
// { suite: false } nur für den Meili-Index: der führt Suite-İlanlar mit dem Feld suite, die Suche der
// öffentlichen API filtert sie zur Abfragezeit (routes/arama.js basisFilter).
function listeSql(a = 'i', { suite = true } = {}) {
  return ` AND NOT ((COALESCE(${a}.test_verisi,false) OR COALESCE(${a}.ornek_vitrin,false))
    AND NOT EXISTS (SELECT 1 FROM ilan_fotograflar tvf WHERE tvf.ilan_id=${a}.id AND tvf.url !~ '${PLATZHALTER_RE}'))${suite ? suiteSql(a) : ''}`
}

// Fix 29 (Punkt 9): Listen zeigen verkaufte İlanlar mit Schild „Satıldı“ hinter den verfügbaren, solange der
// Admin-Schalter an ist und die Grenze echter verfügbarer İlanlar (satildi_gizle_esik) nicht erreicht ist.
// Zähler, Süper-Leisten und der Austausch zählen weiter nur aktive İlanlar (oeffentlichSql).
function listeSichtbarSql(a = 'i', opts = {}) {
  return oeffentlichSql(a, { ...opts, satildi: require('./ornekVitrin').satildiSichtbar() })
}
/** ORDER-BY-Präfix: verfügbare vor verkauften. */
function satildiSiraSql(a = 'i') {
  return `(${a}.ilan_durum='satildi') ASC`
}

module.exports = { PLATZHALTER_RE, suiteSql, testInstanz,listeSichtbarSql, satildiSiraSql, ornekMaske, listeSql, oeffentlichSql, oeffentlichListe, oeffentlichDetay, ILAN_FELDER }
