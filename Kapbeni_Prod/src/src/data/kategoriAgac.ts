// ════════════════════════════════════════════════════════════════════════════
//  Zentrale Quelle für Kategorien + Live-Inseratszahlen.
//
//  Ersetzt die frühere statische Liste in data/categories.ts. Grund: die
//  statische Liste und die Tabelle `kategoriler` waren auseinandergelaufen
//  (269 vs. 351 Einträge, nur 74 gemeinsame Slugs). Dadurch fand der
//  Kategorie-Filter Inserate nicht, deren DB-Kategorie im Frontend gar nicht
//  existierte (z.B. spor-outdoor).
//
//  Die Zahlen kommen live aus GET /api/kategoriler; dort wird bei jedem Aufruf
//  frisch gezählt (`adet` = inkl. aller Unterkategorien, `adet_direkt` = nur
//  direkte Zuordnung). Es gibt keine gepflegte Zählerspalte, die veralten kann.
//  Nach dem Anlegen oder Löschen eines Inserats invalidateKategoriAgac()
//  aufrufen, dann laden alle Ansichten neu.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { tk, aktifDil, DIL_DEGISTI, katalogDbSetzen } from '../lib/dil'

export interface SubCategory {
  id: string        // DB-Slug — identisch mit dem, was der Filter vergleicht
  dbId: number      // numerische kategoriler.id — die API erwartet sie beim Anlegen
  label: string
  group?: string    // Ebene-2-Name; bildet die Spalten im Mega-Menü
  adet: number      // aktive Inserate inkl. Unterkategorien
  /** Fix 18: Ebene (3 oder 4); Ebene 4 hängt als `sub` am Ebene-3-Eintrag der Gruppe */
  ebene?: number
  sub?: SubCategory[]
  /** Fix 18: Suchwörter der Kategorie (kategoriler.es_anlamlar, TR + ASCII-Varianten) */
  es?: string[]
}

/** Ebene 2 mit ihren Ebene-3-Kindern — Grundlage für den Kategori gezgini (UI A Stufe 1). */
export interface KategoriGrubu {
  id: string
  dbId: number
  label: string
  adet: number
  sub: SubCategory[]   // Ebene 3 (mit Ebene 4 in sub[].sub)
  es?: string[]
}

export interface Category {
  id: string        // DB-Slug
  dbId: number      // numerische kategoriler.id
  label: string
  icon: string      // Tabler-Klasse (ti-*) oder — bei unbekanntem Slug — das Emoji aus der DB
  adet: number
  sub: SubCategory[]
  gruppen: KategoriGrubu[]
  /** „Yeni“-Etikett. Kommt aus der API (Feld `yeni`), sobald es dort existiert; fehlt es, false. */
  yeni: boolean
  /** „Yakında“-Etikett statt „Yeni“ (Feld `yakinda` der API); die Kategorie bleibt nutzbar. */
  yakinda: boolean
}

// Die DB führt für Hauptkategorien nur Emojis. Die gewohnten Tabler-Icons
// bleiben über diese Zuordnung erhalten; unbekannte Slugs fallen auf das
// Emoji aus der DB zurück, neue Kategorien brauchen hier keinen Eintrag.
const TABLER_ICON: Record<string, string> = {
  'araba': 'ti-car',
  'telefon': 'ti-device-mobile',
  'elektronik': 'ti-cpu',
  'ev-yasam': 'ti-armchair',
  'motosiklet': 'ti-motorbike',
  'giyim-aksesuar': 'ti-shirt',
  'kisisel-bakim-kozmetik': 'ti-sparkles',
  'anne-bebek-oyuncak': 'ti-baby-carriage',
  'hobi-kitap-muzik': 'ti-music',
  'ofis-kirtasiye': 'ti-briefcase',
  'spor-outdoor': 'ti-barbell',
  'diger-araclar': 'ti-truck',
  'yapi-market-bahce': 'ti-hammer',
  'pet-shop': 'ti-paw',
  'antika': 'ti-building-arch',
  // Neue Hauptkategorien (Burak 02.12.2026), legt der DB-Agent an
  'emlak': 'ti-home',
  'kiralama': 'ti-key',
  'fabrika-satisi': 'ti-building-factory-2',
}

