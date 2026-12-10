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

/** Sprachdateien einer Sprache laden und aktivieren, <html lang/dir> setzen. */
async function aktivieren(d: Dil): Promise<void> {
  let ui: Record<string, string> = {}, kat: Record<string, string> = {}
  if (d !== 'tr') {
    const yol = `../i18n/${d}/`
    const dateien = Object.entries(DOSYALAR).filter(([p]) => p.startsWith(yol))
    const laden = (liste: typeof dateien) => Promise.all(liste.map(([, lade]) => lade().then((m) => m.default).catch(() => ({}))))
    const [u, k] = await Promise.all([
      laden(dateien.filter(([p]) => !p.endsWith('/katalog.ts'))),
      laden(dateien.filter(([p]) => p.endsWith('/katalog.ts'))),
    ])
    ui = Object.assign({}, ...u)
    kat = Object.assign({}, ...k)
  }
  // erst nach dem Laden umschalten – nie ein halb übersetzter Zustand
  aktif = d
  sozluk = ui
  katalog = kat
  const el = document.documentElement
  el.lang = aktif
  el.dir = DILLER.find((x) => x.kod === aktif)?.yon || 'ltr'
  el.classList.toggle('kb-rtl', el.dir === 'rtl')
}

/** Vor dem ersten Render aufrufen: lädt die Sprachdateien und setzt lang/dir am <html>. */
export async function dilYukle(): Promise<void> {
  await aktivieren(dilBul())
}

/** Übersetzt einen türkischen Oberflächentext; Rückfall = Türkisch. */
export function t(tr: string, p?: Record<string, string | number>): string {
  // P6: Einzahl – bei n = 1 gewinnt ein Eintrag „<Schlüssel>#1“ (z. B. DE „1 Tag“ statt „1 Tage“), sonst der normale
  let s = (aktif !== 'tr' && ((p && Number(p.n) === 1 && sozluk[tr + '#1']) || sozluk[tr])) || tr
  if (p) for (const k in p) s = s.split('{' + k + '}').join(String(p[k]))
  return s
}

/** Übersetzt einen Katalogtext aus der DB (Kategorie, Merkmal, Auswahlwert); Rückfall = Türkisch. */
export function tk(tr: string): string {
  if (aktif === 'tr' || !tr) return tr
  return dbKatalog[tr]?.[aktif] || katalog[tr] || tr
}

/** Fix 8a (E4): Kategoriepfad „A › B › C“ aus der DB, jedes Glied über tk() übersetzt. */
export function tkYol(yol: string | null | undefined): string {
  if (!yol) return ''
  return String(yol).split(' › ').map((x) => tk(x.trim())).join(' › ')
}

// P9 (08.12.2026): Übersetzungen aus dem Admin (GET /api/kategoriler/katalog-ceviri) gehen den
// statischen Sprachdateien vor. Geladen von data/kategoriAgac.ts zusammen mit dem Kategoriebaum.
let dbKatalog: Record<string, Partial<Record<string, string>>> = {}
export function katalogDbSetzen(m: Record<string, Partial<Record<string, string>>> | null | undefined): void {
  dbKatalog = m && typeof m === 'object' ? m : {}
}

export const aktifDil = (): Dil => aktif
export const rtl = (): boolean => aktif === 'ar'

/** Zahlen-/Datumsformat zur Sprache (Preise bleiben ₺). */
export const yerel = (): string => ({ tr: 'tr-TR', de: 'de-DE', en: 'en-GB', ar: 'ar', ru: 'ru-RU', uk: 'uk-UA', az: 'az-Latn-AZ' } as const)[aktif]

/** Ereignis nach einem Sprachwechsel (main.tsx zeichnet die ganze App neu, Kategorien werden neu übersetzt). */
export const DIL_DEGISTI = 'kapbeni:dil-degisti'

/** Manuelle Wahl (Sammelliste 4, P19): speichern (Vorrang vor der Automatik), Sprachdateien laden und die
 *  Oberfläche SOFORT umstellen – ohne Neuladen. Vorher `location.replace(gleiche Adresse)`: bei einer
 *  Hash-Adresse (#/ilan/…) lud der Browser nicht neu, die Sprache griff erst nach F5. */
export async function dilSec(d: Dil): Promise<void> {
  try { localStorage.setItem(SPEICHER, d) } catch { /* privat */ }
  try {
    // ?dil=xx aus der Adresse nehmen (sonst gewinnt sie beim nächsten Start), ohne neuen History-Eintrag
    const u = new URL(window.location.href)
    if (u.searchParams.has('dil')) { u.searchParams.delete('dil'); window.history.replaceState(window.history.state, '', u.toString()) }
  } catch { /* alt */ }
  try {
    await aktivieren(d)
  } catch {
    window.location.reload()   // Notweg: Chunk nicht ladbar (z. B. offline nach neuem Deploy)
    return
  }
  try { window.dispatchEvent(new CustomEvent(DIL_DEGISTI, { detail: d })) } catch { /* alt */ }
}
