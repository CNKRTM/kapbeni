// ════════════════════════════════════════════════════════════════════════════
//  Startseite nach Entwurf A „Pazar“ (UI A Stufe 1, 02.12.2026). Nur echte Daten:
//   1. Hero-Slider            GET /api/slider                     (components/kb/KbHero)
//   2. Laufband               feste Aussagen ohne Zahlen
//   3. Trend Kategoriler      /api/kategoriler, nur mit Foto      (Tap öffnet den Gezgin)
//   4. Süper İlanlar          GET /api/ilanlar/boosted; solange weniger als 8 hervorgehoben sind,
//                             mit den neuesten online İlanlar aufgefüllt (nur echte tragen „Süper“)
//   5. Taze ilanlar           GET /api/arama (En yeni), seitenweise mit „Daha fazla yükle“,
//                             Chips = Hauptkategorien mit Zählern aus der Suche + Sıfır (Stufe B)
//   6. Nasıl çalışır?         4 Schritte                          (components/kb/NasilCalisirAkis)
//   7. Tüm kategoriler        Kacheln mit Icon, Name, ersten 3 Gruppen → Gezgin
//   8. App-Block              Handy-Animation + Original-Badges   (components/kb/UygulamaBlok)
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from 'react'
import { ve, ilanZuListing, type Listing } from '../api'
import { aramaYap, type AramaFiltre } from '../api/arama'
import { useKategoriAgac, KATEGORI_FOTO } from '../data/kategoriAgac'
import ProductCard from '../components/ProductCard'
import KbHero from '../components/kb/KbHero'
import KatIcon, { KatEtiket } from '../components/kb/KatIcon'
import NasilCalisirAkis from '../components/kb/NasilCalisirAkis'
import UygulamaBlok from '../components/kb/UygulamaBlok'
import KimlikBand from '../components/kb/KimlikBand'
import { IST_APP } from '../lib/app'
import KbSlider from '../components/kb/KbSlider'
import { t, yerel } from '../lib/dil'

interface Props {
  /** Die neuesten İlanlar aus App.tsx (Hero, Favoriten-Zustand) */
  listings: Listing[]
  favIds?: Set<string>
  onSelectProduct: (l: Listing) => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onOpenSell: () => void
  onGezgin: (id: string | null) => void
  onKategori: (slug: string) => void
  onKesfet: () => void
  onPaketler: () => void
}

// Laufband: Aussagen, die für die Plattform gelten — keine Zahlen, keine Prüfversprechen
// (T.C.-Hinweis „Satıcının T.C. kimlik numarası kontrol edilir“ am 03.12.2026 entfernt, Burak)
const LAUFBAND: [string, string][] = [
  ['ti-message-circle', 'Satıcıyla doğrudan mesajlaş'],
  ['ti-tag', 'Teklif ver, fiyatta anlaş'],
  ['ti-building-store', 'Bireysel ve kurumsal satıcılar'],
  ['ti-heart', 'Favorilerine ekle'],
  ['ti-map-pin', 'Türkiye’nin her yerinden ilanlar'],
]

