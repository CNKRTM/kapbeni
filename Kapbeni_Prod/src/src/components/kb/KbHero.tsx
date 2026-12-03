// ════════════════════════════════════════════════════════════════════════════
//  Hero-Slider der Startseite (Entwurf A): Ken Burns + Fortschrittsbalken,
//  Wischen am Handy, Pfeile ab 700 px. Daten: GET /api/slider (Tabelle hero_slider).
//
//  - Bild: gorsel_url aus der DB; fehlt es, das Kategorie-Foto aus public/hero/
//    bzw. public/kategori/ passend zum Slug im cta_link; sonst Verlauf aus
//    bg_renk_1/bg_renk_2 der DB.
//  - Slides mit Texten, die Buraks Regel widersprechen (güvence/güvenli,
//    „Cüzdanım Güvende“, Taksit = Zahlung über die Plattform, alte Marke
//    „Sattım Gitti“, unbelegte Größenangaben wie „Milyonlara ulaş“/„en büyük“), werden nicht gezeigt — die DB-Texte pflegt der Admin.
//  - „Hemen Al“ als Knopftext wird zu „İlanları gör“ (Hemen Al entfällt).
//  - Preis-Popup: das neueste echte İlan der Slide-Kategorie mit Foto, falls vorhanden.
//  - Stufe C3: Slides pflegt der Admin unter „Vitrin / Slider“. Hochgeladene Bilder gibt es in
//    zwei Zuschnitten (/uploads/slider/<x>.webp 21:9 und <x>_sm.webp 4:5 fürs Handy).
//    Musterinhalte (ornek) tragen das Etikett „Örnek“. Zeitraum und Begriffsfilter prüft auch der Server.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { ve, type Listing } from '../../api'
import { useKategoriAgac, hauptKategorie, KATEGORI_FOTO } from '../../data/kategoriAgac'
import { kleinUrl } from '../../lib/medya'
import { formatFiyat } from '../ProductCard'

interface ApiSlide {
  id: number
  baslik: string
  alt_baslik: string | null
  cta_text: string | null
  cta_link: string | null
  bg_renk_1: string | null
  bg_renk_2: string | null
  gorsel_url: string | null
  ornek?: boolean
}

const HERO_FOTO: Record<string, string> = Object.fromEntries(
  ['araba', 'emlak', 'diger-araclar', 'elektronik', 'ev-yasam', 'spor-outdoor'].map((s) => [s, `/hero/${s}.webp`]),
)
// Begriffe, die nicht auf die Startseite gehören (Burak 02.12.2026). Gleiche Liste wie
// api/src/lib/yasakliIfadeler.js — bei Änderungen beide Stellen anpassen.
const VERBOTEN = /g[üu]ven|c[üu]zdan|taksit|satt[ıi]m\s*gitti|milyon|en\s+b[üu]y[üu]k|hemen\s+al\b|[öo]deme|kargo\s+takib|treuhand|emanet\s+hesab|incelen|selfie|[öo]z[çc]ekim|en\s+iyi\s+fiyat|tasarruf/i
// Handy-Zuschnitt eines Vitrin-Bildes (nur eigene Uploads)
const sliderKlein = (u: string | null) => (u && /^\/uploads\/slider\/slider_\d+_\d+\.webp$/.test(u) ? u.replace(/\.webp$/, '_sm.webp') : null)

interface Props {
  listings: Listing[]
  onKategori: (slug: string) => void
  onIlanVer: () => void
  onIlan: (l: Listing) => void
  onIlanlar: () => void
}

