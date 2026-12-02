// ════════════════════════════════════════════════════════════════════════════
//  Startseite nach Entwurf A „Pazar“ (UI A Stufe 1, 02.12.2026). Nur echte Daten:
//   1. Hero-Slider            GET /api/slider                     (components/kb/KbHero)
//   2. Laufband               feste Aussagen ohne Zahlen
//   3. Trend Kategoriler      /api/kategoriler, nur mit Foto      (Tap öffnet den Gezgin)
//   4. Süper İlanlar          GET /api/ilanlar/boosted            (Quelle wie früher OneCikanSliders)
//   5. Taze ilanlar           Liste aus App.tsx (/api/ilanlar), neueste zuerst,
//                             Filter-Chips mit echten Slugs, Kılavuz/Liste
//   6. Nasıl çalışır?         4 Schritte                          (components/kb/NasilCalisirAkis)
//   7. Tüm kategoriler        Kacheln mit Icon, Name, ersten 3 Gruppen → Gezgin
//   8. App-Block              Handy-Animation + Original-Badges   (components/kb/UygulamaBlok)
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from 'react'
import { ve, ilanZuListing, type Listing } from '../api'
import { useKategoriAgac, hauptKategorie, KATEGORI_FOTO } from '../data/kategoriAgac'
import ProductCard from '../components/ProductCard'
import KbHero from '../components/kb/KbHero'
import KatIcon, { YeniEtiket } from '../components/kb/KatIcon'
import NasilCalisirAkis from '../components/kb/NasilCalisirAkis'
import UygulamaBlok from '../components/kb/UygulamaBlok'

