// Steuerung der Werbeslider auf der Startseite (Cankartım „ck“, Compendus Security „cg“)
/** Steuert den Slider direkt am DOM (React schreibt diese Klassen/Attribute danach nicht mehr). Der Zeitbalken des aktiven Reiters ist die Uhr. */
export function werbeSliderBaslat(kok: HTMLElement, k: 'ck' | 'cg', durdur: string, oynat: string): () => void {
  const ac = new AbortController(), o = { signal: ac.signal }
  const s = [...kok.querySelectorAll<HTMLElement>(`.${k}-s`)], r = [...kok.querySelectorAll<HTMLElement>(`.${k}-tabs button`)], p = kok.querySelector<HTMLButtonElement>(`.${k}-p`)!
  const maus = matchMedia('(hover:hover)')
  let nr = 0, elle = false, x0 = 0, gewischt = false
  const lade = (i: number) => s[(i + s.length) % s.length].querySelectorAll<HTMLImageElement>('[data-src]').forEach((b) => { b.src = b.dataset.src!; b.removeAttribute('data-src') })
  const git = (i: number) => {
    nr = (i + s.length) % s.length; lade(nr); lade(nr + 1)
    s.forEach((e, j) => { e.classList.toggle('an', j === nr); if (j === nr) e.removeAttribute('aria-hidden'); else e.setAttribute('aria-hidden', 'true') })
    r.forEach((e, j) => { if (j === nr) e.setAttribute('aria-current', 'true'); else e.removeAttribute('aria-current') })
    siegel()
  }
  // Siegel (nur Compendus Security) beim Themenwechsel neu einlaufen lassen
  const siegel = () => s[nr].querySelectorAll('svg.cs2').forEach((v) => { v.classList.remove('go'); void v.getBoundingClientRect(); v.classList.add('go') })
  const halt = () => { kok.classList.toggle('halt', elle || (maus.matches && kok.matches(':hover')) || !!kok.querySelector(':focus-visible')) }
  kok.addEventListener('animationend', (e) => { if (e.animationName === `${k}-zeit`) git(nr + 1) }, o)
  r.forEach((e, j) => e.addEventListener('click', () => git(j), o))
  p.addEventListener('click', () => { elle = !elle; p.setAttribute('aria-label', elle ? oynat : durdur); p.firstElementChild!.className = 'ti ti-player-' + (elle ? 'play' : 'pause'); halt() }, o)
  for (const typ of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) kok.addEventListener(typ, () => setTimeout(halt), o)
  kok.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; gewischt = false }, { signal: ac.signal, passive: true })
  kok.addEventListener('touchend', (e) => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 45) { gewischt = true; git(nr + (d < 0 ? 1 : -1)) } }, o)
  kok.addEventListener('click', (e) => { if (gewischt) { e.preventDefault(); gewischt = false } }, { signal: ac.signal, capture: true })
  p.hidden = matchMedia('(prefers-reduced-motion:reduce)').matches
  const bild = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { lade(nr); lade(nr + 1); bild.disconnect() } }, { rootMargin: '500px' })
  const sicht = new IntersectionObserver((e) => { kok.classList.toggle('weg', e[e.length - 1].intersectionRatio < 0.35) }, { threshold: [0, 0.35] })
  bild.observe(kok); sicht.observe(kok); kok.classList.add('laeuft', 'weg')
  return () => { ac.abort(); bild.disconnect(); sicht.disconnect(); kok.classList.remove('laeuft', 'weg', 'halt') }
}
