import { kimlikTamamMi } from './lib/tcDurum'
import KimlikGerekliModal, { kimlikGerekliGoster, kimlikGerekliHatasi } from './components/kb/KimlikGerekliModal'
import { useFabAusweichen } from './lib/fabAusweichen'
import { t } from './lib/dil'
import { favoriIdsSetze } from './lib/favoriDurum'
import { useState, useEffect, useRef, useCallback } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronUp, CheckCircle, AlertCircle } from 'lucide-react'
import { ve, ilanZuListing, ilanlarApi as ilanlarApiEdit, DURUM_ETIKET, cokIstekMi } from './api'
import CokIstekUyari from './components/kb/CokIstekUyari'   // Fix 31 (Punkt 1): Hinweis bei 429

import Navbar from './components/Navbar'
import BottomNav from './components/BottomNav'
import KimlikDemo from './components/kb/KimlikDemo'
import KimlikDavet from './components/kb/KimlikDavet'
import { kimlikAppBaslat, useKimlikKontrol } from './lib/kimlikAkis'
import { IST_APP as IST_APP_K, iptalMi as iptalMiK } from './lib/app'
import StagingBanner from './components/StagingBanner'
import Footer from './components/Footer'
// UI A Stufe 1 (Entwurf A „Pazar“): Kategorie-Leiste, Kategori gezgini, neue Startseite
import KategoriLeiste from './components/kb/KategoriLeiste'
import KategoriGezgini from './components/kb/KategoriGezgini'
import Anasayfa from './pages/Anasayfa'

import Discover from './pages/Discover'
import Messages from './pages/Messages'
import Details from './pages/Details'
import SellerProfile from './pages/SellerProfile'
import Dashboard from './pages/Dashboard'
// Paket P3: altes SPA-AdminPanel entfernt (Admin nur unter /kapbeniadmin/admin); 404-/Nicht-gefunden-Ansicht
import BulunamadiSayfa from './components/kb/BulunamadiSayfa'
import FehlerGrenze from './components/FehlerGrenze'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import Favoriler from './pages/Favoriler'

import SellModal from './components/SellModal'
import type { IlanVorgabe, IlanAenderung, IlanEkstra } from './components/SellModal'
import { MGZ_YUKLE } from './components/kb/Magaza'
import AuthModal from './components/AuthModal'
import IsletmeTamamla, { isletmeErteleKey } from './components/kb/IsletmeTamamla'

