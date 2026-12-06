// ════════════════════════════════════════════════════════════════════════════
//  Bild zuschneiden (v1.60, Burak 03.12.2026): Logo / Profilbild per Kamera oder Galerie,
//  Pfeile bewegen das Bild in Pfeilrichtung,
//  Ausschnitt verschieben (Ziehen mit Finger/Maus oder Pfeiltasten ↑↓←→) und zoomen
//  (+/−, Schieberegler, zwei Finger, Mausrad). Ergebnis: quadratisches Bild 800×800 als Blob.
//  Kein Fremdpaket: Anzeige per CSS-Transform, Ausgabe per <canvas>.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t } from '../../lib/dil'

const RAHMEN = 260          // sichtbarer Ausschnitt (px, quadratisch)
const AUSGABE = 800         // Kantenlänge des Ergebnisses
const SCHRITT = 12          // Verschieben je Pfeil-Klick (px)
const ZMAX = 4

interface Props {
  /** Liefert das zugeschnittene Bild; Fehler als Promise-Ablehnung (Text wird angezeigt). */
  onKaydet: (blob: Blob) => Promise<void>
  onVazgec: () => void
  rund?: boolean
}

export default function GorselKirp({ onKaydet, onVazgec, rund = false }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })   // Verschiebung der Bildmitte gegen die Rahmenmitte (px)
  const [hata, setHata] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const zeiger = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d: number; z: number } | null>(null)

  useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src])

  // Grundmaßstab: Bild füllt den Rahmen (kürzere Seite = Rahmen)
  const basis = nat ? RAHMEN / Math.min(nat.w, nat.h) : 1
  const breite = nat ? nat.w * basis * zoom : 0
  const hoehe = nat ? nat.h * basis * zoom : 0
  // Bild darf den Rahmen nie freigeben → Verschiebung begrenzen
  const klemmen = (p: { x: number; y: number }, z = zoom) => {
    if (!nat) return p
    const mx = Math.max(0, (nat.w * basis * z - RAHMEN) / 2)
    const my = Math.max(0, (nat.h * basis * z - RAHMEN) / 2)
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) }
  }
  const zoomSetzen = (z: number) => {
    const neu = Math.min(ZMAX, Math.max(1, Math.round(z * 100) / 100))
    setZoom(neu); setPos((p) => klemmen(p, neu))
  }
  const schieben = (dx: number, dy: number) => setPos((p) => klemmen({ x: p.x + dx, y: p.y + dy }))

  const dateiGewaehlt = (f: File | undefined) => {
    setHata('')
    if (!f) return
    if (!/^image\//.test(f.type)) { setHata(t('Lütfen bir görsel seçin (JPG, PNG, WebP).')); return }
    if (f.size > 15 * 1024 * 1024) { setHata(t('Görsel en fazla 15 MB olabilir.')); return }
    if (src) URL.revokeObjectURL(src)
    setNat(null); setZoom(1); setPos({ x: 0, y: 0 })
    setSrc(URL.createObjectURL(f))
  }

  const kaydet = async () => {
    const img = imgRef.current
    if (!img || !nat) return
    setLaeuft(true); setHata('')
    try {
      const c = document.createElement('canvas')
      c.width = AUSGABE; c.height = AUSGABE
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, AUSGABE, AUSGABE)
      // Rahmen in Bildkoordinaten zurückrechnen
      const s = basis * zoom                       // Bild-px → Anzeige-px
      const sx = nat.w / 2 - (RAHMEN / 2 + pos.x) / s
      const sy = nat.h / 2 - (RAHMEN / 2 + pos.y) / s
      ctx.drawImage(img, sx, sy, RAHMEN / s, RAHMEN / s, 0, 0, AUSGABE, AUSGABE)
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9))
      if (!blob) throw new Error(t('Görsel hazırlanamadı.'))
      await onKaydet(blob)
    } catch (e: any) { setHata(e?.message || t('Görsel kaydedilemedi.')) }
    finally { setLaeuft(false) }
  }

  // Ziehen / Zwei-Finger-Zoom über Pointer-Events (Maus, Finger, Stift)
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (zeiger.current.size === 2) {
      const [a, b] = [...zeiger.current.values()]
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }
    }
  }
  const move = (e: React.PointerEvent) => {
    const alt = zeiger.current.get(e.pointerId)
    if (!alt) return
    zeiger.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (zeiger.current.size === 2 && pinch.current) {
      const [a, b] = [...zeiger.current.values()]
      zoomSetzen(pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d))
    } else if (zeiger.current.size === 1) schieben(e.clientX - alt.x, e.clientY - alt.y)
  }
  const up = (e: React.PointerEvent) => {
    zeiger.current.delete(e.pointerId)
    if (zeiger.current.size < 2) pinch.current = null
  }
  const taste = (e: React.KeyboardEvent) => {
    const m: Record<string, [number, number]> = { ArrowLeft: [-SCHRITT, 0], ArrowRight: [SCHRITT, 0], ArrowUp: [0, -SCHRITT], ArrowDown: [0, SCHRITT] }
    if (m[e.key]) { e.preventDefault(); schieben(...m[e.key]) }
    else if (e.key === '+' || e.key === '=') zoomSetzen(zoom + 0.1)
    else if (e.key === '-') zoomSetzen(zoom - 0.1)
  }

  return (
    <div className="kb-kirp">
      {!src && (
        <div className="kb-kirp-sec">
          {/* capture öffnet am Handy direkt die Kamera; ohne capture kommt die Galerie/Dateiauswahl */}
          <label className="kb-btn kb-btn-ghost">
            <i className="ti ti-camera" /> {t('Fotoğraf çek')}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => dateiGewaehlt(e.target.files?.[0])} />
          </label>
          <label className="kb-btn kb-btn-ghost">
            <i className="ti ti-photo" /> {t('Galeriden seç')}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => dateiGewaehlt(e.target.files?.[0])} />
          </label>
        </div>
      )}
      {src && (
        <>
          <div
            className={`kb-kirp-rahmen${rund ? ' rund' : ''}`}
            style={{ width: RAHMEN, height: RAHMEN }}
            tabIndex={0}
            role="img"
            aria-label={t('Kırpma alanı: sürükleyerek veya ok tuşlarıyla kaydırın')}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onWheel={(e) => zoomSetzen(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
            onKeyDown={taste}
          >
            <img
              ref={imgRef} src={src} alt="" draggable={false}
              onLoad={(e) => { const i = e.currentTarget; setNat({ w: i.naturalWidth, h: i.naturalHeight }) }}
              style={nat ? { width: breite, height: hoehe, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` } : { opacity: 0 }}
            />
          </div>
          <div className="kb-kirp-kontrol">
            <div className="kb-kirp-pfeile" aria-label={t('Kaydır')}>
              <button type="button" className="u" aria-label={t('Yukarı')} onClick={() => schieben(0, -SCHRITT)}><i className="ti ti-arrow-up" /></button>
              <button type="button" className="l" aria-label={t('Sola')} onClick={() => schieben(-SCHRITT, 0)}><i className="ti ti-arrow-left" /></button>
              <button type="button" className="m" aria-label={t('Ortala')} onClick={() => setPos({ x: 0, y: 0 })}><i className="ti ti-focus-centered" /></button>
              <button type="button" className="r" aria-label={t('Sağa')} onClick={() => schieben(SCHRITT, 0)}><i className="ti ti-arrow-right" /></button>
              <button type="button" className="d" aria-label={t('Aşağı')} onClick={() => schieben(0, SCHRITT)}><i className="ti ti-arrow-down" /></button>
            </div>
            <div className="kb-kirp-zoom">
              <button type="button" aria-label={t('Uzaklaştır')} onClick={() => zoomSetzen(zoom - 0.2)} disabled={zoom <= 1}><i className="ti ti-zoom-out" /></button>
              <input type="range" min={1} max={ZMAX} step={0.01} value={zoom} aria-label={t('Yakınlaştırma')} onChange={(e) => zoomSetzen(+e.target.value)} />
              <button type="button" aria-label={t('Yakınlaştır')} onClick={() => zoomSetzen(zoom + 0.2)} disabled={zoom >= ZMAX}><i className="ti ti-zoom-in" /></button>
            </div>
          </div>
          <p className="kb-f-hint" style={{ textAlign: 'center' }}>{t('Sürükleyin veya okları kullanın; iki parmakla da yakınlaştırabilirsiniz.')}</p>
        </>
      )}
      {hata && <div className="kb-au-hata" role="alert">{hata}</div>}
      <div className="kb-kirp-knoepfe">
        <button type="button" className="kb-btn kb-btn-ghost" onClick={src ? () => { setSrc(null); setNat(null) } : onVazgec}>{src ? t('Başka görsel') : t('Vazgeç')}</button>
        {src && <button type="button" className="kb-btn kb-btn-red kb-ileri" disabled={!nat || laeuft} onClick={kaydet}>{laeuft ? t('Kaydediliyor…') : t('Kaydet')}</button>}
      </div>
    </div>
  )
}
