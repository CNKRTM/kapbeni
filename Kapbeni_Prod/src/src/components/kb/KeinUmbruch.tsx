// ════════════════════════════════════════════════════════════════════════════
//  Fix 5 (Punkte 3 und 4): Kennungen mit Bindestrich nie umbrechen.
//
//  Der Browser bricht nach einem Bindestrich um – auch innerhalb einer FSI/LRI-Isolierung. Folge:
//  „KB-“ am Zeilenende, „000406.“ in der nächsten Zeile (Glocke) bzw. „0.12.1-“ / „testhost (41)“ (App-Footer).
//  Lösung: die Kennung als eigenes <span> mit white-space:nowrap. Der Text selbst bleibt unverändert
//  (kein U+2011, damit Kopieren und Suchen dieselben Zeichen liefern).
// ════════════════════════════════════════════════════════════════════════════
import type { ReactNode } from 'react'

/** Bestellnummern und ähnliche Kennungen: KB-000406, KB-IADE-12 */
export const KENNUNG_MIT_BINDESTRICH = /[A-Za-z]{1,6}(?:-[A-Za-z]{1,6})*-\d+/g
/** Versionsangaben: 0.12.1-testhost (41), 1.109.1 */
export const VERSION_RE = /\d+\.\d+\.\d+(?:-[A-Za-z0-9]+)?(?: \(\d+\))?/g

/** Zerlegt den Text und setzt jede Fundstelle in ein nowrap-<span>. Ohne Fundstelle bleibt es ein String. */
export function umbruchSchutz(text: string, muster: RegExp = KENNUNG_MIT_BINDESTRICH): ReactNode {
  if (!text) return text
  const re = new RegExp(muster.source, muster.flags.includes('g') ? muster.flags : muster.flags + 'g')
  const teile: ReactNode[] = []
  let letzte = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (!m[0]) { re.lastIndex++; continue }
    if (m.index > letzte) teile.push(text.slice(letzte, m.index))
    teile.push(<span key={m.index} className="kb-nowrap" style={{ whiteSpace: 'nowrap' }}>{m[0]}</span>)
    letzte = m.index + m[0].length
  }
  if (!teile.length) return text
  if (letzte < text.length) teile.push(text.slice(letzte))
  return teile
}
