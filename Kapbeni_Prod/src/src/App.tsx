import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Heart, ChevronUp, CheckCircle } from 'lucide-react'
import { ve, ilanZuListing, ilanlarApi as ilanlarApiEdit, DURUM_ETIKET } from './api'

import Navbar from './components/Navbar'
import BottomNav from './components/BottomNav'
import StagingBanner from './components/StagingBanner'
import Footer from './components/Footer'
import ProductCard from './components/ProductCard'
import Chatbot from './components/Chatbot'
// UI A Stufe 1 (Entwurf A „Pazar“): Kategorie-Leiste, Kategori gezgini, neue Startseite
import KategoriLeiste from './components/kb/KategoriLeiste'
import KategoriGezgini from './components/kb/KategoriGezgini'
import Anasayfa from './pages/Anasayfa'

import Discover from './pages/Discover'
import Messages from './pages/Messages'
import Details from './pages/Details'
import SellerProfile from './pages/SellerProfile'
import Dashboard from './pages/Dashboard'
import AdminPanel from './pages/AdminPanel'
import Profile from './pages/Profile'
import Settings from './pages/Settings'

import SellModal from './components/SellModal'
import type { IlanVorgabe, IlanAenderung, IlanEkstra } from './components/SellModal'
import AuthModal from './components/AuthModal'
import DestekMerkezi from './components/DestekMerkezi'
import KYCModal from './modals/KYCModal'
import GSMModal from './modals/GSMModal'
import EditProfileModal from './modals/EditProfileModal'
import PackagesModal from './modals/PackagesModal'

import Hakkimizda from './pages/legal/Hakkimizda'
import NasilCalisir from './pages/legal/NasilCalisir'
// Arbeitspaket D: alle 15 Rechtstexte ueber eine Komponente (ersetzt die
// frueheren Einzelseiten Kullanım/Gizlilik/Mesafeli/Çerez/İade/Güvenli Alışveriş)
import HukukSayfasi from './pages/legal/HukukSayfasi'
import { HUKUK_SLUGS, HUKUK_ALIAS } from './pages/legal/hukukMetinleri'

import { useAuth } from './context/AuthContext'
import { ilanlarApi, favorilerApi } from './api'
import { useKategoriAgac, dbIdVonSlug, invalidateKategoriAgac } from './data/kategoriAgac'
import { navZuHash, hashZuNav, navSchluessel, legalSlug, type NavState } from './navigation'
import { useBildirimOzet } from './lib/bildirimOzet'
import { nachZurueck, popVonOverlay } from './lib/geriTusu'
import type { Listing } from './api'

// Einzelnes Inserat aus der API in die Listing-Form bringen — wird gebraucht,
// wenn eine Detail-URL direkt aufgerufen oder mitten in der Navigation neu
// geladen wird und das Inserat noch nicht in der Liste steht.
// Die Abbildung selbst liegt in api/index.ts, damit "Benzer Ilanlar" dieselbe nutzt.
const einzelnesIlanZuListing = ilanZuListing

