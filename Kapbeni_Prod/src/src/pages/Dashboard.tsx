// ════════════════════════════════════════════════════════════════════════════
//  Panel / Hesabım – UI A Stufe 4 (Entwurf A „Pazar“), Route #/panel/<reiter>.
//  Reiter: genel (Übersicht), ilanlarim (Yayında / Yayında değil / Arşiv),
//  tekliflerim, degerlendirmeler, aramalar, paketler, kimlik, sikayetlerim.
//  Entfernt (Burak 02.12.2026): Aldıklarım & Sattıklarım, Kapbeni Kazancım,
//  Kayıtlı Kartlar, Güven Puanım, Satıcı Doğrulama/Selfie-KYC. Statt KYC gibt es
//  „Kimlik“ (components/kb/KimlikKart.tsx). Alles mit echten Daten.
//  Handy: Reiter als Chip-Leiste oben; ab 900 px Seitenleiste links.
// ════════════════════════════════════════════════════════════════════════════
import Magaza from '../components/kb/Magaza'
import { useState, useEffect, useRef } from 'react'
import FehlerGrenze, { Inhalt } from '../components/FehlerGrenze'
import { useAuth } from '../context/AuthContext'
import { ilanlarApi, ve, odemeApi, ilanZuListing, zamanOnce, DURUM_ETIKET, type Listing, cokIstekMi, COK_FAZLA_ISTEK } from '../api'
import { IST_APP } from '../lib/app'
import AdetSec, { StokSatir } from '../components/kb/AdetSec'
import { useStokMax } from '../lib/stok'   // Fix 35
import ProductCard, { formatFiyat } from '../components/ProductCard'
import { UyelikChip } from '../components/UyeRozeti'
import HizliIlanModal from '../components/HizliIlanModal'
import IlanResim from '../components/IlanResim'
import OnayModal from '../components/OnayModal'
import KimlikKart from '../components/kb/KimlikKart'
import IlanDisaAktar from '../components/kb/IlanDisaAktar'
import KbSlider from '../components/kb/KbSlider'
import DegerlendirmeSheet, { type DgModus } from '../components/DegerlendirmeSheet'
import SiparisIptalSheet, { type IptalSiparis } from '../components/SiparisIptalSheet'
import IadeTalepSheet, { type TalepSiparis } from '../components/IadeTalepSheet'   // Fix 24
import { PuanRoller } from '../components/kb/Puan'
import { t, tk, yerel, rtl } from '../lib/dil'
import { wertIsole } from '../lib/bidi'
import { urunAdi } from '../lib/urunAdi'   // Fix 8a (E4): Produktname in der UI-Sprache
import { SAYAC_DEGISTI, BILDIRIM_YENILE } from '../lib/bildirimOzet'
import { kimlikTamamMi } from '../lib/tcDurum'
// Paket B (Sammelliste 4, Punkte 4/5/6/13)
import { engelApi, teklifApi } from '../api'
import { TutarSheet, KabulSheet } from '../components/TeklifAksiyon'
import BankaBilgileri from '../components/kb/BankaBilgileri'
import GeriBildirimSheet from '../components/GeriBildirimSheet'
// Paket D1: Hesabım › Bildirimler und App-Version (P16/P21)
import BildirimAyarlari from '../components/kb/BildirimAyarlari'
import { appSurum, type AppSurum } from '../lib/cihaz'
import { surumMetni } from '../components/kb/SurumEtiketi'
import { umbruchSchutz, VERSION_RE } from '../components/kb/KeinUmbruch'
// Süper İlan (Sitzung 21): Status je eigener İlan + Einstieg „Süper yap“ / „Uzat“ / Kontingent
import { superBenim, superKasseAc, kalanGun, SUPER_DEGISTI, SUPER_MAIL_APP, para, useSuperFiyatlar, appUcretsizYol, fiyatGizli, tarihKisa, type SuperKontingent } from '../lib/super'
import KampanyaHinweis from '../components/kb/KampanyaHinweis'
// Sitzung 24: Süper-Sammelkasse (Auswahl in İlanlarım, Web) und App-Frage mit Mail-Link (Direkt-APK)
import SuperSecim from '../components/SuperSecim'
import { KURUMSAL_AD } from '../components/SuperKasse'
import SuperMailSor from '../components/SuperMailSor'
import { GB_HATA_KEY } from '../lib/girisBaglantisi'

// Kurzbeschreibung einer gespeicherten Suche (Kategorie, Ort, Preis, Zustand, Fachfilter)
function aramaOzet(a: any): string {
  const f = a.filtreler || {}
  const min = f.min ?? a.fiyat_min, max = f.max ?? a.fiyat_max
  const teile = [
    a.arama_terimi && a.kategori_ad ? tk(a.kategori_ad) : '',   // Fix 8a (E4): Kategoriename übersetzt
    [f.il, f.ilce].filter(Boolean).join(' / '),
    min || max ? `${min ? formatFiyat(Number(min)) : '0'} – ${max ? formatFiyat(Number(max)) : '∞'}` : '',
    Array.isArray(f.durum) && f.durum.length ? f.durum.map((d: string) => t(DURUM_ETIKET[d] || d)).join(', ') : '',
    f.videolu ? t('Videolu') : '',
    f.saticiTipi === 'kurumsal' ? t('Kurumsal satıcı') : f.saticiTipi === 'bireysel' ? t('Bireysel satıcı') : '',   // Fix 9 (G2)
    ...Object.entries(f.oz || {}).map(([, w]) => (Array.isArray(w) ? w.join(', ') : '')),
  ].filter(Boolean)
  return teile.join(' · ') || t('Tüm ilanlar')
}

type Tab = 'genel' | 'magaza' | 'ilanlarim' | 'tekliflerim' | 'degerlendirmeler' | 'aramalar' | 'paketler' | 'kimlik' | 'banka' | 'engellenenler' | 'sikayetlerim' | 'bildirimler'
const TABS: Tab[] = ['genel', 'magaza', 'ilanlarim', 'tekliflerim', 'degerlendirmeler', 'aramalar', 'paketler', 'kimlik', 'banka', 'engellenenler', 'sikayetlerim', 'bildirimler']

interface Props {
  onSelectProduct: (l: Listing) => void
  /** optional: GSM-Bestätigung (nie Pflicht) */
  onOpenGsm?: () => void
  onNavigateMessages: () => void
  onNavigateSettings?: () => void
  onNavigateFavorites?: () => void
  onOpenPaketler?: () => void
  /** Kayıtlı arama erneut ausführen (#/arama?q=) */
  /** Gespeicherte Suche öffnen (Begriff, Kategorie, alle Filter; Stufe B) */
  onAramaAc?: (a: { arama_terimi?: string | null; kategori_slug?: string | null; filtreler?: any }) => void
  initialTab?: string
  /** Meldet den Reiterwechsel nach oben — App.tsx braucht ihn fuer die Browser-History. */
  onTabChange?: (tab: string) => void
  /** Bearbeiten aus "İlanlarım" heraus — oeffnet dieselbe Maske wie die Detailseite (Stufe 3). */
  onEditListing?: (ilanId: string) => void
  /** Zaehler, den App.tsx nach Bearbeiten/Loeschen/Anlegen erhoeht → Reiter neu laden. */
  refreshSignal?: number
  /** Oeffnet die İlan-ver-Maske. */
  onOpenSell?: () => void
  /** E2E-1 F7: nicht angemeldet → Anmeldung öffnen */
  onGiris?: () => void
}

// Status-Abzeichen in „İlanlarım“ (v1.34.0) – aktive Inserate tragen keins.
const DURUM_ROZET: Record<string, [string, string]> = {
  moderasyonda: ['Yayına hazırlanıyor', 'gold'],
  kimlik_bekliyor: ['Kimlik bekleniyor', 'gold'],   // Paket A P15: wartet auf die Kimlik-Prüfung
  satildi: ['Satıldı', 'ok'],
  reddedildi: ['Yayınlanmadı', 'red'],
  pasif: ['Yayında değil', ''],
  askida: ['Beklemede', ''],
  gizli: ['Yayından kaldırıldı', 'red'],   // Stufe C2: vom Admin ausgeblendet, Grund kommt als Bildirim
}
interface GeriSatis { alicilar: { id: string; ad: string; adet: number }[]; alicisiz: number }
// Fix 31 (Punkt 3): Satıldı-Text – die Anzeige bleibt mit Abzeichen „Satıldı“ sichtbar, niemand kann mehr schreiben
const AKTION_TEXT: Record<'satildi' | 'pasif' | 'yeniden' | 'sil' | 'alici-vazgecti', { titel: string; text: string; ok: string; icon: string }> = {
  satildi: { titel: 'Satıldı olarak işaretle', text: 'İlan "Satıldı" etiketiyle görünür kalır; artık kimse bu ilan için mesaj veya teklif gönderemez. İstersen sonra yeniden yayınlayabilirsin. Ürün satıldı mı?', ok: 'Evet, satıldı', icon: 'circle-check' },
  pasif: { titel: 'Yayından kaldır', text: 'İlan aramalarda ve vitrinde görünmez, “Yayında değil” sekmesine taşınır. İstediğin zaman yeniden yayınlayabilirsin.', ok: 'Yayından kaldır', icon: 'eye-off' },
  yeniden: { titel: 'Yeniden yayınla', text: 'İlan 30 gün süreyle yeniden yayına alınır.', ok: 'Yeniden yayınla', icon: 'refresh' },
  'alici-vazgecti': { titel: 'Alıcı vazgeçti', text: 'Satış geri alınır ve ilanın yeniden yayında olur. Yeni ilan sayılmaz.', ok: 'Yeniden yayına al', icon: 'user-x' },
  sil: { titel: 'İlanı sil', text: 'İlan kalıcı olarak silinir ve Arşiv sekmesinde kaydı kalır. Bu işlem geri alınamaz.', ok: 'Evet, sil', icon: 'trash' },
}
const TEKLIF_DURUM: Record<string, [string, string]> = {
  bekliyor: ['Cevap bekliyor', 'gold'], karsi: ['Karşı teklif', 'gold'], kabul: ['Kabul edildi', 'ok'], reddedildi: ['Reddedildi', 'red'], suresi_doldu: ['Süresi doldu', ''], 'suresi-doldu': ['Süresi doldu', ''],
}
const ARSIV_GRUND: Record<string, string> = {
  silindi: 'Sildiniz', reddedildi: 'Yayınlanmadı', admin_kaldirdi: 'Kaldırıldı', hesap_kapatildi: 'Hesap kapatıldı',
  kimlik_dogrulanmadi: 'Kimlik doğrulanmadı',
}

const tarih = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(yerel(), { day: '2-digit', month: 'short', year: 'numeric' }) : '')

