// ════════════════════════════════════════════════════════════════════════════
//  Live-Suche im Kopf (Entwurf A): Schreibmaschinen-Platzhalter, Vorschläge
//  aus der echten Suche GET /api/arama?q= (Meilisearch), Enter bzw. „Tüm
//  sonuçlar“ öffnet Keşfet mit dem Suchbegriff (#/arama?q=).
//  Ein Vorschlag öffnet direkt das İlan (#/ilan/<uuid>).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { ve, ilanZuListing, type Listing } from '../../api'
import { kleinUrl } from '../../lib/medya'

interface Props {
  suchbegriff: string
  onSuche: (q: string) => void
  onIlan: (l: Listing) => void
  onFiltre: () => void
  filtreAktiv: boolean
}

// Platzhalter sind Suchbeispiele, keine Daten
const BEISPIELE = ['iPhone ara…', 'Bisiklet ara…', 'Koltuk ara…', 'Notebook ara…', 'Bebek arabası ara…']
const fiyat = (p: number) => (p ? new Intl.NumberFormat('tr-TR').format(p) + ' ₺' : 'Fiyat sorulur')

export default function CanliArama({ suchbegriff, onSuche, onIlan, onFiltre, filtreAktiv }: Props) {
  const [text, setText] = useState(suchbegriff)
  const [offen, setOffen] = useState(false)
  const [treffer, setTreffer] = useState<Listing[] | null>(null)
  const [laedt, setLaedt] = useState(false)
  const [aktivIdx, setAktivIdx] = useState(-1)
  const [platzhalter, setPlatzhalter] = useState('Ne arıyorsunuz?')
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  // Von außen geänderter Suchbegriff (Zurück, Deep-Link) übernehmen
  useEffect(() => { setText(suchbegriff) }, [suchbegriff])

  // Schreibmaschine: läuft nur, solange das Feld leer und nicht fokussiert ist
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let k = 0, c = 0, del = false
    const t = window.setInterval(() => {
      const inp = inputRef.current
      if (!inp || document.activeElement === inp || inp.value) return
      const w = BEISPIELE[k]
      c += del ? -1 : 1
      setPlatzhalter(w.slice(0, c) || 'Ne arıyorsunuz?')
      if (c === w.length + 6) del = true
      if (del && c <= 0) { del = false; k = (k + 1) % BEISPIELE.length }
    }, 90)
    return () => window.clearInterval(t)
  }, [])

  // Vorschläge mit kurzer Verzögerung holen; späte Antworten verwerfen
  useEffect(() => {
    const q = text.trim()
    if (q.length < 2) { setTreffer(null); setLaedt(false); return }
    setLaedt(true)
    let gueltig = true
    const t = window.setTimeout(() => {
      ve.get<any>(`/arama?q=${encodeURIComponent(q)}&limit=6`)
        .then((d) => { if (gueltig) setTreffer((d?.ilanlar || []).slice(0, 6).map(ilanZuListing)) })
        .catch(() => { if (gueltig) setTreffer([]) })
        .finally(() => { if (gueltig) setLaedt(false) })
    }, 220)
    return () => { gueltig = false; window.clearTimeout(t) }
  }, [text])

  useEffect(() => { setAktivIdx(-1) }, [treffer])

  // Klick daneben schließt die Liste
  useEffect(() => {
    const zu = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOffen(false) }
    document.addEventListener('mousedown', zu)
    return () => document.removeEventListener('mousedown', zu)
  }, [])

  const absenden = () => {
    const q = text.trim()
    setOffen(false)
    inputRef.current?.blur()
    onSuche(q)
  }

  const waehle = (l: Listing) => {
    setOffen(false)
    inputRef.current?.blur()
    onIlan(l)
  }

  const zeigen = offen && text.trim().length >= 2

  return (
    <div className="kb-search" ref={boxRef} role="search">
      <i className="ti ti-search ic" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        aria-label="Ara"
        autoComplete="off"
        placeholder={platzhalter}
        value={text}
        onChange={(e) => { setText(e.target.value); setOffen(true) }}
        onFocus={() => setOffen(true)}
        onKeyDown={(e) => {
          const n = treffer?.length || 0
          if (e.key === 'ArrowDown' && n) { e.preventDefault(); setAktivIdx((i) => (i + 1) % n) }
          else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setAktivIdx((i) => (i <= 0 ? n - 1 : i - 1)) }
          else if (e.key === 'Enter') {
            e.preventDefault()
            if (aktivIdx >= 0 && treffer && treffer[aktivIdx]) waehle(treffer[aktivIdx])
            else absenden()
          } else if (e.key === 'Escape' && offen) {
            // Escape nur für die Liste verbrauchen (kein darunterliegendes Fenster schließen)
            e.preventDefault(); e.nativeEvent.stopPropagation(); setOffen(false)
          }
        }}
      />
      <button type="button" className={`flt${filtreAktiv ? ' on' : ''}`} onClick={onFiltre} aria-label="Filtreler" title="Filtreler">
        <i className="ti ti-adjustments-horizontal" />
      </button>
      {zeigen && (
        <div className="kb-sugg" role="listbox" aria-label="Arama önerileri">
          {laedt && !treffer && <div className="leer">Aranıyor…</div>}
          {treffer && treffer.length === 0 && !laedt && (
            <div className="leer">Sonuç yok. Başka bir kelime deneyin.</div>
          )}
          {treffer?.map((l, i) => (
            <button
              key={l.id}
              type="button"
              role="option"
              aria-selected={i === aktivIdx}
              className={i === aktivIdx ? 'akt' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => waehle(l)}
            >
              <span className="im">
                {l.image ? <img src={kleinUrl(l.image) || l.image} alt="" loading="lazy" /> : <i className="ti ti-photo" />}
              </span>
              <span style={{ minWidth: 0 }}>
                <b>{l.title}</b>
                <small>{fiyat(l.price)}{l.location ? ` · ${l.location}` : ''}</small>
              </span>
            </button>
          ))}
          {treffer && treffer.length > 0 && (
            <button type="button" className="alle" onMouseDown={(e) => e.preventDefault()} onClick={absenden}>
              “{text.trim()}” için tüm sonuçlar →
            </button>
          )}
        </div>
      )}
    </div>
  )
}
