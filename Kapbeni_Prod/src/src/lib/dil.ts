// ════════════════════════════════════════════════════════════════════════════
//  Mehrsprachigkeit (Sammelliste 3, Punkt 4, Burak 06.12.2026)
//  Sprachen: TR (Standard und Rückfall), DE, EN, AR (RTL), RU, UK, AZ.
//
//  Prinzip: Der türkische Text IST der Schlüssel. Im Code steht t('İlan ver'),
//  die Sprachdateien src/i18n/<dil>/<bereich>.ts liefern { 'İlan ver': 'Inserat aufgeben' }.
//  Fehlt eine Übersetzung, erscheint der türkische Text (kein leerer Knopf).
//  Platzhalter: t('En fazla {n} fotoğraf', { n: 8 }).
//
//  Wahl der Sprache: 1. ?dil=xx in der Adresse (zum Testen, wird gespeichert),
//  2. gespeicherte Wahl (localStorage kb_dil, Vorrang vor der Automatik),
//  3. Browser- bzw. Handysprache (navigator.languages; die Android-WebView liefert
//  die Gerätesprache), 4. Türkisch.
//
//  Nicht übersetzt werden: Rechtstexte, Admin, Inhalte der Nutzer (Inserate,
//  Nachrichten). Kategorien/Merkmale kommen aus der DB und folgen in einer eigenen Etappe.
//  Neue Bereiche: einfach eine Datei src/i18n/<dil>/<bereich>.ts anlegen, sie wird
//  automatisch geladen (import.meta.glob), nur die Dateien der aktiven Sprache.
// ════════════════════════════════════════════════════════════════════════════

export type Dil = 'tr' | 'de' | 'en' | 'ar' | 'ru' | 'uk' | 'az'

/** Anzeige im Sprachwähler: Flagge + Sprachname in der eigenen Sprache (Sprachen sind keine Länder). */
export const DILLER: { kod: Dil; ad: string; bayrak: string; yon?: 'rtl' }[] = [
  { kod: 'tr', ad: 'Türkçe', bayrak: 'tr' },
  { kod: 'de', ad: 'Deutsch', bayrak: 'de' },
  { kod: 'en', ad: 'English', bayrak: 'gb' },
  { kod: 'ar', ad: 'العربية', bayrak: 'sa', yon: 'rtl' },
  { kod: 'ru', ad: 'Русский', bayrak: 'ru' },
  { kod: 'uk', ad: 'Українська', bayrak: 'ua' },
  { kod: 'az', ad: 'Azərbaycanca', bayrak: 'az' },
]
const KODLAR = new Set<string>(DILLER.map((d) => d.kod))
const SPEICHER = 'kb_dil'

let aktif: Dil = 'tr'
let sozluk: Record<string, string> = {}
// Katalog (Kategorien, Merkmale, Auswahlwerte aus der DB) getrennt: gleiche türkische Wörter haben dort
// oft eine andere Bedeutung (z. B. „Giriş“ = Erdgeschoss statt Anmelden). Zugriff nur über tk().
let katalog: Record<string, string> = {}

// Alle Sprachdateien, je Sprache erst bei Bedarf geladen
const DOSYALAR = import.meta.glob<{ default: Record<string, string> }>('../i18n/*/*.ts')

function gespeichert(): Dil | null {
  try { const v = localStorage.getItem(SPEICHER); return v && KODLAR.has(v) ? (v as Dil) : null } catch { return null }
}

/** Ermittelt die Sprache (ohne zu laden). */
export function dilBul(): Dil {
  try {
    const q = new URLSearchParams(window.location.search).get('dil')
    if (q && KODLAR.has(q)) { try { localStorage.setItem(SPEICHER, q) } catch { /* privat */ } return q as Dil }
  } catch { /* SSR/alt */ }
  const g = gespeichert()
  if (g) return g
  const liste = (typeof navigator !== 'undefined' && (navigator.languages?.length ? navigator.languages : [navigator.language])) || []
  for (const l of liste) {
    const k = String(l || '').toLowerCase().split(/[-_]/)[0]
    if (k === 'tr') return 'tr'
    if (KODLAR.has(k)) return k as Dil
  }
  return 'tr'
}

/** Vor dem ersten Render aufrufen: lädt die Sprachdateien und setzt lang/dir am <html>. */
export async function dilYukle(): Promise<void> {
  aktif = dilBul()
  if (aktif !== 'tr') {
    const yol = `../i18n/${aktif}/`
    const dateien = Object.entries(DOSYALAR).filter(([p]) => p.startsWith(yol))
    const laden = (liste: typeof dateien) => Promise.all(liste.map(([, lade]) => lade().then((m) => m.default).catch(() => ({}))))
    const [ui, kat] = await Promise.all([
      laden(dateien.filter(([p]) => !p.endsWith('/katalog.ts'))),
      laden(dateien.filter(([p]) => p.endsWith('/katalog.ts'))),
    ])
    sozluk = Object.assign({}, ...ui)
    katalog = Object.assign({}, ...kat)
  }
  const el = document.documentElement
  el.lang = aktif
  el.dir = DILLER.find((d) => d.kod === aktif)?.yon || 'ltr'
  el.classList.toggle('kb-rtl', el.dir === 'rtl')
}

/** Übersetzt einen türkischen Oberflächentext; Rückfall = Türkisch. */
export function t(tr: string, p?: Record<string, string | number>): string {
  let s = (aktif !== 'tr' && sozluk[tr]) || tr
  if (p) for (const k in p) s = s.split('{' + k + '}').join(String(p[k]))
  return s
}

/** Übersetzt einen Katalogtext aus der DB (Kategorie, Merkmal, Auswahlwert); Rückfall = Türkisch. */
export function tk(tr: string): string {
  return (aktif !== 'tr' && tr && katalog[tr]) || tr
}

export const aktifDil = (): Dil => aktif
export const rtl = (): boolean => aktif === 'ar'

/** Zahlen-/Datumsformat zur Sprache (Preise bleiben ₺). */
export const yerel = (): string => ({ tr: 'tr-TR', de: 'de-DE', en: 'en-GB', ar: 'ar', ru: 'ru-RU', uk: 'uk-UA', az: 'az-Latn-AZ' } as const)[aktif]

/** Manuelle Wahl: speichern (Vorrang vor der Automatik) und neu laden. */
export function dilSec(d: Dil) {
  try { localStorage.setItem(SPEICHER, d) } catch { /* privat */ }
  const u = new URL(window.location.href)
  u.searchParams.delete('dil')
  window.location.replace(u.toString())
}
