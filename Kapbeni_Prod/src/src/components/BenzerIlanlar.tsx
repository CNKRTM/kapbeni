// ════════════════════════════════════════════════════════════════════════════
//  "Benzer İlanlar" — Empfehlungsleiste am Fuß der Produktseite.
//
//  Die Auswahl kommt vom Server (GET /api/ilanlar/:uuid/benzer), nicht aus dem
//  Zustand der App: das Frontend hält immer nur die gerade sichtbare Seite an
//  Inseraten, eine Auswahl daraus wäre je nach Einstiegspunkt verschieden und
//  nach einem Direktaufruf der Detail-URL sogar leer.
//
//  Zwei Gruppen, bewusst getrennt beschriftet: erst dieselbe Kategorie, danach
//  Auffüller aus anderen Kategorien. Ohne die Trennung sähe eine dünn besetzte
//  Kategorie so aus, als wären das alles passende Treffer.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import KbSlider from './kb/KbSlider'
import { ve, ilanZuListing, saticiApi } from '../api'
import type { Listing } from '../api'
import ProductCard from './ProductCard'
import { useKategoriAgac, mitAnzahl, kategoriAdi } from '../data/kategoriAgac'
import type { Category } from '../data/kategoriAgac'
import { t, tk } from '../lib/dil'

