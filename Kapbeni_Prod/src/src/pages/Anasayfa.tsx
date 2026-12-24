// ════════════════════════════════════════════════════════════════════════════
//  Startseite nach Entwurf A „Pazar“ (UI A Stufe 1, 02.12.2026). Nur echte Daten:
//   1. Hero-Slider            GET /api/slider                     (components/kb/KbHero)
//   0. Duyuru-Band            GET /api/duyurular (Admin › İçerik › Duyurular, P10)  (components/kb/DuyuruBandi)
//   2. Laufband               Admin › İçerik › Ana Sayfa Metinleri (P10), Rückfall = feste Aussagen ohne Zahlen
//   3. Trend Kategoriler      /api/kategoriler, nur mit Foto      (Tap öffnet den Gezgin)
//   4. Süper İlanlar          GET /api/ilanlar/boosted – nur echte Süper (P5 Variante A, 09.12.2026),
//                             ohne Süper wird der Bereich ausgeblendet
//   5. Taze ilanlar           GET /api/arama (En yeni), lädt beim Scrollen von selbst nach (Burak 06.12.2026),
//                             Chips = Hauptkategorien mit Zählern aus der Suche + Sıfır (Stufe B).
//                             İl-Auswahl („İlinizdeki ilanlar“): gemerkte Wahl (kb_il) › İl aus dem Profil ›
//                             Tüm Türkiye; „Konumumu kullan“ über GET /api/iller/konum (eigener Server).
//   6. Nasıl çalışır?         4 Schritte                          (components/kb/NasilCalisirAkis)
//   7. Tüm kategoriler        Kacheln mit Icon, Name, ersten 3 Gruppen → Gezgin
//   8. App-Block              Handy-Animation + Original-Badges   (components/kb/UygulamaBlok)
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState, lazy, Suspense, type ComponentType } from 'react'
import { ve, ilanZuListing, type Listing } from '../api'
import { aramaYap, type AramaFiltre } from '../api/arama'
import { useKategoriAgac, KATEGORI_FOTO } from '../data/kategoriAgac'
import ProductCard from '../components/ProductCard'
import KbHero from '../components/kb/KbHero'
import KatIcon, { KatEtiket } from '../components/kb/KatIcon'
import NasilCalisirAkis from '../components/kb/NasilCalisirAkis'
import UygulamaBlok from '../components/kb/UygulamaBlok'
import BewertungsBlock from '../components/kb/BewertungsBlock'
import KimlikBand from '../components/kb/KimlikBand'
import DuyuruBandi from '../components/kb/DuyuruBandi'
import KurumsalBanner from '../components/kb/KurumsalBanner'
import CankartimSlider from '../components/kb/CankartimSlider'
import { useIcerik, metin } from '../lib/icerik'
import { IST_APP } from '../lib/app'
import KbSlider from '../components/kb/KbSlider'
import SuperNot from '../components/kb/SuperNot'   // Fix 29: Erklärhinweis (Örnek-Teil nur mit Örnek-Karten)
import { t, yerel } from '../lib/dil'
import { useIller, tuerkischGleich } from '../data/iller'
// Eigener Chunk (rund 50 KB Siegelgrafik); lässt er sich nicht laden, fehlt nur die Werbung
const SecuritySlider = lazy<ComponentType>(() => import('../components/kb/SecuritySlider').catch(() => ({ default: () => null })))