interface Props {
  listings: Listing[]
  onSelectProduct: (l: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onOpenSell: () => void
  onGezgin: (id: string | null) => void
  onKategori: (slug: string) => void
  onKesfet: () => void
  onPaketler: () => void
}

// Laufband: Aussagen, die für die Plattform gelten — keine Zahlen, keine Prüfversprechen
const LAUFBAND: [string, string][] = [
  ['ti-id', 'Satıcının T.C. kimlik numarası kontrol edilir'],
  ['ti-message-circle', 'Satıcıyla doğrudan mesajlaş'],
  ['ti-tag', 'Teklif ver, fiyatta anlaş'],
  ['ti-building-store', 'Bireysel ve kurumsal satıcılar'],
  ['ti-heart', 'Favorilerine ekle'],
  ['ti-map-pin', 'Türkiye’nin her yerinden ilanlar'],
]

export default function Anasayfa({ listings, onSelectProduct, onToggleFavorite, onOpenSell, onGezgin, onKategori, onKesfet, onPaketler }: Props) {
  const { kategoriler } = useKategoriAgac()
  const [boosted, setBoosted] = useState<Listing[] | null>(null)
  const [filtre, setFiltre] = useState<string>('all')
  const [raster, setRaster] = useState(true)
  const [filtreZaehler, setFiltreZaehler] = useState(0)

  // Süper/Öne çıkan: dieselbe Quelle wie früher (OneCikanSliders), ohne Auffüllen mit normalen İlanlar
  useEffect(() => {
    ve.get<any[]>('/ilanlar/boosted')
      .then((d) => setBoosted((Array.isArray(d) ? d : []).map((x) => ({ ...ilanZuListing(x), _super: x.boost_type === 'buyuk_ilan' || x.boost_type === 'super' } as Listing & { _super?: boolean }))))
      .catch(() => setBoosted([]))
  }, [])

  const favIds = useMemo(() => new Set(listings.filter((l) => l.isFavorite).map((l) => l.id)), [listings])
  const mitFav = (l: Listing) => (favIds.has(l.id) ? { ...l, isFavorite: true } : l)

  // Taze ilanlar: neueste zuerst
  const taze = useMemo(
    () => [...listings].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    [listings],
  )
  const hauptVon = (l: Listing) => hauptKategorie(kategoriler, l.categorySlug)?.id || null
  // Filter-Chips nur für Hauptkategorien, die gerade İlanlar haben (echte Slugs)
  const chipKats = useMemo(() => {
    const vorhanden = new Set(taze.map(hauptVon).filter(Boolean) as string[])
    return kategoriler.filter((k) => vorhanden.has(k.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taze, kategoriler])
  const hatSifir = taze.some((l) => l.durumKod === 'sifir')
  const gefiltert = taze.filter((l) =>
    filtre === 'all' ? true : filtre === 'sifir' ? l.durumKod === 'sifir' : hauptVon(l) === filtre,
  ).slice(0, 12)

  const setzeFiltre = (f: string) => { setFiltre(f); setFiltreZaehler((n) => n + 1) }
  const trend = kategoriler.filter((k) => KATEGORI_FOTO[k.id])
  const supers = boosted || []

  return (
    <div className="kb-anim pb-6">
      <section className="kb-hero kb-wrap">
        <KbHero
          listings={taze}
          onKategori={onKategori}
          onIlanVer={onOpenSell}
          onIlan={onSelectProduct}
          onIlanlar={onKesfet}
        />
        <div className="kb-marq" aria-hidden="true">
          <div className="tr">
            {[...LAUFBAND, ...LAUFBAND].map(([ic, t], k) => <span key={k}><i className={`ti ${ic}`} />{t}</span>)}
          </div>
        </div>
      </section>

      {trend.length > 0 && (
        <section className="kb-sec kb-wrap">
          <div className="kb-sec-h">
            <h2>Trend Kategoriler</h2>
            <button type="button" className="kb-link" onClick={() => onGezgin(null)}>Tümünü Gör →</button>
          </div>
          <div className="kb-hscroll">
            {trend.map((k) => (
              <button type="button" key={k.id} className="kb-tcat" onClick={() => onGezgin(k.id)}>
                <div className="im">
                  <img loading="lazy" src={KATEGORI_FOTO[k.id]} alt="" />
                  <KatIcon icon={k.icon} />
                  {k.yeni && <YeniEtiket />}
                </div>
                <b>{k.label}</b>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="kb-wrap" style={{ paddingBottom: 20 }}>
        <div className="kb-sec-h">
          <div><span className="kb-eyebrow">★ Öne çıkan</span><h2>Süper İlanlar</h2></div>
          {supers.length > 0 && <button type="button" className="kb-link" onClick={onKesfet}>Tümünü Gör →</button>}
        </div>
        {boosted === null ? null : supers.length ? (
          <div className="kb-hscroll kb-sup-row">
            {supers.map((l) => (
              <ProductCard
                key={l.id}
                listing={mitFav(l)}
                isGridView
                super={!!(l as any)._super}
                onSelect={() => onSelectProduct(l)}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        ) : (
          <div className="kb-bos" style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span className="kb-ki lg" style={{ background: 'var(--redsoft)', color: 'var(--red2)', boxShadow: 'none' }}><i className="ti ti-star" /></span>
            <span style={{ flex: '1 1 220px' }}>Şu anda öne çıkarılmış ilan yok. İlanını ana sayfa vitrininde göstermek için paketlere göz at.</span>
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onPaketler}>Paketler</button>
          </div>
        )}
      </section>

      <section className="kb-sec kb-wrap">
        <div className="kb-sec-h">
          <h2>Taze ilanlar</h2>
          <div className="kb-view-t" role="group" aria-label="Görünüm">
            <button type="button" className={raster ? 'on' : ''} aria-label="Kılavuz görünümü" aria-pressed={raster} onClick={() => setRaster(true)}>
              <i className="ti ti-layout-grid" />
            </button>
            <button type="button" className={raster ? '' : 'on'} aria-label="Liste görünümü" aria-pressed={!raster} onClick={() => setRaster(false)}>
              <i className="ti ti-list" />
            </button>
          </div>
        </div>
        {taze.length > 0 && (
          <div className="kb-hscroll" style={{ marginBottom: 10 }}>
            <button type="button" className={`kb-chip${filtre === 'all' ? ' on' : ''}`} onClick={() => setzeFiltre('all')}>Tümü</button>
            {hatSifir && (
              <button type="button" className={`kb-chip${filtre === 'sifir' ? ' on' : ''}`} onClick={() => setzeFiltre('sifir')}>✦ Sıfır</button>
            )}
            {chipKats.map((k) => (
              <button type="button" key={k.id} className={`kb-chip${filtre === k.id ? ' on' : ''}`} onClick={() => setzeFiltre(k.id)}>{k.label}</button>
            ))}
          </div>
        )}
        {gefiltert.length ? (
          <div className={`kb-grid${raster ? '' : ' list'}`}>
            {gefiltert.map((l) => (
              <ProductCard
                key={`${l.id}-${filtreZaehler}`}
                listing={l}
                isGridView={raster}
                className="enter"
                onSelect={() => onSelectProduct(l)}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        ) : (
          <div className="kb-bos">{listings.length ? 'Bu filtrede ilan yok.' : 'İlanlar yükleniyor…'}</div>
        )}
        {taze.length > 12 && (
          <div style={{ textAlign: 'center', marginTop: 18 }}>
            <button type="button" className="kb-btn kb-btn-ghost" onClick={() => (filtre !== 'all' && filtre !== 'sifir' ? onKategori(filtre) : onKesfet())}>
              Tüm ilanları gör →
            </button>
          </div>
        )}
      </section>

      <section className="kb-sec kb-wrap">
        <div className="kb-sec-h">
          <div><span className="kb-eyebrow">Nasıl çalışır?</span><h2>Kimliği doğrulanmış satıcılarla alışveriş</h2></div>
          <a href="#/nasil-calisir">Daha fazla →</a>
        </div>
        <NasilCalisirAkis />
      </section>

      {kategoriler.length > 0 && (
        <section className="kb-sec kb-wrap">
          <div className="kb-sec-h">
            <div><span className="kb-eyebrow">Kategori gezgini</span><h2>Tüm kategoriler</h2></div>
            <button type="button" className="kb-link" onClick={() => onGezgin(null)}>Gezgini aç →</button>
          </div>
          <div className="kb-allk">
            {kategoriler.map((k) => {
              const g = k.gruppen.map((x) => x.label)
              return (
                <button type="button" key={k.id} onClick={() => onGezgin(k.id)}>
                  <KatIcon icon={k.icon} gross />
                  {k.yeni && <YeniEtiket />}
                  <b>{k.label}</b>
                  <small>{g.slice(0, 3).join(' · ')}{g.length > 3 ? ' …' : ''}</small>
                </button>
              )
            })}
          </div>
        </section>
      )}

      <section className="kb-sec kb-wrap">
        <UygulamaBlok onIlanVer={onOpenSell} />
      </section>
    </div>
  )
}