export default function Anasayfa({ listings, favIds: favIdsProp, onSelectProduct, onToggleFavorite, onOpenSell, onGezgin, onKategori, onKesfet, onPaketler }: Props) {
  const { kategoriler } = useKategoriAgac()
  const [boosted, setBoosted] = useState<Listing[] | null>(null)
  const [filtre, setFiltre] = useState<string>('all')
  const [raster, setRaster] = useState(true)
  const [filtreZaehler, setFiltreZaehler] = useState(0)

  // Süper/Öne çıkan: bezahlte Hervorhebung zuerst; fehlen Plätze, die neuesten online İlanlar dahinter
  const SUPER_PLAETZE = 8
  useEffect(() => {
    let ok = true
    ve.get<any[]>('/ilanlar/boosted')
      .then(async (d) => {
        const echte = (Array.isArray(d) ? d : []).map((x) => ({ ...ilanZuListing(x), _super: true } as Listing & { _super?: boolean }))
        let liste = echte
        if (echte.length < SUPER_PLAETZE) {
          try {
            const neu = await aramaYap('', { siralama: 'en-yeni' }, 1, SUPER_PLAETZE + echte.length)
            const ids = new Set(echte.map((l) => l.id))
            liste = [...echte, ...neu.ilanlar.filter((l) => !ids.has(l.id))].slice(0, SUPER_PLAETZE)
          } catch { /* nur die echten */ }
        }
        if (ok) setBoosted(liste)
      })
      .catch(() => { if (ok) setBoosted([]) })
    return () => { ok = false }
  }, [])

  const favIds = useMemo(() => favIdsProp || new Set(listings.filter((l) => l.isFavorite).map((l) => l.id)), [favIdsProp, listings])
  const mitFav = (l: Listing) => (favIds.has(l.id) ? { ...l, isFavorite: true } : l)

  // Taze ilanlar: serverseitig, neueste zuerst, 12 je Seite
  const TAZE_LIMIT = 12
  const [taze, setTaze] = useState<Listing[]>([])
  const [tazeToplam, setTazeToplam] = useState(0)
  const [tazeSayfa, setTazeSayfa] = useState(1)
  const [tazeLaedt, setTazeLaedt] = useState(true)
  const [anaKatZahl, setAnaKatZahl] = useState<Record<string, number>>({})
  const [sifirZahl, setSifirZahl] = useState(0)
  const tazeFiltre = (f: string): AramaFiltre => ({
    siralama: 'en-yeni',
    ...(f === 'sifir' ? { durum: ['sifir'] } : f !== 'all' ? { kategori: f } : {}),
  })
  useEffect(() => {
    let ok = true
    setTazeLaedt(true)
    aramaYap('', tazeFiltre(filtre), 1, TAZE_LIMIT)
      .then((d) => {
        if (!ok) return
        setTaze(d.ilanlar); setTazeToplam(d.toplam); setTazeSayfa(1)
        // Chip-Zähler aus der ungefilterten Abfrage (beim ersten Laden „Tümü“)
        if (filtre === 'all') { setAnaKatZahl(d.facetler?.ana_kat || {}); setSifirZahl(d.facetler?.durum?.sifir || 0) }
      })
      .catch(() => { if (ok) { setTaze([]); setTazeToplam(0) } })
      .finally(() => { if (ok) setTazeLaedt(false) })
    return () => { ok = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtre])
  const [tazeMehr, setTazeMehr] = useState(false)
  const tazeMehrLaden = () => {
    if (tazeMehr) return
    setTazeMehr(true)
    aramaYap('', tazeFiltre(filtre), tazeSayfa + 1, TAZE_LIMIT)
      .then((d) => { setTaze((alt) => [...alt, ...d.ilanlar.filter((x) => !alt.some((a) => a.id === x.id))]); setTazeSayfa(d.sayfa || tazeSayfa + 1) })
      .catch(() => {})
      .finally(() => setTazeMehr(false))
  }
  // Filter-Chips nur für Hauptkategorien, die gerade İlanlar haben (echte Slugs, Zähler vom Server)
  const chipKats = kategoriler.filter((k) => (anaKatZahl[k.id] || 0) > 0)
  const hatSifir = sifirZahl > 0
  const gefiltert = taze

  const setzeFiltre = (f: string) => { setFiltre(f); setFiltreZaehler((n) => n + 1) }
  const trend = kategoriler.filter((k) => KATEGORI_FOTO[k.id])
  const supers = boosted || []

  return (
    <div className="kb-anim pb-6">
      <section className="kb-hero kb-wrap">
        <KbHero
          listings={listings}
          onKategori={onKategori}
          onIlanVer={onOpenSell}
          onIlan={onSelectProduct}
          onIlanlar={onKesfet}
        />
        <div className="kb-marq" aria-hidden="true">
          <div className="tr">
            {[...LAUFBAND, ...LAUFBAND].map(([ic, tx], k) => <span key={k}><i className={`ti ${ic}`} />{t(tx)}</span>)}
          </div>
        </div>
      </section>

      {trend.length > 0 && (
        <section className="kb-sec kb-wrap">
          <div className="kb-sec-h">
            <h2>{t('Trend Kategoriler')}</h2>
            <button type="button" className="kb-link" onClick={() => onGezgin(null)}>{t('Tümünü Gör →')}</button>
          </div>
          <KbSlider min={[120, 150]} label={t('Trend kategoriler')}>
            {trend.map((k) => (
              <button type="button" key={k.id} className="kb-tcat" onClick={() => onGezgin(k.id)}>
                <div className="im">
                  <img loading="lazy" src={KATEGORI_FOTO[k.id]} alt="" />
                  <KatIcon icon={k.icon} />
                  <KatEtiket kat={k} />
                </div>
                <b>{k.label}</b>
              </button>
            ))}
          </KbSlider>
        </section>
      )}

      <section className="kb-wrap" style={{ paddingBottom: 20 }}>
        <div className="kb-sec-h">
          <div><span className="kb-eyebrow">★ {t('Öne çıkan')}</span><h2>{t('Süper İlanlar')}</h2></div>
          {supers.length > 0 && <button type="button" className="kb-link" onClick={onKesfet}>{t('Tümünü Gör →')}</button>}
        </div>
        {boosted === null ? null : supers.length ? (
          <KbSlider min={[150, 230]} label={t('Süper ilanlar')}>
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
          </KbSlider>
        ) : (
          <div className="kb-bos" style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span className="kb-ki lg" style={{ background: 'var(--redsoft)', color: 'var(--red2)', boxShadow: 'none' }}><i className="ti ti-star" /></span>
            <span style={{ flex: '1 1 220px' }}>{t('Şu anda öne çıkarılmış ilan yok. İlanını ana sayfa vitrininde göstermek için paketlere göz at.')}</span>
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onPaketler}>{t('Paketler')}</button>
          </div>
        )}
      </section>

      <section className="kb-sec kb-wrap">
        <div className="kb-sec-h">
          <h2>{t('Taze ilanlar')}</h2>
          <div className="kb-view-t" role="group" aria-label={t('Görünüm')}>
            <button type="button" className={raster ? 'on' : ''} aria-label={t('Kılavuz görünümü')} aria-pressed={raster} onClick={() => setRaster(true)}>
              <i className="ti ti-layout-grid" />
            </button>
            <button type="button" className={raster ? '' : 'on'} aria-label={t('Liste görünümü')} aria-pressed={!raster} onClick={() => setRaster(false)}>
              <i className="ti ti-list" />
            </button>
          </div>
        </div>
        {(chipKats.length > 0 || hatSifir) && (
          <KbSlider chips gap={8} style={{ marginBottom: 10 }}>
            <button type="button" className={`kb-chip${filtre === 'all' ? ' on' : ''}`} onClick={() => setzeFiltre('all')}>{t('Tümü')}</button>
            {hatSifir && (
              <button type="button" className={`kb-chip${filtre === 'sifir' ? ' on' : ''}`} onClick={() => setzeFiltre('sifir')}>✦ {t('Sıfır')} <span className="kb-sub-n">{sifirZahl}</span></button>
            )}
            {chipKats.map((k) => (
              <button type="button" key={k.id} className={`kb-chip${filtre === k.id ? ' on' : ''}`} onClick={() => setzeFiltre(k.id)}>{k.label} <span className="kb-sub-n">{anaKatZahl[k.id]}</span></button>
            ))}
          </KbSlider>
        )}
        {gefiltert.length ? (
          <div className={`kb-grid${raster ? '' : ' list'}`}>
            {gefiltert.map((l) => (
              <ProductCard
                key={`${l.id}-${filtreZaehler}`}
                listing={mitFav(l)}
                isGridView={raster}
                className="enter"
                onSelect={() => onSelectProduct(l)}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        ) : (
          <div className="kb-bos">{tazeLaedt ? t('İlanlar yükleniyor…') : t('Bu filtrede ilan yok.')}</div>
        )}
        {taze.length > 0 && (
          <div className="kb-mehr">
            <small>{t('{n} / {m} ilan', { n: taze.length.toLocaleString(yerel()), m: tazeToplam.toLocaleString(yerel()) })}</small>
            {taze.length < tazeToplam && (
              <button type="button" className="kb-btn kb-btn-ghost" onClick={tazeMehrLaden} disabled={tazeMehr}>
                {tazeMehr ? t('Yükleniyor…') : t('Daha fazla yükle')}
              </button>
            )}
            <button type="button" className="kb-link" onClick={() => (filtre !== 'all' && filtre !== 'sifir' ? onKategori(filtre) : onKesfet())}>
              {t('Tüm ilanlar ve filtreler →')}
            </button>
          </div>
        )}
      </section>

      {/* Sammelliste 2, Punkt 20: Kimlik-Band mit Slogan */}
      <section className="kb-sec kb-wrap">
        <KimlikBand />
      </section>

      <section className="kb-sec kb-wrap">
        <div className="kb-sec-h">
          <div><span className="kb-eyebrow">{t('Nasıl çalışır?')}</span><h2>{t('Kimliği doğrulanmış satıcılarla alışveriş')}</h2></div>
          <a href="#/nasil-calisir">{t('Daha fazla →')}</a>
        </div>
        <NasilCalisirAkis />
      </section>

      {kategoriler.length > 0 && (
        <section className="kb-sec kb-wrap">
          <div className="kb-sec-h">
            <div><span className="kb-eyebrow">{t('Kategori gezgini')}</span><h2>{t('Tüm kategoriler')}</h2></div>
            <button type="button" className="kb-link" onClick={() => onGezgin(null)}>{t('Gezgini aç →')}</button>
          </div>
          <div className="kb-allk">
            {kategoriler.map((k) => {
              const g = k.gruppen.map((x) => x.label)
              return (
                <button type="button" key={k.id} onClick={() => onGezgin(k.id)}>
                  <KatIcon icon={k.icon} gross />
                  <KatEtiket kat={k} />
                  <b>{k.label}</b>
                  <small>{g.slice(0, 3).join(' · ')}{g.length > 3 ? ' …' : ''}</small>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* In der Android-App kein „Uygulamayı indir“-Block mit Store-Badges (App-Vertrag 2) –
          dann auch keine leere Section (sonst graue Fläche über dem Fußbereich) */}
      {!IST_APP && (
        <section className="kb-sec kb-wrap">
          <UygulamaBlok onIlanVer={onOpenSell} />
        </section>
      )}
    </div>
  )
}
