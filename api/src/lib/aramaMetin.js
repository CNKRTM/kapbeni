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
  ['araba', 'otomobil', 'arac', 'oto'],
  ['daire', 'ev', 'konut'],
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
]
// Einseitig: gängige Schreibweisen → Markenname
const EINSEITIG = {
  ifon: ['iphone'], ifone: ['iphone'], ayfon: ['iphone'], aifon: ['iphone'],
  samsun: ['samsung'], ipad: ['tablet'],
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

module.exports = { falten, SYNONYME, logBegriff }
