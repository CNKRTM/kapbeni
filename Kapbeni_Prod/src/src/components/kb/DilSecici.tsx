// ════════════════════════════════════════════════════════════════════════════
//  Sprachwähler (Sammelliste 3, Punkt 4): Flagge + Sprachname in der eigenen Sprache.
//  Flaggen: flag-icons (MIT, public/vendor/flags/, LICENSE dort). Die Wahl wird gespeichert
//  und hat Vorrang vor der Browser-/Handysprache (lib/dil.ts → dilSec stellt sofort um, ohne Neuladen;
//  Sammelliste 4 P19). Während die Sprachdateien laden, dreht ein Kreis am Wähler.
//  Varianten: `tam` (Flagge + Name, Footer/Ayarlar), `kompakt` (Flagge + Kürzel, Navbar).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { DILLER, aktifDil, dilSec, t } from '../../lib/dil'

export function Bayrak({ kod, boy = 16 }: { kod: string; boy?: number }) {
  return <img className="kb-bayrak" src={`/vendor/flags/${kod}.svg`} alt="" width={Math.round(boy * 4 / 3)} height={boy} aria-hidden="true" />
}

export default function DilSecici({ varyant = 'tam', yukari = false }: { varyant?: 'tam' | 'kompakt'; yukari?: boolean }) {
  const [acik, setAcik] = useState(false)
  const [laedt, setLaedt] = useState(false)
  // Lage der Liste: am Knopf ausgerichtet, aber nie aus dem Bildschirm (Handy-Footer schnitt links ab, Burak 06.12.2026)
  const [lage, setLage] = useState<CSSProperties>({})
  const kutu = useRef<HTMLDivElement>(null)
  const aktif = DILLER.find((d) => d.kod === aktifDil()) || DILLER[0]

  const oeffnen = () => {
    const r = kutu.current?.getBoundingClientRect()
    if (r) {
      const breite = 200, rand = 8, vw = window.innerWidth, vh = window.innerHeight
      const st: CSSProperties = r.left + breite <= vw - rand ? { left: 0, right: 'auto' } : r.right - breite >= rand ? { right: 0, left: 'auto' } : { left: rand - r.left, right: 'auto' }
      st.maxHeight = Math.max(160, (yukari ? r.top : vh - r.bottom) - 16)
      st.overflowY = 'auto'
      setLage(st)
    }
    setAcik(true)
  }

  useEffect(() => {
    if (!acik) return
    const disari = (e: MouseEvent | TouchEvent) => { if (!kutu.current?.contains(e.target as Node)) setAcik(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setAcik(false) } }
    document.addEventListener('mousedown', disari)
    document.addEventListener('touchstart', disari, { passive: true })
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', disari)
      document.removeEventListener('touchstart', disari)
      document.removeEventListener('keydown', esc)
    }
  }, [acik])

  return (
    <div ref={kutu} className={`kb-dil kb-dil-${varyant}${yukari ? ' yukari' : ''}`}>
      <button type="button" className="kb-dil-btn" aria-haspopup="listbox" aria-expanded={acik}
        aria-label={t('Dil seç')} title={t('Dil seç')} aria-busy={laedt || undefined} onClick={() => (acik ? setAcik(false) : oeffnen())}>
        <Bayrak kod={aktif.bayrak} />
        <span>{varyant === 'kompakt' ? aktif.kod.toUpperCase() : aktif.ad}</span>
        <i className={`ti ${laedt ? 'ti-loader-2 kb-spin' : 'ti-chevron-down'}`} aria-hidden="true" />
      </button>
      {acik && (
        <ul className="kb-dil-liste" style={lage} role="listbox" aria-label={t('Dil seç')}>
          {DILLER.map((d) => (
            <li key={d.kod}>
              <button type="button" role="option" aria-selected={d.kod === aktif.kod} lang={d.kod} dir={d.yon || 'ltr'}
                className={d.kod === aktif.kod ? 'on' : ''}
                onClick={() => { setAcik(false); if (d.kod !== aktif.kod) { setLaedt(true); dilSec(d.kod).finally(() => setLaedt(false)) } }}>
                <Bayrak kod={d.bayrak} /><span>{d.ad}</span>
                {d.kod === aktif.kod && <i className="ti ti-check" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
