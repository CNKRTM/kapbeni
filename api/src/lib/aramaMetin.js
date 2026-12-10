// ════════════════════════════════════════════════════════════════════════════
//  Text-Hilfen der Suche (Stufe B, 07, 02.12.2026)
//  - falten(): Türkisch normalisieren (ı/İ/I→i, ş→s, ğ→g, ç→c, ö→o, ü→u, â/î/û),
//    klein, Satzzeichen raus. Gilt für Index UND Eingabe, damit „kiralik“ = „Kiralık“.
//  - SYNONYME: in gefalteter Form (so stehen die Felder im Index).
//  - logBegriff(): Suchbegriff fürs Protokoll ohne Personendaten.
// ════════════════════════════════════════════════════════════════════════════

const ERSATZ = { ı: 'i', ş: 's', ğ: 'g', ç: 'c', ö: 'o', ü: 'u', â: 'a', î: 'i', û: 'u' }

function falten(s) {
  return String(s == null ? '' : s)
    .replace(/İ/g, 'i').replace(/I/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .replace(/[ışğçöüâîû]/g, (c) => ERSATZ[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    // Satzzeichen zu Leerzeichen; „3+1“, „1.5“ und „m²“ bleiben lesbar
    .replace(/[^a-z0-9+.²\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Gegenseitige Gruppen: jedes Wort einer Gruppe findet die anderen.
const GRUPPEN = [
  ['telefon', 'cep telefonu', 'akilli telefon'],
  // E2E 1: kurze Wörter wie 'oto'/'ev' wirken in Meili als Präfix („otomatik“, „Ev & Yaşam“) und brachten
  // fremde Treffer („daire“ → Airfryer, Taşınma kolisi). Deshalb nur noch einseitig bzw. gar nicht.
  ['araba', 'otomobil', 'arac'],
  ['daire', 'konut'],
  ['kiralik', 'kira', 'kiralama'],
  ['satilik', 'satis'],
  ['laptop', 'notebook', 'dizustu'],
  ['bilgisayar', 'pc'],
  ['tv', 'televizyon'],
  ['koltuk', 'kanepe'],
  ['puset', 'bebek arabasi'],
  ['motosiklet', 'motor'],
  ['mont', 'kaban'],
  ['isyeri', 'dukkan', 'magaza'],
  ['ofis', 'buro'],
  ['playstation', 'ps5', 'ps4'],
  ['buzdolabi', 'sogutucu'],
  ['camasir makinesi', 'camasir makinasi'],
  ['bulasik makinesi', 'bulasik makinasi'],
  ['kulaklik', 'headset'],
  ['airfryer', 'air fryer', 'fritoz'],   // Fix 11 (N4)
]
// Einseitig: gängige Schreibweisen → Markenname
const EINSEITIG = {
  ifon: ['iphone'], ifone: ['iphone'], ayfon: ['iphone'], aifon: ['iphone'],
  samsun: ['samsung'], ipad: ['tablet'],
  oto: ['araba', 'otomobil'],
}

function synonymeBauen() {
  const s = {}
  for (const g of GRUPPEN) for (const w of g) s[w] = g.filter((x) => x !== w)
  for (const [k, v] of Object.entries(EINSEITIG)) s[k] = [...new Set([...(s[k] || []), ...v])]
  return s
}
const SYNONYME = synonymeBauen()

/** Suchbegriff fürs Protokoll arama_log: gefaltet, gekürzt, ohne lange Ziffernfolgen
 *  (Telefon, T.C.) und ohne E-Mail-Adressen. Leer = nicht protokollieren. */
function logBegriff(q) {
  const roh = String(q || '')
  if (/\S+@\S+\.\S+/.test(roh)) return ''
  const f = falten(roh).replace(/\d[\d\s]{6,}\d/g, '#').slice(0, 100).trim()
  return f.length >= 2 ? f : ''
}

/** E-Fix #12: Meili wendet Synonyme nur auf ganze Wörter an – „lap“ fand weder „laptop“ noch
 *  über das Synonym „dizüstü“. Ist das letzte Wort (≥ 3 Zeichen) der Anfang eines einwortigen
 *  Synonym-Schlüssels, liefert die Funktion die Anfrage mit diesem Schlüssel (kürzester zuerst),
 *  sonst null. Nur als zweiter Versuch, wenn die eigentliche Suche nichts findet. */
function praefixErsatz(qn) {
  const w = String(qn || '').split(' ')
  const letztes = w[w.length - 1]
  if (!letztes || letztes.length < 3 || SYNONYME[letztes]) return null
  const k = Object.keys(SYNONYME).filter((x) => !x.includes(' ') && x.length > letztes.length && x.startsWith(letztes))
    .sort((a, b) => a.length - b.length)[0]
  return k ? [...w.slice(0, -1), k].join(' ') : null
}

module.exports = { falten, SYNONYME, logBegriff, praefixErsatz }
