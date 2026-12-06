// ════════════════════════════════════════════════════════════════════════════
//  Haupt-Weiter-Knöpfe (Sammelliste 4, Punkt 8, Burak 06.12.2026: „alle derartige buttons gleicher ablauf“).
//
//  Eine Regel für die ganze App: Devam, Yayınla, Kaydet, Gönder, Kırp ve devam et, Teklif ver …
//   - rot mit weißer Schrift (CSS .kb-btn.kb-ileri in styles/kb.css),
//   - pulsiert sanft, sobald man weiter kann,
//   - grau, solange etwas fehlt – bleibt aber antippbar: der Klick springt zum ersten fehlenden
//     Feld und markiert es (statt stumm nichts zu tun),
//   - bei „Bewegung reduzieren“ ohne Animation.
//  Echte Sperre (disabled) nur, während gerade gespeichert/gesendet wird.
// ════════════════════════════════════════════════════════════════════════════
import type { MouseEvent } from 'react'

/** Element sichtbar machen, fokussieren und kurz rot markieren. */
export function eksikAlanaGit(el: HTMLElement | null | undefined): void {
  if (!el) return
  try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }) } catch { el.scrollIntoView() }
  const fokus = (el.matches('input,textarea,select,button,[tabindex]') ? el : el.querySelector('input,textarea,select,button')) as HTMLElement | null
  window.setTimeout(() => { try { fokus?.focus({ preventScroll: true }) } catch { /* alt */ } }, 250)
  el.classList.remove('kb-eksik-vurgu')
  void el.offsetWidth   // Animation neu starten
  el.classList.add('kb-eksik-vurgu')
  window.setTimeout(() => el.classList.remove('kb-eksik-vurgu'), 2000)
}

interface IleriOpt {
  /** Kann man weiter? (alle Pflichtangaben da) */
  hazir: boolean
  /** Aktion, wenn bereit */
  onClick: () => void
  /** Erstes fehlendes Feld (Element oder Funktion); ohne Angabe wird nur onEksik gerufen */
  eksik?: HTMLElement | null | (() => HTMLElement | null | undefined)
  /** Zusätzlich bei fehlenden Angaben (z. B. Fehlermarkierung setzen) */
  onEksik?: () => void
  /** Läuft gerade (Speichern/Senden) → echte Sperre */
  laeuft?: boolean
  /** Weitere Klassen (z. B. kb-btn-sm) */
  className?: string
}

/** Props für einen Haupt-Weiter-Knopf: <button type="button" {...ileriProps({...})}>…</button> */
export function ileriProps({ hazir, onClick, eksik, onEksik, laeuft, className = '' }: IleriOpt) {
  return {
    className: `kb-btn kb-btn-red kb-ileri${hazir ? '' : ' eksik'}${className ? ' ' + className : ''}`,
    'aria-disabled': !hazir || undefined,
    disabled: !!laeuft,
    onClick: (e: MouseEvent) => {
      if (laeuft) return
      if (hazir) { onClick(); return }
      e.preventDefault()
      onEksik?.()
      eksikAlanaGit(typeof eksik === 'function' ? eksik() : eksik)
    },
  }
}