/** Kategorie-Fotos für Trend Kategoriler / Gezgin (public/kategori/<slug>.jpg).
 *  Nur Kategorien mit passendem Foto stehen hier; die übrigen zeigen ihr Icon. */
export const KATEGORI_FOTO: Record<string, string> = Object.fromEntries(
  ['araba', 'emlak', 'telefon', 'elektronik', 'ev-yasam', 'giyim-aksesuar', 'anne-bebek-oyuncak',
    'hobi-kitap-muzik', 'ofis-kirtasiye', 'spor-outdoor', 'diger-araclar', 'yapi-market-bahce']
    .map((s) => [s, `/kategori/${s}.webp`]),
)

// ceviriler: Übersetzungen automatisch angelegter Kategorien (Paket E, kategoriler.ceviriler), sonst fehlt das Feld
type Ceviriler = Partial<Record<string, string>> | null
// Fix 18: Ebene 4 als `cocuklar` am Ebene-3-Knoten, Suchwörter als `es`
interface ApiDetay { id: number; ad: string; slug: string; adet: number; adet_direkt: number; ceviriler?: Ceviriler; es?: string[]; cocuklar?: ApiDetay[] }
interface ApiAlt { id: number; ad: string; slug: string; adet: number; adet_direkt: number; detaylar: ApiDetay[]; ceviriler?: Ceviriler; es?: string[] }
interface ApiAna { id: number; ad: string; slug: string; icon: string; adet: number; adet_direkt: number; altKategoriler: ApiAlt[]; ceviriler?: Ceviriler; es?: string[]; yeni?: boolean | number | string | null; yakinda?: boolean | number | string | null }

/** `yeni` robust lesen: true/1/'1'/'true' = ja, alles andere (auch fehlend) = nein. */
const istYeni = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true' || v === 't'

// Anzeigenamen werden hier übersetzt (lib/dil, Sprachdatei i18n/<dil>/katalog.ts); `group` und Slugs bleiben türkisch.
// API-Baum → die Form, die Navigation, Dropdown, Sidebar und Mega-Menü erwarten.
// Ebene 2 wird selbst zum Eintrag UND zur Gruppenüberschrift ihrer Ebene-3-Kinder;
// so entstehen die Spalten "Araba / Oto Yedek Parça / Jant & Lastik / …".
// Name in der aktiven Sprache: erst die DB-Übersetzung (YZ-Kategorien), dann der statische Katalog, sonst Türkisch
const kAd = (x: { ad: string; ceviriler?: Ceviriler }) => (x.ceviriler && x.ceviriler[aktifDil()]) || tk(x.ad)

// Ebene 3 mit ihren Ebene-4-Kindern (Fix 18)
const detay = (d: ApiDetay, al: ApiAlt): SubCategory => ({
  id: d.slug, dbId: d.id, label: kAd(d), group: al.ad, adet: d.adet ?? 0, ebene: 3, ...(d.es ? { es: d.es } : {}),
  ...(d.cocuklar && d.cocuklar.length ? { sub: d.cocuklar.map(c => ({ id: c.slug, dbId: c.id, label: kAd(c), group: al.ad, adet: c.adet ?? 0, ebene: 4, ...(c.es ? { es: c.es } : {}) })) } : {}),
})

export function adapt(api: ApiAna[]): Category[] {
  return (api || []).map(a => ({
    id: a.slug,
    dbId: a.id,
    label: kAd(a),
    // Liefert die DB schon eine Tabler-Klasse (neue Kategorien), gilt sie; sonst die Zuordnung oben
    icon: (a.icon && a.icon.startsWith('ti-') ? a.icon : TABLER_ICON[a.slug]) || a.icon || 'ti-package',
    adet: a.adet ?? 0,
    // flach: Ebene 2, 3 und 4 (Fix 18) – für Slug-Suche, Namen und Hauptkategorie
    sub: (a.altKategoriler || []).flatMap(al => [
      { id: al.slug, dbId: al.id, label: kAd(al), group: al.ad, adet: al.adet ?? 0, ebene: 2, ...(al.es ? { es: al.es } : {}) },
      ...(al.detaylar || []).flatMap(d => { const x = detay(d, al); return [x, ...(x.sub || [])] }),
    ]),
    gruppen: (a.altKategoriler || []).map(al => ({
      id: al.slug, dbId: al.id, label: kAd(al), adet: al.adet ?? 0, ...(al.es ? { es: al.es } : {}),
      sub: (al.detaylar || []).map(d => detay(d, al)),
    })),
    yeni: istYeni(a.yeni),
    yakinda: istYeni(a.yakinda),
  }))
}