// Sammelliste 4 (P24, Burak 06.12.2026): Am Handy (< 700 px, App und Browser) füllen Banner + „Trend Kategoriler“
// genau den ersten Bildschirm; die nächste Überschrift („Öne çıkan“) beginnt erst beim Scrollen. Kein fester
// Pixelwert: verfügbare Höhe = sichtbare Höhe − Oberkante des Blocks − untere Leiste (inkl. Safe-Area).
// Die Kartenbilder wachsen mit (höchstens 2,2-fach); reicht das nicht, bekommt der Block eine Mindesthöhe.
// Auf sehr kleinen Bildschirmen (kein Platz übrig) bleibt alles wie bisher. Desktop unverändert.
function useTrendFuellen(ref: React.RefObject<HTMLElement>, abh: unknown) {
  useEffect(() => {
    const sec = ref.current
    if (!sec || typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 699px)')
    let breite = window.innerWidth
    const rechnen = () => {
      sec.classList.remove('gross'); sec.style.removeProperty('--kb-trend-im'); sec.style.minHeight = ''
      if (!mq.matches) return
      const im = sec.querySelector('.kb-tcat .im') as HTMLElement | null
      if (!im) return
      const nav = document.querySelector('.kb-bnav') as HTMLElement | null
      const nr = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null
      // die kaydir-Leiste ist oben 24 px durchsichtig (Platz für den „+“-Knopf)
      const unten = nr ? Math.max(0, window.innerHeight - (nr.top + (nav!.classList.contains('kaydir') ? 24 : 0))) : 0
      const r = sec.getBoundingClientRect()
      const oben = r.top + window.scrollY
      const verfuegbar = window.innerHeight - unten - oben
      const extra = verfuegbar - r.height
      if (extra <= 4) return
      const imH = im.getBoundingClientRect().height
      const neu = Math.min(imH + extra, imH * 2.2)
      sec.style.setProperty('--kb-trend-im', `${Math.floor(neu)}px`)
      sec.classList.add('gross')
      if (imH + extra > neu) sec.style.minHeight = `${Math.ceil(verfuegbar)}px`
    }
    // erst nach dem Aufbau des Sliders messen (Kartenbreite kommt per JS)
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(rechnen) })
    const spaet = window.setTimeout(rechnen, 600)
    // nur bei echter Größenänderung (Drehen), nicht beim Ein-/Ausblenden der Adressleiste
    const resize = () => { if (Math.abs(window.innerWidth - breite) > 20 || !sec.classList.contains('gross')) { breite = window.innerWidth; rechnen() } }
    window.addEventListener('resize', resize)
    window.addEventListener('orientationchange', rechnen)
    return () => { cancelAnimationFrame(raf); clearTimeout(spaet); window.removeEventListener('resize', resize); window.removeEventListener('orientationchange', rechnen) }
  }, [ref, abh])
}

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
  /** Banner: Firmenkonto eröffnen bzw. Sammel-Upload in Mağazam */
  onKurumsalAc: () => void
  onTopluYukle: () => void
  /** İl aus dem Profil (users.sehir), Vorschlag für „İlinizdeki ilanlar“ */
  profilIl?: string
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

