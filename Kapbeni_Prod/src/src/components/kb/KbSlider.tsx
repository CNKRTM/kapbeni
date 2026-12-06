// ════════════════════════════════════════════════════════════════════════════
//  KbSlider – gemeinsamer Baustein für alle waagerechten Reihen (Stufe E, 02.12.2026).
//
//  Burak: „ausfindig machen und sliden lassen; bei Mauszeiger drauf oder Finger drauf
//  auf Handyansicht dann stoppt der Slider“ + „nie angeschnittene letzte Karte“.
//
//  Modus „karten“ (Standard):
//   - Kartenbreite wird aus der Reihenbreite gerechnet: n = so viele ganze Karten wie
//     mit Mindestbreite `min` passen, Breite = (Reihe − Lücken) / n. Es sind also immer
//     nur ganze Karten zu sehen (Scroll-Snap rastet auf Kartenanfänge ein).
//   - Auto-Slide alle `intervall` ms um eine Karte, am Ende zurück an den Anfang.
//     Pause bei Maus über der Reihe, bei Fokus darin und bei Finger/Stift
//     (pointerdown/touchstart, weiter 4 s nach dem Loslassen). Kein Auto-Slide bei
//     prefers-reduced-motion, verstecktem Tab oder Reihe außerhalb des Bildschirms.
//   - Pfeile: runde rote Knöpfe mit weißem Pfeil (.kb-sl-pf), links erst, wenn man
//     weiter ist, rechts nur, solange noch etwas kommt. Am Handy wird gewischt.
//  Modus „chips“ (Kategorie-/Filter-Chips): freie Breiten, kein Auto-Slide, nur
//  Pfeile am Desktop und Fade-Kante, solange es in die Richtung weitergeht.
// ════════════════════════════════════════════════════════════════════════════
import { Children, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode, CSSProperties } from 'react'
import { t } from '../../lib/dil'

interface Props {
  children: ReactNode
  /** Mindestbreite einer Karte: Zahl oder [Handy, ab 700 px] */
  min?: number | [number, number]
  gap?: number
  /** Auto-Slide an/aus (Standard: an im Kartenmodus) */
  auto?: boolean
  intervall?: number
  chips?: boolean
  label?: string
  className?: string
  style?: CSSProperties
  /** zusätzliche Props je Element-Hülle (z. B. role) */
  itemRole?: string
}

