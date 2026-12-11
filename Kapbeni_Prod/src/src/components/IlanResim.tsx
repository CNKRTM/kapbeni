// ════════════════════════════════════════════════════════════════════════════
//  Inseratsbild mit zwei Groessen (Auftragssammlung I, v1.27).
//
//  Eigene Bilder liegen als _lg (1200 px) und _sm (480 px) vor. Die kleine
//  Variante folgt einer Namensregel (lib/medya.ts, identisch zu
//  api/src/lib/bild.js kleinUrl). Der Browser waehlt ueber srcset/sizes; fehlt
//  die kleine Datei doch einmal, faellt das Bild auf die grosse zurueck.
//  Fehlt jedes Bild oder laedt keines, steht statt eines kaputten Symbols
//  „Medya işleniyor…" (Auftragssammlung J).
//  Solange das Bild lädt, pulsiert an seiner Stelle eine graue Fläche (Burak 06.12.2026).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { kleinUrl } from '../lib/medya'
import { t } from '../lib/dil'

interface Props {
  url?: string | null
  alt?: string
  sizes: string
  className?: string
  style?: React.CSSProperties
  /** nur fuer Detail/Lightbox: immer die grosse Datei */
  gross?: boolean
}

export function MedyaIsleniyor({ className = '', style, klein = false }: { className?: string; style?: React.CSSProperties; klein?: boolean }) {
  return (
    <div className={`w-full h-full flex flex-col items-center justify-center gap-1 bg-gray-100 text-gray-400 ${className}`} style={style}>
      <i className={`ti ti-photo-cog ${klein ? 'text-lg' : 'text-3xl'}`} />
      {!klein && <span className="text-[11px] font-semibold">{t('Medya işleniyor…')}</span>}
    </div>
  )
}

/** Fix 16 (E2E3): Hochformat-Fotos nicht beschneiden – beim Laden Klasse kb-hoch setzen (CSS: contain auf
 *  weichem Hintergrund statt cover). Auch für einfache <img> nutzbar (Detail-Galerie). */
export function hochformatMarkieren(e: React.SyntheticEvent<HTMLImageElement>) {
  const i = e.currentTarget
  if (i.naturalWidth > 0) i.classList.toggle('kb-hoch', i.naturalHeight > i.naturalWidth * 1.1)
}

export default function IlanResim({ url, alt = '', sizes, className, style, gross = false }: Props) {
  const [stufe, setStufe] = useState(0)   // 0 = srcset, 1 = nur gross, 2 = nichts ladbar
  const [da, setDa] = useState(false)     // Bild fertig geladen
  const [hoch, setHoch] = useState(false) // Fix 16: Hochformat → contain
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => { setDa(false); setHoch(false) }, [url])
  // aus dem Cache: schon fertig, bevor onLoad angehängt war
  useEffect(() => { const i = ref.current; if (i && i.complete && i.naturalWidth > 0) { setDa(true); setHoch(i.naturalHeight > i.naturalWidth * 1.1) } }, [url, stufe])
  if (!url || stufe === 2) return <MedyaIsleniyor klein={!!style && Number(style.height) < 90} />
  const k = gross ? null : kleinUrl(url)
  const mitSet = !!k && stufe === 0
  return (
    <img
      src={mitSet ? k! : url}
      srcSet={mitSet ? `${k} 480w, ${url} 1200w` : undefined}
      sizes={mitSet ? sizes : undefined}
      alt={alt}
      loading="lazy"
      decoding="async"
      ref={ref}
      className={`${className || ''}${da ? '' : ' kb-img-lade'}${hoch ? ' kb-hoch' : ''}`}
      style={style}
      onLoad={(e) => { setDa(true); const i = e.currentTarget; setHoch(i.naturalWidth > 0 && i.naturalHeight > i.naturalWidth * 1.1) }}
      onError={() => setStufe(mitSet ? 1 : 2)}
    />
  )
}