export default function KbHero({ listings, onKategori, onIlanVer, onIlan, onIlanlar }: Props) {
  const [slides, setSlides] = useState<ApiSlide[] | null>(null)
  const [cur, setCur] = useState(0)
  const { kategoriler } = useKategoriAgac()
  const sx = useRef<number | null>(null)
  // v1.60: Auto-Weiter pausiert, solange Maus/Fokus/Finger auf dem Slider liegt — vorher wechselte das
  // Slide mitten im Zielen, und der Klick auf „İlanları gör“ / „+ İlan ver“ ging ins Leere.
  const [pause, setPause] = useState(false)
  const touchT = useRef<number | undefined>(undefined)

  useEffect(() => {
    ve.get<ApiSlide[]>('/slider')
      .then((d) => setSlides(Array.isArray(d) ? d : []))
      .catch(() => setSlides([]))
  }, [])

  const sichtbar = useMemo(
    () => (slides || []).filter((s) => !VERBOTEN.test(`${s.baslik} ${s.alt_baslik || ''} ${s.cta_text || ''}`)),
    [slides],
  )
  const n = sichtbar.length

  // Automatisch weiter alle 6 s (Balken läuft per CSS synchron)
  useEffect(() => {
    if (n < 2 || pause) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = window.setTimeout(() => setCur((c) => (c + 1) % n), 6000)
    return () => window.clearTimeout(t)
  }, [cur, n, pause])
  useEffect(() => () => window.clearTimeout(touchT.current), [])

  if (slides === null) return <div className="kb-slider" aria-busy="true" />
  if (!n) return null

  const go = (k: number) => setCur(((k % n) + n) % n)

  return (
    <div
      className={`kb-slider${pause ? ' pausiert' : ''}`}
      onMouseEnter={() => setPause(true)}
      onMouseLeave={() => setPause(false)}
      onFocus={() => setPause(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPause(false) }}
      onTouchStart={(e) => { sx.current = e.touches[0].clientX; setPause(true); window.clearTimeout(touchT.current) }}
      onTouchEnd={(e) => {
        // nach dem Loslassen noch 8 s stehen lassen, dann weiter
        touchT.current = window.setTimeout(() => setPause(false), 8000)
        if (sx.current === null) return
        const dx = e.changedTouches[0].clientX - sx.current
        if (Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1))
        sx.current = null
      }}
    >
      {sichtbar.map((s, k) => {
        const m = (s.cta_link || '').match(/\/kategori\/([a-z0-9-]+)/)
        const slug = m ? m[1] : null
        const haupt = hauptKategorie(kategoriler, slug)
        const foto = s.gorsel_url || (slug && (HERO_FOTO[slug] || KATEGORI_FOTO[slug])) || null
        const ilanVer = /\/ilan-ver/.test(s.cta_link || '')
        const ctaText = !s.cta_text || /hemen al/i.test(s.cta_text) ? 'İlanları gör' : s.cta_text
        const cta = () => (ilanVer ? onIlanVer() : slug ? onKategori(slug) : onIlanlar())
        const klein = sliderKlein(s.gorsel_url)
        const pop = haupt
          ? listings.find((l) => l.image && hauptKategorie(kategoriler, l.categorySlug)?.id === haupt.id)
          : undefined
        return (
          <div
            key={s.id}
            className={`kb-slide${k === cur ? ' on' : ''}${foto ? '' : ' verlauf'}`}
            style={foto ? undefined : { background: `linear-gradient(135deg, ${s.bg_renk_1 || '#B61722'}, ${s.bg_renk_2 || '#E53935'})` }}
            aria-hidden={k !== cur}
          >
            {foto && (klein ? (
              <picture>
                <source media="(min-width: 700px)" srcSet={foto} />
                <img src={klein} alt="" loading={k ? 'lazy' : 'eager'} />
              </picture>
            ) : <img src={foto} alt="" loading={k ? 'lazy' : 'eager'} />)}
            {pop && (
              <button type="button" className="kb-price-pop" tabIndex={k === cur ? 0 : -1} onClick={() => onIlan(pop)}>
                <img src={kleinUrl(pop.image) || pop.image} alt="" />
                <span><small>{pop.title}</small><b>{formatFiyat(pop.price)}</b></span>
              </button>
            )}
            <div className="kb-cap">
              <span className="kb-eyebrow" style={{ color: '#fff' }}>
                {haupt?.label || 'Kap Beni'}
                {s.ornek && <span className="kb-ornek">Örnek</span>}
              </span>
              <h1>{s.baslik}</h1>
              {s.alt_baslik ? <p>{s.alt_baslik}</p> : <p />}
              <div className="row">
                <button type="button" className="kb-btn kb-btn-red" tabIndex={k === cur ? 0 : -1} onClick={cta}>{ctaText} →</button>
                {!ilanVer && (
                  <button type="button" className="kb-btn kb-btn-white" tabIndex={k === cur ? 0 : -1} onClick={onIlanVer}>+ İlan ver</button>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {n > 1 && (
        <>
          <div className="kb-dots">
            {sichtbar.map((s, k) => (
              <button key={`${s.id}-${k === cur ? `${cur}-${pause ? 'p' : 'l'}` : 'x'}`} type="button" className={k === cur ? 'on' : ''} aria-label={`Slayt ${k + 1}`} onClick={() => go(k)}>
                <i />
              </button>
            ))}
          </div>
          <div className="kb-arrows">
            <button type="button" aria-label="Önceki" onClick={() => go(cur - 1)}>‹</button>
            <button type="button" aria-label="Sonraki" onClick={() => go(cur + 1)}>›</button>
          </div>
        </>
      )}
    </div>
  )
}
