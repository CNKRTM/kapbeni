// ════════════════════════════════════════════════════════════════════════════
//  Suche (Stufe B, 07, 02.12.2026): Client für GET /api/arama und /api/arama/oneri,
//  Filterzustand ↔ Abfrageparameter, „Son aramalar“ (nur lokal im Browser).
//  Gefiltert, gezählt und sortiert wird auf dem Server (Meilisearch, Rückfall Postgres).
// ════════════════════════════════════════════════════════════════════════════
import { ve, ilanZuListing, type Listing } from './index'

export type Siralama = 'onerilen' | 'en-yeni' | 'ucuz' | 'pahali'
export const SIRALAMALAR: { v: Siralama; l: string }[] = [
  { v: 'onerilen', l: 'Önerilen' },
  { v: 'en-yeni', l: 'En yeni' },
  { v: 'ucuz', l: 'Fiyat: artan' },
  { v: 'pahali', l: 'Fiyat: azalan' },
]

/** Alle Filter einer Suche — auch das Format von kayitli_aramalar.filtreler. */
export interface AramaFiltre {
  kategori?: string | null
  il?: string
  ilce?: string
  min?: number | null
  max?: number | null
  durum?: string[]
  videolu?: boolean
  /** Fix 9 (G2): Satıcı tipi */
  saticiTipi?: 'bireysel' | 'kurumsal' | ''
  oz?: Record<string, string[]>
  ozAralik?: Record<string, { min?: number | null; max?: number | null }>
  siralama?: Siralama
}

export interface AramaAlan { alan_adi: string; etiket: string; tip: 'secim' | 'sayi'; secenekler: string[] }
export interface AramaSonuc {
  ilanlar: Listing[]
  toplam: number
  sayfa: number
  toplamSayfa: number
  facetler: {
    kat: Record<string, number>; ana_kat: Record<string, number>; sehir: Record<string, number>; ilce: Record<string, number>
    durum: Record<string, number>; videolu: number; oz: Record<string, Record<string, number>>
    satici_tipi?: Record<string, number>
  }
  istatistik: { fiyat: { min: number; max: number } | null; oz: Record<string, { min: number; max: number }> }
  alanlar: AramaAlan[]
  kaynak: 'meili' | 'postgres'
  /** Kein Treffer mit allen Wörtern → Wörter von hinten weggelassen */
  gevsek?: boolean
}

export function aramaParametre(q: string, f: AramaFiltre, sayfa = 1, limit = 24): URLSearchParams {
  const p = new URLSearchParams()
  if (q.trim()) p.set('q', q.trim())
  if (f.kategori) p.set('kategori', f.kategori)
  if (f.il?.trim()) p.set('il', f.il.trim())
  if (f.ilce?.trim()) p.set('ilce', f.ilce.trim())
  if (f.min != null && !Number.isNaN(f.min)) p.set('min', String(f.min))
  if (f.max != null && !Number.isNaN(f.max)) p.set('max', String(f.max))
  if (f.durum?.length) p.set('durum', f.durum.join(','))
  if (f.videolu) p.set('videolu', '1')
  if (f.saticiTipi === 'bireysel' || f.saticiTipi === 'kurumsal') p.set('satici_tipi', f.saticiTipi)
  for (const [a, w] of Object.entries(f.oz || {})) if (w.length) p.set('oz_' + a, w.join('|'))
  for (const [a, r] of Object.entries(f.ozAralik || {})) {
    if (r.min != null && !Number.isNaN(r.min)) p.set('ozmin_' + a, String(r.min))
    if (r.max != null && !Number.isNaN(r.max)) p.set('ozmax_' + a, String(r.max))
  }
  if (f.siralama && f.siralama !== 'onerilen') p.set('siralama', f.siralama)
  p.set('sayfa', String(sayfa))
  p.set('limit', String(limit))
  return p
}

/** gecmis: Keşfet-Suche mit Begriff → Server speichert sie im persönlichen Suchverlauf, aber NUR, wenn das Konto
 *  „Favorilerime ve son aramalarıma benzer Süper İlanlar“ eingeschaltet hat (Fix 8b, K9.3). */
export async function aramaYap(q: string, f: AramaFiltre, sayfa = 1, limit = 24, log = false, gecmis = false): Promise<AramaSonuc> {
  const p = aramaParametre(q, f, sayfa, limit)
  if (log) p.set('log', '1')
  if (gecmis && q.trim() && sayfa === 1) p.set('gecmis', '1')
  const d = await ve.get<any>(`/arama?${p.toString()}`)
  return { ...d, ilanlar: (d?.ilanlar || []).map(ilanZuListing) }
}

export interface Oneri {
  begriffe: string[]
  kategoriler: { slug: string; ad: string; adet: number }[]
  kategoriAdlari: { slug: string; ad: string; yol: string }[]
  ilanlar: Listing[]
}
export async function oneriGetir(q: string): Promise<Oneri> {
  const d = await ve.get<any>(`/arama/oneri?q=${encodeURIComponent(q)}`)
  return {
    begriffe: d?.begriffe || [], kategoriler: d?.kategoriler || [], kategoriAdlari: d?.kategoriAdlari || [],
    ilanlar: (d?.ilanlar || []).map(ilanZuListing),
  }
}

// ── Son aramalar: nur in diesem Browser (localStorage), höchstens 8 ──────────
const SON_KEY = 'kapbeni_son_aramalar'
export function sonAramalar(): string[] {
  try { const v = JSON.parse(localStorage.getItem(SON_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : [] }
  catch { return [] }
}
export function sonAramaEkle(q: string) {
  const t = q.trim().slice(0, 80)
  if (t.length < 2) return
  try { localStorage.setItem(SON_KEY, JSON.stringify([t, ...sonAramalar().filter((x) => x.toLocaleLowerCase('tr-TR') !== t.toLocaleLowerCase('tr-TR'))].slice(0, 8))) } catch { /* privat */ }
}
export function sonAramaSil(q?: string) {
  try {
    if (q === undefined) localStorage.removeItem(SON_KEY)
    else localStorage.setItem(SON_KEY, JSON.stringify(sonAramalar().filter((x) => x !== q)))
  } catch { /* egal */ }
}
