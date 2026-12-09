// ════════════════════════════════════════════════════════════════════════════
//  Fix 4 (09.12.2026): Textrichtung und Beträge – reine Helfer ohne Abhängigkeiten (auch im Node-Test nutzbar).
//
//  AR/RTL: Lateinische Kennungen (Bestellnummer KB-000406, İlan No, Datum, Beträge) stehen im arabischen
//  Fließtext. Ohne Isolierung dreht der Bidi-Algorithmus sie („-KB … 000406.“, „test · 2026 ديسمبر KB-000406 · 09“).
//  In Strings isolieren wir mit LRI … PDI (U+2066/U+2069), in JSX mit <bdi dir="ltr">.
//  Beträge: Zahl und „₺“ immer mit geschütztem Leerzeichen (U+00A0), damit die Zeile nie dazwischen umbricht.
//  Gleiche Regeln im Backend: api/src/lib/pushMetin.js (ltrIsole, kennungenIsolieren).
// ════════════════════════════════════════════════════════════════════════════

export const LRI = '\u2066'
export const PDI = '\u2069'
/** First Strong Isolate: Richtung aus dem ersten starken Zeichen (für Werte, die arabisch oder lateinisch sein können). */
export const FSI = '\u2068'
export const NBSP = '\u00a0'

/** Zahl-Text + geschütztes Leerzeichen + ₺ (bricht nie um). */
export function mitWaehrung(zahl: string): string {
  return zahl + NBSP + '₺'
}

/** In RTL einen lateinischen Abschnitt als LTR isolieren (doppelt isolieren wird vermieden). */
export function ltrIsole(s: string, rtl: boolean): string {
  if (!rtl || !s || s.startsWith(LRI)) return s
  return LRI + s + PDI
}

// Token aus Buchstaben/Ziffern, verbunden durch - . / : , (KB-000406, 09.12.2026, 28.56), optional mit „ ₺“; nur mit Ziffer
const KENNUNG_RE = /#?[0-9A-Za-zÇĞİÖŞÜçğıöşü]+(?:[./:,-][0-9A-Za-zÇĞİÖŞÜçğıöşü]+)*(?:[ \u00a0]?₺)?/g
const ISOLIERT_RE = /([\u2066\u2068][^\u2069]*\u2069)/

/** In RTL alle lateinischen Kennungen mit Ziffern im Text isolieren; schon isolierte Abschnitte bleiben unverändert. */
export function kennungenIsolieren(text: string, rtl: boolean): string {
  if (!rtl || !text) return text
  return text.split(ISOLIERT_RE).map((teil) => (teil.startsWith(LRI) || teil.startsWith(FSI) ? teil
    : teil.replace(KENNUNG_RE, (m) => (/\d/.test(m) ? LRI + m.replace(' ₺', NBSP + '₺') + PDI : m)))).join('')
}

/** Nachtrag Handy-Test: eingesetzte Werte (İlan-Titel, maskierter Name „A*** E***“) in RTL als eigene Einheit
 *  isolieren, damit Anführungszeichen und Wortfolge nicht vom umgebenden arabischen Satz gedreht werden. */
export function wertIsole(s: string, rtl: boolean): string {
  if (!rtl || !s || s.startsWith(FSI) || s.startsWith(LRI)) return s
  return FSI + s + PDI
}

/** Altbestand: deutsche Anführungszeichen „…“ aus Backend-Texten in gerade "…" umsetzen (Fix 4, Punkt 5). */
export function anfuehrungNormal(text: string): string {
  return text.replace(/„([^“”„]*)[“”]/g, '"$1"')
}

/** Fix 5 (Punkt 6): Suchbegriff in Überschriften/Chips. In RTL «…» mit isoliertem Begriff (FSI…PDI), sonst “…”.
 *  Vorher stand ein lateinischer Begriff am Satzende gespiegelt („«Foto Tekrar«“), der Chip mischte “ und ”. */
export function suchZitat(q: string, rtl: boolean): string {
  return rtl ? '«' + wertIsole(q, true) + '»' : '“' + q + '”'
}
