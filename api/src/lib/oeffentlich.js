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
function oeffentlichSql(a = 'i') {
  return `(${a}.ilan_durum='aktif'
    AND COALESCE(${a}.yayin_durum,'canli') NOT IN ('askida','sona_erdi','kaldirildi')
    AND COALESCE(${a}.parked,false)=false
    AND NOT EXISTS (SELECT 1 FROM users gsp WHERE gsp.id=${a}.user_id AND gsp.durum IN (${GESPERRTE_NUTZER})))`
}

module.exports = { oeffentlichSql }
