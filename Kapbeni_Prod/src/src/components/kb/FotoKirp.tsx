// ════════════════════════════════════════════════════════════════════════════
//  Foto zuschneiden (Burak 06.12.2026): Bild im Rahmen mit dem Daumen verschieben,
//  mit zwei Fingern / Mausrad / Regler / +− zoomen.
//  Fix-Paket 8a (K1, 10.12.2026): Standard ist „Orijinal“ – der Rahmen hat das Seitenverhältnis
//  des Fotos, zuerst ist also das VOLLSTÄNDIGE Bild zu sehen, nichts wird vorab beschnitten.
//  Feste Verhältnisse (4:3 wie die İlan-Karte, 1:1, 3:4) nur auf Wunsch über die Chips.
//  Unverändert übernommen (Orijinal, kein Zoom/Versatz) = Originaldatei ohne Neukodierung.
//  Ergebnis ist ein neues JPEG (Datei), das Original wird nicht verändert.
//  Läuft komplett im Gerät (Canvas), nichts geht an einen Server.
// ════════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../../lib/dil'
import { useGeriKapat } from '../../lib/geriTusu'

type OranArt = 'orijinal' | '4:3' | '1:1' | '3:4'
const ORANLAR: { art: OranArt; wert: number | null; etiket: string }[] = [
  { art: 'orijinal', wert: null, etiket: 'Orijinal' },
  { art: '4:3', wert: 4 / 3, etiket: '4:3' },
  { art: '1:1', wert: 1, etiket: 'Kare' },
  { art: '3:4', wert: 3 / 4, etiket: '3:4' },
]
const ZOOM_MAX = 4
const AUSGABE_MAX = 2000 // längste Kante des Ergebnisses in px

type Lage = { s: number; x: number; y: number } // s = Faktor auf die Mindestgröße, x/y = Versatz der Bildmitte in px

