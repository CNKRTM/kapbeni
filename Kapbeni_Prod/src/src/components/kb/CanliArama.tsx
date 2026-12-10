// ════════════════════════════════════════════════════════════════════════════
//  Live-Suche im Kopf (Entwurf A; Stufe B 02.12.2026 wie Amazon/eBay/n11/Hepsiburada,
//  nur die Funktionen). Leeres Feld + Fokus → „Son aramalar“ (nur im Browser).
//  Beim Tippen (GET /api/arama/oneri, Meilisearch mit Tippfehler-Toleranz und
//  Türkisch-Normalisierung): Begriffe, „… in <Kategorie>“, passende Kategorien,
//  İlanlar mit Bild + Preis. Enter bzw. „Tüm sonuçlar“ öffnet die Ergebnisseite.
//  Pfeiltasten laufen über alle Einträge.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { KbMehrHinweis } from './KbScrollHint'
import { type Listing } from '../../api'
import { oneriGetir, sonAramalar, sonAramaEkle, sonAramaSil, type Oneri } from '../../api/arama'
import { kleinUrl } from '../../lib/medya'
import { t, tk, tkYol, yerel, rtl } from '../../lib/dil'
import { mitWaehrung, wertIsole } from '../../lib/bidi'

interface Props {
  suchbegriff: string
  onSuche: (q: string) => void
  onIlan: (l: Listing) => void
  onFiltre: () => void
  filtreAktiv: boolean
  /** Suche innerhalb einer Kategorie („iphone in Elektronik“) */
  onSucheKategori?: (q: string, slug: string) => void
  /** Kategorie direkt öffnen (passender Kategoriename) */
  onKategori?: (slug: string) => void
}

// Platzhalter sind Suchbeispiele, keine Daten
const BEISPIELE = ['iPhone ara…', 'Bisiklet ara…', 'Kiralık daire ara…', 'Notebook ara…', 'Bebek arabası ara…']
// Fix 4: Betrag und ₺ mit geschütztem Leerzeichen
const fiyat = (p: number) => (p ? mitWaehrung(new Intl.NumberFormat(yerel()).format(p)) : t('Fiyat sorulur'))

type Eintrag =
  | { art: 'son'; q: string }
  | { art: 'begriff'; q: string }
  | { art: 'inkat'; q: string; slug: string; ad: string; adet: number }
  | { art: 'kat'; slug: string; ad: string; yol: string }
  | { art: 'ilan'; l: Listing }