interface Props {
  ilanId: string
  onSelect: (l: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onSelectCategory: (slug: string) => void
}

interface Antwort {
  kategori: { id: number; ad: string; slug: string } | null
  ilanlar: any[]
  diger_ilanlar: any[]
}

/** Fix 8a (E4): Anzeigename der Kategorie in der UI-Sprache. Erst aus dem (übersetzten) Kategoriebaum,
 *  sonst der DB-Name über tk() – vorher stand hier der rohe türkische Name aus der API. */
function katAnzeige(kats: Category[], slug: string, ad: string): string {
  const l = slug ? kategoriAdi(kats, slug) : ''
  return l && l !== slug ? l : tk(ad)
}

/** Waagerechter Streifen – Stufe E: gemeinsamer KbSlider (nur ganze Karten, Auto-Slide, rote Pfeile) */
function Streifen({ items, onSelect, onToggleFavorite }: {
  items: Listing[]
  onSelect: (l: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
}) {
  return (
    <div className="px-5 py-4">
      <KbSlider min={[150, 190]}>
        {items.map((l) => (
          <ProductCard
            key={l.id}
            listing={l}
            isGridView={true}
            onSelect={() => onSelect(l)}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
      </KbSlider>
    </div>
  )
}

export default function BenzerIlanlar({ ilanId, onSelect, onToggleFavorite, onSelectCategory }: Props) {
  const [daten, setDaten] = useState<Antwort | null>(null)
  const [laedt, setLaedt] = useState(true)
  const { kategoriler } = useKategoriAgac()

  useEffect(() => {
    let abgebrochen = false
    setLaedt(true)
    setDaten(null)
    ve.get<Antwort>(`/ilanlar/${encodeURIComponent(ilanId)}/benzer?limit=12`)
      .then((d) => { if (!abgebrochen) setDaten(d) })
      .catch(() => { if (!abgebrochen) setDaten(null) })
      .finally(() => { if (!abgebrochen) setLaedt(false) })
    return () => { abgebrochen = true }
  }, [ilanId])

  // Chips: Hauptkategorien mit Inseraten, ohne die gerade geöffnete.
  // Der Slug kommt aus der Antwort des Servers, nicht aus dem übergebenen
  // Inserat: bei einem Direktlink kann die App noch einen Platzhalter aus
  // data/mockData.ts halten, der kein categorySlug trägt (siehe Backlog).
  const chips = kategoriler
    .filter((k) => k.adet > 0 && k.id !== (daten?.kategori?.slug || null))
    .sort((a, b) => b.adet - a.adet)
    .slice(0, 8)

  const gleiche = (daten?.ilanlar || []).map(ilanZuListing)
  const andere = (daten?.diger_ilanlar || []).map(ilanZuListing)
  if (!laedt && !gleiche.length && !andere.length && !chips.length) return null

  return (
    <div className="kb-det-card kb-benzer">
      <div className="kb-benzer-h">
        {/* E-Fix #6: ohne Treffer in derselben Kategorie heißt die Reihe ehrlich „Diğer ilanlar“ */}
        <h2>{!laedt && !gleiche.length && andere.length ? t('Diğer ilanlar') : t('Benzer ilanlar')}</h2>
        {daten?.kategori && gleiche.length > 0 && (
          <span className="kb-benzer-k">{/* Fix 8a (E4): Kategoriename in der UI-Sprache */}{katAnzeige(kategoriler, daten.kategori.slug, daten.kategori.ad)}</span>
        )}
      </div>

      {laedt ? (
        <div className="flex gap-3 px-5 py-4 overflow-hidden">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="w-[168px] sm:w-[190px] flex-shrink-0">
              <div className="bg-gray-100 rounded-2xl aspect-square animate-pulse" />
              <div className="h-3 bg-gray-100 rounded mt-2 animate-pulse" />
              <div className="h-3 w-2/3 bg-gray-100 rounded mt-1.5 animate-pulse" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {gleiche.length > 0 && (
            <Streifen items={gleiche} onSelect={onSelect} onToggleFavorite={onToggleFavorite} />
          )}

          {andere.length > 0 && (
            <>
              {/* Trenner nur, wenn darueber wirklich eine Gruppe steht — sonst
                  stuende die Zwischenueberschrift direkt unter der Hauptzeile. */}
              {gleiche.length > 0 && (
                <div className="px-5 pt-1 pb-0 flex items-center gap-2">
                  <span className="text-xs font-bold text-gray-500">{t('Diğer ilanlar')}</span>
                  <span className="h-px flex-1 bg-gray-100" />
                </div>
              )}
              <Streifen items={andere} onSelect={onSelect} onToggleFavorite={onToggleFavorite} />
            </>
          )}

          {!gleiche.length && !andere.length && (
            <p className="px-5 py-6 text-sm text-gray-500 text-center">{t('Şu anda gösterilecek başka ilan yok.')}</p>
          )}
        </>
      )}

      {chips.length > 0 && (
        <div className="px-5 py-4 border-t border-gray-100">
          <p className="text-xs font-bold text-gray-500 mb-2.5">{t('Daha Fazla Kategori')}</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((k) => (
              <button
                key={k.id}
                onClick={() => onSelectCategory(k.id)}
                className="kb-chip kb-chip-sm"
              >
                <i className={`ti ${k.icon}`} style={{ fontSize: 14 }} />
                {mitAnzahl(k.label, k.adet)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** E-Fix (logische Erweiterung): Reihe „Satıcının diğer ilanları“ auf der Detailseite – vorher gab es nur
 *  einen Knopf ins Profil. Nur aktive İlanlar desselben Verkäufers, ohne das gerade geöffnete. */
export function SaticiDigerIlanlar({ saticiId, ausser, onSelect, onToggleFavorite, onAlle }: {
  saticiId: string
  ausser: string
  onSelect: (l: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onAlle?: () => void
}) {
  const [items, setItems] = useState<Listing[]>([])
  useEffect(() => {
    let ab = false
    saticiApi.getIlanlar(saticiId)
      .then((d) => { if (!ab) setItems(((d && d.ilanlar) || []).map(ilanZuListing).filter((l: Listing) => l.id !== ausser).slice(0, 12)) })
      .catch(() => { if (!ab) setItems([]) })
    return () => { ab = true }
  }, [saticiId, ausser])
  if (!items.length) return null
  return (
    <div className="kb-det-card kb-benzer">
      <div className="kb-benzer-h">
        <h2>{t('Satıcının diğer ilanları')}</h2>
        {onAlle && <button type="button" className="kb-link kb-benzer-k" style={{ color: 'var(--red)', fontWeight: 700 }} onClick={onAlle}>{t('Tümünü gör')} →</button>}
      </div>
      <Streifen items={items} onSelect={onSelect} onToggleFavorite={onToggleFavorite} />
    </div>
  )
}