// E2E 1: Link aus der Şifre-yenileme-Mail (#/yeni-sifre?t=…). Token vor dem ersten Render aus der
// Adresse nehmen (nicht im Verlauf/Referrer lassen) und das Anmeldefenster im Reiter „Yeni şifre“ öffnen.
const SIFRE_TOKEN: string | null = (() => {
  if (typeof window === 'undefined') return null
  const m = window.location.hash.match(/^#\/yeni-sifre\?t=([A-Za-z0-9_-]{20,})/)
  if (!m) return null
  try { window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + '#/') } catch { /* egal */ }
  return m[1]
})()
// Etappe 1 Zahlung (07.12.2026): Rückkehr von iyzico über den Server-Callback → #/odeme/sonuc?siparis=KB-…
// Vor dem ersten Render lesen und die Adresse säubern; das Ergebnis zeigt OdemeSonucModal.
// Info-Mail „İlanınız yayında“ (07.12.2026): Hauptknopf führt auf #/panel/ilanlarim?super=1.
// Der Parameter wird für die Auswahl-Ansicht in İlanlarım gemerkt (sessionStorage 'kb_ilanlarim_super'),
// weil die Navigation die Query beim Umschreiben des Hashs nicht mitführt. Mit ?ilan=<uuid> (Knopf
// „Süper İlan'a çevir“) zusätzlich 'kb_ilanlarim_ilan' für die Vorauswahl.
const ILANLARIM_SUPER: boolean = (() => {
  if (typeof window === 'undefined') return false
  const an = /^#\/panel\/ilanlarim\?(?:.*&)?super=1(?:&|$)/.test(window.location.hash)
  if (an) {
    try {
      sessionStorage.setItem('kb_ilanlarim_super', '1')
      // ?ilan=<uuid>: diese Anzeige in İlanlarım vorauswählen ('kb_ilanlarim_ilan')
      const ilan = new URLSearchParams(window.location.hash.split('?')[1] || '').get('ilan')
      if (ilan && /^[0-9a-f-]{36}$/i.test(ilan)) sessionStorage.setItem('kb_ilanlarim_ilan', ilan)
    } catch { /* privat */ }
  }
  return an
})()
void ILANLARIM_SUPER
const ODEME_SONUC: { siparis: string | null } | null = (() => {
  if (typeof window === 'undefined') return null
  const m = window.location.hash.match(/^#\/odeme\/sonuc(?:\?(.*))?$/)
  if (!m) return null
  let no: string | null = null
  try { no = new URLSearchParams(m[1] || '').get('siparis') } catch { /* egal */ }
  if (no && !/^KB-\d{6,}$/.test(no)) no = null
  try { window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + '#/') } catch { /* egal */ }
  return { siparis: no }
})()
// Rückkehr vom Google-Login (v1.59): Fehler kommen als #/?giris_hata=…, ein neu angelegtes Konto als
// #/google-giris?token=…&yeni=1 (den Token übernimmt AuthContext). Vor dem ersten Render lesen und säubern.
const GOOGLE_HATALARI: Record<string, string> = {
  google: 'Google ile giriş yapılamadı. Lütfen tekrar dene.',
  hesap: 'Bu hesap şu an kullanılamıyor. Destek Merkezi’nden bize ulaşabilirsin.',
  google_baska: 'Bu e-posta adresi başka bir Google hesabına bağlı. E-posta ve şifrenle giriş yap.',
  apple: 'Apple ile giriş yapılamadı. Lütfen tekrar dene.',
  apple_baska: 'Bu e-posta adresi başka bir Apple hesabına bağlı. E-posta ve şifrenle giriş yap.',
  apple_eposta: 'Apple hesabından doğrulanmış bir e-posta adresi gelmedi. E-posta ile kayıt olabilirsin.',
}
const GOOGLE_DONUS: { hata: string | null; yeni: boolean } = (() => {
  if (typeof window === 'undefined') return { hata: null, yeni: false }
  const h = window.location.hash
  const hm = h.match(/^#\/\?giris_hata=([a-z_]+)/)
  if (hm) {
    try { window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + '#/') } catch { /* egal */ }
    return { hata: GOOGLE_HATALARI[hm[1]] || GOOGLE_HATALARI.google, yeni: false }
  }
  return { hata: null, yeni: /^#\/google-giris\?token=[^&]+&yeni=1/.test(h) }
})()
import DestekMerkezi from './components/DestekMerkezi'
import GSMModal from './modals/GSMModal'
import { TELEFON_DOGRULA_OLAY, type TelefonDogrulaIstek } from './lib/telefonDogrula'
import EditProfileModal from './modals/EditProfileModal'
import OdemeSonucModal from './modals/OdemeSonucModal'
// Süper İlan (Sitzung 21): Preisseite #/paketler und Kasse (Einstieg über Ereignis SUPER_AC)
import Paketler, { type PaketTip } from './pages/Paketler'
import SuperKasse from './components/SuperKasse'
import { SUPER_AC, type SuperAcDetay, superUzatLink, superUzatMerke } from './lib/super'
import { firmaOner, firmaPruefe } from './lib/firma'
import FirmaModal from './components/kb/FirmaModal'
import { satildiSorPruefe } from './lib/satildiSoru'   // Fix 29: Link ?satildi=sor

import Hakkimizda from './pages/legal/Hakkimizda'
import NasilCalisir from './pages/legal/NasilCalisir'
import KimlikDogrulama from './pages/legal/KimlikDogrulama'
import Uygulama from './pages/legal/Uygulama'
import AcikKaynakLisanslari from './pages/legal/AcikKaynakLisanslari'
import { pushBaslat, PUSH_TIP, bekleyenPushLink, linkHesapIster } from './lib/push'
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
import { geriTusuBagla, appKucult } from './lib/app'
import type { Listing } from './api'
// Paket D1: In-App-Hinweis, Push-Erklärschirm, Update-Hinweis, App-Leiste im Handy-Browser
import UygulamaIciBildirim from './components/kb/UygulamaIciBildirim'
import PushIzinEkrani from './components/kb/PushIzinEkrani'
import GuncellemeUyari from './components/kb/GuncellemeUyari'
import UygulamaIndirBandi from './components/kb/UygulamaIndirBandi'
import AnlassStreifen, { KarYagisi } from './components/kb/AnlassStreifen'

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
  // Gespeicherte Suche aus dem Panel: Filter an die Ergebnisseite (n wechselt je Aufruf)
  const [aramaVorgabe, setAramaVorgabe] = useState<{ filtreler: any; n: number } | null>(null)
  const [showSellModal, setShowSellModal] = useState(false)
  // Bearbeiten benutzt dieselbe Maske; gesetzte Vorgabe = Bearbeiten-Modus.
  const [bearbeiteVorgabe, setBearbeiteVorgabe] = useState<IlanVorgabe | null>(null)
  // Wird nach Bearbeiten/Loeschen erhoeht; Ansichten mit eigener Liste
  // (Dashboard) laden daraufhin neu.
  const [listenSignal, setListenSignal] = useState(0)
  const [showAuthModal, setShowAuthModal] = useState(!!SIFRE_TOKEN || !!GOOGLE_DONUS.hata)
  const [authKurumsal, setAuthKurumsal] = useState(false)   // Banner „Kurumsal hesap aç“: Fenster startet im Reiter Kurumsal
  // Destek Merkezi und Paketler haben seit v1.30 eine eigene Route (#/destek, #/paketler)
  const [ekRoute, setEkRoute] = useState<'destek' | 'paketler' | null>(initialNav?.ek ?? null)
  // Paket P3: Adresse der unbekannten Route (tab 'bulunamadi') und İlan-ID, die die API nicht kennt
  const [bulunamadiYol, setBulunamadiYol] = useState<string | null>(initialNav?.yol ?? null)
  const [ilanYokId, setIlanYokId] = useState<string | null>(null)
  const [ilanCokIstekId, setIlanCokIstekId] = useState<string | null>(null)   // Fix 31: 429 beim Laden
  const destekOpen = ekRoute === 'destek'
  const setDestekOpen = (an: boolean) => { if (an) setEkRoute('destek'); else zurueck(() => setEkRoute(null)) }
  const [destekTab, setDestekTab] = useState<'taleplerim' | 'yeni' | 'oneriler'>('taleplerim')
  const [showGSMModal, setShowGSMModal] = useState(false)
  // NetGSM OTP Stufe 2: Kimlik-Ablauf verlangt zuerst die SMS-Bestätigung der Nummer (lib/telefonDogrula.ts)
  const [gsmIstek, setGsmIstek] = useState<TelefonDogrulaIstek | null>(null)
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<TelefonDogrulaIstek>).detail
      setGsmIstek((alt) => { alt?.bitti(false); return d })
    }
    window.addEventListener(TELEFON_DOGRULA_OLAY, f)
    return () => window.removeEventListener(TELEFON_DOGRULA_OLAY, f)
  }, [])
  const [showEditProfile, setShowEditProfile] = useState(false)
  const showPackages = ekRoute === 'paketler'
  const [odemeSonuc, setOdemeSonuc] = useState(ODEME_SONUC)
  // Sitzung 21: #/paketler ist eine echte Seite (Reiter ?tip=). Fix 12 (Option A): İlan-hakkı-Pakete und
  // PackagesModal entfernt – es gibt nur noch Süper İlan und Kurumsal-Süper-Kontingente.
  const [paketTip, setPaketTip] = useState<PaketTip | null>(initialNav?.paketTip ?? null)
  const [superKasse, setSuperKasse] = useState<SuperAcDetay | null>(null)
  const setShowPackages = (an: boolean, tip?: PaketTip) => {
    if (an) { if (tip) setPaketTip(tip); setEkRoute('paketler') } else zurueck(() => setEkRoute(null))
  }
  const { isLoggedIn, user, oturumYukleniyor } = useAuth()
  // E2E 26 F1 (Datenschutz): Schlüssel des angemeldeten Kontos. Alle Seiten mit Kontodaten (Hesabım,
  // Mesajlar, Favoriler, Profil, Ayarlar) werden beim Kontowechsel damit neu eingehängt, damit kein
  // Zustand (Zahlen, „Son ilanlarım“, Chats …) des vorherigen Kontos stehen bleibt.
  const kontoSchluessel = user?.id != null ? String(user.id) : 'gast'
  // Direkteinstieg ins Panel ohne Anmeldung (z. B. Link aus der Mail „İlanınız yayında“): einmal das
  // Anmeldefenster öffnen. Die Route bleibt stehen, nach der Anmeldung zeigt das Panel den Reiter.
  const panelGirisPruefen = useRef(initialNav?.tab === 'dashboard')
  useEffect(() => {
    if (!panelGirisPruefen.current || oturumYukleniyor) return
    panelGirisPruefen.current = false
    if (!isLoggedIn && activeTab === 'dashboard') setShowAuthModal(true)
  }, [oturumYukleniyor, isLoggedIn, activeTab])
  // ── Kimlik in der App (Burak 04.12.2026): Knopf unten, Einladung nach der Anmeldung, Demo ──
  const { kontrolEdildi } = useKimlikKontrol(!!isLoggedIn, kontoSchluessel)
  const [demoAcik, setDemoAcik] = useState(false)
  // E2E-1 F6: nach dem Abmelden das Anmelde-/Registrierungsfenster frisch einhängen (keine Werte des vorigen Kontos)
  const [authSchluessel, setAuthSchluessel] = useState(0)
  const warAngemeldet = useRef(false)
  useEffect(() => {
    if (warAngemeldet.current && !isLoggedIn) {
      setAuthSchluessel((n) => n + 1)
      // Fix 8a (E11): nach dem Abmelden nicht auf einer leeren Konto-Seite (#/panel/paketler, Ayarlar …)
      // stehen bleiben – zurück zur Startseite. Öffentliche Seiten (İlan, Keşfet) bleiben.
      if (ekRoute === 'paketler' || ['dashboard', 'ayarlar', 'messages', 'favorites', 'profile'].includes(activeTab)) {
        setEkRoute(null); setSelectedListing(null); setActiveTab('home')
        window.scrollTo({ top: 0 })
      }
    }
    warAngemeldet.current = !!isLoggedIn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn])
  const [kimlikDavet, setKimlikDavet] = useState(false)
  const [kimlikLaeuft, setKimlikLaeuft] = useState(false)
  const kimlikBekliyor = useRef(false)
  const davetGosterildi = useRef(false)
  // F1: Einladung je Konto – beim Kontowechsel den Merker der App-Sitzung zurücksetzen
  useEffect(() => { davetGosterildi.current = false; setKimlikDavet(false) }, [kontoSchluessel])
  useEffect(() => {
    if (!IST_APP_K) return
    const f = () => setDemoAcik(true)
    window.addEventListener('kb-demo-ac', f)
    return () => window.removeEventListener('kb-demo-ac', f)
  }, [])
  useEffect(() => {
    if (!IST_APP_K || !isLoggedIn || kontrolEdildi !== false) return
    // E2E-1 F22: Einladung höchstens einmal je Konto und App-Sitzung. Der Merker liegt in sessionStorage,
    // weil ein Sprachwechsel die Ansicht neu aufbaut (useRef allein ging dabei verloren).
    const merker = 'kb_kimlik_davet_' + String(user?.id ?? '')
    let schonGezeigt = davetGosterildi.current
    try { schonGezeigt = schonGezeigt || sessionStorage.getItem(merker) === '1' } catch { /* privat */ }
    if (kimlikBekliyor.current || !schonGezeigt) {
      kimlikBekliyor.current = false
      davetGosterildi.current = true
      try { sessionStorage.setItem(merker, '1') } catch { /* privat */ }
      setKimlikDavet(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, kontrolEdildi])
  const kimlikBaslat = async () => {
    setKimlikDavet(false); setKimlikLaeuft(true)
    try {
      const s = await kimlikAppBaslat()
      if (s?.durum === 'dogrulandi') showToast(t('Kimlik kontrolü tamamlandı'))
    } catch (e) {
      if (!iptalMiK(e)) hataToast((e as any)?.message || t('Kimlik kontrolü başlatılamadı'))
    } finally { setKimlikLaeuft(false) }
  }
  const kimlikKnopf = () => {
    if (!isLoggedIn) { kimlikBekliyor.current = true; setShowAuthModal(true); return }
    kimlikBaslat()
  }
  // Sammelliste 2: „Kimliğini doğrula“ auf der Seite #/kimlik-dogrulama startet in der App die Prüfung
  const kimlikKnopfRef = useRef(kimlikKnopf)
  kimlikKnopfRef.current = kimlikKnopf
  useEffect(() => {
    if (!IST_APP_K) return
    const f = () => { window.location.hash = ''; kimlikKnopfRef.current() }
    window.addEventListener('kb-kimlik-baslat', f)
    return () => window.removeEventListener('kb-kimlik-baslat', f)
  }, [])
  // Sammelliste 2, Punkt 19 / Paket D1: Push-Registrierung nach Login und bei Kontowechsel (nur App mit Plugin).
  // Der Token geht auch ohne FCM-Schlüssel an den Server – die Geräte sind dann bekannt.
  useEffect(() => {
    // Fix 16: auch auf der Website (Web-Push: nur eigenes, schon eingeschaltetes Abo auffrischen, keine Abfrage)
    if (isLoggedIn && user?.id) pushBaslat((l) => bildirimGitRef.current(l))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, user?.id])
  // Fix 27 (Punkt 3): Tipp auf eine Push (lib/push.ts pushTipDinle, schon beim Start angehängt). Angewendet wird
  // erst, wenn die Sitzung geprüft ist; braucht das Ziel ein Konto (Mesajlar, Panel, Süper verlängern) und niemand
  // ist angemeldet → Anmeldefenster, der Link bleibt gemerkt und greift nach dem Login.
  const [pushTipSayac, setPushTipSayac] = useState(0)
  useEffect(() => {
    const f = () => setPushTipSayac((n) => n + 1)
    window.addEventListener(PUSH_TIP, f)
    return () => window.removeEventListener(PUSH_TIP, f)
  }, [])
  useEffect(() => {
    if (oturumYukleniyor) return
    const l = bekleyenPushLink()
    if (!l) return
    if (!isLoggedIn && linkHesapIster(l)) { setShowAuthModal(true); return }
    bekleyenPushLink(true)
    // einen Takt später: Erst-Eintrag (replaceState) und Startablauf stehen dann
    const z = window.setTimeout(() => bildirimGitRef.current(l), 0)
    return () => window.clearTimeout(z)
  }, [oturumYukleniyor, isLoggedIn, pushTipSayac])
  // Fix 27: Direkteinstieg #/ilan/<uuid>?super=uzat ohne Anmeldung → einmal das Anmeldefenster
  const uzatGirisPruefen = useRef(typeof window !== 'undefined' && !!superUzatLink(window.location.hash))
  useEffect(() => {
    if (!uzatGirisPruefen.current || oturumYukleniyor) return
    uzatGirisPruefen.current = false
    if (!isLoggedIn) setShowAuthModal(true)
  }, [oturumYukleniyor, isLoggedIn])
  // v1.60: Kurumsal-Konto mit fehlenden Angaben → nach dem Login einmal je Browser-Sitzung „İşletme bilgilerini
  // tamamla“ anbieten; aus Hesabım jederzeit über das Ereignis „kapbeni:isletme-ac“.
  const [showIsletme, setShowIsletme] = useState(false)
  useEffect(() => {
    if (!user?.id || (user as any).hesap_tipi !== 'kurumsal') return
    if (sessionStorage.getItem(isletmeErteleKey(user.id))) return
    let ab = false
    ve.get<{ eksik: string[] }>('/isletme').then((d) => { if (!ab && d?.eksik?.length) setShowIsletme(true) }).catch(() => {})
    return () => { ab = true }
  }, [user?.id, (user as any)?.hesap_tipi])
  useEffect(() => {
    const ac = () => setShowIsletme(true)
    window.addEventListener('kapbeni:isletme-ac', ac)
    return () => window.removeEventListener('kapbeni:isletme-ac', ac)
  }, [])
  // Kategorie-Vorwahl fuer die İlan-ver-Maske (Stufe 3): aus einer Kategorieseite geoeffnet = deren Slug.
  // Manche Aufrufer geben das Klick-Ereignis mit, deshalb nur echte Zeichenketten uebernehmen.
  const [sellVorwahl, setSellVorwahl] = useState<string | null>(null)
  // Fix 8a (E10): Klick auf „+ İlan ver“ während die Sitzung noch geladen wird (Token da, Nutzer noch nicht)
  // ging bisher ins Leere bzw. öffnete erneut das Anmeldefenster. Jetzt merken und nach dem Laden öffnen.
  const sellNachLaden = useRef<{ k: unknown } | null>(null)
  const openSell = (k?: unknown) => {
    if (!isLoggedIn && oturumYukleniyor) { sellNachLaden.current = { k: typeof k === 'string' ? k : undefined }; return }
    if (!isLoggedIn) { setShowAuthModal(true); return }
    // Paket 26-K: ohne geprüfte Kimlik kein İlan ver (Server sperrt ebenfalls) – Hinweis statt halb ausgefüllter Maske
    if (user && !kimlikTamamMi(user)) { kimlikGerekliGoster(); return }
    setSellVorwahl(typeof k === 'string' ? k : (activeTab === 'discover' ? selectedCategory : null))
    setShowSellModal(true)
  }
  useEffect(() => {
    if (!sellNachLaden.current || oturumYukleniyor) return
    const w = sellNachLaden.current
    sellNachLaden.current = null
    if (isLoggedIn) openSell(w.k)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn, oturumYukleniyor])
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialNav?.sohbetId ?? null)
  // F1: Beim Abmelden/Kontowechsel offene Unterhaltung des vorherigen Kontos vergessen.
  // Nur wenn vorher ein Konto angemeldet war – der Start (gast → Konto) behält Direktlinks #/mesajlar/<id>.
  const vorherigesKonto = useRef(kontoSchluessel)
  useEffect(() => {
    if (vorherigesKonto.current !== 'gast' && vorherigesKonto.current !== kontoSchluessel) setSelectedChatId(null)
    vorherigesKonto.current = kontoSchluessel
  }, [kontoSchluessel])
  // Startbereich der Ayarlar (z. B. 'kimlik'), UI A Stufe 4
  const [ayarBereich, setAyarBereich] = useState<string | null>(null)
  // Kategori gezgini (Entwurf A): offen + Hauptkategorie, an der er öffnet
  const [gezgin, setGezgin] = useState<{ id: string | null } | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  // Fix 31 (Punkt 4): Toast mit Art – Fehler bekommen den Fehlerstil (rotes Symbol, role=alert), nie den grünen Haken
  const [toast, setToast] = useState<string | null>(null)
  const [toastArt, setToastArt] = useState<'ok' | 'hata'>('ok')
  const [showBackToTop, setShowBackToTop] = useState(false)
  // E-Fix #3/#4: Chatbot- und Nach-oben-Knopf weichen Slider-Pfeilen und Inhalt aus
  useFabAusweichen()


  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 400)
    }
    window.addEventListener('scroll', onScroll)
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const fetchListings = () => {
    // Die 48 neuesten İlanlar nur noch für Hero und schnelles Öffnen bekannter İlanlar.
    // Startseite (Süper/Taze) und Ergebnisseite laden selbst seitenweise über /api/arama (Stufe B).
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

  // Herz-Zustand aus den echten Favoriten (UI A Stufe 4): vorher war isFavorite nur lokal
  // und nach jedem Neuladen leer.
  const [favIds, setFavIds] = useState<Set<string>>(new Set())
  // Fix 3 (Punkt 2): In der App blieb das Herz leer, obwohl die Favoriler-Liste das İlan zeigte.
  // Der Herz-Zustand kommt jetzt immer aus /favoriler (dieselbe Quelle wie die Liste) und wird
  // nachgeladen: mit Wiederholung bei Fehlern, beim Zurückkehren in die App (visibilitychange),
  // beim Öffnen einer Detailseite und wenn die Favoriler-Seite ihre Liste lädt.
  const favNeuLaden = useRef<() => void>(() => {})
  useEffect(() => {
    // F1: Herzen des vorherigen Kontos sofort leeren, dann die des neuen Kontos laden
    setFavIds(new Set())
    if (!isLoggedIn) { favNeuLaden.current = () => {}; return }
    let aktiv = true
    let versuch = 0
    let zeit: number | undefined
    const laden = () => {
      favorilerApi.getAll()
        .then((d) => { if (aktiv) { versuch = 0; setFavIds(new Set((Array.isArray(d) ? d : []).map((l) => l.id))) } })
        .catch(() => { if (aktiv && versuch < 3) { versuch++; zeit = window.setTimeout(laden, 1500 * versuch) } })
    }
    favNeuLaden.current = () => { window.clearTimeout(zeit); versuch = 0; laden() }
    laden()
    const sichtbar = () => { if (document.visibilityState === 'visible') favNeuLaden.current() }
    document.addEventListener('visibilitychange', sichtbar)
    return () => { aktiv = false; window.clearTimeout(zeit); document.removeEventListener('visibilitychange', sichtbar) }
  }, [isLoggedIn, kontoSchluessel])
  // Fix 5 (Punkt 2): Favoriten-IDs für alle Kartenlisten melden (ProductCard liest sie direkt)
  useEffect(() => { favoriIdsSetze(favIds) }, [favIds])
  // Detailseite geöffnet → Herz-Zustand frisch vom Server
  const detailIlanId = activeTab === 'details' ? selectedListing?.id : undefined
  useEffect(() => { if (detailIlanId) favNeuLaden.current() }, [detailIlanId])
  useEffect(() => {
    setListings((prev) => prev.some((l) => !!l.isFavorite !== favIds.has(l.id)) ? prev.map((l) => ({ ...l, isFavorite: favIds.has(l.id) })) : prev)
    setSelectedListing((prev) => (prev && !!prev.isFavorite !== favIds.has(prev.id) ? { ...prev, isFavorite: favIds.has(prev.id) } : prev))
  }, [favIds, listings])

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
      // Neue Rechts-/Infoseite (z. B. „Nasıl çalışır?“ im Kimlik-Band) immer oben öffnen, nicht an der
      // Scrollposition der Startseite (Burak 06.12.2026)
      const neu = legalSlug(window.location.hash)
      if (neu && neu !== legalSlug(alt)) window.setTimeout(() => window.scrollTo(0, 0), 0)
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
    q: activeTab === 'discover' ? (searchTerm || null) : null,
    ek: ekRoute,
    paketTip: ekRoute === 'paketler' ? paketTip : null,
    yol: activeTab === 'bulunamadi' ? bulunamadiYol : null,
  }
  // Sitzung 21: Die Preisseite liegt als eigene Seite über der Ansicht. Wechselt man von dort
  // irgendwohin (Tab, İlan, Suche, Kategorie …), wird sie verlassen. Nur wenn ek gleich blieb –
  // beim Zurück/Deep-Link ändern sich ek und Ansicht im selben Schritt.
  const ansichtVorher = useRef({ k: '', ek: ekRoute as string | null })
  useEffect(() => {
    const k = [activeTab, selectedListing?.id || '', selectedCategory || '', searchTerm, dashboardTab || '', sellerProfileId || '', selectedChatId || ''].join('|')
    const v = ansichtVorher.current
    if (ekRoute === 'paketler' && v.ek === 'paketler' && v.k && v.k !== k) setEkRoute(null)
    ansichtVorher.current = { k, ek: ekRoute }
  }, [activeTab, selectedListing, selectedCategory, searchTerm, dashboardTab, sellerProfileId, selectedChatId, ekRoute])
  // Navbar/BottomNav: auch ein Klick auf den schon aktiven Tab verlässt die Preisseite
  const tabSec = (tab: string) => { if (ekRoute === 'paketler') setEkRoute(null); setActiveTab(tab) }
  const vonPopstate = useRef(false)
  // E2E-1 F26: Wechsel im İlan-Dropdown des Chats ersetzt den Eintrag statt einen neuen anzulegen
  const naechsteErsetzenRef = useRef(false)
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
  // P3-Folgefix: Ausstieg aus einer Rechtsseite hat gerade einen eigenen Eintrag angelegt,
  // den der naechste Push-Effect durch die Zielroute ersetzt (statt einen zweiten zu stapeln)
  const legalAusgangRef = useRef(false)
  // Bei einer Detail-URL kann selectedListing nicht synchron gesetzt werden.
  // Bis der Initial-Restore es nachgeholt hat, darf der Push-Effect nichts
  // schreiben — sonst landet der Zwischenstand "details ohne ilanId" als
  // zusaetzlicher Eintrag mit Startseiten-URL in der Historie.
  const initialBereitRef = useRef(!(initialNav?.tab === 'details' && !!initialNav?.ilanId))
  // Position im App-eigenen History-Stack. Nur wenn sie > 0 ist, existiert ein
  // eigener Eintrag davor — sonst wuerde history.back() die Seite verlassen
  // (z.B. wenn jemand direkt auf einer Detail-URL eingestiegen ist).
  // E2E-2 G2: Nach dem Sprachwechsel baut DilKoku die App neu auf – der Zähler darf dann nicht bei 0
  // anfangen, sonst führt Android-Zurück zur Startseite statt eine Station zurück. Stand aus dem
  // aktuellen Verlaufseintrag übernehmen (gilt auch beim Neuladen: die Einträge davor bleiben).
  const navIdxRef = useRef(
    typeof window !== 'undefined' && typeof window.history.state?.idx === 'number' ? window.history.state.idx as number : 0,
  )
  const ladeZielRef = useRef<string | null>(null)
  const showToastRef = useRef<(m: string, art?: 'ok' | 'hata') => void>(() => {})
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
    setPaketTip(z.paketTip ?? null)
    setBulunamadiYol(z.yol ?? null)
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
            // Paket P3: Platzhalter bleibt stehen (Adresse #/ilan/<id> auch), die Ansicht zeigt „İlan bulunamadı“
            else setIlanYokId(ziel)
          })
          .catch((e) => {
            if (ladeZielRef.current !== ziel) return
            ladeZielRef.current = null
            // Netzfehler (fetch wirft TypeError): wie bisher zur Startseite mit Hinweis.
            // Antwort der API (404 u. a.): „İlan bulunamadı“ statt still zur Startseite.
            if (e instanceof TypeError) { setActiveTab('home'); setSelectedListing(null); showToastRef.current(t('İlan yüklenemedi.'), 'hata'); return }
            // Fix 31 (Punkt 1): Anfragelimit → „Çok fazla istek“ mit Tekrar dene, nicht „İlan bulunamadı“
            if (cokIstekMi(e)) { setIlanCokIstekId(ziel); return }
            setIlanYokId(ziel)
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
    // Fix 27: Direkteinstieg mit #/ilan/<uuid>?super=uzat (Web-Push, Link) → Verlängern merken
    const uzat = superUzatLink(window.location.hash)
    if (uzat) superUzatMerke(uzat)
    satildiSorPruefe(window.location.hash)   // Fix 29
    firmaPruefe(window.location.hash)
    if (ziel) {
      letzterSchluessel.current = navSchluessel(ziel)
      // Tab/Kategorie/… stehen dank initialNav schon richtig; nachzuladen ist
      // nur das Inserat einer Detail-URL.
      if (ziel.tab === 'details' && ziel.ilanId) navAnwenden(ziel)
      window.history.replaceState({ ...(window.history.state || {}), nav: ziel, idx: navIdxRef.current, ov: undefined }, '', navZuHash(ziel))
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
    // P3-Folgefix: ebenfalls vor dem Gleichheits-Guard verbrauchen (Ziel ohne Ansichtswechsel, z. B. GSM-Fenster)
    const warLegalAusgang = legalAusgangRef.current
    legalAusgangRef.current = false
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
    const ersetzen = vorher === null || nurSuchtext || naechsteErsetzenRef.current || warLegalAusgang
    naechsteErsetzenRef.current = false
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
  }, [activeTab, selectedListing, selectedCategory, sellerProfileId, dashboardTab, selectedChatId, searchTerm, ekRoute, bulunamadiYol, legalAktiv])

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
      if (!e.state || !e.state.nav) {
        // E2E-1 F4: Hash von Hand geändert (Adressleiste, <a href="#/…">) → Eintrag ohne nav-State.
        // Ist es eine App-Route, die Ansicht herstellen und den Eintrag mit nav-State versehen
        // (dann funktionieren auch Zurück/Vor über diesen Eintrag). Rechtsseiten bleiben beim hashchange-Handler.
        const ziel = hashZuNav(window.location.hash)
        const uzat = superUzatLink(window.location.hash)   // Fix 27
        if (uzat) superUzatMerke(uzat)
        satildiSorPruefe(window.location.hash)   // Fix 29
        firmaPruefe(window.location.hash)
        if (ziel && navSchluessel(ziel) !== letzterSchluessel.current) {
          navIdxRef.current += 1
          window.history.replaceState({ nav: ziel, idx: navIdxRef.current }, '', navZuHash(ziel))
          vonPopstate.current = true
          letzterSchluessel.current = navSchluessel(ziel)
          setShowFilters(false)
          navAnwenden(ziel)
          window.scrollTo(0, 0)
        }
        setHash(window.location.hash)
        return
      }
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
    // Fix-Paket 2 (Punkt 8): Manche Wege ändern den Hash ohne popstate (pushState + hashchange, WebView,
    // Skripte). Dann hier dieselbe Übernahme wie oben; kam vorher ein popstate, trägt der Eintrag schon
    // nav-State bzw. den gleichen Schlüssel → nichts doppelt.
    const onHash = () => {
      const st = window.history.state
      if (st && st.nav) return
      const uzat = superUzatLink(window.location.hash)   // Fix 27
      if (uzat) superUzatMerke(uzat)
      satildiSorPruefe(window.location.hash)   // Fix 29
      firmaPruefe(window.location.hash)
      const ziel = hashZuNav(window.location.hash)
      if (!ziel || navSchluessel(ziel) === letzterSchluessel.current) return
      navIdxRef.current += 1
      window.history.replaceState({ nav: ziel, idx: navIdxRef.current }, '', navZuHash(ziel))
      vonPopstate.current = true
      letzterSchluessel.current = navSchluessel(ziel)
      setShowFilters(false)
      navAnwenden(ziel)
      window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('hashchange', onHash) }
  }, [navAnwenden])

  // Android-Zurück-Taste (nur App, App-Vertrag 2). Fenster/Drawer hängen über useGeriKapat am
  // Verlauf (Eintrag mit ov), Ansichten über idx. Reihenfolge: offenes Fenster schließen → eine
  // Station zurück → bei Direkteinstieg auf die Startseite → auf der Startseite App minimieren.
  const geriDurum = useRef({ activeTab, legalAktiv, legalZurueck })
  geriDurum.current = { activeTab, legalAktiv, legalZurueck }
  useEffect(() => geriTusuBagla(() => {
    const s = window.history.state || {}
    const d = geriDurum.current
    if ((Array.isArray(s.ov) && s.ov.length) || s.hizliIlan) { window.history.back(); return }
    if (d.legalAktiv) { d.legalZurueck(); return }
    if (typeof s.idx === 'number' && s.idx > 0) { window.history.back(); return }
    if (d.activeTab !== 'home' || window.location.hash.replace(/^#\/?/, '') !== '') {
      setEkRoute(null); setSelectedListing(null); setActiveTab('home'); window.scrollTo({ top: 0 }); return
    }
    appKucult()
  }), [])

  const toastZeit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const showToast = (msg: string, art: 'ok' | 'hata' = 'ok') => {
    setToast(msg)
    setToastArt(art)
    if (toastZeit.current) clearTimeout(toastZeit.current)
    toastZeit.current = setTimeout(() => setToast(null), art === 'hata' ? 4500 : 3000)
  }
  /** Fix 31 (Punkt 4): Fehlermeldung (Fehlerstil) */
  const hataToast = (msg: string) => showToast(msg, 'hata')
  // Paket P3: für navAnwenden (useCallback ohne Abhängigkeiten)
  showToastRef.current = showToast
  // E2E-1 F23: Komponenten können eine kurze Meldung anfordern (z. B. „Teklifin iletildi“ nach dem Schließen des Sheets)
  const toastRef = useRef(showToast)
  toastRef.current = showToast
  useEffect(() => {
    // Fix 31: detail ist Text (Erfolg/Hinweis) oder { metin, art } – art 'hata' für Fehler
    const f = (e: Event) => {
      const d = (e as CustomEvent<string | { metin: string; art?: 'ok' | 'hata' }>).detail
      if (typeof d === 'string') { if (d) toastRef.current(d) }
      else if (d && d.metin) toastRef.current(d.metin, d.art || 'ok')
    }
    window.addEventListener('kapbeni:toast', f)
    return () => window.removeEventListener('kapbeni:toast', f)
  }, [])
  // Neues Konto über Google: Hinweis auf die T.C.-Pflicht beim İlan vermek (länger sichtbar als üblich)
  useEffect(() => {
    if (!GOOGLE_DONUS.yeni) return
    setToast(t('Hesabın Google ile oluşturuldu.'))
    setToastArt('ok')
    const zt = setTimeout(() => setToast(null), 7000)
    return () => clearTimeout(zt)
  }, [])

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
      // Teslim şekli (Stufe A) nur bei Waren; Emlak/Kiralama schicken nichts (API-Standard)
      if (ekstra?.eldenTeslim !== undefined) form.append('elden_teslim', ekstra.eldenTeslim ? '1' : '0')
      if (ekstra?.kargoVar !== undefined) form.append('kargo_var', ekstra.kargoVar ? '1' : '0')
      if (ekstra?.stok !== undefined) form.append('stok_adet', String(ekstra.stok))
      if (ekstra?.farkliUrun) form.append('farkli_urun', '1')   // Fix 35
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
      if (sonuc?.firma_oneri) firmaOner({ kod: 'TICARI_UYARI' })   // 23.12.2026: verkauft wie ein Händler → Hinweis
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
    catch (e) { hataToast(cokIstekMi(e) ? (e as Error).message : t('İlan yüklenemedi.')) }
  }

  /** İlan per uuid öffnen (Chat-Kopf in Mesajlar, Stufe 4) – Detail aus der API. */
  const zeigeIlan = async (uuid: string) => {
    try { const d = await ilanlarApiEdit.getOne(uuid); if (d && d.uuid) selectProduct(ilanZuListing(d)) }
    catch (e) { hataToast(cokIstekMi(e) ? (e as Error).message : t('İlan yüklenemedi.')) }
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
      if (!d || !d.uuid) { hataToast(t('İlan yüklenemedi.')); return }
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
        // Fix 8b (K8): id + aufbewahrtes Original je Foto für „Arka planı kaldır“ / „Orijinali geri yükle“
        fotoDetay: (d.fotograflar || []).filter((f: any) => f && f.id != null && f.url).map((f: any) => ({ id: Number(f.id), url: f.url, orijinal_url: f.orijinal_url || null, arka_plan_bekleyen_url: f.arka_plan_bekleyen_url || null })),
        videoUrl: d.video_url || null,
        // Fix-Paket 8a (K6): Video nur bei aktivem bezahltem Süper (API: super = boost_type='super' AND boost_bitis > now())
        superAktif: d.super === true || (d.boost_type === 'super' && !!d.boost_bitis && new Date(d.boost_bitis).getTime() > Date.now()),
        // Fix 8a (K6): ausgeblendetes Video – Löschdatum für den Hinweis in „İlanı düzenle“
        videoSilinme: d.video_gizli && d.video_silinme_tarihi ? String(d.video_silinme_tarihi) : null,
        pazarlik: !!d.pazarlik,
        eldenTeslim: d.elden_teslim !== false,
        kargoVar: d.kargo_var !== false,
        stok: Math.max(1, Number(d.stok_adet) || 1),
      })
    } catch (err: any) {
      hataToast(err?.message === 'Unauthorized' ? t('Lütfen giriş yapın.') : (err?.message || t('İlan yüklenemedi.')))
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
      if (a.eldenTeslim !== undefined) form.append('elden_teslim', a.eldenTeslim ? '1' : '0')
      if (a.kargoVar !== undefined) form.append('kargo_var', a.kargoVar ? '1' : '0')
      if (a.stok !== undefined) form.append('stok_adet', String(a.stok))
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
      showToast(t('İlan güncellendi!'))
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
        ? t('Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.')
        : (err?.message || t('İlan güncellenemedi.')))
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
      showToast(t('İlan silindi.'))
      fetchListings()
      setListenSignal((n) => n + 1)
      invalidateKategoriAgac()
    } catch (err: any) {
      hataToast(err?.message === 'Unauthorized' ? t('Lütfen giriş yapın.') : (err?.message || t('İlan silinemedi.')))
    }
  }

  const toggleFavorite = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!isLoggedIn) {
      setShowAuthModal(true)
      return
    }
    const newFav = !favIds.has(id)
    const setze = (an: boolean) => setFavIds((prev) => { const n = new Set(prev); if (an) n.add(id); else n.delete(id); return n })
    setze(newFav)
    try {
      newFav ? await favorilerApi.add(id) : await favorilerApi.remove(id)
      showToast(newFav ? t('Favorilere eklendi!') : t('Favorilerden çıkarıldı'))
    } catch (e) {
      setze(!newFav)
      // Kimlik-Sperre: der Hinweis (KimlikGerekliModal) erklärt es, kein zusätzlicher Fehler-Toast
      if (!kimlikGerekliHatasi(e)) hataToast(cokIstekMi(e) ? (e as Error).message : t('İşlem yapılamadı. Lütfen tekrar deneyin.'))
    }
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
    } catch (e: any) {
      if (kimlikGerekliHatasi(e)) return
      // G3: Blockade/Stundenbremse liefern einen eigenen Text (403/429)
      hataToast(e?.message && (cokIstekMi(e) || /engellen|iletişim kurulam|saatte en fazla/.test(e.message)) ? e.message : t('Sohbet açılamadı. Lütfen tekrar deneyin.'))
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

  // Mesajlar-Abzeichen = echte ungelesene Chat-Nachrichten (v1.35; vorher Mock-Daten aus `chats`)
  const bildirimOzet = useBildirimOzet(!!isLoggedIn, kontoSchluessel)
  const unreadCount = bildirimOzet.mesaj
  // Klick auf eine Benachrichtigung: Link ('/#/mesajlar/14') in einen Ansichtszustand uebersetzen
  const bildirimGit = (link: string) => {
    // Fix 27 (Punkt 1): „Süper İlan süren bitti / yarın bitiyor“ → Detailseite + Kasse für dieses İlan
    const uzat = superUzatLink(link)
    if (uzat) superUzatMerke(uzat)
    firmaPruefe(link)
    satildiSorPruefe(link)   // Fix 29: „Ürününü sattın mı?“ → Detailseite springt zur Frage
    const ziel = hashZuNav(link.replace(/^\/+/, ''))
    if (!ziel) { window.location.hash = link.replace(/^\/?#?/, ''); return }
    navAnwenden(ziel)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  // Paket B: Sprung aus Unterseiten (z. B. „Kabul edildi“ → Chat) über das Ereignis „kapbeni:git“ mit Link
  const bildirimGitRef = useRef(bildirimGit)
  bildirimGitRef.current = bildirimGit
  useEffect(() => {
    const git = (e: Event) => { const l = (e as CustomEvent<string>).detail; if (typeof l === 'string' && l) bildirimGitRef.current(l) }
    window.addEventListener('kapbeni:git', git)
    return () => window.removeEventListener('kapbeni:git', git)
  }, [])
  // Sitzung 21: „Süper yap“ von überall (İlanlarım, Detailseite, Preisseite) öffnet die Kasse
  useEffect(() => {
    const ac = (e: Event) => setSuperKasse((e as CustomEvent<SuperAcDetay>).detail || {})
    window.addEventListener(SUPER_AC, ac)
    return () => window.removeEventListener(SUPER_AC, ac)
  }, [])

  // Rechtsseiten: Slug aus dem Hash (Abschnitt ?b=… gehoert zur selben Seite)
  let legalInhalt: React.ReactNode = null
  if (aktuellerLegalSlug) {
    const kanon = HUKUK_ALIAS[aktuellerLegalSlug] || aktuellerLegalSlug
    if (kanon === 'hakkimizda') legalInhalt = <Hakkimizda />
    else if (kanon === 'nasil-calisir') legalInhalt = <NasilCalisir onBack={legalZurueck} />
    else if (kanon === 'kimlik-dogrulama') legalInhalt = <KimlikDogrulama onBack={legalZurueck} />
    else if (kanon === 'uygulama') legalInhalt = <Uygulama onBack={legalZurueck} />
    else if (kanon === 'acik-kaynak-lisanslari') legalInhalt = <AcikKaynakLisanslari onBack={legalZurueck} />
    else if (HUKUK_SLUGS.includes(kanon)) legalInhalt = <HukukSayfasi slug={kanon} onBack={legalZurueck} />
  }

  // Paket P3: vor der Rechtsseiten-Weiche, damit das Hesabım-Menü dort dieselbe Zuordnung nutzt
  const panelAc = (t?: string) => { setDashboardTab(t || undefined); setActiveTab('dashboard'); window.scrollTo({ top: 0 }) }
  // Paket P3: Knöpfe der Nicht-gefunden-Ansicht
  const anasayfaAc = () => { setEkRoute(null); setSelectedListing(null); setActiveTab('home'); window.scrollTo({ top: 0 }) }
  const kesfetAc = () => { setEkRoute(null); setSelectedListing(null); setSelectedCategory(null); setSearchTerm(''); setActiveTab('discover'); window.scrollTo({ top: 0 }) }
  const handleProfileClick = (action?: string) => {
    if (action === 'login') { setShowAuthModal(true); return }
    if (!isLoggedIn) { setShowAuthModal(true); return }
    if (action === 'gsm') { setShowGSMModal(true); return }
    if (action === 'profil') { setShowEditProfile(true); return }
    if (action === 'profilim') { setActiveTab('profile'); return }
    if (action === 'ayarlar') { setAyarBereich(null); setActiveTab('ayarlar'); return }
    if (action === 'kampanyalar' || action === 'paketler') { setShowPackages(true); return }
    if (action === 'hesabim') { panelAc(); return }
    // Paket P3: altes SPA-AdminPanel entfernt → echter Admin in neuem Tab
    if (action === 'admin') { window.open('/kapbeniadmin/admin', '_blank', 'noopener'); return }
    if (action === 'yardim') { setDestekOpen(true); return }
    if (action === 'favoriler') { setActiveTab('favorites'); return }
    if (action === 'mesajlar') { setActiveTab('messages'); return }
    // UI A Stufe 4: Selfie-KYC/„Satıcı Doğrulama“ entfallen → Kimlik (T.C.) im Panel
    if (action === 'kimlik' || action === 'kyc') { panelAc('kimlik'); return }
    const dashMap: Record<string, string> = {
      ilanlarim: 'ilanlarim', tekliflerim: 'tekliflerim', degerlendirmeler: 'degerlendirmeler', aramalar: 'aramalar',
    }
    if (dashMap[action ?? '']) { panelAc(dashMap[action as string]); return }
    setActiveTab('profile')
  }

  if (legalInhalt) {
    // P3-Folgefix: Rechtsseite verlassen, ohne window.location.hash = '' zu setzen. Das löste ein popstate
    // ohne nav-State aus, der Handler schrieb die Startseite '#/' in den Eintrag und markierte vonPopstate –
    // der folgende Push-Effect übersprang dann die Zielroute (Adresse blieb '#/', Zurück/Neuladen falsch).
    // Jetzt: synchron einen eigenen Eintrag für die Ansicht hinter der Rechtsseite anlegen (Fenster, die das
    // Ziel öffnet, hängen sich danach an) und den Hash-State selbst leeren; ändert das Ziel die Ansicht,
    // ersetzt der Push-Effect diesen Eintrag durch die Zielroute. Zurück führt so wieder auf die Rechtsseite.
    const legalVerlassen = () => {
      const nav = { ...navAktuell }
      const url = navZuHash(nav)
      letzterSchluessel.current = navSchluessel(nav)
      legalAusgangRef.current = true
      navIdxRef.current += 1
      const idx = navIdxRef.current
      nachZurueck(() => window.history.pushState({ nav, idx }, '', url))
      setHash(url)
    }
    const handleTabFromLegal = (tab: string) => {
      legalVerlassen()
      setActiveTab(tab)
    }
    // Paket P3: jeder Hesabım-Eintrag geht an sein Ziel (vorher landete alles außer Favoriler/Mesajlar/GSM/Profil
    // auf dem Profil). Login-Fenster und andere Fenster öffnen über der App, nicht über der Rechtsseite.
    const handleProfileClickFromLegal = (action?: string) => {
      legalVerlassen()
      handleProfileClick(action)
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
          onBildirimGit={(l) => { legalVerlassen(); bildirimGit(l) }}
          onSelectIlan={(l) => { legalVerlassen(); selectProduct(l) }}
        />
        <main className="flex-grow">{legalInhalt}</main>
        <Footer />
      </div>
    )
  }

  // Fix 36: Anlass-Streifen (Feiertage, Jahreszeiten), nur Startseite
  const anlassStreifen = activeTab === 'home' && !showPackages
    ? <AnlassStreifen onKesfet={kesfetAc} onKategori={kategoriSec} onIlanVer={() => openSell()} /> : null

  return (
    <div className={`min-h-screen bg-kb-bg flex flex-col${IST_APP_K ? ' pb-[100px] min-[900px]:pb-0' : ''}`}>
      <StagingBanner />
      <UygulamaIndirBandi />
      {!IST_APP_K && anlassStreifen}
      {anlassStreifen && <KarYagisi />}
      <Navbar
        activeTab={activeTab}
        setActiveTab={tabSec}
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
        onSucheKategori={(q, slug) => { setSearchTerm(q); setSelectedCategory(slug); setActiveTab('discover'); window.scrollTo({ top: 0 }) }}
        onKategori={kategoriSec}
      />

      {/* Fix 36: in der App zwischen Kopf und Kategorie-Leiste (Burak), ganz oben läge der Streifen unter der Statusleiste */}
      {IST_APP_K && anlassStreifen}

      {/* Kategorie-Leiste (Entwurf A) auf Startseite und Keşfet */}
      {!showPackages && (activeTab === 'home' || activeTab === 'discover') ? (
        <KategoriLeiste aktiverSlug={activeTab === 'discover' ? selectedCategory : null} onGezgin={(id) => setGezgin({ id })} onKategori={kategoriSec} />
      ) : null}

      {/* Startseite läuft volle Breite mit eigenem .kb-wrap; die übrigen Ansichten wie bisher */}
      <main className={activeTab === 'home' && !showPackages ? 'w-full flex-grow' : 'max-w-7xl mx-auto px-4 w-full flex-grow'}>
        {showPackages ? (
          <Paketler
            tip={paketTip || ((user as any)?.hesap_tipi === 'kurumsal' ? 'kurumsal' : 'bireysel')}
            onTip={(tp) => { naechsteErsetzenRef.current = true; setPaketTip(tp) }}
            onBack={() => setShowPackages(false)}
          />
        ) : (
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
                favIds={favIds}
                onSelectProduct={selectProduct}
                onToggleFavorite={toggleFavorite}
                onOpenSell={openSell}
                onGezgin={(id) => setGezgin({ id })}
                onKategori={kategoriSec}
                onKesfet={() => { setSelectedCategory(null); setActiveTab('discover'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                onPaketler={() => setShowPackages(true)}
                onKurumsalAc={() => { setAuthKurumsal(true); setShowAuthModal(true) }}
                onTopluYukle={() => { try { sessionStorage.setItem(MGZ_YUKLE, String(Date.now())) } catch { /* privat */ } panelAc('magaza') }}
                profilIl={(user as any)?.sehir || undefined}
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
              <FehlerGrenze schluessel={`kesfet|${selectedCategory || ''}`}>
              <Discover
                favIds={favIds}
                vorgabe={aramaVorgabe}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                onSelectProduct={selectProduct}
                onToggleFavorite={toggleFavorite}
                searchTerm={searchTerm}
                onClearSearch={() => setSearchTerm('')}
              />
              </FehlerGrenze>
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
                key={kontoSchluessel}
                initialChatId={selectedChatId}
                onChatChange={(id, opt) => { if (opt?.ersetzen) naechsteErsetzenRef.current = true; setSelectedChatId(id) }}
                onCloseChat={() => zurueck(() => setSelectedChatId(null))}
                onIlanAc={zeigeIlan}
                onKesfet={() => { setSelectedCategory(null); setActiveTab('discover') }}
                onGiris={() => setShowAuthModal(true)}
              />
            </motion.div>
          )}

          {activeTab === 'favorites' && (
            <motion.div key="favorites" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Favoriler
                key={kontoSchluessel}
                angemeldet={!!isLoggedIn}
                onSelectProduct={selectProduct}
                onEntfernt={(id) => setFavIds((prev) => { const n = new Set(prev); n.delete(id); return n })}
                onGeladen={(ids) => setFavIds(new Set(ids))}
                onKesfet={() => { setSelectedCategory(null); setActiveTab('discover') }}
                onGiris={() => setShowAuthModal(true)}
              />
            </motion.div>
          )}

          {activeTab === 'details' && selectedListing && (
            <motion.div
              key="details"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <FehlerGrenze schluessel={`ilan|${selectedListing.id}`}>
              {ilanCokIstekId === selectedListing.id ? (
                <BulunamadiSayfa tur="cok_istek" onAnasayfa={anasayfaAc} onKesfet={kesfetAc} onTekrar={() => window.location.reload()} />
              ) : ilanYokId === selectedListing.id ? (
                <BulunamadiSayfa tur="ilan" onAnasayfa={anasayfaAc} onKesfet={kesfetAc} />
              ) : (
              <Details
                // Fix-Paket 2 (Punkt 7): Herz-Zustand immer aus favIds – Karten aus Keşfet/Arama/Satıcı tragen
                // ihr eigenes isFavorite (oft false), der Sync-Effekt oben läuft nur bei Änderungen von favIds/listings
                listing={!!selectedListing.isFavorite === favIds.has(selectedListing.id) ? selectedListing : { ...selectedListing, isFavorite: favIds.has(selectedListing.id) }}
                onAnasayfa={anasayfaAc}
                onKesfet={kesfetAc}
                onOpenSell={() => openSell()}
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
              )}
              </FehlerGrenze>
            </motion.div>
          )}

          {activeTab === 'satici' && sellerProfileId && (
            <motion.div key="satici" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <FehlerGrenze schluessel={`satici|${sellerProfileId}`}>
              <SellerProfile
                sellerId={sellerProfileId}
                onBack={() => zurueck(() => setActiveTab(selectedListing ? 'details' : 'home'))}
                onSelectProduct={selectProduct}
                onToggleFavorite={toggleFavorite}
                favIds={favIds}
              />
              </FehlerGrenze>
            </motion.div>
          )}

          {activeTab === 'dashboard' && (
            <motion.div key="dashboard" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Dashboard
                key={kontoSchluessel}
                onOpenSell={openSell}
                onSelectProduct={selectProduct}
                onOpenGsm={() => setShowGSMModal(true)}
                onNavigateMessages={() => setActiveTab('messages')}
                onNavigateSettings={() => { setAyarBereich(null); setActiveTab('ayarlar') }}
                onNavigateFavorites={() => setActiveTab('favorites')}
                onOpenPaketler={() => setShowPackages(true)}
                onAramaAc={(a) => { setSelectedCategory(a.kategori_slug || a.filtreler?.kategori || null); setSearchTerm(a.arama_terimi || ''); setAramaVorgabe((v) => ({ filtreler: a.filtreler || null, n: (v?.n || 0) + 1 })); setActiveTab('discover'); window.scrollTo({ top: 0 }) }}
                initialTab={dashboardTab}
                onTabChange={setDashboardTab}
                onEditListing={oeffneBearbeiten}
                refreshSignal={listenSignal}
                onGiris={() => setShowAuthModal(true)}
              />
            </motion.div>
          )}

          {/* Paket P3: unbekannte Route → 404 */}
          {activeTab === 'bulunamadi' && (
            <motion.div key="bulunamadi" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <BulunamadiSayfa tur="sayfa" onAnasayfa={anasayfaAc} onKesfet={kesfetAc} />
            </motion.div>
          )}

          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <FehlerGrenze schluessel="profil">
              <Profile
                key={kontoSchluessel}
                onGiris={() => setShowAuthModal(true)}
                onOpenGsm={() => setShowGSMModal(true)}
                onEditProfile={() => setShowEditProfile(true)}
                onSelectProduct={selectProduct}
                onPanel={panelAc}
                onAyarlar={() => { setAyarBereich(null); setActiveTab('ayarlar') }}
                onSatici={(id) => { setSellerProfileId(id); setActiveTab('satici') }}
                onOpenSell={openSell}
              />
              </FehlerGrenze>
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
              <FehlerGrenze schluessel={`ayar|${ayarBereich || ''}`}>
                <Settings key={`${kontoSchluessel}|${ayarBereich || 'ayar'}`} initialSection={ayarBereich} onOpenGsm={() => setShowGSMModal(true)} onBack={() => zurueck(() => setActiveTab('profile'))} />
              </FehlerGrenze>
            </motion.div>
          )}
        </AnimatePresence>
        )}
      </main>

      <Footer />

      {/* Sammelliste 2, Punkt 17: untere Handyleiste nur in der App, nicht auf der Website */}
      {IST_APP_K && <BottomNav
        activeTab={activeTab}
        setActiveTab={tabSec}
        onOpenSellModal={openSell}
        unreadCount={unreadCount}
        onHesabim={() => handleProfileClick('hesabim')}
        kimlikGoster={IST_APP_K && !!isLoggedIn && kontrolEdildi === false}
        onKimlik={kimlikKnopf}
      />}

      <UygulamaIciBildirim onLink={(l) => bildirimGitRef.current(l)} />
      <PushIzinEkrani angemeldet={!!isLoggedIn} onKurulum={() => { try { sessionStorage.setItem('kb_kurulum_ac', '1') } catch { /* privat */ } panelAc('bildirimler') }} />
      <GuncellemeUyari />

      {kimlikDavet && <KimlikDavet laeuft={kimlikLaeuft} onBaslat={kimlikBaslat} onSonra={() => setKimlikDavet(false)} />}
      {demoAcik && <KimlikDemo onKapat={() => setDemoAcik(false)} />}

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
      <IsletmeTamamla acik={showIsletme && !!isLoggedIn} onKapat={() => setShowIsletme(false)} onKimlik={() => panelAc('kimlik')} />
      <AuthModal key={authSchluessel} isOpen={showAuthModal} onClose={() => { setShowAuthModal(false); setAuthKurumsal(false) }} initialTab={SIFRE_TOKEN ? 'yeni' : authKurumsal ? 'kurumsal' : undefined} sifirlamaToken={SIFRE_TOKEN} startHata={GOOGLE_DONUS.hata ? t(GOOGLE_DONUS.hata) : GOOGLE_DONUS.hata} />
      {showGSMModal && !gsmIstek && <GSMModal onClose={() => setShowGSMModal(false)} />}
      {gsmIstek && <GSMModal kimlik onClose={(ok) => { const i = gsmIstek; setGsmIstek(null); i.bitti(!!ok) }} />}
      {showEditProfile && (
        <EditProfileModal
          onClose={() => setShowEditProfile(false)}
          onOpenGsm={() => {
            setShowEditProfile(false)
            setShowGSMModal(true)
          }}
        />
      )}
      {/* Paket 26-K: Hinweis „Kimlik doğrulaması gerekli“ (403 KIMLIK_GEREKLI oder Vorabprüfung) */}
      <KimlikGerekliModal onKimlikSayfasi={() => panelAc('kimlik')} />
      {/* 23.12.2026: Hinweis und Wechsel zum Firmenkonto */}
      <FirmaModal />
      {superKasse && <SuperKasse detay={superKasse} onClose={() => setSuperKasse(null)} onGiris={() => setShowAuthModal(true)} />}
      {odemeSonuc && (
        <OdemeSonucModal
          siparisNo={odemeSonuc.siparis}
          onClose={() => setOdemeSonuc(null)}
          onHesabim={() => { setOdemeSonuc(null); setDashboardTab('paketler'); setActiveTab('dashboard') }}
        />
      )}

      {gezgin && (
        <KategoriGezgini
          startId={gezgin.id}
          onKapat={() => setGezgin(null)}
          onSec={kategoriSec}
        />
      )}

      {/* Im offenen Chat würde der runde Knopf den Senden-Knopf verdecken (UI A Stufe 4) */}
      {/* Sammelliste 2, Punkt 19: kein Chatbot mehr (Burak: Kontakt nur über Mesajlar) */}

      {/* Pfeil nach oben nur auf der Website; in der App scrollt man selbst (Burak 06.12.2026) */}
      {showBackToTop && !IST_APP_K && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label={t('Yukarı çık')}
          className="kb-fab fixed bottom-[156px] right-4 md:bottom-24 md:right-6 w-12 h-12 bg-primary text-white rounded-full shadow-lg hover:shadow-xl flex items-center justify-center transition-all duration-300 hover:scale-110 active:scale-95 z-30 cursor-pointer"
        >
          <ChevronUp className="h-5 w-5" />
        </button>
      )}

      <CokIstekUyari />
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.9 }}
            className={`fixed bottom-22 md:bottom-8 left-1/2 -translate-x-1/2 bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 z-50 text-xs font-semibold${toastArt === 'hata' ? ' kb-toast-hata' : ''}`}
            role={toastArt === 'hata' ? 'alert' : 'status'} data-testid={toastArt === 'hata' ? 'toast-hata' : 'toast-ok'}
          >
            {toastArt === 'hata'
              ? <AlertCircle className="h-4.5 w-4.5 text-red-400 flex-shrink-0" aria-hidden="true" />
              : <CheckCircle className="h-4.5 w-4.5 text-green-500 flex-shrink-0" aria-hidden="true" />}
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