export default function Anasayfa({ listings, favIds: favIdsProp, onSelectProduct, onToggleFavorite, onOpenSell, onGezgin, onKategori, onKesfet, onPaketler, profilIl, onKurumsalAc, onTopluYukle }: Props) {
  const { kategoriler } = useKategoriAgac()
  const [boosted, setBoosted] = useState<Listing[] | null>(null)
  // Security-Werbung nur, wenn die Siegel eingeschaltet sind (site_ayarlari siegel_sichtbar; Burak 24.12.2026: aus, bis der Anwalt antwortet)
  const [siegelAcik, setSiegelAcik] = useState(false)
  useEffect(() => {
    ve.get<{ siegel?: { publicId?: string } }>('/auth/yapilandirma').then((d) => setSiegelAcik(!!d?.siegel?.publicId)).catch(() => {})
  }, [])
  const [filtre, setFiltre] = useState<string>('all')
  const [raster, setRaster] = useState(true)
  const [filtreZaehler, setFiltreZaehler] = useState(0)

  // Süper/Öne çıkan (Sammelliste 27, P5 Variante A, 09.12.2026): NUR echte, laufende Süper-İlanlar
  // (/boosted = boost_type='super' + boost_bitis > jetzt). Keine Füllkarten mehr aus „en yeni“ – das Karussell
  // darf kürzer sein; bei 0 Süper wird der ganze Bereich ausgeblendet.
  useEffect(() => {
    let ok = true
    ve.get<any[]>('/ilanlar/boosted')
      .then((d) => {
        const echte = (Array.isArray(d) ? d : []).map((x) => ({ ...ilanZuListing(x), super: true }))
        if (ok) setBoosted(echte)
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
  // İl für die Liste: gemerkte Wahl ('' = Tüm Türkiye) vor dem Profil-İl
  const iller = useIller()
  const [il, setIlRoh] = useState<string>(() => { try { return localStorage.getItem('kb_il') ?? '' } catch { return '' } })
  useEffect(() => {
    let gemerkt: string | null = null
    try { gemerkt = localStorage.getItem('kb_il') } catch { /* ohne Speicher */ }
    if (gemerkt === null && profilIl) setIlRoh(profilIl)
  }, [profilIl])
  const setIl = (v: string) => { setIlRoh(v); try { localStorage.setItem('kb_il', v) } catch { /* ohne Speicher */ } }
  const [konumLaeuft, setKonumLaeuft] = useState(false)
  const [konumHata, setKonumHata] = useState(false)
  const konumuKullan = () => {
    if (!navigator.geolocation) { setKonumHata(true); return }
    setKonumLaeuft(true); setKonumHata(false)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const d = await ve.get<{ il: string }>(`/iller/konum?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`)
          if (d?.il) setIl(d.il); else setKonumHata(true)
        } catch { setKonumHata(true) }
        setKonumLaeuft(false)
      },
      () => { setKonumLaeuft(false); setKonumHata(true) },
      { timeout: 10000, maximumAge: 10 * 60 * 1000, enableHighAccuracy: false },
    )
  }
  const tazeFiltre = (f: string): AramaFiltre => ({
    siralama: 'en-yeni',
    ...(il ? { il } : {}),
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
  }, [filtre, il])
  const [tazeMehr, setTazeMehr] = useState(false)
  const tazeMehrLaden = () => {
    if (tazeMehr) return
    setTazeMehr(true)
    aramaYap('', tazeFiltre(filtre), tazeSayfa + 1, TAZE_LIMIT)
      .then((d) => { setTaze((alt) => [...alt, ...d.ilanlar.filter((x) => !alt.some((a) => a.id === x.id))]); setTazeSayfa(d.sayfa || tazeSayfa + 1) })
      .catch(() => {})
      .finally(() => setTazeMehr(false))
  }
  // Endlos-Liste: kommt das Listenende in Sicht, die nächste Seite holen
  const ende = useRef<HTMLDivElement>(null)
  const mehrRef = useRef(tazeMehrLaden)
  mehrRef.current = tazeMehrLaden
  const nochMehr = !tazeLaedt && taze.length > 0 && taze.length < tazeToplam
  useEffect(() => {
    const el = ende.current
    if (!el || !nochMehr || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) mehrRef.current() }, { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [nochMehr, taze.length])
  // Filter-Chips nur für Hauptkategorien, die gerade İlanlar haben (echte Slugs, Zähler vom Server)
  const chipKats = kategoriler.filter((k) => (anaKatZahl[k.id] || 0) > 0)
  const hatSifir = sifirZahl > 0
  const gefiltert = taze

  const setzeFiltre = (f: string) => { setFiltre(f); setFiltreZaehler((n) => n + 1) }
  const trend = kategoriler.filter((k) => KATEGORI_FOTO[k.id])
  const supers = boosted || []
  const trendRef = useRef<HTMLElement>(null)
  useTrendFuellen(trendRef, trend.length)
  // P10: Laufband aus dem Admin (alle Sprachen), sonst die feste Liste
  const { laufband: lbDb } = useIcerik()
  const laufband: [string, string][] = lbDb ? lbDb.map((x) => [x.ikon, metin(x.metin)]) : LAUFBAND.map(([ic, tx]) => [ic, t(tx)])

  return (
    <div className="kb-anim pb-6">
      <DuyuruBandi />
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
            {[...laufband, ...laufband].map(([ic, tx], k) => <span key={k}><i className={`ti ${ic}`} />{tx}</span>)}
          </div>
        </div>
      </section>

      {trend.length > 0 && (
        <section className="kb-sec kb-wrap kb-trend-sec" ref={trendRef}>
          <div className="kb-sec-h">
            <h2>{t('Trend Kategoriler')}</h2>
            <button type="button" className="kb-link" onClick={() => onGezgin(null)}>{t('Tümünü Gör →')}</button>
          </div>
          <KbSlider min={[100, 150]} label={t('Trend kategoriler')}>
            {trend.map((k) => (
              // Paket P3: Trend-Kachel springt direkt in die Kategorie
              <button type="button" key={k.id} className="kb-tcat" onClick={() => onKategori(k.id)}>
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

      {/* Burak 24.12.2026: Banner für gewerbliche Verkäufer direkt unter Trend Kategoriler */}
      <KurumsalBanner onHesapAc={onKurumsalAc} onYukle={onTopluYukle} />

      {supers.length > 0 && (
      <section className="kb-wrap" style={{ paddingBottom: 20 }}>
        <div className="kb-sec-h">
          <div><span className="kb-eyebrow">★ {t('Öne çıkan')}</span><h2>{t('Süper İlanlar')}</h2></div>
          <button type="button" className="kb-link" onClick={onKesfet}>{t('Tümünü Gör →')}</button>
        </div>
        {/* Gestaltung 21 §3: Hinweis über der Reihe; Platz für einen evtl. „Reklam“-Vermerk (klärt der Anwalt) */}
        <p className="kb-f-hint" style={{ margin: '-10px 0 10px' }}>{t('Öne çıkan ilanlar · dönüşümlü gösterilir')}</p>
        <SuperNot ilanlar={supers} />
        <KbSlider min={[150, 230]} label={t('Süper ilanlar')}>
          {supers.map((l) => (
            <ProductCard
              key={l.id}
              listing={mitFav(l)}
              isGridView
              super
              onSelect={() => onSelectProduct(l)}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </KbSlider>
      </section>
      )}

      {/* Sammelliste 2, Punkt 20: Kimlik-Band mit Slogan */}
      <section className="kb-sec kb-wrap">
        <KimlikBand />
      </section>

      {/* Burak 24.12.2026: Cankartım-Werbung zwischen Kimlik-Band und Taze ilanlar */}
      <CankartimSlider />

      <section className="kb-sec kb-wrap">
        <div className="kb-sec-h">
          <h2>{il ? t('İlinizdeki ilanlar') : t('Taze ilanlar')}</h2>
          <div className="kb-view-t" role="group" aria-label={t('Görünüm')}>
            <button type="button" className={raster ? 'on' : ''} aria-label={t('Kılavuz görünümü')} aria-pressed={raster} onClick={() => setRaster(true)}>
              <i className="ti ti-layout-grid" />
            </button>
            <button type="button" className={raster ? '' : 'on'} aria-label={t('Liste görünümü')} aria-pressed={!raster} onClick={() => setRaster(false)}>
              <i className="ti ti-list" />
            </button>
          </div>
        </div>
        <div className="kb-konum">
          <label>
            <i className="ti ti-map-pin" aria-hidden="true" />
            <select value={iller.find((x) => tuerkischGleich(x.ad, il))?.ad ?? il} aria-label={t('İl seç')}
              onChange={(e) => { setIl(e.target.value); setFiltre('all') }}>
              <option value="">{t('Tüm Türkiye')}</option>
              {il && !iller.some((x) => tuerkischGleich(x.ad, il)) && <option value={il}>{il}</option>}
              {iller.map((x) => <option key={x.kod} value={x.ad}>{x.ad}</option>)}
            </select>
          </label>
          <button type="button" className="kb-link-sm" onClick={konumuKullan} disabled={konumLaeuft}>
            <i className="ti ti-current-location" aria-hidden="true" />{konumLaeuft ? t('Konum alınıyor…') : t('Konumumu kullan')}
          </button>
          {konumHata && <small style={{ color: 'var(--mute)', flexBasis: '100%' }}>{t('Konum alınamadı. İli listeden seçebilirsin.')}</small>}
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
          <div className="kb-bos">
            {tazeLaedt ? t('İlanlar yükleniyor…') : il && filtre === 'all' ? t('Bu ilde henüz ilan yok.') : t('Bu filtrede ilan yok.')}
            {!tazeLaedt && il && (
              <div style={{ marginTop: 10 }}><button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setIl('')}>{t('Tüm Türkiye’deki ilanları göster')}</button></div>
            )}
          </div>
        )}
        <div ref={ende} className="kb-feed-ende" aria-hidden="true" />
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

      {/* Burak 24.12.2026: Compendus-Security-Werbung unter Taze ilanlar */}
      {siegelAcik && <Suspense fallback={<div style={{ minHeight: 420 }} />}><SecuritySlider /></Suspense>}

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
                // Paket P3: direkter Sprung in die Kategorie, der Gezgin bleibt über „Gezgini aç →“ erreichbar
                <button type="button" key={k.id} onClick={() => onKategori(k.id)}>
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
          <BewertungsBlock />
        </section>
      )}
    </div>
  )
}