export default function CanliArama({ suchbegriff, onSuche, onIlan, onFiltre, filtreAktiv, onSucheKategori, onKategori }: Props) {
  const [text, setText] = useState(suchbegriff)
  const [offen, setOffen] = useState(false)
  const [oneri, setOneri] = useState<Oneri | null>(null)
  const [laedt, setLaedt] = useState(false)
  const [aktivIdx, setAktivIdx] = useState(-1)
  const [son, setSon] = useState<string[]>([])
  const [platzhalter, setPlatzhalter] = useState(() => t('Ne arıyorsunuz?'))
  // Handy: Liste über die volle Breite (position:fixed), Oberkante = Unterkante des Feldes
  const [obenPx, setObenPx] = useState(0)
  // .kb-top hat backdrop-filter und ist damit Bezugsrahmen für position:fixed → relativ dazu messen
  const messen = () => {
    const inp = inputRef.current
    if (!inp) return
    const kopf = inp.closest('.kb-top')?.getBoundingClientRect().top || 0
    setObenPx(Math.round(inp.getBoundingClientRect().bottom - kopf + 6))
  }
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const suggRef = useRef<HTMLDivElement>(null)

  // Von außen geänderter Suchbegriff (Zurück, Deep-Link) übernehmen
  useEffect(() => { setText(suchbegriff) }, [suchbegriff])

  // Schreibmaschine: läuft nur, solange das Feld leer und nicht fokussiert ist
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let k = 0, c = 0, del = false
    const iv = window.setInterval(() => {
      const inp = inputRef.current
      if (!inp || document.activeElement === inp || inp.value) return
      // E2E-1 F28: schmales Feld (Handy 375 px) → kurzer Platzhalter statt abgeschnittener Schreibmaschine
      if (inp.clientWidth < 240) { setPlatzhalter((p) => (p === t('Ara') ? p : t('Ara'))); return }
      const w = t(BEISPIELE[k])
      c += del ? -1 : 1
      setPlatzhalter(w.slice(0, c) || t('Ne arıyorsunuz?'))
      if (c === w.length + 6) del = true
      if (del && c <= 0) { del = false; k = (k + 1) % BEISPIELE.length }
    }, 90)
    return () => window.clearInterval(iv)
  }, [])

  // Vorschläge mit kurzer Verzögerung holen; späte Antworten verwerfen
  useEffect(() => {
    const q = text.trim()
    if (q.length < 2) { setOneri(null); setLaedt(false); return }
    setLaedt(true)
    let gueltig = true
    const zt = window.setTimeout(() => {
      oneriGetir(q)
        .then((d) => { if (gueltig) setOneri(d) })
        .catch(() => { if (gueltig) setOneri({ begriffe: [], kategoriler: [], kategoriAdlari: [], ilanlar: [] }) })
        .finally(() => { if (gueltig) setLaedt(false) })
    }, 200)
    return () => { gueltig = false; window.clearTimeout(zt) }
  }, [text])

  // Klick daneben schließt die Liste
  useEffect(() => {
    const zu = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOffen(false) }
    document.addEventListener('mousedown', zu)
    return () => document.removeEventListener('mousedown', zu)
  }, [])

  const leer = text.trim().length < 2
  const eintraege: Eintrag[] = leer
    ? son.map((q) => ({ art: 'son' as const, q }))
    : oneri
      ? [
          ...oneri.begriffe.slice(0, 4).map((q) => ({ art: 'begriff' as const, q })),
          ...(onSucheKategori ? oneri.kategoriler.map((k) => ({ art: 'inkat' as const, q: text.trim(), slug: k.slug, ad: k.ad, adet: k.adet })) : []),
          ...(onKategori ? oneri.kategoriAdlari.map((k) => ({ art: 'kat' as const, ...k })) : []),
          ...oneri.ilanlar.slice(0, 6).map((l) => ({ art: 'ilan' as const, l })),
        ]
      : []
  useEffect(() => { setAktivIdx(-1) }, [oneri, leer])

  const schliessen = () => { setOffen(false); inputRef.current?.blur() }
  const suche = (q: string) => {
    const qt = q.trim()
    schliessen()
    if (qt) sonAramaEkle(qt)
    setText(qt)
    onSuche(qt)
  }
  const waehle = (e: Eintrag) => {
    if (e.art === 'son' || e.art === 'begriff') return suche(e.q)
    schliessen()
    if (e.art === 'inkat') { sonAramaEkle(e.q); onSucheKategori?.(e.q, e.slug) }
    else if (e.art === 'kat') { setText(''); onKategori?.(e.slug) }
    else onIlan(e.l)
  }

  const zeigen = offen && (leer ? son.length > 0 : true)
  const knopf = (e: Eintrag, i: number, inhalt: React.ReactNode, key: string) => (
    <button key={key} type="button" role="option" aria-selected={i === aktivIdx} className={i === aktivIdx ? 'akt' : ''}
      onMouseDown={(ev) => ev.preventDefault()} onClick={() => waehle(e)}>{inhalt}</button>
  )
  const abschnitt = (art: Eintrag['art']) => eintraege.findIndex((x) => x.art === art)

  return (
    <div className="kb-search" ref={boxRef} role="search">
      <i className="ti ti-search ic" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        aria-label={t('Ara')}
        autoComplete="off"
        placeholder={platzhalter}
        value={text}
        onChange={(e) => { setText(e.target.value); setOffen(true); messen() }}
        onFocus={() => { setSon(sonAramalar()); setOffen(true); messen() }}
        onKeyDown={(e) => {
          const n = eintraege.length
          if (e.key === 'ArrowDown' && n) { e.preventDefault(); setOffen(true); setAktivIdx((i) => (i + 1) % n) }
          else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setAktivIdx((i) => (i <= 0 ? n - 1 : i - 1)) }
          else if (e.key === 'Enter') {
            e.preventDefault()
            if (offen && aktivIdx >= 0 && eintraege[aktivIdx]) waehle(eintraege[aktivIdx])
            else suche(text)
          } else if (e.key === 'Escape' && offen) {
            // Escape nur für die Liste verbrauchen (kein darunterliegendes Fenster schließen)
            e.preventDefault(); e.nativeEvent.stopPropagation(); setOffen(false)
          }
        }}
      />
      <button type="button" className={`flt${filtreAktiv ? ' on' : ''}`} onClick={onFiltre} aria-label={t('Filtreler')} title={t('Filtreler')}>
        <i className="ti ti-adjustments-horizontal" />
      </button>
      {zeigen && (
        <div ref={suggRef} className="kb-sugg" role="listbox" aria-label={t('Arama önerileri')} style={{ ['--sugg-top' as string]: obenPx + 'px' } as React.CSSProperties}>
          {leer && son.length > 0 && (
            <div className="kb-sugg-h">
              <span>{t('Son aramalar')}</span>
              <button type="button" className="kb-link-sm" onMouseDown={(e) => e.preventDefault()}
                onClick={() => { sonAramaSil(); setSon([]) }}>{t('Temizle')}</button>
            </div>
          )}
          {eintraege.map((e, i) => {
            if (e.art === 'son') return (
              <div key={'s' + e.q} className="kb-sugg-son">
                {knopf(e, i, <><span className="kb-sugg-ic"><i className="ti ti-history" aria-hidden="true" /></span><b>{e.q}</b></>, 'sb' + e.q)}
                <button type="button" className="kb-x kb-x-xs" aria-label={t('{q} aramasını sil', { q: e.q })} onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => { sonAramaSil(e.q); setSon(sonAramalar()) }}><i className="ti ti-x" /></button>
              </div>
            )
            if (e.art === 'begriff') return knopf(e, i, <><span className="kb-sugg-ic"><i className="ti ti-search" aria-hidden="true" /></span><b>{e.q}</b></>, 'b' + e.q)
            if (e.art === 'inkat') return (
              <div key={'k' + e.slug}>
                {i === abschnitt('inkat') && <div className="kb-sugg-h"><span>{t('Kategorilerde ara')}</span></div>}
                {knopf(e, i, <><span className="kb-sugg-ic"><i className="ti ti-category" aria-hidden="true" /></span>
                  <span style={{ minWidth: 0 }}><b>“{e.q}” <span className="kb-sugg-in">— {tk(e.ad)}</span></b><small>{t('{n} ilan', { n: e.adet })}</small></span></>, 'kb' + e.slug)}
              </div>
            )
            if (e.art === 'kat') return (
              <div key={'c' + e.slug}>
                {i === abschnitt('kat') && <div className="kb-sugg-h"><span>{t('Kategoriler')}</span></div>}
                {knopf(e, i, <><span className="kb-sugg-ic"><i className="ti ti-folder" aria-hidden="true" /></span>
                  <span style={{ minWidth: 0 }}><b>{tk(e.ad)}</b>{e.yol && <small>{tkYol(e.yol)}</small>}</span></>, 'cb' + e.slug)}
              </div>
            )
            const l = e.l
            return (
              <div key={'i' + l.id}>
                {i === abschnitt('ilan') && <div className="kb-sugg-h"><span>{t('İlanlar')}</span></div>}
                {knopf(e, i, <>
                  <span className="im">
                    {l.image ? <img src={kleinUrl(l.image) || l.image} alt="" loading="lazy" /> : <i className="ti ti-photo" />}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <b dir="auto">{l.title}</b>
                    <small>{fiyat(l.price)}{l.location ? ` · ${l.location}` : ''}</small>
                  </span>
                </>, 'ib' + l.id)}
              </div>
            )
          })}
          {!leer && laedt && !oneri && <div className="leer">{t('Aranıyor…')}</div>}
          {!leer && oneri && eintraege.length === 0 && !laedt && (
            <div className="leer">{t('Öneri yok. Enter ile tüm ilanlarda arayabilirsiniz.')}</div>
          )}
          {!leer && (
            <button type="button" className="alle" onMouseDown={(e) => e.preventDefault()} onClick={() => suche(text)}>
              {t('“{q}” için tüm sonuçlar', { q: wertIsole(text.trim(), rtl()) })} →
            </button>
          )}
          <KbMehrHinweis ziel={suggRef} />
        </div>
      )}
    </div>
  )
}