export default function FotoKirp({ datei, onFertig, onAbbruch }: { datei: File; onFertig: (f: File) => void; onAbbruch: () => void }) {
  const [url, setUrl] = useState('')
  const [bild, setBild] = useState<{ w: number; h: number } | null>(null)
  const [platz, setPlatz] = useState({ w: 320, h: 400 })   // verfügbarer Platz in der Bühne
  const [oranArt, setOranArt] = useState<OranArt>('orijinal')
  const [lage, setLage] = useState<Lage>({ s: 1, x: 0, y: 0 })
  const [hata, setHata] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const buehne = useRef<HTMLDivElement>(null)
  const zeiger = useRef(new Map<number, { x: number; y: number }>())
  const geste = useRef<{ lage: Lage; abstand: number; mitte: { x: number; y: number } } | null>(null)

  const zurueck = useGeriKapat(true, onAbbruch)

  useEffect(() => {
    const u = URL.createObjectURL(datei)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [datei])
  // YZ-Test Y4: lädt das Bild nicht (weder load noch error), nach 10 s Meldung statt leerer Bühne
  useEffect(() => {
    if (bild) return
    const z = window.setTimeout(() => setHata((h) => h || t('Fotoğraf açılamadı. Başka bir fotoğraf seç.')), 10000)
    return () => window.clearTimeout(z)
  }, [bild])

  // Verfügbaren Platz messen; der Rahmen ergibt sich daraus und aus dem gewählten Verhältnis
  useEffect(() => {
    const messen = () => {
      const el = buehne.current
      if (!el) return
      setPlatz({ w: Math.max(120, Math.min(el.clientWidth - 24, 640)), h: Math.max(120, el.clientHeight - 24) })
    }
    messen()
    window.addEventListener('resize', messen)
    return () => window.removeEventListener('resize', messen)
  }, [])

  // Seitenverhältnis: Orijinal = das des Fotos (vor dem Laden vorläufig 4:3)
  const oran = useMemo(() => {
    const fest = ORANLAR.find((o) => o.art === oranArt)?.wert
    if (fest) return fest
    return bild && bild.w > 0 && bild.h > 0 ? bild.w / bild.h : 4 / 3
  }, [oranArt, bild])
  const rahmen = useMemo(() => {
    const w = Math.min(platz.w, platz.h * oran)
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(w / oran)) }
  }, [platz, oran])
  const oranWaehlen = (a: OranArt) => { setOranArt(a); setLage({ s: 1, x: 0, y: 0 }) }
  // Nichts verändert → Originaldatei weitergeben (keine Neukodierung, volle Auflösung)
  const unveraendert = oranArt === 'orijinal' && lage.s <= 1.001 && Math.abs(lage.x) < 0.5 && Math.abs(lage.y) < 0.5

  // Mindestmaßstab: Bild füllt den Rahmen ganz aus
  const basis = bild ? Math.max(rahmen.w / bild.w, rahmen.h / bild.h) : 1

  // Versatz begrenzen, damit nie eine leere Fläche im Rahmen entsteht
  const begrenzen = useCallback((l: Lage): Lage => {
    if (!bild) return l
    const s = Math.min(ZOOM_MAX, Math.max(1, l.s))
    const w = bild.w * basis * s, h = bild.h * basis * s
    const mx = Math.max(0, (w - rahmen.w) / 2), my = Math.max(0, (h - rahmen.h) / 2)
    return { s, x: Math.min(mx, Math.max(-mx, l.x)), y: Math.min(my, Math.max(-my, l.y)) }
  }, [bild, basis, rahmen])

  useEffect(() => { setLage((l) => begrenzen(l)) }, [begrenzen])

  const zoomAuf = (s: number) => setLage((l) => begrenzen({ ...l, x: l.x * (s / l.s), y: l.y * (s / l.s), s }))

  const runter = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    gesteStarten()
  }
  const gesteStarten = () => {
    const p = [...zeiger.current.values()]
    if (!p.length) { geste.current = null; return }
    const mitte = p.length > 1 ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : p[0]
    const abstand = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0
    geste.current = { lage, abstand, mitte }
  }
  const bewegen = (e: React.PointerEvent) => {
    if (!zeiger.current.has(e.pointerId) || !geste.current) return
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const p = [...zeiger.current.values()]
    const g = geste.current
    const mitte = p.length > 1 ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : p[0]
    let s = g.lage.s
    if (p.length > 1 && g.abstand > 0) s = g.lage.s * (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / g.abstand)
    s = Math.min(ZOOM_MAX, Math.max(1, s))
    const f = s / g.lage.s
    setLage(begrenzen({ s, x: g.lage.x * f + (mitte.x - g.mitte.x), y: g.lage.y * f + (mitte.y - g.mitte.y) }))
  }
  const hoch = (e: React.PointerEvent) => {
    zeiger.current.delete(e.pointerId)
    gesteStarten()
  }

  const rad = (e: React.WheelEvent) => zoomAuf(lage.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1))

  const fertig = async () => {
    const img = imgRef.current
    if (!img || !bild) return
    if (unveraendert) { onFertig(datei); return }
    setLaeuft(true)
    try {
      const m = basis * lage.s // px im Rahmen je Bildpixel
      const sw = rahmen.w / m, sh = rahmen.h / m
      const sx = bild.w / 2 - (rahmen.w / 2 + lage.x) / m
      const sy = bild.h / 2 - (rahmen.h / 2 + lage.y) / m
      const k = Math.min(1, AUSGABE_MAX / Math.max(sw, sh))
      const c = document.createElement('canvas')
      c.width = Math.round(sw * k); c.height = Math.round(sh * k)
      const ctx = c.getContext('2d')
      if (!ctx) throw new Error('canvas')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height)
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))
      if (!blob) throw new Error('blob')
      const name = (datei.name || 'foto').replace(/\.[^.]+$/, '') + '-kirp.jpg'
      onFertig(new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() }))
    } catch {
      setHata(t('Fotoğraf hazırlanamadı. Lütfen tekrar dene.'))
      setLaeuft(false)
    }
  }

  const w = bild ? bild.w * basis * lage.s : 0, h = bild ? bild.h * basis * lage.s : 0

  return createPortal(
    <div className="kb-kirp" role="dialog" aria-modal="true" aria-label={t('Fotoğrafı ayarla')}>
      <div className="kb-kirp-kopf">
        <button type="button" className="kb-kirp-txt" onClick={zurueck} disabled={laeuft}>{t('Vazgeç')}</button>
        <b>{t('Fotoğrafı ayarla')}</b>
        <span style={{ width: 64 }} />
      </div>
      <div ref={buehne} className="kb-kirp-buehne" onPointerDown={runter} onPointerMove={bewegen} onPointerUp={hoch} onPointerCancel={hoch} onWheel={rad}>
        <div className="kb-kirp-rahmen" style={{ width: rahmen.w, height: rahmen.h }}>
          {url && (
            <img ref={imgRef} src={url} alt="" draggable={false}
              onLoad={(e) => { const i = e.currentTarget; setBild({ w: i.naturalWidth, h: i.naturalHeight }) }}
              onError={() => setHata(t('Fotoğraf açılamadı. Başka bir fotoğraf seç.'))}
              style={{ width: w || undefined, height: h || undefined, transform: `translate(calc(-50% + ${lage.x}px), calc(-50% + ${lage.y}px))`, visibility: bild ? 'visible' : 'hidden' }} />
          )}
          <i className="kb-kirp-gitter" aria-hidden="true" />
        </div>
      </div>
      <div className="kb-kirp-fuss">
        <div role="radiogroup" aria-label={t('Kırpma oranı')} style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {ORANLAR.map((o) => (
            <button key={o.art} type="button" role="radio" aria-checked={oranArt === o.art} disabled={laeuft}
              onClick={() => oranWaehlen(o.art)}
              style={{ minHeight: 36, padding: '0 14px', borderRadius: 999, fontSize: 13, fontWeight: 700, color: '#fff',
                background: oranArt === o.art ? 'var(--red)' : 'rgba(255,255,255,.12)' }}>
              {o.art === '4:3' || o.art === '3:4' ? <bdi dir="ltr">{o.etiket}</bdi> : t(o.etiket)}
            </button>
          ))}
        </div>
        <p>{hata || t('Parmağınla kaydır, iki parmakla yakınlaştır veya uzaklaştır.')}</p>
        <div className="kb-kirp-zoom">
          <button type="button" aria-label={t('Uzaklaştır')} onClick={() => zoomAuf(lage.s / 1.25)}><i className="ti ti-zoom-out" /></button>
          <input type="range" min={1} max={ZOOM_MAX} step={0.01} value={lage.s} aria-label={t('Yakınlaştırma')} onChange={(e) => zoomAuf(Number(e.target.value))} />
          <button type="button" aria-label={t('Yakınlaştır')} onClick={() => zoomAuf(lage.s * 1.25)}><i className="ti ti-zoom-in" /></button>
        </div>
        <button type="button" className={`kb-btn kb-btn-red kb-ileri${bild ? '' : ' eksik'}`} style={{ width: '100%' }} onClick={fertig} disabled={!bild || laeuft}>
          {laeuft ? t('Fotoğraf hazırlanıyor…') : unveraendert ? t('Devam et') : t('Kırp ve devam et')}
        </button>
      </div>
    </div>,
    document.body,
  )
}