export default function App() {
  // Nur echte İlanlar aus der API (UI A Stufe 1: data/mockData.ts entfernt). Kein
  // Zwischenspeicher mehr in localStorage — dort lagen bei alten Besuchen noch Musterdaten.
  const [listings, setListings] = useState<Listing[]>([])
  useEffect(() => {
    try { localStorage.removeItem('kapbeni_listings'); localStorage.removeItem('kapbeni_chats') } catch { /* egal */ }
  }, [])
  const { kategoriler: kategorilerRef } = useKategoriAgac()
  // Anfangszustand synchron aus der URL ableiten. Wuerde das erst ein Effect
  // tun, rendert React zuerst mit tab='home' — der Push-Effect sieht diesen
  // Zwischenstand und schiebt einen erfundenen '#/'-Eintrag in die Historie.
  const initialNav = typeof window !== 'undefined' ? hashZuNav(window.location.hash) : null
  const [activeTab, setActiveTab] = useState(initialNav?.tab || 'home')
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null)
  const [sellerProfileId, setSellerProfileId] = useState<string | null>(initialNav?.saticiId ?? null)
  const [dashboardTab, setDashboardTab] = useState<string | undefined>(initialNav?.panelTab ?? undefined)
  const [searchTerm, setSearchTerm] = useState(initialNav?.q ?? '')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(initialNav?.kategori ?? null)
  const [showSellModal, setShowSellModal] = useState(false)
  // Bearbeiten benutzt dieselbe Maske; gesetzte Vorgabe = Bearbeiten-Modus.
  const [bearbeiteVorgabe, setBearbeiteVorgabe] = useState<IlanVorgabe | null>(null)
  // Wird nach Bearbeiten/Loeschen erhoeht; Ansichten mit eigener Liste
  // (Dashboard) laden daraufhin neu.
  const [listenSignal, setListenSignal] = useState(0)
  const [showAuthModal, setShowAuthModal] = useState(false)
  // Destek Merkezi und Paketler haben seit v1.30 eine eigene Route (#/destek, #/paketler)
  const [ekRoute, setEkRoute] = useState<'destek' | 'paketler' | null>(initialNav?.ek ?? null)
  const destekOpen = ekRoute === 'destek'
  const setDestekOpen = (an: boolean) => { if (an) setEkRoute('destek'); else zurueck(() => setEkRoute(null)) }
  const [destekTab, setDestekTab] = useState<'taleplerim' | 'yeni' | 'oneriler'>('taleplerim')
  const [showKYCModal, setShowKYCModal] = useState(false)
  const [showGSMModal, setShowGSMModal] = useState(false)
  const [showEditProfile, setShowEditProfile] = useState(false)
  const showPackages = ekRoute === 'paketler'
  const setShowPackages = (an: boolean) => { if (an) setEkRoute('paketler'); else zurueck(() => setEkRoute(null)) }
  const { isLoggedIn, user } = useAuth()
  // Kategorie-Vorwahl fuer die İlan-ver-Maske (Stufe 3): aus einer Kategorieseite geoeffnet = deren Slug.
  // Manche Aufrufer geben das Klick-Ereignis mit, deshalb nur echte Zeichenketten uebernehmen.
  const [sellVorwahl, setSellVorwahl] = useState<string | null>(null)
  const openSell = (k?: unknown) => {
    if (!isLoggedIn) { setShowAuthModal(true); return }
    setSellVorwahl(typeof k === 'string' ? k : (activeTab === 'discover' ? selectedCategory : null))
    setShowSellModal(true)
  }
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialNav?.sohbetId ?? null)
  // Vorformulierter Chat-Text aus "Hemen Al" — wird einmalig ins Eingabefeld
  // uebernommen und dann geleert. Kein Checkout, keine Zahlung.
  const [chatVorlage, setChatVorlage] = useState<string | null>(null)
  // Kategori gezgini (Entwurf A): offen + Hauptkategorie, an der er öffnet
  const [gezgin, setGezgin] = useState<{ id: string | null } | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [showBackToTop, setShowBackToTop] = useState(false)


  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 400)
    }
    window.addEventListener('scroll', onScroll)
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const fetchListings = () => {
    // Bis zu 48 İlanlar (Grenze der API); Startseite und Keşfet filtern daraus.
    // Favoriten-Markierung bleibt beim Nachladen erhalten.
    ilanlarApi
      .getAll({ limit: '48' })
      .then((data: any) => {
        const items: any[] = (data && data.ilanlar) || []
        setListings((prev) => {
          const fav = new Set(prev.filter((l) => l.isFavorite).map((l) => l.id))
          return items.map((item) => {
            const l = ilanZuListing(item)
            return fav.has(l.id) ? { ...l, isFavorite: true } : l
          })
        })
      })
      .catch(() => {})
  }

  useEffect(() => {
    fetchListings()
  }, [])

  const [hash, setHash] = useState(typeof window !== 'undefined' ? window.location.hash : '')
  // Kam der Nutzer aus der App auf eine Rechtsseite? Dann fuehrt „Geri" per
  // history.back() zurueck; bei Direkteinstieg ersetzt es die Seite durch die Startseite.
  const legalAusApp = useRef(false)
  const legalZurueck = useCallback(() => {
    if (legalAusApp.current) window.history.back()
    else window.location.replace(window.location.pathname + window.location.search + '#/')
  }, [])
  useEffect(() => {
    const onHashChange = (e: HashChangeEvent) => {
      const alt = '#' + (e.oldURL.split('#')[1] || '')
      if (legalSlug(window.location.hash) && !legalSlug(alt)) legalAusApp.current = true
      setHash(window.location.hash)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  // ══ Browser-History ══════════════════════════════════════════════════════
  // Jede sichtbare Ansicht bekommt einen eigenen History-Eintrag, damit der
  // native Zurueck-Button durch die App laeuft statt kapbeni.com zu verlassen.
  // Modals (Sat, Giris, KYC, GSM, Paketler, Destek, Filter) bleiben bewusst
  // aussen vor — sie sind keine eigene Route.
  const aktuellerLegalSlug = legalSlug(hash)
  const legalAktiv = aktuellerLegalSlug !== null
  // Alias-Adressen (z. B. #/mesafeli-satis-sozlesmesi) auf die kanonische Route umschreiben,
  // ohne neuen History-Eintrag
  useEffect(() => {
    if (aktuellerLegalSlug && HUKUK_ALIAS[aktuellerLegalSlug]) {
      window.location.replace(window.location.pathname + window.location.search + '#/' + HUKUK_ALIAS[aktuellerLegalSlug])
    }
  }, [aktuellerLegalSlug])
  const navAktuell: NavState = {
    tab: activeTab,
    ilanId: activeTab === 'details' ? (selectedListing?.id ?? null) : null,
    kategori: activeTab === 'discover' ? selectedCategory : null,
    saticiId: activeTab === 'satici' ? sellerProfileId : null,
    panelTab: activeTab === 'dashboard' ? (dashboardTab ?? null) : null,
    sohbetId: activeTab === 'messages' ? selectedChatId : null,
    q: activeTab === 'discover' && !selectedCategory ? (searchTerm || null) : null,
    ek: ekRoute,
  }
  const vonPopstate = useRef(false)
  // Scrollposition beim letzten Klick/Tastendruck (K, v1.30) — Grundlage fuer
  // das Wiederherstellen beim Zurueckgehen.
  const yVorKlick = useRef({ y: 0, t: 0 })
  useEffect(() => {
    const merken = () => { yVorKlick.current = { y: window.scrollY, t: Date.now() } }
    window.addEventListener('pointerdown', merken, true)
    window.addEventListener('keydown', merken, true)
    return () => { window.removeEventListener('pointerdown', merken, true); window.removeEventListener('keydown', merken, true) }
  }, [])
  const letzterSchluessel = useRef<string | null>(null)
  // Bei einer Detail-URL kann selectedListing nicht synchron gesetzt werden.
  // Bis der Initial-Restore es nachgeholt hat, darf der Push-Effect nichts
  // schreiben — sonst landet der Zwischenstand "details ohne ilanId" als
  // zusaetzlicher Eintrag mit Startseiten-URL in der Historie.
  const initialBereitRef = useRef(!(initialNav?.tab === 'details' && !!initialNav?.ilanId))
  // Position im App-eigenen History-Stack. Nur wenn sie > 0 ist, existiert ein
  // eigener Eintrag davor — sonst wuerde history.back() die Seite verlassen
  // (z.B. wenn jemand direkt auf einer Detail-URL eingestiegen ist).
  const navIdxRef = useRef(0)
  const ladeZielRef = useRef<string | null>(null)
  const listingsRef = useRef(listings)
  listingsRef.current = listings

  // Zustand aus einem History-Eintrag (oder einer Deep-Link-URL) herstellen
  const navAnwenden = useCallback((z: NavState) => {
    setActiveTab(z.tab)
    setSelectedCategory(z.kategori ?? null)
    setSellerProfileId(z.saticiId ?? null)
    setDashboardTab(z.panelTab ?? undefined)
    setSelectedChatId(z.sohbetId ?? null)
    setSearchTerm(z.q ?? '')
    setEkRoute(z.ek ?? null)
    if (z.tab === 'details' && z.ilanId) {
      const vorhanden = listingsRef.current.find((l) => l.id === z.ilanId)
      if (vorhanden) setSelectedListing(vorhanden)
      else {
        // Direktaufruf oder Reload: Inserat steht noch nicht in der Liste.
        // Sofort einen Platzhalter mit der richtigen ID setzen, damit gar kein
        // Zwischenzustand "tab=details ohne ilanId" entsteht (der wuerde als
        // Startseiten-URL in die Historie wandern).
        const ziel = z.ilanId
        ladeZielRef.current = ziel
        setSelectedListing({ id: ziel, title: '', price: 0, category: '', categorySlug: '',
          location: '', date: '', image: '', description: '', sellerName: '', sellerPhone: '',
          isFavorite: false, condition: '' } as Listing)
        ve.get<any>(`/ilanlar/${ziel}`)
          .then((d) => {
            // Spaet eintreffende Antwort einer inzwischen verlassenen Ansicht verwerfen
            if (ladeZielRef.current !== ziel) return
            // Form pruefen, nicht nur Truthiness: /ilanlar/boosted etwa liefert
            // ein Array mit 200 und erzeugte sonst ein Geisterinserat unter
            // #/ilan/undefined.
            ladeZielRef.current = null
            if (d && !Array.isArray(d) && (d.uuid || d.id)) setSelectedListing(einzelnesIlanZuListing(d))
            else { setActiveTab('home'); setSelectedListing(null) }
          })
          .catch(() => {
            if (ladeZielRef.current !== ziel) return
            ladeZielRef.current = null
            setActiveTab('home'); setSelectedListing(null)
          })
      }
    } else if (z.tab !== 'details') {
      setSelectedListing(null)
    }
  }, [])

  // Eingebaute "Geri Dön"-Knoepfe sollen sich wie der Browser-Zurueck verhalten
  // und tatsaechlich eine Station zurueckgehen, statt eine neue anzulegen. Nur
  // wenn es keinen eigenen Eintrag davor gibt (Direkteinstieg per Link), greift
  // das uebergebene Ziel.
  const zurueck = useCallback((fallback: () => void) => {
    if (navIdxRef.current > 0) window.history.back()
    else fallback()
  }, [])

  // Beim ersten Rendern die URL auswerten (Deep-Link / Reload)
  useEffect(() => {
    const ziel = hashZuNav(window.location.hash)
    if (ziel) {
      letzterSchluessel.current = navSchluessel(ziel)
      // Tab/Kategorie/… stehen dank initialNav schon richtig; nachzuladen ist
      // nur das Inserat einer Detail-URL.
      if (ziel.tab === 'details' && ziel.ilanId) navAnwenden(ziel)
      window.history.replaceState({ nav: ziel, idx: 0 }, '', navZuHash(ziel))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Zustandswechsel → History-Eintrag
  useEffect(() => {
    if (legalAktiv) return
    if (!initialBereitRef.current) {
      if (navAktuell.tab === 'details' && !navAktuell.ilanId) return
      initialBereitRef.current = true
    }
    const schluessel = navSchluessel(navAktuell)
    const vorher = letzterSchluessel.current
    // Das Flag MUSS vor dem Gleichheits-Guard konsumiert werden: onPop setzt
    // letzterSchluessel bereits auf das Ziel, der Effect kehrt sonst frueh
    // zurueck und laesst vonPopstate auf true stehen — die naechste echte
    // Navigation wuerde dann verschluckt.
    const warPopstate = vonPopstate.current
    vonPopstate.current = false
    if (vorher === schluessel) return
    letzterSchluessel.current = schluessel
    if (warPopstate) return

    // Reines Weitertippen in der Suche ersetzt den Eintrag, statt ihn zu stapeln —
    // sonst entstuende pro Tastendruck ein History-Schritt.
    const nurSuchtext =
      vorher !== null &&
      vorher.split('|').slice(0, 6).join('|') === schluessel.split('|').slice(0, 6).join('|')

    const url = navZuHash(navAktuell)
    const nav = { ...navAktuell }
    const ersetzen = vorher === null || nurSuchtext
    if (!ersetzen) navIdxRef.current += 1
    const idx = navIdxRef.current
    // Erst ausfuehren, wenn kein Zurueck eines gerade geschlossenen Fensters
    // mehr aussteht (sonst entfernte dieses Zurueck den neuen Eintrag wieder).
    nachZurueck(() => {
      if (ersetzen) {
        window.history.replaceState({ ...(window.history.state || {}), nav, idx, ov: undefined }, '', url)
      } else {
        // Scrollposition der verlassenen Station in ihrem Eintrag merken (K)
        // Position VOR dem Klick nehmen: viele Handler springen sofort nach
        // oben (scrollTo top), bevor dieser Effect laeuft.
        const alt = window.history.state
        const y = Date.now() - yVorKlick.current.t < 3000 ? yVorKlick.current.y : window.scrollY
        if (alt && alt.nav) window.history.replaceState({ ...alt, y }, '')
        window.history.pushState({ nav, idx }, '', url)
      }
    })
    // pushState loest kein hashchange aus — den Hash-State selbst nachziehen,
    // sonst haelt App.tsx weiter einen veralteten Wert (Legal-Seiten-Weiche).
    setHash(url)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedListing, selectedCategory, sellerProfileId, dashboardTab, selectedChatId, searchTerm, ekRoute, legalAktiv])

  // Sicherheitsnetz: 'details' ohne Listing rendert einen leeren Inhaltsbereich
  // (App.tsx-Renderweiche verlangt beides). Kann z.B. entstehen, wenn ein
  // Nachladen fehlschlaegt. Dann zurueck auf die Startseite.
  useEffect(() => {
    // Nur greifen, wenn gerade KEIN Inserat nachgeladen wird und der
    // Anfangszustand steht — sonst wuerde ein Deep-Link auf #/ilan/<uuid>
    // abgebrochen, bevor die Antwort da ist.
    if (ladeZielRef.current || !initialBereitRef.current) return
    if (activeTab === 'details' && !selectedListing) setActiveTab('home')
  }, [activeTab, selectedListing])

  // Zurueck/Vorwaerts im Browser
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      // Eintraege ohne eigenen nav-State stammen nicht von uns: die Legal-Seiten
      // navigieren per window.location.hash = '…' bzw. '' und erzeugen dabei
      // einen Eintrag mit state=null. Den Ansichtszustand dann NICHT anfassen —
      // sonst wirft jeder Ausstieg aus den AGB den Nutzer auf die Startseite,
      // statt ihn dorthin zurueckzubringen, wo er herkam.
      if (!e.state || !e.state.nav) { setHash(window.location.hash); return }
      // Ein Fenster wurde geschlossen (X/Escape/Zurueck auf einem Fenster-
      // Eintrag, v1.30): die Ansicht darunter bleibt, die Fenster schliessen
      // sich ueber useGeriKapat selbst.
      if (popVonOverlay()) return
      navIdxRef.current = typeof e.state.idx === 'number' ? e.state.idx : 0
      const ziel: NavState | null = e.state.nav
      if (!ziel) return   // Legal-Seite — darum kuemmert sich der hashchange-Handler
      if (navSchluessel(ziel) === letzterSchluessel.current) { setHash(window.location.hash); return }
      vonPopstate.current = true
      letzterSchluessel.current = navSchluessel(ziel)
      setShowFilters(false)
      navAnwenden(ziel)
      setHash(window.location.hash)
      // Scrollposition der Station wiederherstellen, sobald der Inhalt steht
      const y = typeof e.state.y === 'number' ? e.state.y : 0
      let versuche = 0
      const scrollen = () => {
        window.scrollTo(0, y)
        if (Math.abs(window.scrollY - y) > 2 && ++versuche < 30) window.setTimeout(scrollen, 50)
      }
      window.requestAnimationFrame(scrollen)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [navAnwenden])

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3000)
  }

  const submitListing = async (listing: Listing, files?: File[], video?: File | null, ekstra?: IlanEkstra) => {
    try {
      const [sehir, ilce] = (listing.location || '').split(',').map((s: string) => s.trim())
      const form = new FormData()
      form.append('baslik', listing.title)
      form.append('aciklama', listing.description)
      form.append('fiyat', String(listing.price))
      // Zustand kommt als Code aus der Maske (sifir | yeni_gibi | az_kullanilmis | kullanilmis)
      // Leer = Kategorie ohne Zustand (Emlak, Kiralama, Fabrika) -> API speichert NULL
      form.append('durum', ekstra?.durum || '')
      form.append('pazarlik', ekstra?.pazarlik ? '1' : '0')
      if (ekstra?.ozellikler) form.append('ozellikler', JSON.stringify(ekstra.ozellikler))
      form.append('sehir', sehir || '')
      form.append('ilce', ilce || '')
      // Ohne kategori_id landet das Inserat mit NULL in der DB und taucht in
      // keinem Kategorie-Filter auf. SellModal liefert den Slug, hier wird die
      // numerische ID daraus aufgeloest.
      const katId = dbIdVonSlug(kategorilerRef, (listing as any).categorySlug || null)
      if (katId != null) form.append('kategori_id', String(katId))
      if (files && files.length > 0) {
        // Reihenfolge des Formulars = Reihenfolge der Galerie, erstes Bild = Titelbild
        files.forEach((f) => form.append('fotograflar', f))
      } else {
        form.append('foto_url', listing.image)
      }
      if (video) form.append('video', video)
      const sonuc: any = await ilanlarApi.create(form)
      // Seit Stufe 3 zeigt die Maske selbst den Erfolg („İlanın yayında!“ mit Link) und bleibt offen.
      // Dieselbe Regel wie beim Loeschen: nur navigieren, wenn die aktuelle
      // Ansicht nicht stehenbleiben kann. Die Erstellmaske ist ein Overlay
      // ohne eigene Route — die Ansicht darunter kann IMMER bleiben. Vorher
      // stand hier setActiveTab('home'): wer aus "İlanlarım" heraus ein
      // Inserat anlegte, wurde auf die Startseite geworfen.
      // selectedListing wird dabei NICHT angefasst, sonst greift das
      // Sicherheitsnetz "details ohne Inserat -> Startseite".
      fetchListings()
      setListenSignal((n) => n + 1)   // Panel "İlanlarım" neu aufbauen
      invalidateKategoriAgac()        // Kategorie-Zaehler sofort aktualisieren
      return sonuc
    } catch (err: any) {
      if (err.message === 'Unauthorized') {
        setShowSellModal(false)
        setShowAuthModal(true)
      }
      // Weiterwerfen: die Maske zeigt den Grund im letzten Schritt, Eingaben bleiben erhalten.
      throw err
    }
  }

  /** Erfolgsbildschirm der Maske → İlan öffnen (Detail aus der API, damit Fotos/Kategorie stimmen). */
  const zeigeNeuesIlan = async (uuid: string) => {
    setShowSellModal(false)
    try { const d = await ilanlarApiEdit.getOne(uuid); if (d && d.uuid) selectProduct(ilanZuListing(d)) }
    catch { showToast('İlan yüklenemedi.') }
  }

  /**
   * Bearbeiten oeffnen. Die Anfangswerte kommen aus GET /api/ilanlar/:uuid und
   * NICHT aus der Liste: nur der Detailaufruf liefert kategori_slug, den
   * Zustandscode und die vollstaendige Fotoliste. Seit dem Eigentuemer-Fix
   * zaehlt dieser Aufruf die eigene Ansicht nicht mehr mit.
   */
  const oeffneBearbeiten = async (ilanId: string) => {
    if (!isLoggedIn) { setShowAuthModal(true); return }
    try {
      const d = await ilanlarApiEdit.getOne(ilanId)
      if (!d || !d.uuid) { showToast('İlan yüklenemedi.'); return }
      setBearbeiteVorgabe({
        uuid: d.uuid,
        baslik: d.baslik || '',
        aciklama: d.aciklama || '',
        fiyat: d.fiyat ?? '',
        kategoriSlug: d.kategori_slug || null,
        durum: d.durum || '',
        ozellikler: Object.fromEntries((d.ozellikler || []).map((o: any) => [String(o.tanim_id), String(o.deger)])),
        sehir: d.sehir || '',
        ilce: d.ilce || '',
        fotograflar: (d.fotograflar || []).map((f: any) => f.url).filter(Boolean),
        videoUrl: d.video_url || null,
        pazarlik: !!d.pazarlik,
      })
    } catch (err: any) {
      showToast(err?.message === 'Unauthorized' ? 'Lütfen giriş yapın.' : (err?.message || 'İlan yüklenemedi.'))
    }
  }

  const speichereAenderung = async (a: IlanAenderung) => {
    try {
      const form = new FormData()
      form.append('baslik', a.baslik)
      form.append('aciklama', a.aciklama)
      form.append('fiyat', String(a.fiyat))
      form.append('durum', a.durum || '')
      form.append('pazarlik', a.pazarlik ? '1' : '0')
      form.append('ozellikler', JSON.stringify(a.ozellikler || {}))
      form.append('sehir', a.sehir)
      form.append('ilce', a.ilce)
      const katId = dbIdVonSlug(kategorilerRef, a.kategoriSlug || null)
      if (katId != null) form.append('kategori_id', String(katId))
      form.append('sirala', JSON.stringify(a.sirala))
      a.neueDateien.forEach((f) => form.append('fotograflar', f))
      if (a.video) form.append('video', a.video)
      if (a.videoEntfernen) form.append('video_kaldir', '1')

      await ilanlarApiEdit.update(a.uuid, form)
      setBearbeiteVorgabe(null)
      showToast('İlan güncellendi!')
      fetchListings()
      setListenSignal((n) => n + 1)
      invalidateKategoriAgac()
      // Steht die Detailansicht offen, muss sie die neuen Werte zeigen.
      if (selectedListing && selectedListing.id === a.uuid) {
        try { setSelectedListing(ilanZuListing(await ilanlarApiEdit.getOne(a.uuid))) } catch { /* Liste reicht */ }
      }
    } catch (err: any) {
      // Weiterwerfen: die Maske faengt es, zeigt den Grund im Formular und
      // gibt den Knopf wieder frei. Sie bleibt dabei offen, die Eingaben
      // bleiben erhalten.
      throw new Error(err?.message === 'Unauthorized'
        ? 'Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.'
        : (err?.message || 'İlan güncellenemedi.'))
    }
  }

  /**
   * Wohin nach einer erfolgreichen Loeschung?
   *
   * Regel: nur navigieren, wenn gerade die Detailansicht GENAU dieses Inserats
   * offen ist — die kann nicht stehen bleiben. Wird aus einer Liste heraus
   * geloescht (Panel "İlanlarım", Profilseite), bleibt die Ansicht wie sie ist
   * und nur die Liste baut sich neu auf.
   *
   * Fuer den Detailfall nutzt die Funktion die BROWSER-HISTORIE statt eines
   * gemerkten Ursprungs: `zurueck()` fuehrt dorthin, wo der Nutzer wirklich
   * herkam — Panel, Kategorie, Suche oder Profil. Ein erster Entwurf merkte
   * sich die Herkunft in einem Ref; der ist nach jedem Neuladen der Seite weg,
   * und dann landete man doch wieder auf der Startseite.
   *
   * `selectedListing` wird hier NICHT geleert: sonst sieht der Effect
   * "details ohne Inserat -> Startseite" den Zwischenzustand und springt nach
   * Hause, bevor popstate die richtige Ansicht herstellt.
   */
  const nachDemLoeschen = (uuid: string) => {
    if (activeTab !== 'details' || !selectedListing || selectedListing.id !== uuid) return
    zurueck(() => {
      // Kein eigener Verlauf — das passiert nach einem Neuladen oder beim
      // Einstieg ueber einen geteilten Link. Dann ins Panel statt auf die
      // Startseite: wer sein eigenes Inserat loescht, verwaltet Inserate.
      setSelectedListing(null)
      setDashboardTab('ilanlarim')
      setActiveTab('dashboard')
    })
  }

  /** Endgueltiges Loeschen. Die Bestaetigung hat der Aufrufer schon eingeholt. */
  const loescheIlan = async (uuid: string) => {
    try {
      await ilanlarApiEdit.delete(uuid)
      setBearbeiteVorgabe(null)
      // Sofort aus der lokalen Liste nehmen: fetchListings() laeuft zwar
      // gleich, bricht aber bei leerer Antwort ab — ohne das Filtern bliebe
      // das geloeschte Inserat sichtbar und das Loeschen saehe wirkungslos aus.
      setListings((prev) => prev.filter((l) => l.id !== uuid))
      nachDemLoeschen(uuid)
      showToast('İlan silindi.')
      fetchListings()
      setListenSignal((n) => n + 1)
      invalidateKategoriAgac()
    } catch (err: any) {
      showToast(err?.message === 'Unauthorized' ? 'Lütfen giriş yapın.' : (err?.message || 'İlan silinemedi.'))
    }
  }

  const toggleFavorite = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!isLoggedIn) {
      setShowAuthModal(true)
      return
    }
    const listing = listings.find((l) => l.id === id)
    const newFav = !(listing?.isFavorite)
    setListings((prev) => prev.map((l) => (l.id === id ? { ...l, isFavorite: newFav } : l)))
    if (selectedListing && selectedListing.id === id) {
      setSelectedListing((prev) => (prev ? { ...prev, isFavorite: newFav } : null))
    }
    try {
      newFav ? await favorilerApi.add(id) : await favorilerApi.remove(id)
    } catch {}
    showToast(newFav ? 'Favorilere eklendi!' : 'Favorilerden çıkarıldı')
  }

  // Chat nur noch ueber die echte Konversation der API (v1.30). Frueher legte
  // diese Funktion lokale IDs chat_<Zeit> an — solche Links waren nach einem
  // Reload leer und nicht teilbar (Backlog K).
  const startChat = async (listing: Listing) => {
    if (!isLoggedIn) { setShowAuthModal(true); return }
    try {
      const k = await ve.post<any>('/mesajlar/konusma', { ilan_uuid: listing.id })
      if (k && k.id != null) {
        setSelectedChatId(String(k.id))
        setActiveTab('messages')
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch {
      showToast('Sohbet açılamadı. Lütfen tekrar deneyin.')
    }
  }

  const selectProduct = (listing: Listing) => {
    setSelectedListing(listing)
    setActiveTab('details')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Kategorie öffnen (#/kategori/<slug>) — aus Gezgin, Hero und Startseite
  const kategoriSec = (slug: string) => {
    setSearchTerm('')
    setSelectedCategory(slug)
    setActiveTab('discover')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // "Hemen Al" ist ein Kontakt-Shortcut, kein Kaufvorgang: die Route legt die
  // Konversation an oder liefert die bestehende zurueck (idempotent), danach
  // springen wir in den Chat und schlagen den Text vor.
  const HEMEN_AL_TEXT = 'Bu ürünü hemen satın almak istiyorum.'
  const hemenAl = async (listing: Listing) => {
    if (!isLoggedIn) { setShowAuthModal(true); return }
    try {
      const k = await ve.post<any>('/mesajlar/konusma', { ilan_uuid: listing.id })
      if (k && k.id != null) {
        setSelectedChatId(String(k.id))
        setChatVorlage(HEMEN_AL_TEXT)
        setActiveTab('messages')
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch {
      showToast('Sohbet açılamadı. Lütfen tekrar deneyin.')
    }
  }

  // Mesajlar-Abzeichen = echte ungelesene Chat-Nachrichten (v1.35; vorher Mock-Daten aus `chats`)
  const bildirimOzet = useBildirimOzet(!!isLoggedIn)
  const unreadCount = bildirimOzet.mesaj
  // Klick auf eine Benachrichtigung: Link ('/#/mesajlar/14') in einen Ansichtszustand uebersetzen
  const bildirimGit = (link: string) => {
    const ziel = hashZuNav(link.replace(/^\/+/, ''))
    if (!ziel) { window.location.hash = link.replace(/^\/?#?/, ''); return }
    navAnwenden(ziel)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const favoriteListings = useMemo(() => listings.filter((l) => l.isFavorite), [listings])

  // Rechtsseiten: Slug aus dem Hash (Abschnitt ?b=… gehoert zur selben Seite)
  let legalInhalt: React.ReactNode = null
  if (aktuellerLegalSlug) {
    const kanon = HUKUK_ALIAS[aktuellerLegalSlug] || aktuellerLegalSlug
    if (kanon === 'hakkimizda') legalInhalt = <Hakkimizda />
    else if (kanon === 'nasil-calisir') legalInhalt = <NasilCalisir onBack={legalZurueck} />
    else if (HUKUK_SLUGS.includes(kanon)) legalInhalt = <HukukSayfasi slug={kanon} onBack={legalZurueck} />
  }

  if (legalInhalt) {
    const handleTabFromLegal = (tab: string) => {
      window.location.hash = ''
      setActiveTab(tab)
    }
    const handleProfileClickFromLegal = (action?: string) => {
      window.location.hash = ''
      if (action === 'login' || !isLoggedIn) {
        setShowAuthModal(true)
        return
      }
      if (action === 'kyc') { setShowKYCModal(true); return }
      if (action === 'gsm') { setShowGSMModal(true); return }
      if (action === 'profil') { setShowEditProfile(true); return }
      setActiveTab(
        ({ favoriler: 'favorites', mesajlar: 'messages' } as Record<string, string>)[action ?? ''] ||
          'profile',
      )
    }
    return (
      <div className="min-h-screen bg-kb-bg flex flex-col">
        <StagingBanner />
        <Navbar
          activeTab={activeTab}
          setActiveTab={handleTabFromLegal}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          onOpenSellModal={openSell}
          unreadCount={unreadCount}
          onToggleFilters={() => handleTabFromLegal('discover')}
          showFilters={false}
          onProfileClick={handleProfileClickFromLegal}
          user={user}
          bildirimSayisi={bildirimOzet.bildirim}
          onBildirimDegisti={bildirimOzet.yenile}
          onBildirimGit={(l) => { window.location.hash = ''; bildirimGit(l) }}
          onSelectIlan={(l) => { window.location.hash = ''; selectProduct(l) }}
        />
        <main className="flex-grow">{legalInhalt}</main>
        <Footer />
      </div>
    )
  }

  const handleProfileClick = (action?: string) => {
    if (action === 'login') { setShowAuthModal(true); return }
    if (!isLoggedIn) { setShowAuthModal(true); return }
    if (action === 'kyc') { setShowKYCModal(true); return }
    if (action === 'gsm') { setShowGSMModal(true); return }
    if (action === 'profil') { setShowEditProfile(true); return }
    if (action === 'ayarlar') { setActiveTab('ayarlar'); return }
    if (action === 'kampanyalar' || action === 'paketler') { setShowPackages(true); return }
    if (action === 'hesabim') { setDashboardTab(undefined); setActiveTab('dashboard'); return }
    if (action === 'admin') { setActiveTab('admin'); return }
    // overnight8-fix: Profil-Menü-Einträge aufs Sidebar-Dashboard umleiten (passender Tab vorgewählt)
    const dashMap: Record<string, string> = {
      ilanlarim: 'ilanlarim', tekliflerim: 'tekliflerim', degerlendirmeler: 'degerlendirmeler',
      aramalar: 'aramalar', favoriler: 'favorilerim',
    }
    if (dashMap[action ?? '']) { setDashboardTab(dashMap[action as string]); setActiveTab('dashboard'); return }
    setActiveTab(
      ({
        favoriler: 'favorites',
        mesajlar: 'messages',
        ilanlarim: 'profile',
        profil: 'profile',
        islemlerim: 'profile',
        tekliflerim: 'profile',
        degerlendirmeler: 'profile',
        aramalar: 'profile',
        kampanyalar: 'profile',
        ayarlar: 'profile',
        yardim: 'profile',
      } as Record<string, string>)[action ?? ''] || 'profile',
    )
  }

  return (
    <div className="min-h-screen bg-kb-bg flex flex-col pb-[76px] min-[900px]:pb-0">
      <StagingBanner />
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        onOpenSellModal={openSell}
        unreadCount={unreadCount}
        onToggleFilters={() => {
          setActiveTab('discover')
          setShowFilters((prev) => !prev)
        }}
        showFilters={showFilters}
        onProfileClick={handleProfileClick}
        user={user}
        bildirimSayisi={bildirimOzet.bildirim}
        onBildirimDegisti={bildirimOzet.yenile}
        onBildirimGit={bildirimGit}
        onSelectIlan={selectProduct}
      />

      {/* Kategorie-Leiste (Entwurf A) auf Startseite und Keşfet */}
      {activeTab === 'home' || activeTab === 'discover' ? (
        <KategoriLeiste aktiverSlug={activeTab === 'discover' ? selectedCategory : null} onGezgin={(id) => setGezgin({ id })} />
      ) : null}

      {/* Startseite läuft volle Breite mit eigenem .kb-wrap; die übrigen Ansichten wie bisher */}
      <main className={activeTab === 'home' ? 'w-full flex-grow' : 'max-w-7xl mx-auto px-4 w-full flex-grow'}>
        <AnimatePresence mode="wait">
          {activeTab === 'home' && (
            <motion.div
              key="home"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Anasayfa
                listings={listings}
                onSelectProduct={selectProduct}
                onToggleFavorite={toggleFavorite}
                onOpenSell={openSell}
                onGezgin={(id) => setGezgin({ id })}
                onKategori={kategoriSec}
                onKesfet={() => { setSelectedCategory(null); setActiveTab('discover'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                onPaketler={() => setShowPackages(true)}
              />
            </motion.div>
          )}

          {activeTab === 'discover' && (
            <motion.div
              key="discover"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Discover
                listings={listings}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                onSelectProduct={selectProduct}
                onToggleFavorite={toggleFavorite}
                searchTerm={searchTerm}
                onClearSearch={() => setSearchTerm('')}
              />
            </motion.div>
          )}

          {activeTab === 'messages' && (
            <motion.div
              key="messages"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Messages
                initialChatId={selectedChatId}
                onChatChange={setSelectedChatId}
                onCloseChat={() => zurueck(() => setSelectedChatId(null))}
                initialText={chatVorlage}
                onTextUebernommen={() => setChatVorlage(null)}
              />
            </motion.div>
          )}

          {activeTab === 'favorites' && (
            <motion.div
              key="favorites"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="py-6 space-y-6"
            >
              <div className="flex items-center justify-between border-b border-gray-100 pb-4">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 tracking-tight">
                    Favori İlanlarım
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {favoriteListings.length} kaydedilmiş ilan
                  </p>
                </div>
                {favoriteListings.length > 0 && (
                  <button
                    onClick={() => {
                      setListings((prev) => prev.map((l) => ({ ...l, isFavorite: false })))
                      showToast('Tüm favoriler temizlendi!')
                    }}
                    className="text-primary hover:text-primary-container text-xs font-bold cursor-pointer"
                  >
                    Tümünü Temizle
                  </button>
                )}
              </div>

              {favoriteListings.length > 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {favoriteListings.map((listing) => (
                    <ProductCard
                      key={listing.id}
                      listing={listing}
                      isGridView={true}
                      onSelect={() => selectProduct(listing)}
                      onToggleFavorite={toggleFavorite}
                    />
                  ))}
                </div>
              ) : (
                <div className="bg-white rounded-3xl p-12 text-center border border-gray-100 shadow-2xs max-w-lg mx-auto space-y-4">
                  <div className="w-16 h-16 bg-red-50 text-primary rounded-full flex items-center justify-center mx-auto">
                    <Heart className="h-8 w-8 text-primary" />
                  </div>
                  <h3 className="text-lg font-bold text-gray-900">Favori İlanınız Yok</h3>
                  <p className="text-sm text-gray-500 max-w-xs mx-auto">
                    Gezinirken beğendiğiniz ilanların üzerindeki kalp ikonuna tıklayarak
                    favorilerinize ekleyebilirsiniz!
                  </p>
                  <button
                    onClick={() => setActiveTab('discover')}
                    className="bg-primary hover:bg-primary/95 text-white font-bold text-xs py-2.5 px-6 rounded-full shadow-sm cursor-pointer"
                  >
                    İlanları Keşfet
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'details' && selectedListing && (
            <motion.div
              key="details"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Details
                listing={selectedListing}
                onBack={() => zurueck(() => { setActiveTab('home'); setSelectedListing(null) })}
                onToggleFavorite={toggleFavorite}
                onStartChat={startChat}
                onViewSeller={(id) => { setSellerProfileId(id); setActiveTab('satici') }}
                onSelectListing={selectProduct}
                onEdit={oeffneBearbeiten}
                onDeleted={(id) => {
                  setListings((prev) => prev.filter((l) => l.id !== id))
                  nachDemLoeschen(id)
                  fetchListings()
                  setListenSignal((n) => n + 1)
                }}
                onSelectCategory={(slug) => {
                  setSelectedCategory(slug)
                  setSelectedListing(null)
                  setActiveTab('discover')
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            </motion.div>
          )}

          {activeTab === 'satici' && sellerProfileId && (
            <motion.div key="satici" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <SellerProfile
                sellerId={sellerProfileId}
                onBack={() => zurueck(() => setActiveTab(selectedListing ? 'details' : 'home'))}
                onSelectProduct={selectProduct}
              />
            </motion.div>
          )}

          {activeTab === 'dashboard' && (
            <motion.div key="dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Dashboard
                onOpenSell={openSell}
                onSelectProduct={selectProduct}
                onOpenKyc={() => setShowKYCModal(true)}
                onOpenGsm={() => setShowGSMModal(true)}
                onNavigateMessages={() => setActiveTab('messages')}
                onNavigateSettings={() => setActiveTab('ayarlar')}
                initialTab={dashboardTab}
                onTabChange={setDashboardTab}
                onEditListing={oeffneBearbeiten}
                refreshSignal={listenSignal}
              />
            </motion.div>
          )}

          {activeTab === 'admin' && (
            <motion.div key="admin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <AdminPanel />
            </motion.div>
          )}

          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Profile
                onOpenKyc={() => setShowKYCModal(true)}
                onOpenGsm={() => setShowGSMModal(true)}
                onEditProfile={() => setShowEditProfile(true)}
                onSelectProduct={selectProduct}
              />
            </motion.div>
          )}

          {activeTab === 'ayarlar' && (
            <motion.div
              key="ayarlar"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pb-12"
            >
              <Settings onBack={() => zurueck(() => setActiveTab('profile'))} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <Footer />

      <BottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSellModal={openSell}
        unreadCount={unreadCount}
      />

      {showSellModal && (
        <SellModal onClose={() => setShowSellModal(false)} onAddListing={submitListing}
          kategoriVorwahl={sellVorwahl} onIlanGoster={zeigeNeuesIlan} />
      )}

      {/* Dieselbe Maske im Bearbeiten-Modus. Eigene Instanz statt eines
          Umschalters, damit die Anfangswerte beim Oeffnen frisch gesetzt
          werden — die Maske liest sie nur einmal beim Mounten. */}
      {bearbeiteVorgabe && (
        <SellModal
          key={bearbeiteVorgabe.uuid}
          onClose={() => setBearbeiteVorgabe(null)}
          onAddListing={submitListing}
          vorgabe={bearbeiteVorgabe}
          onSave={speichereAenderung}
          onDelete={loescheIlan}
        />
      )}
      {destekOpen && (
        <DestekMerkezi
          onClose={() => setDestekOpen(false)}
          musteriNo={(user as any)?.musteri_no}
          initialTab={destekTab}
        />
      )}
      <AuthModal isOpen={showAuthModal} onClose={() => setShowAuthModal(false)} />
      <KYCModal isOpen={showKYCModal} onClose={() => setShowKYCModal(false)} />
      {showGSMModal && <GSMModal onClose={() => setShowGSMModal(false)} />}
      {showEditProfile && (
        <EditProfileModal
          onClose={() => setShowEditProfile(false)}
          onOpenKyc={() => {
            setShowEditProfile(false)
            setShowKYCModal(true)
          }}
          onOpenGsm={() => {
            setShowEditProfile(false)
            setShowGSMModal(true)
          }}
        />
      )}
      {showPackages && <PackagesModal onClose={() => setShowPackages(false)} />}

      {gezgin && (
        <KategoriGezgini
          startId={gezgin.id}
          onKapat={() => setGezgin(null)}
          onSec={kategoriSec}
        />
      )}

      <Chatbot />

      {showBackToTop && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-[156px] right-4 md:bottom-24 md:right-6 w-12 h-12 bg-primary text-white rounded-full shadow-lg hover:shadow-xl flex items-center justify-center transition-all duration-300 hover:scale-110 active:scale-95 z-30 cursor-pointer"
        >
          <ChevronUp className="h-5 w-5" />
        </button>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.9 }}
            className="fixed bottom-22 md:bottom-8 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 z-50 text-xs font-semibold"
          >
            <CheckCircle className="h-4.5 w-4.5 text-green-500 flex-shrink-0" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
