// ════════════════════════════════════════════════════════════════════════════
//  Paketnamen in der aktiven Sprache (P7, 08.12.2026).
//  Quelle: paketler.ceviri, ausgeliefert von GET /abonelik/paketler (Feld ceviri) bzw.
//  GET /abonelik/benim (Feld paket_ceviri). Die API liefert nur Übersetzungen, die zum
//  aktuellen türkischen Namen passen. Fehlt eine, bleibt der türkische Name (Rückfall).
// ════════════════════════════════════════════════════════════════════════════
import { aktifDil } from './dil'

type Ceviri = Partial<Record<string, { isim?: string }>> | null | undefined

/** Übersetzter Name zu einem türkischen Paketnamen. */
export function paketAdiCeviri(isim: string, ceviri: Ceviri): string {
  const d = aktifDil()
  if (d === 'tr') return isim
  const c = ceviri?.[d]?.isim
  return typeof c === 'string' && c.trim() ? c : isim
}

/** Name eines Pakets aus GET /abonelik/paketler. */
export const paketAdi = (p: { isim: string; ceviri?: Ceviri }): string => paketAdiCeviri(p.isim, p.ceviri)