// ── Modul-weiter Zustand: ein Fetch für alle Ansichten ──────────────────────
let cache: Category[] | null = null
let roh: ApiAna[] | null = null   // P19: Rohdaten für die Neu-Übersetzung beim Sprachwechsel
let inflight: Promise<Category[]> | null = null
const abonnenten = new Set<(c: Category[]) => void>()

// Sammelliste 4 (P19): nach einem Sprachwechsel die Namen sofort neu übersetzen (ohne neuen Abruf)
if (typeof window !== 'undefined') {
  window.addEventListener(DIL_DEGISTI, () => {
    if (!roh) return
    cache = adapt(roh)
    abonnenten.forEach(fn => fn(cache!))
  })
}

async function laden(): Promise<Category[]> {
  if (inflight) return inflight
  // P9: Admin-Übersetzungen (Merkmale, Namen) parallel holen; Fehler dort blockieren den Baum nie
  const ceviri = ve.get<Record<string, Partial<Record<string, string>>>>('/kategoriler/katalog-ceviri')
    .then(m => katalogDbSetzen(m)).catch(() => { /* Rückfall: statische Sprachdateien */ })
  inflight = Promise.all([ve.get<ApiAna[]>('/kategoriler'), ceviri])
    .then(([res]) => {
      roh = res
      cache = adapt(res)
      abonnenten.forEach(fn => fn(cache!))
      return cache
    })
    .catch(() => (cache = cache || []))
    .finally(() => { inflight = null })
  return inflight
}

/** Nach dem Anlegen/Löschen eines Inserats aufrufen — lädt die Zahlen neu. */
export function invalidateKategoriAgac(): Promise<Category[]> {
  cache = null
  return laden()
}

export function useKategoriAgac(): { kategoriler: Category[]; loading: boolean } {
  const [kategoriler, setKategoriler] = useState<Category[]>(cache || [])
  const [loading, setLoading] = useState(!cache)

  useEffect(() => {
    let aktiv = true
    const abo = (c: Category[]) => { if (aktiv) setKategoriler(c) }
    abonnenten.add(abo)
    if (cache) { setKategoriler(cache); setLoading(false) }
    else laden().then(c => { if (aktiv) { setKategoriler(c); setLoading(false) } })
    return () => { aktiv = false; abonnenten.delete(abo) }
  }, [])

  return { kategoriler, loading }
}

/** Anzeigeform: "Araba (2)" — überall identisch, damit die vier Ansichten nicht auseinanderlaufen. */
export const mitAnzahl = (label: string, adet: number) => `${label} (${adet})`

/** Slug → numerische kategoriler.id. Wird beim Anlegen eines Inserats gebraucht,
 *  weil POST /api/ilanlar kategori_id erwartet. */
export function dbIdVonSlug(kats: Category[], slug: string | null): number | null {
  if (!slug) return null
  for (const k of kats) {
    if (k.id === slug) return k.dbId
    const s = k.sub.find(x => x.id === slug)
    if (s) return s.dbId
  }
  return null
}

/** Hauptkategorie zu einem beliebigen Slug (Ebene 1, 2 oder 3). */
export function hauptKategorie(kats: Category[], slug: string | null | undefined): Category | null {
  if (!slug) return null
  for (const k of kats) {
    if (k.id === slug || k.sub.some(x => x.id === slug)) return k
  }
  return null
}

/** Anzeigename zu einem Slug (Ebene 1–3), sonst der Slug selbst. */
export function kategoriAdi(kats: Category[], slug: string): string {
  for (const k of kats) {
    if (k.id === slug) return k.label
    const s = k.sub.find(x => x.id === slug)
    if (s) return s.label
  }
  return slug
}
