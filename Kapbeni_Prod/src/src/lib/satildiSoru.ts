// ════════════════════════════════════════════════════════════════════════════
//  Fix 29 (Burak 20.12.2026): „Ürününü sattın mı? / Ürünü aldın mı?“
//  Link aus Bildirim/Push: /#/ilan/<uuid>?satildi=sor. Die Adresse bleibt #/ilan/<uuid> (navZuHash lässt die
//  Query weg); der Wunsch „zur Frage springen“ wird wie bei Fix 27 (lib/super.ts superUzatMerke) gemerkt und
//  von der Detailseite einmalig verbraucht. Die Frage selbst zeigt die Detailseite immer, solange sie offen ist.
// ════════════════════════════════════════════════════════════════════════════
const KEY = 'kb_satildi_sor'
let merk: string | null = null
export const SATILDI_SOR = 'kapbeni:satildi-sor'

/** uuid aus einem Link/Hash mit ?satildi=sor, sonst null */
export function satildiSorLink(link: string | null | undefined): string | null {
  const h = String(link || '').replace(/^\/+/, '').replace(/^#/, '')
  const [pfad, q] = h.split('?')
  if (!q) return null
  let p: URLSearchParams
  try { p = new URLSearchParams(q) } catch { return null }
  if (p.get('satildi') !== 'sor') return null
  const m = /^\/?ilan\/([^/?#]+)$/.exec(pfad)
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return m[1] }
}
export function satildiSorMerke(uuid: string): void {
  merk = uuid
  try { sessionStorage.setItem(KEY, uuid) } catch { /* privat */ }
  try { window.dispatchEvent(new CustomEvent(SATILDI_SOR, { detail: uuid })) } catch { /* alt */ }
}
/** Link prüfen und ggf. merken (an denselben Stellen wie superUzatLink in App.tsx) */
export function satildiSorPruefe(link: string | null | undefined): void {
  const u = satildiSorLink(link)
  if (u) satildiSorMerke(u)
}
/** Steht für dieses İlan ein Sprung zur Frage an? (verbraucht) */
export function satildiSorAl(uuid: string): boolean {
  let v = merk
  if (!v) { try { v = sessionStorage.getItem(KEY) } catch { /* privat */ } }
  if (!v || v !== uuid) return false
  merk = null
  try { sessionStorage.removeItem(KEY) } catch { /* privat */ }
  return true
}
