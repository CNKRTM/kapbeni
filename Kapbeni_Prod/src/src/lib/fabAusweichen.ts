// ════════════════════════════════════════════════════════════════════════════
//  Schwebende Knöpfe (Chatbot, Nach oben) weichen aus – Stufe E-Fix (02.12.2026).
//
//  Review 09-e #3/#4: Der rechte Süper-Pfeil lag unter dem Nach-oben-Knopf (zwei rote
//  Kreise übereinander), am Handy verdeckten beide Knöpfe „Tümünü Gör →“, den
//  Plattform-Hinweis im Footer und Kartenteile. Regeln:
//   - Überall: Ein Knopf, der einen Slider-Pfeil, „Tümünü Gör“, das Cookie-Banner oder ein
//     Element mit .kb-fab-meiden überdeckt, blendet sich aus, solange die Überdeckung besteht.
//   - Handy (< 900 px): Beim Scrollen nach unten ausblenden, beim Scrollen nach oben wieder
//     zeigen; am Seitenende (Footer-Hinweis) ausgeblendet lassen.
//  Knöpfe tragen die Klasse .kb-fab; data-fest="1" (z. B. offener Chatbot = Schließen-Knopf)
//  wird nie ausgeblendet. Ausblenden = Klasse .weg (CSS in kb.css, Block „Stufe E-Fix“).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect } from 'react'

const HINDERNIS = '.kb-sl-pf, .kb-arrows button, .kb-link, .kb-cookie, .kb-fab-meiden'

function sichtbar(el: Element): DOMRect | null {
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return null
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.3) return null
  return r
}

const schneidet = (a: DOMRect, b: DOMRect, rand = 6) =>
  a.left - rand < b.right && a.right + rand > b.left && a.top - rand < b.bottom && a.bottom + rand > b.top

export function useFabAusweichen() {
  useEffect(() => {
    let letztesY = scrollY
    let runterVersteckt = false
    let rahmen = 0

    const pruefe = () => {
      rahmen = 0
      const handy = innerWidth < 900
      const y = scrollY
      if (handy) {
        if (y > letztesY + 6 && y > 120) runterVersteckt = true
        else if (y < letztesY - 6) runterVersteckt = false
        if (y < 120) runterVersteckt = false
      } else runterVersteckt = false
      if (Math.abs(y - letztesY) > 6) letztesY = y
      const amEnde = handy && y + innerHeight > document.documentElement.scrollHeight - 140
      const hindernisse = [...document.querySelectorAll(HINDERNIS)]
        .map(sichtbar).filter((r): r is DOMRect => !!r)
      document.querySelectorAll<HTMLElement>('.kb-fab').forEach((fab) => {
        if (fab.dataset.fest === '1') { fab.classList.remove('weg'); return }
        // eigene Lage ohne Ausblend-Skalierung messen
        const r = fab.getBoundingClientRect()
        const mitte = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }
        const g = Math.max(r.width, r.height, 44) / 2
        const box = new DOMRect(mitte.x - g, mitte.y - g, g * 2, g * 2)
        const weg = runterVersteckt || amEnde || hindernisse.some((h) => schneidet(box, h))
        fab.classList.toggle('weg', weg)
      })
    }
    const plane = () => { if (!rahmen) rahmen = requestAnimationFrame(pruefe) }
    addEventListener('scroll', plane, { passive: true })
    addEventListener('resize', plane)
    // Slider-Pfeile erscheinen/verschwinden auch ohne Scrollen (Auto-Slide, Nachladen)
    const t = window.setInterval(plane, 700)
    plane()
    return () => {
      removeEventListener('scroll', plane)
      removeEventListener('resize', plane)
      window.clearInterval(t)
      if (rahmen) cancelAnimationFrame(rahmen)
    }
  }, [])
}
