// ════════════════════════════════════════════════════════════════════════════
//  KbScrollHint – senkrecht scrollbarer Bereich mit Hinweis (Stufe E, 02.12.2026).
//
//  Burak (Kategori gezgini): „hier weiß der Kunde nicht, dass er nach unten scrollen
//  kann, bitte auch Handy beachten“. Lösung für alle scrollbaren Bereiche in Fenstern:
//   - Fade-Verlauf unten (und oben, sobald gescrollt) über mask-image (.kb-sh.up/.dn)
//   - kleiner Knopf „Daha fazla ↓“, der eine Seite weiterscrollt und am Ende verschwindet
//   - schmale Scrollleiste nur, wenn wirklich etwas zu scrollen ist (overflow:auto)
//  `useScrollHint(ref)` liefert nur den Zustand, falls ein Bereich nicht umhüllt werden kann.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { t } from '../../lib/dil'

// `minRest` = so viele px müssen unten noch verborgen sein, damit „dn“ gilt (E2E-2 G1: bei wenig Rest
// lag der Knopf sonst auf dem letzten Knopf des Fensters, z. B. „Giriş yap“)
export function useScrollHint(ref: RefObject<HTMLElement>, abh: unknown[] = [], minRest = 4) {
  const [z, setZ] = useState({ up: false, dn: false })
  const pruefe = useCallback(() => {
    const el = ref.current
    if (!el) return
    const up = el.scrollTop > 4
    const dn = el.scrollTop + el.clientHeight < el.scrollHeight - minRest
    setZ((a) => (a.up === up && a.dn === dn ? a : { up, dn }))
  }, [ref, minRest])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    pruefe()
    el.addEventListener('scroll', pruefe, { passive: true })
    const ro = new ResizeObserver(pruefe)
    ro.observe(el)
    // Inhalt kann sich ändern (Nachladen, Gruppenwechsel) → auch Kinder beobachten
    const mo = new MutationObserver(pruefe)
    mo.observe(el, { childList: true, subtree: true })
    return () => { el.removeEventListener('scroll', pruefe); ro.disconnect(); mo.disconnect() }
  }, [pruefe, ...abh])
  return z
}

interface Props {
  children: ReactNode
  className?: string
  style?: CSSProperties
  /** Klassen der äußeren Hülle (übernimmt die Rolle des alten Scroll-Containers im Layout) */
  huelle?: string
  huelleStyle?: CSSProperties
  /** Knopf „Daha fazla“ zeigen (Standard ja) */
  knopf?: boolean
  innerRef?: RefObject<HTMLDivElement>
  role?: string
  ariaLabel?: string
}

export default function KbScrollHint({ children, className = '', style, huelle = '', huelleStyle, knopf = true, innerRef, role, ariaLabel }: Props) {
  const eigen = useRef<HTMLDivElement>(null)
  const ref = innerRef || eigen
  const { up, dn } = useScrollHint(ref)
  // E-Fix #19: Hat der Kunde den Bereich einmal gescrollt, kennt er ihn – der Knopf verschwindet
  // (Fade-Kante bleibt), damit er nicht dauerhaft über Kacheln und Texten liegt
  const [gesehen, setGesehen] = useState(false)
  useEffect(() => { if (up) setGesehen(true) }, [up])
  return (
    <div className={`kb-sh-w ${huelle}`} style={huelleStyle}>
      <div ref={ref} className={`kb-sh${up ? ' up' : ''}${dn ? ' dn' : ''} ${className}`} style={style} role={role} aria-label={ariaLabel}>
        {children}
      </div>
      {knopf && dn && !gesehen && (
        <button type="button" className="kb-sh-more" tabIndex={-1} aria-hidden="true"
          onClick={() => { const el = ref.current; if (el) el.scrollBy({ top: el.clientHeight * 0.7, behavior: 'smooth' }) }}>
          <span className="t">{t('Daha fazla')}</span> <i className="ti ti-chevron-down" />
        </button>
      )}
    </div>
  )
}

/** Für Fenster, deren äußeres Element selbst scrollt (kb-sheet, Maskenkörper): Hinweis als
 *  0 px hohe Sticky-Zeile – nimmt keinen Platz ein, liegt unten über dem Inhalt, verschwindet am Ende.
 *  `unten` = Abstand vom unteren Rand (z. B. Höhe einer Sticky-Fußleiste). */
export function KbMehrHinweis({ ziel, unten = 10, abh = [], minRest, frei, ueber }: { ziel: RefObject<HTMLElement>; unten?: number; abh?: unknown[]; minRest?: number;
  /** Fix-Paket 2 (Punkt 9): CSS-Selektor eines Elements, das nie verdeckt werden darf (z. B. Turnstile) –
   *  ragt es in den sichtbaren Bereich, verschwindet der Hinweis */
  frei?: string
  /** Fix 26 (Keşfet-Filter): Sticky-Fußleiste, über der der Hinweis liegen muss. Ihre echte Höhe (inkl.
   *  safe-area unten auf dem Handy) wird gemessen; `unten` ist dann der Abstand über der Leiste. Vorher fest
   *  84 px → in der App lag „Daha fazla“ auf der Zahl im Knopf „N ilanı göster“. */
  ueber?: RefObject<HTMLElement> }) {
  const { up, dn } = useScrollHint(ziel, abh, minRest)
  const [leiste, setLeiste] = useState(0)
  useEffect(() => {
    const el = ueber?.current
    if (!el) return
    const messen = () => setLeiste(el.offsetHeight)
    messen()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(messen)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ueber, ...abh])   // eslint-disable-line react-hooks/exhaustive-deps
  const [gesehen, setGesehen] = useState(false)
  const [verdeckt, setVerdeckt] = useState(false)
  useEffect(() => { if (up) setGesehen(true) }, [up])
  useEffect(() => {
    const box = ziel.current
    if (!frei || !box || typeof IntersectionObserver === 'undefined') return
    let io: IntersectionObserver | null = null
    const beobachte = () => {
      io?.disconnect()
      const els = Array.from(box.querySelectorAll(frei))
      if (!els.length) { setVerdeckt(false); return }
      io = new IntersectionObserver((e) => setVerdeckt(e.some((x) => x.isIntersecting)), { root: box, threshold: 0 })
      els.forEach((el) => io!.observe(el))
    }
    beobachte()
    const mo = new MutationObserver(beobachte)
    mo.observe(box, { childList: true, subtree: true })
    return () => { io?.disconnect(); mo.disconnect() }
  }, [frei, ...abh])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!dn || gesehen || verdeckt) return null
  return (
    <div className="kb-sh-sticky" style={{ bottom: unten + leiste }} aria-hidden="true">
      <button type="button" className="kb-sh-more" tabIndex={-1}
        onClick={() => { const el = ziel.current; if (el) el.scrollBy({ top: el.clientHeight * 0.7, behavior: 'smooth' }) }}>
        <span className="t">{t('Daha fazla')}</span> <i className="ti ti-chevron-down" />
      </button>
    </div>
  )
}