const REDUZIERT = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function KbSlider({ children, min = [150, 220], gap = 12, auto, intervall = 4500, chips = false, label, className = '', style, itemRole }: Props) {
  const vp = useRef<HTMLDivElement>(null)
  const [breite, setBreite] = useState<number | null>(null)
  const [links, setLinks] = useState(false)
  const [rechts, setRechts] = useState(false)
  const pause = useRef({ hover: false, fokus: false, finger: false, sichtbar: true })
  const fingerTimer = useRef<number>()
  const autoAn = (auto ?? !chips) && !REDUZIERT()
  const anzahl = Children.count(children)

  // Kartenbreite so rechnen, dass nur ganze Karten sichtbar sind
  const rechne = useCallback(() => {
    const el = vp.current
    if (!el) return
    if (!chips) {
      // clientWidth enthält das Innenpolster (je 4 px, Platz für den Kartenschatten)
      const w = el.clientWidth - 8
      const m = Array.isArray(min) ? (window.innerWidth >= 700 ? min[1] : min[0]) : min
      const n = Math.max(1, Math.floor((w + gap) / (m + gap)))
      setBreite(Math.floor(((w - gap * (n - 1)) / n) * 100) / 100)
    }
    setLinks(el.scrollLeft > 4)
    setRechts(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [chips, gap, Array.isArray(min) ? min.join() : min])

  useEffect(() => {
    rechne()
    const el = vp.current
    if (!el) return
    const ro = new ResizeObserver(rechne)
    ro.observe(el)
    const onScroll = () => { setLinks(el.scrollLeft > 4); setRechts(el.scrollLeft + el.clientWidth < el.scrollWidth - 4) }
    el.addEventListener('scroll', onScroll, { passive: true })
    const io = new IntersectionObserver(([e]) => { pause.current.sichtbar = e.isIntersecting })
    io.observe(el)
    return () => { ro.disconnect(); io.disconnect(); el.removeEventListener('scroll', onScroll) }
  }, [rechne, anzahl])

  // Schrittweite = eine Karte + Lücke (Kartenmodus) bzw. 80 % der Breite (Chips)
  const schritt = () => {
    const el = vp.current
    if (!el) return 0
    if (chips) return Math.max(160, el.clientWidth * 0.8)
    const erste = el.firstElementChild as HTMLElement | null
    return erste ? erste.getBoundingClientRect().width + gap : el.clientWidth
  }
  const schiebe = (r: number, seite = false) => {
    const el = vp.current
    if (!el) return
    const s = schritt()
    // Pfeil = eine Seite (alle sichtbaren Karten), Auto = eine Karte
    const n = seite && !chips ? Math.max(1, Math.round(el.clientWidth / s)) : 1
    el.scrollBy({ left: r * s * n, behavior: REDUZIERT() ? 'auto' : 'smooth' })
  }

  // Auto-Slide
  useEffect(() => {
    if (!autoAn) return
    const iv = window.setInterval(() => {
      const el = vp.current
      const p = pause.current
      if (!el || p.hover || p.fokus || p.finger || !p.sichtbar || document.hidden) return
      if (el.scrollWidth <= el.clientWidth + 4) return
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) el.scrollTo({ left: 0, behavior: 'smooth' })
      else schiebe(1)
    }, intervall)
    return () => window.clearInterval(iv)
  }, [autoAn, intervall, anzahl])

  const fingerAb = () => { window.clearTimeout(fingerTimer.current); pause.current.finger = true }
  const fingerAuf = () => {
    window.clearTimeout(fingerTimer.current)
    fingerTimer.current = window.setTimeout(() => { pause.current.finger = false }, 4000)
  }
  useEffect(() => () => window.clearTimeout(fingerTimer.current), [])

  const vars = { '--kbs-gap': `${gap}px`, ...(breite ? { '--kbs-w': `${breite}px` } : {}) } as CSSProperties

  return (
    <div
      className={`kb-sl${chips ? ' chips' : ''}${links ? ' l' : ''}${rechts ? ' r' : ''} ${className}`}
      style={{ ...vars, ...style }}
      role={label ? 'region' : undefined}
      aria-label={label}
      onMouseEnter={() => { pause.current.hover = true }}
      onMouseLeave={() => { pause.current.hover = false }}
      onFocus={() => { pause.current.fokus = true }}
      onBlur={() => { pause.current.fokus = false }}
      onPointerDown={(e) => { if (e.pointerType !== 'mouse') fingerAb() }}
      onPointerUp={(e) => { if (e.pointerType !== 'mouse') fingerAuf() }}
      onPointerCancel={fingerAuf}
      onTouchStart={fingerAb}
      onTouchEnd={fingerAuf}
    >
      <button type="button" className="kb-sl-pf l" aria-label={t('Geri kaydır')} tabIndex={links ? 0 : -1} aria-hidden={!links} onClick={() => schiebe(-1, true)}>
        <i className="ti ti-chevron-left" aria-hidden="true" />
      </button>
      <div ref={vp} className="kb-sl-vp">
        {Children.map(children, (c) => (c == null || c === false ? null : <div className="kb-sl-it" role={itemRole}>{c}</div>))}
      </div>
      <button type="button" className="kb-sl-pf r" aria-label={t('İleri kaydır')} tabIndex={rechts ? 0 : -1} aria-hidden={!rechts} onClick={() => schiebe(1, true)}>
        <i className="ti ti-chevron-right" aria-hidden="true" />
      </button>
    </div>
  )
}
