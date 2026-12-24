// ════════════════════════════════════════════════════════════════════════════
//  Inseratskarte im Stil von Entwurf A (.kb-card in styles/kb.css), UI A Stufe 1.
//  Schnittstelle wie vorher (listing, isGridView, onSelect, onToggleFavorite),
//  damit Startseite, Keşfet, Favoriler, Benzer İlanlar, Profil und Panel sie
//  unverändert benutzen. Neu und optional: `super` (quadratisches Foto der
//  Süper-Reihe) und `className`. Das Etikett „★ Süper“ (unten rechts im Foto)
//  erscheint seit Sitzung 21 NUR bei echten Süper-İlanlar (listing.super).
//  Zustand steht unten links im Foto, damit oben links Platz für Overlays
//  bleibt (z. B. „Düzenle“ im Panel).
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { stokText } from '../lib/stok'
import { fiyatBirimiEk, fiyatTuru, type Listing, durumSinifi } from '../api'
import IlanResim from './IlanResim'
import { SIZES } from '../lib/medya'
import { PuanKisa } from './kb/Puan'
import { t, yerel, rtl } from '../lib/dil'
import { mitWaehrung, ltrIsole } from '../lib/bidi'
import { useFavoriIds, istFavori } from '../lib/favoriDurum'
// Süper-Etikett und Preisseite (Sitzung 21)
import '../styles/super.css'

interface Props {
  listing: Listing
  isGridView: boolean
  onSelect: () => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  super?: boolean
  className?: string
  /** Eigene İlanlar (Panel, Profil): kein Herz (UI A Stufe 4) */
  favGizle?: boolean
}

/** İlan-Preis: ganze Beträge ohne, sonst mit 2 Nachkommastellen (Fix 3: nie „40.8 ₺“). Zahlungsbeträge → para() aus lib/super. */
export function formatFiyat(p: number) {
  if (!p) return t('Fiyat sorulur')
  const ganz = Math.abs(p - Math.round(p)) < 0.005
  // Fix 4: Betrag und ₺ nie getrennt, in AR isoliert
  return ltrIsole(mitWaehrung(new Intl.NumberFormat(yerel(), { minimumFractionDigits: ganz ? 0 : 2, maximumFractionDigits: ganz ? 0 : 2 }).format(p)), rtl())
}

export default function ProductCard({ listing, isGridView, onSelect, onToggleFavorite, super: istSuper = false, className = '', favGizle = false }: Props) {
  const [pop, setPop] = useState(false)
  const title = listing.title || ''
  // Fix 5: gemeinsamer Favoritenstatus (auch Benzer/Diğer/Satıcı-Reihen), Rückfall listing.isFavorite
  const favIds = useFavoriIds()
  const isFav = istFavori(favIds, listing.id, listing.isFavorite)
  const sifir = listing.durumKod === 'sifir' || listing.condition === 'Sıfır'
  const ort = [listing.location, listing.date].filter(Boolean).join(' · ')
  // Fix 29 (Punkt 9): verkaufte İlanlar bleiben mit Schild „Satıldı“ in Listen (hinter den verfügbaren)
  const satildi = listing.ilanDurum === 'satildi'
  const kapali = listing.yayinda === false || satildi
  const adet = stokText(listing.stok, listing.satilan)

  const fav = (e: React.MouseEvent) => {
    setPop(false)
    window.requestAnimationFrame(() => setPop(true))
    onToggleFavorite(listing.id!, e)
  }

  return (
    <article
      className={`kb-card${isGridView ? '' : ' liste'}${istSuper ? ' super' : ''}${istSuper || listing.super ? ' kb-super-rahmen' : ''}${kapali ? ' kb-card-kapali' : ''}${satildi ? ' kb-card-satildi' : ''} ${className}`}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter') onSelect() }}
      tabIndex={0}
      aria-label={title}
    >
      <div className="ph">
        <IlanResim url={listing.image} alt={title} sizes={isGridView ? SIZES.karteRaster : SIZES.karteListe} />
        {listing.condition && (
          <span className={`kb-badge${sifir ? ' new' : durumSinifi(listing.durumKod)}`}>{sifir ? '✦ ' + t('Sıfır') : t(listing.condition)}</span>
        )}
        {listing.super && <span className="kb-badge sup">★ {t('Süper')}</span>}
        {/* Pflicht (Reklam Yönetmeliği m.28/A-2): bezahlte Plätze tragen „Reklam“; hängt am laufenden Süper, kommt und geht von selbst */}
        {listing.super && <span className="kb-badge rek">{t('Reklam')}</span>}
        {/* D3: Muster-İlan sichtbar kennzeichnen */}
        {listing.ornek && <span className="kb-badge orn" title={t('Örnek ilan (test verisi)')}>{t('Örnek')}</span>}
        {/* Fix-Paket 2 (Punkt 7): Favorit, der nicht mehr veröffentlicht ist – nicht als aktiv zeigen */}
        {kapali && <span className={`kb-kapali-etiket${satildi ? ' satildi' : ''}`}>{satildi ? t('Satıldı') : t('Yayında değil')}</span>}
        {/* Fix 32: Örnek-Karten ohne Favori-Herz; nur ein schon gemerktes Örnek behält das Herz zum Entfernen */}
        {!favGizle && !(listing.ornek && !isFav) && <button
          type="button"
          className={`kb-fav${isFav ? ' on' : ''}${pop ? ' pop' : ''}`}
          aria-label={isFav ? t('Favorilerden çıkar') : t('Favorilere ekle')}
          aria-pressed={isFav}
          onClick={fav}
        >
          <i className={`ti ${isFav ? 'ti-heart-filled' : 'ti-heart'}`} />
        </button>}
      </div>
      <div className="bd">
        <div className="pr">
          {/* G1: Sterne des Verkäufers rechts in der Preiszeile, nur ab 1 Bewertung */}
          {listing.saticiPuanSay ? <PuanKisa ort={listing.saticiPuan} say={listing.saticiPuanSay} etiket="Satıcı puanı" /> : null}
          {formatFiyat(listing.price ?? 0)}{listing.price ? <small className="kb-birim">{t(fiyatBirimiEk(listing.ozellik))}</small> : null}</div>
        <div className="tt" title={title} dir="auto">{title}</div>
        {/* Fix 9 (G2): Gewerbekonto kennzeichnen (gleiche Pille wie „Kurumsal satıcı“ auf der Detailseite) */}
        {listing.kurumsal && <div className="kur"><i className="ti ti-building-store" aria-hidden="true" /><span>{t('Kurumsal satıcı')}</span></div>}
        {/* Fiyat türü (Stufe A): „Sabit fiyat“ bzw. „Pazarlık payı var“ — nur wenn die Quelle das Feld liefert */}
        {listing.price > 0 && fiyatTuru(listing.pazarlik) && <div className={`ft${listing.pazarlik ? ' vhb' : ''}`}>{t(fiyatTuru(listing.pazarlik))}</div>}
        {/* Fix 35: mehrere Stück bzw. schon verkaufte Stück */}
        {!kapali && adet && <div className="lo kb-adet-kart"><i className="ti ti-stack-2" aria-hidden="true" /><span>{adet}</span></div>}
        {ort && <div className="lo"><i className="ti ti-map-pin" /><span>{ort}</span></div>}
      </div>
    </article>
  )
}