function Yildiz({ puan }: { puan: number }) {
  return (
    <span className="kb-hs-stars" aria-label={`${puan} / 5`}>
      {Array.from({ length: 5 }, (_, j) => <i key={j} className={`ti ti-star-filled${j < Math.round(puan) ? '' : ' off'}`} />)}
    </span>
  )
}

export default function Dashboard({
  onSelectProduct, onOpenGsm, onNavigateMessages, onNavigateSettings, onNavigateFavorites, onOpenPaketler,
  onAramaAc, initialTab, onTabChange, onEditListing, refreshSignal, onOpenSell, onGiris,
}: Props) {
  const { user, logout, oturumYukleniyor } = useAuth()
  const u = user as any
  const [hizliOffen, setHizliOffen] = useState(false)

  // Alte Adressen weiter erreichbar: 'gelen-teklifler' (Benachrichtigung „Yeni teklif“, v1.35)
  // = Tekliflerim mit Rolle Satıcı; 'dogrulamalar'/'guven'/'kyc' → Kimlik.
  const tabAus = (x?: string): Tab => {
    if (x === 'gelen-teklifler') return 'tekliflerim'
    if (x === 'dogrulamalar' || x === 'guven' || x === 'kyc') return 'kimlik'
    return (TABS as string[]).includes(x || '') ? (x as Tab) : 'genel'
  }
  const [tab, setTab] = useState<Tab>(tabAus(initialTab))
  // P21: App-Version (nativ aus App.getInfo, sonst Build-Variable; im Web die Web-Version)
  const [surum, setSurum] = useState<AppSurum | null>(null)
  const [surumKopiert, setSurumKopiert] = useState(false)
  useEffect(() => { appSurum().then(setSurum).catch(() => {}) }, [])
  const [teklifRol, setTeklifRol] = useState<'alici' | 'satici'>(initialTab === 'gelen-teklifler' ? 'satici' : 'alici')
  const teklifRolRef = useRef(teklifRol)
  teklifRolRef.current = teklifRol
  const teklifGeladenRef = useRef<string | null>(null)
  const [teklifTick, setTeklifTick] = useState(0)
  useEffect(() => {
    setTab(tabAus(initialTab))
    if (initialTab === 'gelen-teklifler') setTeklifRol('satici')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab])
  const gehe = (x: Tab) => { setTab(x); onTabChange?.(x === 'genel' ? '' : x); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const [ilanlar, setIlanlar] = useState<(Listing & { ilanDurum: string; adetli?: boolean })[]>([])
  const [arsiv, setArsiv] = useState<any[]>([])
  // Süper-Status (GET /api/super/benim): Schlüssel = ilan_id und uuid → boost_bitis
  const [superBitis, setSuperBitis] = useState<Record<string, string | null>>({})
  const [superHak, setSuperHak] = useState(0)
  // Fix 12: Paketler-Reiter zeigt Süper-Preise bzw. Kontingent statt İlan-hakkı-Paketen
  const [superKont, setSuperKont] = useState<SuperKontingent | null>(null)
  // Fix 13: Preisliste/Kampagne frisch beim Öffnen und nach App-Resume (vorher Modul-Cache bis zum Neustart)
  const { fiyat: spFiyat } = useSuperFiyatlar()
  const spKampanya = !!spFiyat?.kampanya?.aktif
  // Fix 14: in der Aktion Preise ausgegraut + Hinweis „Yeni kullanıcılar için ücretsiz“
  const spGizli = fiyatGizli(spFiyat?.kampanya)
  useEffect(() => {
    if (!user || (tab !== 'ilanlarim' && tab !== 'genel' && tab !== 'paketler')) return
    let ok = true
    const laden = () => superBenim().then((b) => {
      if (!ok) return
      const m: Record<string, string | null> = {}
      for (const i of b.ilanlar) { m[String(i.ilan_id)] = i.boost_bitis; if (i.uuid) m[i.uuid] = i.boost_bitis }
      setSuperBitis(m)
      setSuperHak(b.kontingent?.birim_kalan || 0)
      setSuperKont(b.kontingent || null)
    }).catch(() => {})
    laden()
    window.addEventListener(SUPER_DEGISTI, laden)
    return () => { ok = false; window.removeEventListener(SUPER_DEGISTI, laden) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, tab])
  const superKalan = (l: Listing) => kalanGun(l.boostBitis || superBitis[l.id] || null)
  const [ilanFiltre, setIlanFiltre] = useState<'yayinda' | 'bekliyor' | 'pasif' | 'arsiv'>('yayinda')
  const [teklifler, setTeklifler] = useState<any[]>([])
  const [gelenBekleyen, setGelenBekleyen] = useState<number | null>(null)
  const [aliciBekleyen, setAliciBekleyen] = useState(0)
  const [degerlendirmeler, setDegerlendirmeler] = useState<any[]>([])
  // G1: Değerlendirmelerim – Aldıklarım / Verdiklerim / Bekleyen
  const [dgReiter, setDgReiter] = useState<'aldiklarim' | 'verdiklerim' | 'bekleyen'>('aldiklarim')
  const [dgBekleyen, setDgBekleyen] = useState<any[]>([])
  const [dgOzet, setDgOzet] = useState<any>(null)
  const [dgModus, setDgModus] = useState<DgModus | null>(null)
  // Fix-Paket 2 (Punkt 11): Rechnungs-PDF je Auftrag laden (nur eigene Aufträge, Bearer)
  const [faturaLaedt, setFaturaLaedt] = useState<string | null>(null)
  // Fix-Paket 2 (Punkt 17): Stornierung durch den Kunden
  const [iptalSip, setIptalSip] = useState<IptalSiparis | null>(null)
  const [talepSip, setTalepSip] = useState<TalepSiparis | null>(null)   // Fix 24: İade talep et
  const siparisYenile = () => odemeApi.siparislerim().then((d) => setSiparisler(Array.isArray(d) ? d : [])).catch(() => {})
  const [faturaHata, setFaturaHata] = useState<string | null>(null)
  const faturaIndir = async (no: string) => {
    if (faturaLaedt) return
    setFaturaHata(null); setFaturaLaedt(no)
    try { await odemeApi.faturaIndir(no) } catch (e: any) { setFaturaHata(e?.message || t('Fatura indirilemedi.')) } finally { setFaturaLaedt(null) }
  }
  // G1: Satıldı – Käufer aus Mesaj/Teklif-Partnern wählen (optional)
  const [aliciAdaylar, setAliciAdaylar] = useState<{ id: string; ad: string; kaynak: string }[]>([])
  const [aliciSecim, setAliciSecim] = useState('')
  const [satisAdet, setSatisAdet] = useState(1)   // Fix 35: „Kaç adet satıldı?“
  const stokMax = useStokMax(user?.id)
  const [stats, setStats] = useState<{ aktif_ilan: number; favori: number; degerlendirme_ortalama: number; degerlendirme_sayisi: number } | null>(null)
  const [mesajOkunmamis, setMesajOkunmamis] = useState<number | null>(null)
  const [aramalar, setAramalar] = useState<any[]>([])
  const [sikayetler, setSikayetler] = useState<any[]>([])
  const [siparisler, setSiparisler] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<Set<string>>(new Set())

  // İlan-Aktionen mit Bestätigung: Satıldı (v1.34.0), Stufe E zusätzlich Yayından kaldır,
  // Yeniden yayınla und Sil – ein gemeinsames OnayModal statt je eigener Zustände
  type IlanAktion = keyof typeof AKTION_TEXT
  const [aktion, setAktion] = useState<{ art: IlanAktion; id: string } | null>(null)
  const [aktionLaeuft, setAktionLaeuft] = useState(false)
  const [aktionHata, setAktionHata] = useState<string | null>(null)
  // 23.12.2026: „Alıcı vazgeçti“ – welcher Verkauf wird zurückgenommen?
  const [geriSatis, setGeriSatis] = useState<GeriSatis | null>(null)
  const [geriSecim, setGeriSecim] = useState('')
  const oeffneAktion = (art: IlanAktion, id: string) => {
    setAktionHata(null); setAktion({ art, id }); setAliciAdaylar([]); setAliciSecim(''); setSatisTeslim('elden'); setSatisAdet(1)
    setGeriSatis(null); setGeriSecim('')
    if (art === 'alici-vazgecti') ve.get<GeriSatis>(`/ilanlar/${id}/satislar`).then((d) => { setGeriSatis(d); setGeriSecim(d?.alicilar?.[0]?.id || '') }).catch(() => {})
    if (art === 'satildi') ve.get<any>(`/ilanlar/${id}/alici-adaylari`).then((d) => setAliciAdaylar(Array.isArray(d?.adaylar) ? d.adaylar : [])).catch(() => {})
  }

  // Geri bildirim (Paket B: eigenes Fenster components/GeriBildirimSheet mit Konu-Vorschlägen)
  const [gbOffen, setGbOffen] = useState(false)
  // Paket B (P6): Teklif-Aktionen
  const [tutarFenster, setTutarFenster] = useState<{ art: 'karsi' | 'yeni'; tk: any } | null>(null)
  const [kabulTk, setKabulTk] = useState<any | null>(null)
  // Fix 11 (N13/G11): „Kabul“ erst nach Rückfrage (vorher wirkte der Klick sofort)
  const [kabulOnay, setKabulOnay] = useState<{ tk: any; art: 'kabul' | 'karsi_kabul' } | null>(null)
  const [kabulLaeuft, setKabulLaeuft] = useState(false)
  const [engelTk, setEngelTk] = useState<any | null>(null)
  const [engelLaeuft, setEngelLaeuft] = useState(false)
  const [engeller, setEngeller] = useState<{ id: string; ad: string; created_at: string }[]>([])
  // P4: Übergabeart beim „Satıldı“ mit Käufer
  const [satisTeslim, setSatisTeslim] = useState<'elden' | 'kargo'>('elden')

  // Fix 11 (N10): Kurumsal-Konten zeigen den Firmennamen statt des Yetkili
  const displayName = u?.takma_ad_aktif && u?.takma_ad ? u.takma_ad : (u?.hesap_tipi === 'kurumsal' && u?.firma_adi) || [u?.ad, u?.soyad].filter(Boolean).join(' ') || t('Kullanıcı')
  // Paket A (P14/P15): nur die geprüfte Kimlik zählt (Chip-Prüfung in der App)
  const tcKayitli = kimlikTamamMi(u)

  // Nach Bearbeiten/Loeschen/Anlegen ausserhalb: Merker leeren → Ladeeffekt greift erneut
  const ersterLauf = useRef(true)
  useEffect(() => {
    if (ersterLauf.current) { ersterLauf.current = false; return }
    setLoaded(new Set())
  }, [refreshSignal])

  const ilanlarLaden = () => ilanlarApi.getMine().then((d: any) => {
    const arr: any[] = Array.isArray(d?.ilanlar) ? d.ilanlar : Array.isArray(d) ? d : []
    setIlanlar(arr.map((l) => ({ ...ilanZuListing(l), sellerName: u?.ad || '', ilanDurum: l.ilan_durum || 'aktif', adetli: !['emlak', 'kiralama'].includes(l.ana_slug) })))
  })

  useEffect(() => {
    // Ohne Anmeldung nichts laden (vorher 4× 401 bei #/panel ohne Token)
    if (!user) return
    const key = tab === 'tekliflerim' ? `tekliflerim:${teklifRol}` : tab === 'degerlendirmeler' ? `degerlendirmeler:${dgReiter}` : tab
    // E2E-1 F2: Tekliflerim teilt sich einen State für beide Rollen → nie aus dem Merker bedienen, immer frisch laden
    const istTeklif = tab === 'tekliflerim'
    if (loaded.has(key) && !istTeklif) return
    const stillNachladen = istTeklif && teklifGeladenRef.current === teklifRol   // Live-Aktualisierung ohne Flackern
    if (!stillNachladen) setLoading(true)
    setHata(null)
    const done = () => { setLoading(false); if (!istTeklif) setLoaded((prev) => new Set(prev).add(key)) }
    // Fix 31 (Punkt 1): Anfragelimit (429) mit eigener Meldung
    const fehler = (e?: unknown) => setHata(cokIstekMi(e) ? t(COK_FAZLA_ISTEK) : t('Bu bölüm yüklenemedi. Lütfen tekrar deneyin.'))
    let p: Promise<unknown>
    if (tab === 'genel') {
      p = Promise.all([
        ve.get<any>('/dashboard/stats').then(setStats).catch(() => null),
        ve.get<any>('/bildirimler/ozet').then((o) => setMesajOkunmamis(Number(o?.mesaj) || 0)).catch(() => null),
        // E2E-1 F24: auch Karşı teklifler, die auf mich als Käufer warten, zählen als „Cevap bekleyen“
        Promise.all([
          ve.get<any[]>('/teklifler?rol=satici&status=bekliyor').then((d) => (Array.isArray(d) ? d.length : 0)),
          ve.get<any[]>('/teklifler?rol=alici&status=karsi').then((d) => (Array.isArray(d) ? d.length : 0)).catch(() => 0),
        ]).then(([a, b]) => { setGelenBekleyen(a + b); setAliciBekleyen(b) }).catch(() => null),
        ilanlarLaden().catch(() => null),
      ])
    } else if (tab === 'ilanlarim') {
      p = Promise.all([
        ilanlarLaden(),
        ve.get<any>('/ilanlar/benim/arsiv').then((d) => setArsiv(Array.isArray(d?.ilanlar) ? d.ilanlar : [])).catch(() => setArsiv([])),
      ]).catch(fehler)
    } else if (tab === 'tekliflerim') {
      const rol = teklifRol
      if (!stillNachladen) setTeklifler([])
      teklifGeladenRef.current = rol
      // Späte Antwort der vorher gewählten Rolle verwerfen (sonst stand „Gelen“ leer bzw. mit fremder Liste da)
      p = ve.get<any[]>(`/teklifler?rol=${rol}`).then((d) => { if (teklifRolRef.current === rol) setTeklifler(Array.isArray(d) ? d : []) })
        .catch((e) => { if (teklifRolRef.current === rol) { setTeklifler([]); fehler(e) } })
    } else if (tab === 'degerlendirmeler') {
      p = Promise.all([
        ve.get<any>('/degerlendirme/bekleyen').then((d) => setDgBekleyen(Array.isArray(d?.bekleyen) ? d.bekleyen : [])).catch(() => setDgBekleyen([])),
        dgReiter === 'bekleyen' ? Promise.resolve() : ve.get<any>(`/degerlendirme/benim?tur=${dgReiter}`)
          .then((d: any) => { setDegerlendirmeler(Array.isArray(d?.degerlendirmeler) ? d.degerlendirmeler : []); setDgOzet(d?.ozet || null) })
          .catch(fehler),
      ])
    } else if (tab === 'engellenenler') {
      p = engelApi.liste().then((d) => setEngeller(d?.engellenenler || [])).catch(fehler)
    } else if (tab === 'aramalar') {
      p = ve.get<any[]>('/kayitli-aramalar').then((d) => setAramalar(Array.isArray(d) ? d : [])).catch(fehler)
    } else if (tab === 'sikayetlerim') {
      p = ve.get<any[]>('/sikayet/benim').then((d) => setSikayetler(Array.isArray(d) ? d : [])).catch(fehler)
    } else if (tab === 'paketler') {
      p = Promise.all([
        odemeApi.siparislerim().then((d) => setSiparisler(Array.isArray(d) ? d : [])).catch(() => setSiparisler([])),
      ])
    } else {
      p = Promise.resolve()
    }
    p.finally(done)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, loaded, teklifRol, dgReiter, !!user, teklifTick])

  // E2E-1 F2: Tekliflerim und Genel bakış live halten – wie Glocke/Mesajlar auf Zählerwechsel (Socket/Abfrage) hören
  useEffect(() => {
    if (!user) return
    const f = () => {
      setLoaded((prev) => { if (!prev.has('genel')) return prev; const n = new Set(prev); n.delete('genel'); return n })
      setTeklifTick((x) => x + 1)
    }
    window.addEventListener(SAYAC_DEGISTI, f)
    window.addEventListener(BILDIRIM_YENILE, f)
    return () => { window.removeEventListener(SAYAC_DEGISTI, f); window.removeEventListener(BILDIRIM_YENILE, f) }
  }, [!!user])

  const teklifStatus = async (id: number | string, status: 'kabul' | 'reddedildi') => {
    try {
      await ve.put(`/teklifler/${id}`, { status })
      setTeklifler((prev) => prev.map((tk: any) => (tk.id === id ? { ...tk, status } : tk)))
    } catch (e: any) { setHata(e?.message || t('Teklif güncellenemedi.')) }
  }
  const aramaSil = async (id: number | string) => {
    try { await ve.del(`/kayitli-aramalar/${id}`); setAramalar((prev) => prev.filter((a: any) => a.id !== id)) }
    catch (e: any) { setHata(e?.message || t('Silinemedi.')) }
  }
  // Paket B (P6): Gegenangebot / neues Angebot / Gegenangebot beantworten / sperren
  const dgNeu = () => setLoaded((prev) => { const n = new Set(prev); [...n].filter((k) => k.startsWith('degerlendirmeler')).forEach((k) => n.delete(k)); return n })
  const teklifNeu = () => setLoaded((prev) => { const n = new Set(prev); [...n].filter((k) => k.startsWith('tekliflerim')).forEach((k) => n.delete(k)); return n })
  const karsiCevap = async (id: number | string, status: 'karsi_kabul' | 'karsi_red') => {
    try { await teklifApi.durum(id, status); teklifNeu() } catch (e: any) { setHata(e?.message || t('Teklif güncellenemedi.')) }
  }
  const engelUmschalten = async () => {
    if (!engelTk?.karsi_uuid) return
    setEngelLaeuft(true)
    try {
      if (engelTk.engelledim) await engelApi.kaldir(engelTk.karsi_uuid); else await engelApi.engelle(engelTk.karsi_uuid)
      setTeklifler((prev) => prev.map((x: any) => (x.karsi_uuid === engelTk.karsi_uuid ? { ...x, engelledim: !engelTk.engelledim } : x)))
      setEngelTk(null)
    } catch (e: any) { setHata(e?.message || t('İşlem yapılamadı.')); setEngelTk(null) } finally { setEngelLaeuft(false) }
  }

  const yayinda = ilanlar.filter((l) => l.ilanDurum === 'aktif')
  const bekleyen = ilanlar.filter((l) => l.ilanDurum === 'kimlik_bekliyor')
  const pasif = ilanlar.filter((l) => l.ilanDurum !== 'aktif' && l.ilanDurum !== 'kimlik_bekliyor')

  const NAV: { grup: string; items: { key: Tab; label: string; icon: string }[] }[] = [
    { grup: t('Hesabım'), items: [
      { key: 'genel', label: t('Genel bakış'), icon: 'ti-layout-dashboard' },
      ...((user as any)?.hesap_tipi === 'kurumsal' ? [{ key: 'magaza' as Tab, label: t('Mağazam'), icon: 'ti-building-store' }] : []),   // Burak 23.12.2026: Händler-Dashboard
      { key: 'ilanlarim', label: t('İlanlarım'), icon: 'ti-package' },
      { key: 'tekliflerim', label: t('Tekliflerim'), icon: 'ti-tag' },
      // E-Fix: weiches Trennzeichen (U+00AD), damit die Kachel am Handy an der Silbe umbricht statt mitten im Wort
      { key: 'degerlendirmeler', label: t('Değerlendir­melerim'), icon: 'ti-star' },
      { key: 'aramalar', label: t('Kayıtlı aramalar'), icon: 'ti-bookmark' },
      { key: 'paketler', label: t('Kampanyalar & Paketler'), icon: 'ti-gift' },
    ] },
    { grup: t('Hesap'), items: [
      { key: 'kimlik', label: t('Kimlik'), icon: 'ti-id' },
      { key: 'bildirimler', label: t('Bildirimler'), icon: 'ti-bell' },
      { key: 'banka', label: t('Banka bilgilerim'), icon: 'ti-building-bank' },
      { key: 'engellenenler', label: t('Engellenenler'), icon: 'ti-ban' },
      { key: 'sikayetlerim', label: t('Şikayetlerim'), icon: 'ti-flag' },
    ] },
  ]
  const tabEtiket = (x: Tab) => NAV.flatMap((g) => g.items).find((i) => i.key === x)?.label || ''

  const bos = (icon: string, text: string, aktion?: React.ReactNode) => (
    <div className="kb-bos" style={{ padding: 32 }}>
      <i className={`ti ${icon}`} style={{ fontSize: 36, display: 'block', marginBottom: 8, color: 'var(--mute)' }} />
      <p style={{ margin: 0 }}>{t(text)}</p>
      {aktion && <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>{aktion}</div>}
    </div>
  )

  // Stufe E: Karte und Aktionen als ein Block (vorher lagen Düzenle/Satıldı lose unter der Karte)
  const aktionIlan = aktion ? ilanlar.find((x) => x.id === aktion.id) : undefined
  const aktionStok = aktion?.art === 'satildi' ? Math.max(1, aktionIlan?.stok ?? 1) : 1
  const ilanKarte = (l: Listing & { ilanDurum: string; adetli?: boolean }) => (
    // Sammelliste 27, P11: eigene laufende Süper-İlanlar (boost_type super, boost_bitis > jetzt) mit gelbem,
    // pulsierendem Rahmen um die ganze Karte – nur hier in İlanlarım (öffentliche Karten behalten das ★-Abzeichen)
    <div key={l.id} className={`kb-hs-ilan${l.ilanDurum === 'aktif' && superKalan(l) > 0 ? ' kb-hs-super' : ''}`}>
      <ProductCard listing={l} isGridView={true} onSelect={() => onSelectProduct(l)} onToggleFavorite={() => {}} favGizle />
      {DURUM_ROZET[l.ilanDurum] && (
        <div className="ust"><span className={`kb-hs-tag ${DURUM_ROZET[l.ilanDurum][1] || 'wh'}`}>{t(DURUM_ROZET[l.ilanDurum][0])}</span></div>
      )}
      {/* Fix 35: Stückzahl direkt unter dem Artikel sehen und ändern */}
      {l.adetli && ['aktif', 'pasif', 'kimlik_bekliyor'].includes(l.ilanDurum) && (
        <StokSatir uuid={l.id} stok={l.stok ?? 1} satilan={l.satilan ?? 0} max={stokMax}
          onKaydedildi={(n) => setIlanlar((prev) => prev.map((x) => (x.id === l.id ? { ...x, stok: n } : x)))} />
      )}
      <div className="alt">
        {onEditListing && !['satildi', 'gizli'].includes(l.ilanDurum) && (
          <button onClick={() => onEditListing(l.id)}><i className="ti ti-pencil" /> {t('Düzenle')}</button>
        )}
        {l.ilanDurum === 'aktif' && (
          <button onClick={() => oeffneAktion('satildi', l.id)}><i className="ti ti-circle-check" /> {t('Satıldı')}</button>
        )}
        {l.ilanDurum === 'satildi' && (
          <button onClick={() => oeffneAktion('alici-vazgecti', l.id)} data-testid="alici-vazgecti"><i className="ti ti-user-x" /> {t('Alıcı vazgeçti')}</button>
        )}
        {(l.ilanDurum === 'pasif' || l.ilanDurum === 'satildi') && (
          <button onClick={() => oeffneAktion('yeniden', l.id)}><i className="ti ti-refresh" /> {t('Yeniden yayınla')}</button>
        )}
        <details className="mehr">
          <summary aria-label={t('Diğer işlemler')}><i className="ti ti-dots" /></summary>
          <div className="menu">
            {l.ilanDurum === 'aktif' && (l.satilan ?? 0) > 0 && <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; oeffneAktion('alici-vazgecti', l.id) }}><i className="ti ti-user-x" /> {t('Alıcı vazgeçti')}</button>}
            {l.ilanDurum === 'aktif' && <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; oeffneAktion('pasif', l.id) }}><i className="ti ti-eye-off" /> {t('Yayından kaldır')}</button>}
            <button className="rot" onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; oeffneAktion('sil', l.id) }}><i className="ti ti-trash" /> {t('Sil')}</button>
          </div>
        </details>
      </div>
      {/* Sitzung 21: Süper-Zeile nur für yayındaki ilanlar; Restlaufzeit sieht nur der Besitzer */}
      {l.ilanDurum === 'aktif' && (() => {
        const kalan = superKalan(l)
        // App (Google Play, 07.12.2026): kein Kauf in der App. Direkt-APK (Sitzung 24, Build-Schalter SUPER_MAIL_APP):
        // Frage „Süper İlan'a çevirmek ister misiniz?“ → Mail mit Login-Link. Play-Variante: nur Status.
        // Fix 13: App – Kontingent einlösen bzw. Startaktion 0 TL (nur ohne laufendes Süper) direkt in der App.
        const appUcretsiz = IST_APP && appUcretsizYol(superHak, spKampanya && kalan <= 0)
        if (IST_APP && kalan <= 0 && !appUcretsiz) return SUPER_MAIL_APP ? <div className="alt"><SuperMailSor ilanId={l.id} kompakt /></div> : null
        return (
          <div className="alt">
            {kalan > 0 && <span className="kb-spr-etiket" style={{ flex: 'none' }}>★ {t('Süper · {n} gün kaldı', { n: kalan })}</span>}
            {(!IST_APP || appUcretsiz) && <button data-testid="ilan-super-knopf" onClick={() => superKasseAc({ mod: 'bireysel', ilanId: l.id, ucretsiz: appUcretsiz })}>
              <i className="ti ti-star" /> {superHak > 0 ? t('Süper hakkı kullan ({n} kaldı)', { n: superHak }) : kalan > 0 ? t('Uzat') : IST_APP ? t('Ücretsiz Süper yap') : t('Süper yap')}
            </button>}
          </div>
        )
      })()}
    </div>
  )

  const icerik = () => {
    if (loading) return <div className="kb-bos">{t('Yükleniyor…')}</div>
    switch (tab) {
      case 'genel': return (
        <>
          {/* v1.60: Kurumsal – Erinnerung an fehlende İşletme-Angaben (Adres, Belgen, Logo) */}
          {u?.hesap_tipi === 'kurumsal' && (
            <button type="button" className="kb-isl-hatirlat" onClick={() => window.dispatchEvent(new Event('kapbeni:isletme-ac'))}>
              <i className="ti ti-building-store" />
              <span><b>{t('İşletme bilgileri')}</b><small>{t('Adres, imza sirküleri, ticaret sicil gazetesi, MERSİS ve logo')}</small></span>
              <i className="ti ti-chevron-right" />
            </button>
          )}
          {/* Stufe E: Handy – Konto-Übersicht als Kachel-Menü statt Sidebar/Leiste */}
          <nav className="kb-hs-kacheln" aria-label={t('Hesabım menüsü')}>
            {NAV.flatMap((g) => g.items).filter((it) => it.key !== 'genel').map((it) => (
              <button key={it.key} onClick={() => gehe(it.key)}>
                <i className={`ti ${it.icon}`} /><span>{it.label}</span>
                {it.key === 'ilanlarim' && stats && <b>{stats.aktif_ilan}</b>}
                {it.key === 'tekliflerim' && !!gelenBekleyen && <b className="rot">{gelenBekleyen}</b>}
              </button>
            ))}
            <button onClick={onNavigateMessages}><i className="ti ti-message-circle" /><span>{t('Mesajlar')}</span>{!!mesajOkunmamis && <b className="rot">{mesajOkunmamis}</b>}</button>
            <button onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><span>{t('Favoriler')}</span></button>
            <button onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /><span>{t('Ayarlar')}</span></button>
            <button onClick={() => setGbOffen(true)}><i className="ti ti-message-report" /><span>{t('Geri bildirim')}</span></button>
            <button className="cik" onClick={() => logout()}><i className="ti ti-logout" /><span>{t('Çıkış')}</span></button>
          </nav>
          <div className="kb-hs-stats">
            <button className="kb-hs-stat" onClick={() => gehe('ilanlarim')}><i className="ti ti-package" /><b>{stats ? stats.aktif_ilan : '–'}</b><span>{t('Yayındaki ilan')}</span></button>
            <button className="kb-hs-stat" onClick={onNavigateMessages}><i className="ti ti-message-circle" /><b>{mesajOkunmamis ?? '–'}</b><span>{t('Okunmamış mesaj')}</span></button>
            <button className="kb-hs-stat" onClick={() => { setTeklifRol(aliciBekleyen > 0 && (gelenBekleyen || 0) === aliciBekleyen ? 'alici' : 'satici'); gehe('tekliflerim') }}><i className="ti ti-tag" /><b>{gelenBekleyen ?? '–'}</b><span>{t('Cevap bekleyen teklif')}</span></button>
            <button className="kb-hs-stat" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><b>{stats ? stats.favori : '–'}</b><span>{t('Favori ilan')}</span></button>
          </div>
          {!tcKayitli && (
            <div className="kb-hs-kart" style={{ marginBottom: 12 }}>
              <div className="kb-hs-row">
                <span className="ic"><i className="ti ti-id" /></span>
                <div className="tx"><b>{t('Kimliğini doğrula')}</b><small>{bekleyen.length
                  ? t('{n} ilanın kimlik doğrulaması bekliyor. Doğrulanınca yayına girer; 7 gün içinde doğrulanmazsa silinir.', { n: bekleyen.length })
                  : t("İlan vermek, mesaj yazmak, favoriler ve ödemeler için kimlik doğrulaması gereklidir.")}</small></div>
                <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => gehe('kimlik')}>{t('Doğrula')}</button>
              </div>
            </div>
          )}
          <div className="kb-hs-kart">
            <h2>{t('Son ilanlarım')}</h2>
            {ilanlar.length === 0
              ? bos('ti-package', 'Henüz ilanınız yok.', onOpenSell && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}>{t('+ İlan ver')}</button>)
              : ilanlar.slice(0, 4).map((l) => (
                <button key={l.id} className="kb-hs-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => onSelectProduct(l)}>
                  <span className="th">{l.image ? <IlanResim url={l.image} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                  <span className="tx"><b dir="auto">{l.title}</b><small>{formatFiyat(l.price)} · {l.date}</small></span>
                  {DURUM_ROZET[l.ilanDurum] ? <span className={`kb-hs-tag ${DURUM_ROZET[l.ilanDurum][1]}`}>{t(DURUM_ROZET[l.ilanDurum][0])}</span> : <span className="kb-hs-tag ok">{t('Yayında')}</span>}
                </button>
              ))}
            {ilanlar.length > 4 && <button className="kb-lnk" onClick={() => gehe('ilanlarim')}>{t('Tüm ilanlarım →')}</button>}
          </div>
          <div className="kb-hs-kart">
            <h2>{t('Kısayollar')}</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {onOpenSell && <button className="kb-chip" onClick={() => onOpenSell()}><i className="ti ti-plus" /> {t('İlan ver')}</button>}
              <button className="kb-chip" onClick={onNavigateMessages}><i className="ti ti-message-circle" /> {t('Mesajlar')}</button>
              <button className="kb-chip" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /> {t('Favoriler')}</button>
              <button className="kb-chip" onClick={() => gehe('aramalar')}><i className="ti ti-bookmark" /> {t('Kayıtlı aramalar')}</button>
              <button className="kb-chip" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /> {t('Ayarlar')}</button>
            </div>
          </div>
        </>
      )
      case 'ilanlarim': {
        const liste = ilanFiltre === 'yayinda' ? yayinda : ilanFiltre === 'bekliyor' ? bekleyen : pasif
        return (
          <>
            <div className="kb-hscroll" style={{ marginBottom: 6 }}>
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'yayinda' ? ' on' : ''}`} onClick={() => setIlanFiltre('yayinda')}>{t('Yayında ({n})', { n: yayinda.length })}</button>
              {bekleyen.length > 0 && <button className={`kb-chip kb-chip-sm${ilanFiltre === 'bekliyor' ? ' on' : ''}`} onClick={() => setIlanFiltre('bekliyor')}>{t('Kimlik bekleniyor ({n})', { n: bekleyen.length })}</button>}
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'pasif' ? ' on' : ''}`} onClick={() => setIlanFiltre('pasif')}>{t('Yayında değil ({n})', { n: pasif.length })}</button>
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'arsiv' ? ' on' : ''}`} onClick={() => setIlanFiltre('arsiv')}>{t('Arşiv ({n})', { n: arsiv.length })}</button>
            </div>
            {ilanFiltre === 'arsiv' ? (
              arsiv.length === 0 ? bos('ti-archive', 'Arşivde ilan yok.') : (
                <div className="kb-hs-kart">
                  <p className="kb-hs-not" style={{ marginBottom: 6 }}>{t('Sildiğiniz veya yayından kaldırılan ilanlar burada listelenir.')}</p>
                  {arsiv.map((a) => (
                    <div key={a.id} className="kb-hs-row">
                      <span className="ic"><i className="ti ti-archive" /></span>
                      <div className="tx"><b dir="auto">{a.baslik}</b><small>{formatFiyat(Number(a.fiyat) || 0)} · {[a.ilce, a.sehir].filter(Boolean).join(', ')} · {tarih(a.created_at)}</small></div>
                      <span className="kb-hs-tag">{t(ARSIV_GRUND[a.grund] || 'Arşiv')}</span>
                    </div>
                  ))}
                </div>
              )
            ) : liste.length === 0 ? (
              bos('ti-package', ilanFiltre === 'yayinda' ? 'Yayında ilanınız yok.' : 'Yayında olmayan ilanınız yok.',
                onOpenSell && ilanFiltre === 'yayinda' && <>
                  <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}>{t('+ İlan ver')}</button>
                  <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setHizliOffen(true)}><i className="ti ti-bolt" /> {t('İlan verme ipuçları')}</button>
                </>)
            ) : (
              <>
                {/* Sitzung 24: Auswahl für die Süper-Sammelkasse (nur Web) */}
                {!IST_APP && ilanFiltre === 'yayinda' && <SuperSecim />}
                <div className="kb-grid">{liste.map(ilanKarte)}</div>
              </>
            )}
            {/* Fix 22: „İlanlarımı indir“ (kostenlos, alle Nutzer), sobald es eigene İlanlar gibt */}
            {(yayinda.length + bekleyen.length + pasif.length) > 0 && <div style={{ marginTop: 16 }}><IlanDisaAktar /></div>}
          </>
        )
      }
      case 'tekliflerim': {
        // Paket B (P6): je İlan nur die neueste abgelehnte Zeile bekommt „Yeni teklif ver“
        const ersteJeIlan = new Set<string>()
        const neuesteId = new Set<any>()
        teklifler.forEach((x: any) => { if (!ersteJeIlan.has(x.ilan_uuid)) { ersteJeIlan.add(x.ilan_uuid); neuesteId.add(x.id) } })
        return (
        <>
          <div className="kb-hscroll" style={{ marginBottom: 6 }}>
            <button className={`kb-chip kb-chip-sm${teklifRol === 'alici' ? ' on' : ''}`} onClick={() => setTeklifRol('alici')}>{t('Verdiğim teklifler')}</button>
            <button className={`kb-chip kb-chip-sm${teklifRol === 'satici' ? ' on' : ''}`} onClick={() => setTeklifRol('satici')}>{t('Gelen teklifler')}</button>
          </div>
          {teklifler.length === 0 ? bos('ti-tag', 'Henüz teklif yok.') : (
            <div className="kb-hs-kart">
              {teklifler.map((tk: any) => (
                <div key={tk.id} className="kb-hs-row kb-tk-row">
                  <span className="th">{tk.foto ? <IlanResim url={tk.foto} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                  <div className="tx">
                    <b dir="auto">{tk.baslik}</b>
                    <small><strong style={{ color: 'var(--ink)' }}>{formatFiyat(Number(tk.teklif_fiyat) || 0)}</strong> · {zamanOnce(tk.created_at)}{/* Fix 8a (E9b): maskierter Name als eigene Einheit, in AR nicht verdreht */}{tk.karsi_ad ? <> · <bdi dir="auto">{tk.karsi_ad}</bdi></> : null}</small>
                    {tk.karsi_fiyat != null && (
                      <small className="kb-tk-karsi"><i className="ti ti-arrows-exchange" /> {teklifRol === 'satici' ? t('Karşı teklifin: {fiyat}', { fiyat: formatFiyat(Number(tk.karsi_fiyat)) }) : t('Satıcının karşı teklifi: {fiyat}', { fiyat: formatFiyat(Number(tk.karsi_fiyat)) })}</small>
                    )}
                    {tk.mesaj && <p dir="auto">{tk.mesaj}</p>}
                  </div>
                  <div className="ac">
                    {/* „Kabul edildi“ ist anklickbar → nächste Schritte */}
                    {tk.status === 'kabul'
                      ? <button type="button" className="kb-hs-tag ok kb-tk-kabul" onClick={() => setKabulTk(tk)}>{t('Kabul edildi')} <i className="ti ti-chevron-right" /></button>
                      : <span className={`kb-hs-tag ${TEKLIF_DURUM[tk.status]?.[1] || ''}`}>{TEKLIF_DURUM[tk.status] ? t(TEKLIF_DURUM[tk.status][0]) : tk.status}</span>}
                    {teklifRol === 'satici' && tk.status === 'bekliyor' && (
                      <div className="kb-tk-btn">
                        <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => teklifStatus(tk.id, 'reddedildi')}>{t('Reddet')}</button>
                        <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setTutarFenster({ art: 'karsi', tk })}>{t('Karşı teklif')}</button>
                        <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => setKabulOnay({ tk, art: 'kabul' })}>{t('Kabul')}</button>
                      </div>
                    )}
                    {teklifRol === 'alici' && tk.status === 'karsi' && (
                      <div className="kb-tk-btn">
                        <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => karsiCevap(tk.id, 'karsi_red')}>{t('Reddet')}</button>
                        <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => setKabulOnay({ tk, art: 'karsi_kabul' })}>{t('Kabul et')}</button>
                      </div>
                    )}
                    {teklifRol === 'alici' && tk.status === 'reddedildi' && tk.ilan_durum === 'aktif' && neuesteId.has(tk.id) && (
                      <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => setTutarFenster({ art: 'yeni', tk })}><i className="ti ti-tag" /> {t('Yeni teklif ver')}</button>
                    )}
                    {teklifRol === 'satici' && tk.karsi_uuid && (
                      <button type="button" className="kb-lnk" style={{ fontSize: 12 }} onClick={() => setEngelTk(tk)}>
                        <i className="ti ti-ban" /> {tk.engelledim ? t('Engeli kaldır') : t('Kullanıcıyı engelle')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="kb-hs-not" style={{ marginTop: 10 }}>{t('Teklif kabul edildiğinde ödeme ve teslimatı kendi aranızda, mesajlaşarak kararlaştırırsınız. Kap Beni satışa taraf değildir.')}</p>
        </>
        )
      }
      case 'banka': return <BankaBilgileri onKimlik={() => gehe('kimlik')} />
      case 'engellenenler': return engeller.length === 0 ? bos('ti-ban', 'Engellediğin kullanıcı yok. Sohbette veya gelen tekliflerde “Kullanıcıyı engelle” ile ekleyebilirsin.') : (
        <div className="kb-hs-kart">
          {engeller.map((e) => (
            <div key={e.id} className="kb-hs-row">
              <span className="ic"><i className="ti ti-ban" /></span>
              <div className="tx"><b><bdi dir="auto">{e.ad}</bdi></b><small>{tarih(e.created_at)}</small></div>
              <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => engelApi.kaldir(e.id).then(() => setEngeller((l) => l.filter((x) => x.id !== e.id))).catch((er) => setHata(er?.message || t('Engel kaldırılamadı.')))}>{t('Engeli kaldır')}</button>
            </div>
          ))}
          <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Engellediğin kişi sana mesaj gönderemez ve ilanlarına teklif veremez. Karşı tarafa bildirim gitmez.')}</p>
        </div>
      )
      case 'degerlendirmeler': {
        return (
          <>
            <div className="kb-hscroll" style={{ marginBottom: 6 }}>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'aldiklarim' ? ' on' : ''}`} onClick={() => setDgReiter('aldiklarim')}>{t('Aldıklarım')}</button>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'verdiklerim' ? ' on' : ''}`} onClick={() => setDgReiter('verdiklerim')}>{t('Verdiklerim')}</button>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'bekleyen' ? ' on' : ''}`} onClick={() => setDgReiter('bekleyen')}>{t('Bekleyen')}{dgBekleyen.length ? ` (${dgBekleyen.length})` : ''}</button>
            </div>
            {dgReiter === 'aldiklarim' && dgOzet && degerlendirmeler.length > 0 && <div className="kb-hs-kart kb-dg-ozet"><PuanRoller puan={dgOzet} /></div>}
            {dgReiter === 'bekleyen' ? (
              dgBekleyen.length === 0 ? bos('ti-star', 'Değerlendirme bekleyen alışverişin yok. Bir ilan için karşı tarafla mesajlaştıktan, teklifin kabul edildikten veya satış işaretlendikten sonra burada görünür.') : (
                <div className="kb-hs-kart">
                  {dgBekleyen.map((b: any) => (
                    <div key={`${b.ilan_id}-${b.karsi_id}`} className="kb-hs-row">
                      <span className="th">{b.foto ? <IlanResim url={b.foto} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                      <div className="tx">
                        <b dir="auto">{b.baslik}</b>
                        <small>{b.karsi_rol === 'satici' ? t('Satıcı') : t('Alıcı')}: <bdi dir="auto">{b.karsi_ad}</bdi> · {b.kaynak === 'satis' || b.kaynak === 'secildi' ? t('satış işaretlendi') : b.kaynak === 'teklif' ? t('teklif kabul edildi') : t('mesajlaştınız')}{b.teslim_sekli ? ' · ' + (b.teslim_sekli === 'kargo' ? t('Kargo ile') : t('Elden teslim')) : ''}</small>
                      </div>
                      <div className="ac">
                        <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => setDgModus({ art: 'yaz', ilan_uuid: b.ilan_uuid, baslik: b.baslik, karsi_id: b.karsi_id, karsi_ad: b.karsi_ad, karsi_rol: b.karsi_rol, teslim_sekli: b.teslim_sekli })}>
                          <i className="ti ti-star" /> {t('Değerlendir')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : degerlendirmeler.length === 0 ? bos('ti-star', dgReiter === 'aldiklarim' ? 'Henüz değerlendirme almadınız.' : 'Henüz değerlendirme yapmadınız.') : (
              <div className="kb-hs-kart">
                {degerlendirmeler.map((d: any) => (
                  <div key={d.id} className="kb-hs-row" style={{ alignItems: 'flex-start' }}>
                    <span className="ic"><i className="ti ti-user" /></span>
                    <div className="tx">
                      <b><bdi dir="auto">{dgReiter === 'aldiklarim' ? d.degerlendiren_ad : d.degerlendirilen_ad}</bdi>
                        <span className="kb-hs-tag" style={{ marginLeft: 6 }}>{d.rol === 'satici' ? (dgReiter === 'aldiklarim' ? t('satıcı olarak') : t('satıcıyı')) : (dgReiter === 'aldiklarim' ? t('alıcı olarak') : t('alıcıyı'))}</span>
                        {d.durum === 'gizli' && <span className="kb-hs-tag red" style={{ marginLeft: 6 }}>{t('Yayından kaldırıldı')}</span>}
                        {d.durum === 'bekliyor' && <span className="kb-hs-tag gold" style={{ marginLeft: 6 }} title={t('Karşı taraf da değerlendirdiğinde veya en geç 14 gün sonra görünür.')}>{t('Henüz görünmüyor')}</span>}
                      </b>
                      <small><Yildiz puan={Number(d.puan) || 0} /> {tarih(d.created_at)}{d.ilan_baslik ? <> · <bdi dir="auto">{d.ilan_baslik}</bdi></> : null}</small>
                      {d.yorum && <p dir="auto">{d.yorum}</p>}
                      {d.cevap && <p className="kb-dg-cevap" dir="auto"><i className="ti ti-corner-down-right" /> {d.cevap}</p>}
                    </div>
                    {dgReiter === 'aldiklarim' && (
                      <div className="ac">
                        {!d.cevap && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setDgModus({ art: 'cevap', id: d.id, yorum: d.yorum || '', ad: d.degerlendiren_ad })}>{t('Yanıtla')}</button>}
                        <button className="kb-lnk" style={{ fontSize: 12 }} onClick={() => setDgModus({ art: 'sikayet', id: d.id })}>{t('Şikayet et')}</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className="kb-hs-not" style={{ marginTop: 10 }}>{t('Yalnızca bir ilan için gerçekten iletişimde olduğun kişiyi değerlendirebilirsin (iki taraflı mesajlaşma, kabul edilen teklif veya satıldı olarak işaretlenip alıcı seçilmesi). Her ilan ve kişi için bir değerlendirme.')} {t('Alışverişten sonra 30 gün içinde değerlendirebilirsin; değerlendirmeler iki taraf da değerlendirince veya 14 gün sonra görünür.')} {t('Değerlendirmeler kullanıcıların kendi görüşüdür.')}</p>
          </>
        )
      }
      case 'aramalar': return aramalar.length === 0 ? bos('ti-bookmark', 'Kayıtlı aramanız yok. Arama sonuçlarında “Aramayı kaydet” ile ekleyebilirsiniz.') : (
        <div className="kb-hs-kart">
          {aramalar.map((a: any) => (
            <div key={a.id} className="kb-hs-row">
              <span className="ic"><i className="ti ti-search" /></span>
              <button className="tx" style={{ textAlign: 'left' }} disabled={!onAramaAc} onClick={() => onAramaAc?.(a)}>
                <b>{a.arama_terimi || (a.kategori_ad ? tk(a.kategori_ad) : '') || t('Filtre araması')}</b>
                <small>{aramaOzet(a)}</small>
              </button>
              {/* P6: Treffer-Bildirim je Suche an/aus (PUT /kayitli-aramalar/:id/bildirim schaltet um) */}
              <button className="kb-iconbtn" aria-pressed={a.bildirim_aktif !== false}
                aria-label={a.bildirim_aktif !== false ? t('Bildirimi kapat') : t('Bildirimi aç')} title={a.bildirim_aktif !== false ? t('Bildirimi kapat') : t('Bildirimi aç')}
                onClick={() => ve.put<any>(`/kayitli-aramalar/${a.id}/bildirim`).then((r) => { if (r && r.id) setAramalar((prev) => prev.map((x: any) => (x.id === a.id ? { ...x, bildirim_aktif: r.bildirim_aktif } : x))) }).catch(() => {})}>
                <i className={`ti ${a.bildirim_aktif !== false ? 'ti-bell-ringing' : 'ti-bell-off'}`} />
              </button>
              <button className="kb-iconbtn" aria-label={t('Aramayı sil')} onClick={() => aramaSil(a.id)}><i className="ti ti-trash" /></button>
            </div>
          ))}
          {/* P6: Cron „kayitli_arama“ (lib/cron.js) meldet neue Treffer als Bildirim (+ Push in der App) */}
          <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Kayıtlı aramana uyan yeni ilanlar eklendiğinde günde bir kez bildirim alırsın.')}</p>
        </div>
      )
      case 'magaza': return <Magaza git={gehe} mesajlar={onNavigateMessages} paketler={onOpenPaketler} ilanVer={onOpenSell} />
      case 'paketler': return (
        <>
          {/* Fix 12 (Option A): nur Süper İlan (Bireysel) bzw. Kurumsal-Süper-Pakete; İlan vermek ücretsiz ve sınırsız */}
          <div className="kb-hs-kart">
            <h2>{t('Süper İlan')}</h2>
            <p className="kb-hs-not" style={{ marginTop: 0 }}>{t('İlan vermek ücretsiz. Öne çıkmak uygun fiyatlı.')}</p>
            {/* Fix 14: Hinweis der Startaktion (nur solange aktiv) */}
            <div data-testid="kampanya-hesabim" style={spGizli ? { marginTop: 10 } : { display: 'none' }}><KampanyaHinweis kampanya={spFiyat?.kampanya} kompakt /></div>
            {superKont && superKont.birim_kalan > 0 && (
              <div className="kb-hs-row">
                <span className="ic"><i className="ti ti-star" /></span>
                <div className="tx"><b>{t('Süper hakkı kullan ({n} kaldı)', { n: superKont.birim_kalan })}</b>{superKont.bitis && <small>{t('Bitiş: {tarih}', { tarih: tarihKisa(superKont.bitis) })}</small>}</div>
                {/* Fix 13: Einlösen auch in der App (kein Geldfluss) – Kasse beginnt mit der İlan-Auswahl */}
                <button type="button" className="kb-btn kb-btn-red kb-btn-sm" style={{ whiteSpace: 'nowrap' }} data-testid="hak-kullan" onClick={() => superKasseAc({ mod: 'bireysel', ucretsiz: true })}>{t('İlan seç')}</button>
              </div>
            )}
            {(u?.hesap_tipi === 'kurumsal' ? (spFiyat?.kurumsal || []).map((p, k) => ({ kod: p.kod, ad: t(KURUMSAL_AD[k] || 'Kurumsal'), alt: (p.ilan_siniri ? t('Aynı anda {n} ilan', { n: p.ilan_siniri.toLocaleString(yerel()) }) + ' · ' : '') + t('{n} Süper hafta', { n: p.birim }) + ' · ' + t('{n} gün', { n: p.gun }), fiyat: p.fiyat }))
              : (spFiyat?.bireysel || []).map((p) => ({ kod: p.kod, ad: t('Süper {n} gün', { n: p.gun }), alt: t('günlük {tutar}', { tutar: para(p.fiyat / p.gun) }), fiyat: p.fiyat }))).map((p) => (
              <div key={p.kod} className="kb-hs-row">
                <span className="ic"><i className="ti ti-box" /></span>
                {spGizli ? (<>
                  {/* Fix 14: „Ücretsiz“, Normalpreis klein und grau */}
                  <div className="tx"><b>{p.ad}</b><small className="kb-kamp-grau">{t('Kampanya sonrası: {tutar}', { tutar: para(p.fiyat) })} · {t('KDV dahil')}</small></div>
                  <b className="kb-kamp-frei" style={{ fontSize: 15, whiteSpace: 'nowrap' }}>{t('Ücretsiz')}</b>
                </>) : (<>
                  <div className="tx"><b>{p.ad}</b><small>{p.alt} · {t('KDV dahil')}</small></div>
                  <b style={{ fontSize: 15, color: 'var(--ink)', whiteSpace: 'nowrap' }}>{para(p.fiyat)}</b>
                </>)}
              </div>
            ))}
            {onOpenPaketler && <button className="kb-btn kb-btn-red kb-btn-sm" style={{ marginTop: 10 }} onClick={onOpenPaketler}>{IST_APP ? t('Paket ayrıntıları') : t('Paketleri gör')}</button>}
          </div>
          {siparisler.length > 0 && (
            <div className="kb-hs-kart" style={{ marginTop: 12 }}>
              <h2>{t('Siparişlerim')}</h2>
              {siparisler.map((s: any) => (
                <div key={s.siparis_no} className="kb-hs-row kb-hs-sip" data-testid="siparis-satir">
                  {/* Nachtrag Handy-Test: Titel + Nummer bekommen die ganze Zeile, Betrag/Status/Knöpfe darunter (kb-hs-sip) */}
                  <span className="ic"><i className="ti ti-receipt" /></span>
                  <div className="tx"><b><bdi>{urunAdi(s)}</bdi></b><small>{/* Fix 4: Kennungen/Datum isoliert – in AR sonst verdrehte Reihenfolge */}<bdi dir="ltr">{s.siparis_no}</bdi> · <bdi>{tarih(s.created_at)}</bdi>{s.sandbox ? <> · <bdi dir="ltr">test</bdi></> : null}{s.kampanya ? <> · {t('Kampanya')}</> : null}</small></div>
                  <span className="sip-r">
                    <b style={{ fontSize: 14, color: 'var(--ink)', whiteSpace: 'nowrap', display: 'block' }}>{para(Number(s.toplam))}</b>
                    {/* Fix 3 (Punkt 10): erstattete Bestellung deutlich kennzeichnen (İptal edildi / Kısmi iade) */}
                    <span className={`kb-hs-tag ${s.durum === 'odendi' ? 'ok' : s.durum === 'beklemede' || (s.durum === 'iade' && s.iade?.kismi) ? 'gold' : ''}`} data-testid="siparis-durum">
                      {s.durum === 'iade' && s.iade ? t(s.iade.kismi ? 'Kısmi iade' : 'İptal edildi') : t(({ odendi: 'Ödendi', beklemede: 'Ödeme bekleniyor', basarisiz: 'Başarısız', iptal: 'İptal', iade: 'İade' } as Record<string, string>)[s.durum] || s.durum)}
                    </span>
                    {s.iade && s.durum === 'odendi' && <span className="kb-hs-tag gold" style={{ display: 'block', marginTop: 4 }}>{t('İptal işleniyor')}</span>}
                    {s.iade && s.iade.kaynak === 'musteri' && s.durum === 'iade' && <small style={{ display: 'block', marginTop: 4 }}>{t('İade edilen: {tutar}', { tutar: para(Number(s.iade.tutar)) })}</small>}
                    {/* Fix 24: ungenutztes Paket binnen 14 Tagen → volle Erstattung auf Antrag (statt Storno mit Abzug) */}
                    {s.iade_talebi?.mumkun && (
                      <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 6, display: 'inline-flex' }} data-testid="iade-talep-btn"
                        onClick={() => setTalepSip(s)} aria-label={t('İade talep et') + ' · ' + s.siparis_no}>
                        <i className="ti ti-receipt-refund" aria-hidden="true" /> {t('İade talep et')}
                      </button>
                    )}
                    {s.iade_talebi?.talep && (
                      <span className={`kb-hs-tag ${s.iade_talebi.talep.durum === 'onaylandi' ? 'ok' : s.iade_talebi.talep.durum === 'bekliyor' ? 'gold' : ''}`} style={{ display: 'block', marginTop: 4 }} data-testid="iade-talep-durum">
                        {t(({ bekliyor: 'İade talebi alındı', onaylandi: 'İade talebi onaylandı', reddedildi: 'İade talebi reddedildi' } as Record<string, string>)[s.iade_talebi.talep.durum] || s.iade_talebi.talep.durum)}
                      </span>
                    )}
                    {s.iade_talebi?.talep?.admin_notu && <small className="kb-hs-not" style={{ display: 'block', marginTop: 4, maxWidth: 240, marginInlineStart: 'auto' }}><bdi dir="auto">{s.iade_talebi.talep.admin_notu}</bdi></small>}
                    {s.iptal?.mumkun && !s.iade_talebi?.mumkun && !(s.iade_talebi?.talep && s.iade_talebi.talep.durum !== 'reddedildi') && (
                      <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 6, display: 'inline-flex' }}
                        onClick={() => setIptalSip(s)} aria-label={t('Siparişi iptal et') + ' · ' + s.siparis_no}>
                        <i className="ti ti-receipt-refund" aria-hidden="true" /> {t('İptal et')}
                      </button>
                    )}
                    {s.fatura_pdf && (
                      <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 6, display: 'inline-flex' }}
                        onClick={() => faturaIndir(s.siparis_no)} disabled={faturaLaedt === s.siparis_no} aria-label={t('Faturayı indir (PDF)') + ' · ' + s.siparis_no}>
                        <i className="ti ti-file-download" aria-hidden="true" /> {faturaLaedt === s.siparis_no ? t('İndiriliyor…') : t('Fatura (PDF)')}
                        {s.durum === 'iade' && s.iade && faturaLaedt !== s.siparis_no && <> · {t(s.iade.kismi ? 'Kısmi iade' : 'İptal edildi')}</>}
                      </button>
                    )}
                    {s.fatura_pdf && s.durum === 'iade' && s.iade && (
                      <small className="kb-hs-not" style={{ display: 'block', marginTop: 4, maxWidth: 240, marginInlineStart: 'auto' }} data-testid="fatura-iade-not">
                        {s.iade.kismi
                          ? t('Bu, siparişin ilk faturasıdır. İade edilen {tutar} için ayrıca iade faturası düzenlenir.', { tutar: para(Number(s.iade.tutar)) })
                          : t('Sipariş iptal edildi. Bu, iptalden önce düzenlenen ilk faturadır.')}
                      </small>
                    )}
                  </span>
                </div>
              ))}
              {faturaHata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{faturaHata}</p>}
              <SiparisIptalSheet siparis={iptalSip} onKapat={() => setIptalSip(null)}
                onTamam={() => { siparisYenile(); window.dispatchEvent(new Event(SUPER_DEGISTI)) }} />
              <IadeTalepSheet siparis={talepSip} onKapat={() => setTalepSip(null)} onTamam={siparisYenile} />
              <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Ödenen siparişlerin faturası e-posta ile gönderilir ve hazır olduğunda buradan indirilebilir.')}</p>
            </div>
          )}
        </>
      )
      case 'kimlik': return <KimlikKart onGsm={onOpenGsm} />
      case 'bildirimler': return <BildirimAyarlari />
      case 'sikayetlerim': return sikayetler.length === 0 ? bos('ti-flag', 'Henüz şikayet bildirmediniz.') : (
        <div className="kb-hs-kart">
          {sikayetler.map((s: any, i: number) => (
            <div key={s.id ?? i} className="kb-hs-row" style={{ alignItems: 'flex-start' }}>
              <span className="ic"><i className="ti ti-flag" /></span>
              <div className="tx"><b>{s.sikayet_turu}</b><small>{tarih(s.created_at)}</small>{s.aciklama && <p dir="auto">{s.aciklama}</p>}</div>
              <span className={`kb-hs-tag ${s.durum === 'beklemede' ? 'gold' : 'ok'}`}>{s.durum === 'beklemede' ? t('Beklemede') : s.durum}</span>
            </div>
          ))}
        </div>
      )
    }
  }

  if (!user && oturumYukleniyor) return <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>{t('Yükleniyor…')}</div>
  if (!user) return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>
      <i className="ti ti-user-circle" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      {(() => { let h: string | null = null; try { h = sessionStorage.getItem(GB_HATA_KEY) } catch { /* privat */ } return h ? <p className="kb-f-err" role="alert">{t(h)}</p> : null })()}
      <p>{t('Hesabınızı görmek için giriş yapın.')}</p>
      {onGiris && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onGiris}>{t('Giriş yap')}</button>}
    </div>
  )

  return (
    <div className="kb-hs">
      {/* Seitenleiste (ab 900 px) */}
      <aside className="kb-hs-side" aria-label={t('Hesabım menüsü')}>
        <div className="kb-hs-me">
          <span className="kb-hs-av">{u?.avatar_url ? <img src={u.avatar_url} alt="" /> : (displayName[0] || '?').toUpperCase()}</span>
          <div>
            <b><bdi dir="auto">{displayName}</bdi></b>
            <small>{u?.musteri_no || u?.email}</small>
          </div>
        </div>
        {/* E-Fix: Desktop-Seitenleiste als Kachel-Raster (wie das Handy-Menü) statt langer Textliste */}
        {NAV.map((g) => (
          <div key={g.grup}>
            <div className="kb-hs-grp">{g.grup}</div>
            <div className="kb-hs-navgrid">
            {g.items.map((it) => (
              <button key={it.key} className={`kb-hs-nav${tab === it.key ? ' on' : ''}`} onClick={() => gehe(it.key)}>
                <i className={`ti ${it.icon}`} /><span>{it.label}</span>
                {it.key === 'kimlik' && !tcKayitli && <span className="kb-cnt">!</span>}
              </button>
            ))}
            </div>
          </div>
        ))}
        <div className="kb-hs-grp">{t('Diğer')}</div>
        <div className="kb-hs-navgrid">
        <button className="kb-hs-nav" onClick={onNavigateMessages}><i className="ti ti-message-circle" /><span>{t('Mesajlar')}</span></button>
        <button className="kb-hs-nav" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><span>{t('Favoriler')}</span></button>
        <button className="kb-hs-nav" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /><span>{t('Ayarlar')}</span></button>
        <button className="kb-hs-nav" onClick={() => setGbOffen(true)}><i className="ti ti-message-report" /><span>{t('Geri bildirim')}</span></button>
        <button className="kb-hs-nav cik" onClick={() => logout()}><i className="ti ti-logout" /><span>{t('Çıkış')}</span></button>
        </div>
      </aside>

      <section style={{ minWidth: 0 }}>
        {/* Sitzung 24: Link-Sitzung aus der Mail – nur İlanlarım und Kasse */}
        {u?.oturum_kapsam === 'super_kasse' && (
          <div className="kb-spr-sahip" role="note" style={{ marginBottom: 12 }}>
            <div className="tx"><b><i className="ti ti-lock" /> {t('E-postadaki bağlantıyla giriş yaptınız.')}</b><br />
              {t('Bu oturumda yalnızca İlanlarım ve Süper İlan ödemesi kullanılabilir. Diğer işlemler için e-posta ve şifrenizle giriş yapın.')}</div>
            {onGiris && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => { logout(); setTimeout(onGiris, 0) }}>{t('Giriş yap')}</button>}
          </div>
        )}
        <div className="kb-hs-h">
          <div>
            <h1>{tab === 'genel' ? t('Merhaba, {ad}', { ad: displayName.split(' ')[0] }) : tabEtiket(tab)}</h1>
            {tab === 'genel' && <p>{u?.musteri_no ? t('Müşteri no {no}', { no: u.musteri_no }) : ''}{u?.created_at ? <> {' '}<UyelikChip tarih={u.created_at} /></> : null}</p>}
          </div>
          {tab === 'ilanlarim' && onOpenSell && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}><i className="ti ti-plus" /> {t('İlan ver')}</button>}
        </div>

        {/* Reiter am Handy als Chip-Leiste */}
        {/* Stufe E: auf „Genel bakış“ ersetzt am Handy das Kachel-Menü die Leiste */}
        {tab !== 'genel' && (
          <div className="kb-hs-tabs" role="tablist">
            <KbSlider chips gap={8}>
              {NAV.flatMap((g) => g.items).map((it) => (
                <button key={it.key} role="tab" aria-selected={tab === it.key} className={`kb-chip kb-chip-sm${tab === it.key ? ' on' : ''}`} onClick={() => gehe(it.key)}>
                  <i className={`ti ${it.icon}`} /> {it.label}
                </button>
              ))}
              <button className="kb-chip kb-chip-sm" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /> {t('Ayarlar')}</button>
            </KbSlider>
          </div>
        )}

        {hata && <div className="kb-hs-hata" role="alert" style={{ marginBottom: 10 }}>{hata}</div>}

        {/* Fehlergrenze: ein Renderfehler nimmt nur den Reiter mit, nicht die ganze Seite */}
        <FehlerGrenze schluessel={tab}>
          <Inhalt render={() => <>{icerik()}</>} />
        </FehlerGrenze>
        {/* E2E4 F6: außerhalb von icerik() – beim Neuladen nach dem Senden zeigte icerik() „Yükleniyor…“,
            das Fenster wurde neu aufgebaut und stand leer statt mit der Erfolgsmeldung da */}
        <DegerlendirmeSheet modus={dgModus} onKapat={() => setDgModus(null)} onTamam={dgNeu} />

        {/* nur Handy (am Desktop stehen beide in der Seitenleiste – vorher doppelt, weil .kb-chip
            die Tailwind-Klasse min-[900px]:hidden überstimmte) */}
        {tab !== 'genel' && (
          <div className="kb-hs-mobil" style={{ marginTop: 18 }}>
            <button className="kb-chip kb-chip-sm" onClick={() => setGbOffen(true)}><i className="ti ti-message-report" /> {t('Geri bildirim')}</button>
            <button className="kb-chip kb-chip-sm" onClick={() => logout()} style={{ color: 'var(--red2)' }}><i className="ti ti-logout" /> {t('Çıkış')}</button>
          </div>
        )}
      </section>

      {surum && (
        <div className="kb-hs-surum" style={{ gridColumn: '1 / -1' }} title={t('Kopyala')}
          onClick={() => { const v = surum.kaynak === 'web' ? `Web v${surum.surum}` : `App ${surum.surum}${surum.kod != null ? ` (${surum.kod})` : ''} · Web ${__APP_VERSION__}`
            navigator.clipboard?.writeText(v).then(() => { setSurumKopiert(true); setTimeout(() => setSurumKopiert(false), 1500) }).catch(() => {}) }}>
          {/* Fix 3 (Punkt 5): in der App App- und Web-Version */}
          {surum.kaynak === 'web' ? t('Web sürümü v{v}', { v: surum.surum }) : <bdi>{umbruchSchutz(surumMetni(surum), VERSION_RE)}</bdi>}
          {surumKopiert && <> · {t('Kopyalandı')}</>}
        </div>
      )}
      <GeriBildirimSheet vorgabe={gbOffen ? {} : null} onKapat={() => setGbOffen(false)} />
      {/* Paket B (P6): Gegenangebot (Verkäufer) / neues Angebot nach Ablehnung (Käufer) */}
      <TutarSheet offen={tutarFenster != null}
        titel={tutarFenster?.art === 'karsi' ? t('Karşı teklif ver') : t('Yeni teklif ver')}
        text={tutarFenster?.art === 'karsi'
          ? t('Alıcının teklifi {fiyat}. Daha yüksek bir fiyat önerebilirsin; alıcı kabul edebilir veya reddedebilir.', { fiyat: formatFiyat(Number(tutarFenster?.tk?.teklif_fiyat) || 0) })
          : t('Önceki teklifin reddedildi. Yeni teklifin daha yüksek olmalı; bir ilana günde en fazla 3 teklif verebilirsin.')}
        min={Number(tutarFenster?.tk?.teklif_fiyat) || 0}
        onGonder={async (n) => {
          if (!tutarFenster) return
          if (tutarFenster.art === 'karsi') await teklifApi.durum(tutarFenster.tk.id, 'karsi', n)
          else await teklifApi.ver(tutarFenster.tk.ilan_uuid, n)
          teklifNeu()
        }}
        onKapat={() => setTutarFenster(null)} />
      <KabulSheet teklif={kabulTk} rol={teklifRol} onKapat={() => setKabulTk(null)}
        onSatildi={(tk) => { oeffneAktion('satildi', tk.ilan_uuid); window.setTimeout(() => setAliciSecim(tk.karsi_uuid || ''), 0) }} />
      <OnayModal offen={engelTk != null} titel={engelTk?.engelledim ? t('Engeli kaldır') : t('Kullanıcıyı engelle')} icon="ban"
        bestaetigen={engelTk?.engelledim ? t('Engeli kaldır') : t('Engelle')} laeuft={engelLaeuft}
        text={engelTk?.engelledim ? t('{ad} yeniden sana mesaj gönderebilir ve teklif verebilir.', { ad: wertIsole(engelTk?.karsi_ad || '', rtl()) })
          : t('{ad} sana mesaj gönderemez ve ilanlarına teklif veremez; sen de ona yazamazsın. Engeli istediğin zaman kaldırabilirsin. Karşı tarafa bildirim gitmez.', { ad: wertIsole(engelTk?.karsi_ad || '', rtl()) })}
        onBestaetigen={engelUmschalten} onAbbrechen={() => setEngelTk(null)} />
      <OnayModal offen={kabulOnay != null} titel={t('Teklifi kabul et')} icon="circle-check" bestaetigen={t('Kabul et')} laeuft={kabulLaeuft}
        text={kabulOnay ? t('{fiyat} tutarındaki teklifi kabul ediyorsun. Karşı tarafa bildirim gider.', {
          fiyat: formatFiyat(Number(kabulOnay.art === 'karsi_kabul' ? kabulOnay.tk.karsi_fiyat : kabulOnay.tk.teklif_fiyat) || 0) }) : ''}
        onBestaetigen={async () => {
          if (!kabulOnay) return
          setKabulLaeuft(true)
          try {
            if (kabulOnay.art === 'kabul') await teklifStatus(kabulOnay.tk.id, 'kabul')
            else await karsiCevap(kabulOnay.tk.id, 'karsi_kabul')
          } finally { setKabulLaeuft(false); setKabulOnay(null) }
        }}
        onAbbrechen={() => setKabulOnay(null)} />
      {onOpenSell && <HizliIlanModal offen={hizliOffen} onKapat={() => setHizliOffen(false)} onIlanVer={onOpenSell} />}
      <OnayModal
        offen={aktion != null}
        titel={aktion ? t(AKTION_TEXT[aktion.art].titel) : ''}
        text={aktionHata || (aktion ? (aktionStok > 1 ? t('Kaç adet satıldı?') : t(AKTION_TEXT[aktion.art].text)) : '')}
        bestaetigen={aktion ? t(AKTION_TEXT[aktion.art].ok) : ''}
        icon={aktion ? AKTION_TEXT[aktion.art].icon : 'circle-check'}
        gefaehrlich={aktion?.art === 'sil'}
        laeuft={aktionLaeuft}
        onAbbrechen={() => { setAktion(null); setAktionHata(null) }}
        children={aktion?.art === 'satildi' && (aliciAdaylar.length > 0 || aktionStok > 1) ? (<>
          {aktionStok > 1 && (
            <div className="kb-satis-adet" data-testid="satis-adet">
              <AdetSec deger={satisAdet} max={aktionStok} onDegis={setSatisAdet} etiket={t('Kaç adet satıldı?')} />
              <small>{satisAdet < aktionStok ? t('Kalan {n} adet yayında kalır.', { n: aktionStok - satisAdet }) : t('Hepsi satıldı: ilan “Satıldı” olarak işaretlenir.')}</small>
            </div>
          )}
          {aliciAdaylar.length > 0 && <label className="kb-dg-alici">
            <span>{t('Kime sattın? (isteğe bağlı)')}</span>
            <select className="kb-inp" value={aliciSecim} onChange={(e) => setAliciSecim(e.target.value)}>
              <option value="">{t('Belirtmek istemiyorum')}</option>
              {aliciAdaylar.map((a) => <option key={a.id} value={a.id}>{a.ad} ({a.kaynak === 'teklif' ? t('teklif') : t('mesaj')})</option>)}
            </select>
            <small>{t('Seçersen ikiniz de birbirinizi değerlendirebilirsiniz. Kap Beni satışı doğrulamaz.')}</small>
            {aliciSecim && (
              <span className="kb-hscroll" style={{ marginTop: 8 }} role="radiogroup" aria-label={t('Teslim şekli')}>
                <button type="button" role="radio" aria-checked={satisTeslim === 'elden'} className={`kb-chip kb-chip-sm${satisTeslim === 'elden' ? ' on' : ''}`} onClick={() => setSatisTeslim('elden')}><i className="ti ti-hand-finger" /> {t('Elden teslim')}</button>
                <button type="button" role="radio" aria-checked={satisTeslim === 'kargo'} className={`kb-chip kb-chip-sm${satisTeslim === 'kargo' ? ' on' : ''}`} onClick={() => setSatisTeslim('kargo')}><i className="ti ti-truck-delivery" /> {t('Kargo ile')}</button>
              </span>
            )}
          </label>}
        </>) : aktion?.art === 'alici-vazgecti' && geriSatis && geriSatis.alicilar.length > 0 ? (<>
          {(geriSatis.alicilar.length > 1 || geriSatis.alicisiz > 0) && <label className="kb-dg-alici">
            <span>{t('Hangi alıcı vazgeçti?')}</span>
            <select className="kb-inp" value={geriSecim} onChange={(e) => setGeriSecim(e.target.value)} data-testid="geri-alici">
              {geriSatis.alicilar.map((a) => <option key={a.id} value={a.id}>{a.ad}{a.adet > 1 ? ` (${a.adet})` : ''}</option>)}
              {geriSatis.alicisiz > 0 && <option value="">{t('Listede yok')}</option>}
            </select>
          </label>}
          {geriSecim && <small>{t('Bu alıcı seni bu ilan için artık değerlendiremez. Verilmiş değerlendirmeler kalır.')}</small>}
        </>) : undefined}
        onBestaetigen={async () => {
          if (!aktion) return
          const { art, id } = aktion
          setAktionLaeuft(true)
          try {
            if (art === 'sil') {
              await ve.del(`/ilanlar/${id}`)
              setIlanlar((prev) => prev.filter((x) => x.id !== id))
              // Archiv neu laden (gelöschte İlanlar erscheinen dort)
              ve.get<any>('/ilanlar/benim/arsiv').then((d) => setArsiv(Array.isArray(d?.ilanlar) ? d.ilanlar : [])).catch(() => {})
            } else {
              const r = await ve.put<any>(`/ilanlar/${id}/${art}`, art === 'alici-vazgecti' ? { alici_id: geriSecim || undefined } : art === 'satildi' ? { adet: aktionStok > 1 ? satisAdet : undefined, ...(aliciSecim ? { alici_id: aliciSecim, teslim_sekli: satisTeslim } : {}) } : {})
              if (art === 'satildi') teklifNeu()
              const neu: string = art === 'alici-vazgecti' ? r?.ilan_durum || 'aktif' : art === 'yeniden' || (art === 'satildi' && r?.kapandi === false) ? 'aktif' : art
              // 23.12.2026: mitgehen – sonst verschwindet das Verkaufte in „Yayında değil“ und „Alıcı vazgeçti“ ist nicht zu finden
              if (art === 'satildi' && neu === 'satildi') setIlanFiltre('pasif')
              if (art === 'alici-vazgecti' && neu === 'aktif') setIlanFiltre('yayinda')
              setIlanlar((prev) => prev.map((x) => (x.id === id ? { ...x, ilanDurum: neu,
                stok: art === 'yeniden' ? Math.max(1, x.stok ?? 1) : r?.stok_adet ?? x.stok, satilan: r?.satilan_adet ?? x.satilan } : x)))
            }
            setAktion(null)
          } catch (err: any) {
            setAktionHata(t('İşlem yapılamadı: {hata}', { hata: err?.message || t('Lütfen tekrar deneyin.') }))
          } finally { setAktionLaeuft(false) }
        }}
      />
    </div>
  )
}
