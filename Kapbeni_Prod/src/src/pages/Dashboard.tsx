// ════════════════════════════════════════════════════════════════════════════
//  Panel / Hesabım – UI A Stufe 4 (Entwurf A „Pazar“), Route #/panel/<reiter>.
//  Reiter: genel (Übersicht), ilanlarim (Yayında / Yayında değil / Arşiv),
//  tekliflerim, degerlendirmeler, aramalar, paketler, kimlik, sikayetlerim.
//  Entfernt (Burak 02.12.2026): Aldıklarım & Sattıklarım, Kapbeni Kazancım,
//  Kayıtlı Kartlar, Güven Puanım, Satıcı Doğrulama/Selfie-KYC. Statt KYC gibt es
//  „Kimlik (T.C.)“ (components/kb/KimlikKart.tsx). Alles mit echten Daten.
//  Handy: Reiter als Chip-Leiste oben; ab 900 px Seitenleiste links.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import FehlerGrenze, { Inhalt } from '../components/FehlerGrenze'
import { useAuth } from '../context/AuthContext'
import { ilanlarApi, ve, odemeApi, ilanZuListing, zamanOnce, DURUM_ETIKET, type Listing } from '../api'
import { IST_APP } from '../lib/app'
import ProductCard, { formatFiyat } from '../components/ProductCard'
import { UyelikChip } from '../components/UyeRozeti'
import HizliIlanModal from '../components/HizliIlanModal'
import IlanResim from '../components/IlanResim'
import OnayModal from '../components/OnayModal'
import KimlikKart from '../components/kb/KimlikKart'
import KbSlider from '../components/kb/KbSlider'
import { useGeriKapat } from '../lib/geriTusu'
import DegerlendirmeSheet, { type DgModus } from '../components/DegerlendirmeSheet'
import { PuanRoller } from '../components/kb/Puan'

// Kurzbeschreibung einer gespeicherten Suche (Kategorie, Ort, Preis, Zustand, Fachfilter)
function aramaOzet(a: any): string {
  const f = a.filtreler || {}
  const min = f.min ?? a.fiyat_min, max = f.max ?? a.fiyat_max
  const teile = [
    a.arama_terimi && a.kategori_ad ? a.kategori_ad : '',
    [f.il, f.ilce].filter(Boolean).join(' / '),
    min || max ? `${min ? formatFiyat(Number(min)) : '0'} – ${max ? formatFiyat(Number(max)) : '∞'}` : '',
    Array.isArray(f.durum) && f.durum.length ? f.durum.map((d: string) => DURUM_ETIKET[d] || d).join(', ') : '',
    f.videolu ? 'Videolu' : '',
    ...Object.entries(f.oz || {}).map(([, w]) => (Array.isArray(w) ? w.join(', ') : '')),
  ].filter(Boolean)
  return teile.join(' · ') || 'Tüm ilanlar'
}

type Tab = 'genel' | 'ilanlarim' | 'tekliflerim' | 'degerlendirmeler' | 'aramalar' | 'paketler' | 'kimlik' | 'sikayetlerim'
const TABS: Tab[] = ['genel', 'ilanlarim', 'tekliflerim', 'degerlendirmeler', 'aramalar', 'paketler', 'kimlik', 'sikayetlerim']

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
}

// Status-Abzeichen in „İlanlarım“ (v1.34.0) – aktive Inserate tragen keins.
const DURUM_ROZET: Record<string, [string, string]> = {
  moderasyonda: ['Yayına hazırlanıyor', 'gold'],
  satildi: ['Satıldı', 'ok'],
  reddedildi: ['Yayınlanmadı', 'red'],
  pasif: ['Yayında değil', ''],
  askida: ['Beklemede', ''],
  gizli: ['Yayından kaldırıldı', 'red'],   // Stufe C2: vom Admin ausgeblendet, Grund kommt als Bildirim
}
const AKTION_TEXT: Record<'satildi' | 'pasif' | 'yeniden' | 'sil', { titel: string; text: string; ok: string; icon: string }> = {
  satildi: { titel: 'Satıldı olarak işaretle', text: 'İlan yayından kalkar ve aramalarda görünmez. İstersen sonra yeniden yayınlayabilirsin. Ürün satıldı mı?', ok: 'Evet, satıldı', icon: 'circle-check' },
  pasif: { titel: 'Yayından kaldır', text: 'İlan aramalarda ve vitrinde görünmez, “Yayında değil” sekmesine taşınır. İstediğin zaman yeniden yayınlayabilirsin.', ok: 'Yayından kaldır', icon: 'eye-off' },
  yeniden: { titel: 'Yeniden yayınla', text: 'İlan 30 gün süreyle yeniden yayına alınır.', ok: 'Yeniden yayınla', icon: 'refresh' },
  sil: { titel: 'İlanı sil', text: 'İlan kalıcı olarak silinir ve Arşiv sekmesinde kaydı kalır. Bu işlem geri alınamaz.', ok: 'Evet, sil', icon: 'trash' },
}
const TEKLIF_DURUM: Record<string, [string, string]> = {
  bekliyor: ['Cevap bekliyor', 'gold'], kabul: ['Kabul edildi', 'ok'], reddedildi: ['Reddedildi', 'red'], suresi_doldu: ['Süresi doldu', ''], 'suresi-doldu': ['Süresi doldu', ''],
}
const ARSIV_GRUND: Record<string, string> = {
  silindi: 'Sildiniz', reddedildi: 'Yayınlanmadı', admin_kaldirdi: 'Kaldırıldı', hesap_kapatildi: 'Hesap kapatıldı',
}

const tarih = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }) : '')

function Yildiz({ puan }: { puan: number }) {
  return (
    <span className="kb-hs-stars" aria-label={`${puan} / 5`}>
      {Array.from({ length: 5 }, (_, j) => <i key={j} className={`ti ti-star-filled${j < Math.round(puan) ? '' : ' off'}`} />)}
    </span>
  )
}

export default function Dashboard({
  onSelectProduct, onOpenGsm, onNavigateMessages, onNavigateSettings, onNavigateFavorites, onOpenPaketler,
  onAramaAc, initialTab, onTabChange, onEditListing, refreshSignal, onOpenSell,
}: Props) {
  const { user, logout } = useAuth()
  const u = user as any
  const [hizliOffen, setHizliOffen] = useState(false)

  // Alte Adressen weiter erreichbar: 'gelen-teklifler' (Benachrichtigung „Yeni teklif“, v1.35)
  // = Tekliflerim mit Rolle Satıcı; 'dogrulamalar'/'guven'/'kyc' → Kimlik.
  const tabAus = (t?: string): Tab => {
    if (t === 'gelen-teklifler') return 'tekliflerim'
    if (t === 'dogrulamalar' || t === 'guven' || t === 'kyc') return 'kimlik'
    return (TABS as string[]).includes(t || '') ? (t as Tab) : 'genel'
  }
  const [tab, setTab] = useState<Tab>(tabAus(initialTab))
  const [teklifRol, setTeklifRol] = useState<'alici' | 'satici'>(initialTab === 'gelen-teklifler' ? 'satici' : 'alici')
  useEffect(() => {
    setTab(tabAus(initialTab))
    if (initialTab === 'gelen-teklifler') setTeklifRol('satici')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab])
  const gehe = (t: Tab) => { setTab(t); onTabChange?.(t === 'genel' ? '' : t); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  const [ilanlar, setIlanlar] = useState<(Listing & { ilanDurum: string })[]>([])
  const [arsiv, setArsiv] = useState<any[]>([])
  const [ilanFiltre, setIlanFiltre] = useState<'yayinda' | 'pasif' | 'arsiv'>('yayinda')
  const [teklifler, setTeklifler] = useState<any[]>([])
  const [gelenBekleyen, setGelenBekleyen] = useState<number | null>(null)
  const [degerlendirmeler, setDegerlendirmeler] = useState<any[]>([])
  // G1: Değerlendirmelerim – Aldıklarım / Verdiklerim / Bekleyen
  const [dgReiter, setDgReiter] = useState<'aldiklarim' | 'verdiklerim' | 'bekleyen'>('aldiklarim')
  const [dgBekleyen, setDgBekleyen] = useState<any[]>([])
  const [dgOzet, setDgOzet] = useState<any>(null)
  const [dgModus, setDgModus] = useState<DgModus | null>(null)
  // G1: Satıldı – Käufer aus Mesaj/Teklif-Partnern wählen (optional)
  const [aliciAdaylar, setAliciAdaylar] = useState<{ id: string; ad: string; kaynak: string }[]>([])
  const [aliciSecim, setAliciSecim] = useState('')
  const [stats, setStats] = useState<{ aktif_ilan: number; favori: number; degerlendirme_ortalama: number; degerlendirme_sayisi: number } | null>(null)
  const [mesajOkunmamis, setMesajOkunmamis] = useState<number | null>(null)
  const [aramalar, setAramalar] = useState<any[]>([])
  const [sikayetler, setSikayetler] = useState<any[]>([])
  const [paketler, setPaketler] = useState<any[]>([])
  const [abonelik, setAbonelik] = useState<any | null>(null)
  const [siparisler, setSiparisler] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<Set<string>>(new Set())

  // İlan-Aktionen mit Bestätigung: Satıldı (v1.34.0), Stufe E zusätzlich Yayından kaldır,
  // Yeniden yayınla und Sil – ein gemeinsames OnayModal statt je eigener Zustände
  type IlanAktion = 'satildi' | 'pasif' | 'yeniden' | 'sil'
  const [aktion, setAktion] = useState<{ art: IlanAktion; id: string } | null>(null)
  const [aktionLaeuft, setAktionLaeuft] = useState(false)
  const [aktionHata, setAktionHata] = useState<string | null>(null)
  const oeffneAktion = (art: IlanAktion, id: string) => {
    setAktionHata(null); setAktion({ art, id }); setAliciAdaylar([]); setAliciSecim('')
    if (art === 'satildi') ve.get<any>(`/ilanlar/${id}/alici-adaylari`).then((d) => setAliciAdaylar(Array.isArray(d?.adaylar) ? d.adaylar : [])).catch(() => {})
  }

  // Geri bildirim (Fenster mit eigenem History-Eintrag)
  const [gbOffen, setGbOffen] = useState(false)
  const gbKapat = useGeriKapat(gbOffen, () => setGbOffen(false), { escape: true })
  const [gbKategori, setGbKategori] = useState('oneri')
  const [gbKonu, setGbKonu] = useState('')
  const [gbMetin, setGbMetin] = useState('')
  const [gbDurum, setGbDurum] = useState<'' | 'gonderiliyor' | 'ok' | 'hata'>('')

  const displayName = u?.takma_ad_aktif && u?.takma_ad ? u.takma_ad : [u?.ad, u?.soyad].filter(Boolean).join(' ') || 'Kullanıcı'
  const tcKayitli = ['bekliyor', 'dogrulandi'].includes(u?.tc_dogrulama_durumu) || !!(u?.tc_kayitli || u?.tc_maske)

  // Nach Bearbeiten/Loeschen/Anlegen ausserhalb: Merker leeren → Ladeeffekt greift erneut
  const ersterLauf = useRef(true)
  useEffect(() => {
    if (ersterLauf.current) { ersterLauf.current = false; return }
    setLoaded(new Set())
  }, [refreshSignal])

  const ilanlarLaden = () => ilanlarApi.getMine().then((d: any) => {
    const arr: any[] = Array.isArray(d?.ilanlar) ? d.ilanlar : Array.isArray(d) ? d : []
    setIlanlar(arr.map((l) => ({ ...ilanZuListing(l), sellerName: u?.ad || '', ilanDurum: l.ilan_durum || 'aktif' })))
  })

  useEffect(() => {
    // Ohne Anmeldung nichts laden (vorher 4× 401 bei #/panel ohne Token)
    if (!user) return
    const key = tab === 'tekliflerim' ? `tekliflerim:${teklifRol}` : tab === 'degerlendirmeler' ? `degerlendirmeler:${dgReiter}` : tab
    if (loaded.has(key)) return
    setLoading(true); setHata(null)
    const done = () => { setLoading(false); setLoaded((prev) => new Set(prev).add(key)) }
    const fehler = () => setHata('Bu bölüm yüklenemedi. Lütfen tekrar deneyin.')
    let p: Promise<unknown>
    if (tab === 'genel') {
      p = Promise.all([
        ve.get<any>('/dashboard/stats').then(setStats).catch(() => null),
        ve.get<any>('/bildirimler/ozet').then((o) => setMesajOkunmamis(Number(o?.mesaj) || 0)).catch(() => null),
        ve.get<any[]>('/teklifler?rol=satici&status=bekliyor').then((d) => setGelenBekleyen(Array.isArray(d) ? d.length : 0)).catch(() => null),
        ilanlarLaden().catch(() => null),
      ])
    } else if (tab === 'ilanlarim') {
      p = Promise.all([
        ilanlarLaden(),
        ve.get<any>('/ilanlar/benim/arsiv').then((d) => setArsiv(Array.isArray(d?.ilanlar) ? d.ilanlar : [])).catch(() => setArsiv([])),
      ]).catch(fehler)
    } else if (tab === 'tekliflerim') {
      p = ve.get<any[]>(`/teklifler?rol=${teklifRol}`).then((d) => setTeklifler(Array.isArray(d) ? d : [])).catch(() => { setTeklifler([]); fehler() })
    } else if (tab === 'degerlendirmeler') {
      p = Promise.all([
        ve.get<any>('/degerlendirme/bekleyen').then((d) => setDgBekleyen(Array.isArray(d?.bekleyen) ? d.bekleyen : [])).catch(() => setDgBekleyen([])),
        dgReiter === 'bekleyen' ? Promise.resolve() : ve.get<any>(`/degerlendirme/benim?tur=${dgReiter}`)
          .then((d: any) => { setDegerlendirmeler(Array.isArray(d?.degerlendirmeler) ? d.degerlendirmeler : []); setDgOzet(d?.ozet || null) })
          .catch(fehler),
      ])
    } else if (tab === 'aramalar') {
      p = ve.get<any[]>('/kayitli-aramalar').then((d) => setAramalar(Array.isArray(d) ? d : [])).catch(fehler)
    } else if (tab === 'sikayetlerim') {
      p = ve.get<any[]>('/sikayet/benim').then((d) => setSikayetler(Array.isArray(d) ? d : [])).catch(fehler)
    } else if (tab === 'paketler') {
      p = Promise.all([
        ve.get<any[]>('/abonelik/paketler').then((d) => setPaketler(Array.isArray(d) ? d : [])).catch(fehler),
        ve.get<any>('/abonelik/benim').then((d) => setAbonelik(d || null)).catch(() => setAbonelik(null)),
        odemeApi.siparislerim().then((d) => setSiparisler(Array.isArray(d) ? d : [])).catch(() => setSiparisler([])),
      ])
    } else {
      p = Promise.resolve()
    }
    p.finally(done)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, loaded, teklifRol, dgReiter, !!user])

  const teklifStatus = async (id: number | string, status: 'kabul' | 'reddedildi') => {
    try {
      await ve.put(`/teklifler/${id}`, { status })
      setTeklifler((prev) => prev.map((t: any) => (t.id === id ? { ...t, status } : t)))
    } catch (e: any) { setHata(e?.message || 'Teklif güncellenemedi.') }
  }
  const aramaSil = async (id: number | string) => {
    try { await ve.del(`/kayitli-aramalar/${id}`); setAramalar((prev) => prev.filter((a: any) => a.id !== id)) }
    catch (e: any) { setHata(e?.message || 'Silinemedi.') }
  }
  const gonderGeriBildirim = async () => {
    if (!gbMetin.trim()) return
    setGbDurum('gonderiliyor')
    try {
      await ve.post('/geri-bildirim', { kategori: gbKategori, konu: gbKonu, metin: gbMetin, email: u?.email })
      setGbDurum('ok'); setGbKonu(''); setGbMetin('')
    } catch { setGbDurum('hata') }
  }

  const yayinda = ilanlar.filter((l) => l.ilanDurum === 'aktif')
  const pasif = ilanlar.filter((l) => l.ilanDurum !== 'aktif')

  const NAV: { grup: string; items: { key: Tab; label: string; icon: string }[] }[] = [
    { grup: 'Hesabım', items: [
      { key: 'genel', label: 'Genel bakış', icon: 'ti-layout-dashboard' },
      { key: 'ilanlarim', label: 'İlanlarım', icon: 'ti-package' },
      { key: 'tekliflerim', label: 'Tekliflerim', icon: 'ti-tag' },
      // E-Fix: weiches Trennzeichen (U+00AD), damit die Kachel am Handy an der Silbe umbricht statt mitten im Wort
      { key: 'degerlendirmeler', label: 'Değerlendir­melerim', icon: 'ti-star' },
      { key: 'aramalar', label: 'Kayıtlı aramalar', icon: 'ti-bookmark' },
      { key: 'paketler', label: 'Kampanyalar & Paketler', icon: 'ti-gift' },
    ] },
    { grup: 'Hesap', items: [
      { key: 'kimlik', label: 'Kimlik (T.C.)', icon: 'ti-id' },
      { key: 'sikayetlerim', label: 'Şikayetlerim', icon: 'ti-flag' },
    ] },
  ]
  const tabEtiket = (t: Tab) => NAV.flatMap((g) => g.items).find((i) => i.key === t)?.label || ''

  const bos = (icon: string, text: string, aktion?: React.ReactNode) => (
    <div className="kb-bos" style={{ padding: 32 }}>
      <i className={`ti ${icon}`} style={{ fontSize: 36, display: 'block', marginBottom: 8, color: 'var(--mute)' }} />
      <p style={{ margin: 0 }}>{text}</p>
      {aktion && <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>{aktion}</div>}
    </div>
  )

  // Stufe E: Karte und Aktionen als ein Block (vorher lagen Düzenle/Satıldı lose unter der Karte)
  const ilanKarte = (l: Listing & { ilanDurum: string }) => (
    <div key={l.id} className="kb-hs-ilan">
      <ProductCard listing={l} isGridView={true} onSelect={() => onSelectProduct(l)} onToggleFavorite={() => {}} favGizle />
      {DURUM_ROZET[l.ilanDurum] && (
        <div className="ust"><span className={`kb-hs-tag ${DURUM_ROZET[l.ilanDurum][1] || 'wh'}`}>{DURUM_ROZET[l.ilanDurum][0]}</span></div>
      )}
      <div className="alt">
        {onEditListing && !['satildi', 'gizli'].includes(l.ilanDurum) && (
          <button onClick={() => onEditListing(l.id)}><i className="ti ti-pencil" /> Düzenle</button>
        )}
        {l.ilanDurum === 'aktif' && (
          <button onClick={() => oeffneAktion('satildi', l.id)}><i className="ti ti-circle-check" /> Satıldı</button>
        )}
        {(l.ilanDurum === 'pasif' || l.ilanDurum === 'satildi') && (
          <button onClick={() => oeffneAktion('yeniden', l.id)}><i className="ti ti-refresh" /> Yeniden yayınla</button>
        )}
        <details className="mehr">
          <summary aria-label="Diğer işlemler"><i className="ti ti-dots" /></summary>
          <div className="menu">
            {l.ilanDurum === 'aktif' && <button onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; oeffneAktion('pasif', l.id) }}><i className="ti ti-eye-off" /> Yayından kaldır</button>}
            <button className="rot" onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; oeffneAktion('sil', l.id) }}><i className="ti ti-trash" /> Sil</button>
          </div>
        </details>
      </div>
    </div>
  )

  const icerik = () => {
    if (loading) return <div className="kb-bos">Yükleniyor…</div>
    switch (tab) {
      case 'genel': return (
        <>
          {/* v1.60: Kurumsal – Erinnerung an fehlende İşletme-Angaben (Adres, Belgen, Logo) */}
          {u?.hesap_tipi === 'kurumsal' && (
            <button type="button" className="kb-isl-hatirlat" onClick={() => window.dispatchEvent(new Event('kapbeni:isletme-ac'))}>
              <i className="ti ti-building-store" />
              <span><b>İşletme bilgileri</b><small>Adres, imza sirküleri, ticaret sicil gazetesi, MERSİS ve logo</small></span>
              <i className="ti ti-chevron-right" />
            </button>
          )}
          {/* Stufe E: Handy – Konto-Übersicht als Kachel-Menü statt Sidebar/Leiste */}
          <nav className="kb-hs-kacheln" aria-label="Hesabım menüsü">
            {NAV.flatMap((g) => g.items).filter((it) => it.key !== 'genel').map((it) => (
              <button key={it.key} onClick={() => gehe(it.key)}>
                <i className={`ti ${it.icon}`} /><span>{it.label}</span>
                {it.key === 'ilanlarim' && stats && <b>{stats.aktif_ilan}</b>}
                {it.key === 'tekliflerim' && !!gelenBekleyen && <b className="rot">{gelenBekleyen}</b>}
              </button>
            ))}
            <button onClick={onNavigateMessages}><i className="ti ti-message-circle" /><span>Mesajlar</span>{!!mesajOkunmamis && <b className="rot">{mesajOkunmamis}</b>}</button>
            <button onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><span>Favoriler</span></button>
            <button onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /><span>Ayarlar</span></button>
            <button onClick={() => { setGbDurum(''); setGbOffen(true) }}><i className="ti ti-message-report" /><span>Geri bildirim</span></button>
            <button className="cik" onClick={() => logout()}><i className="ti ti-logout" /><span>Çıkış</span></button>
          </nav>
          <div className="kb-hs-stats">
            <button className="kb-hs-stat" onClick={() => gehe('ilanlarim')}><i className="ti ti-package" /><b>{stats ? stats.aktif_ilan : '–'}</b><span>Yayındaki ilan</span></button>
            <button className="kb-hs-stat" onClick={onNavigateMessages}><i className="ti ti-message-circle" /><b>{mesajOkunmamis ?? '–'}</b><span>Okunmamış mesaj</span></button>
            <button className="kb-hs-stat" onClick={() => { setTeklifRol('satici'); gehe('tekliflerim') }}><i className="ti ti-tag" /><b>{gelenBekleyen ?? '–'}</b><span>Cevap bekleyen teklif</span></button>
            <button className="kb-hs-stat" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><b>{stats ? stats.favori : '–'}</b><span>Favori ilan</span></button>
          </div>
          {!tcKayitli && (
            <div className="kb-hs-kart" style={{ marginBottom: 12 }}>
              <div className="kb-hs-row">
                <span className="ic"><i className="ti ti-id" /></span>
                <div className="tx"><b>T.C. kimlik numaranızı ekleyin</b><small>İlan vermek için tek gereken kontrol budur.</small></div>
                <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => gehe('kimlik')}>Ekle</button>
              </div>
            </div>
          )}
          <div className="kb-hs-kart">
            <h2>Son ilanlarım</h2>
            {ilanlar.length === 0
              ? bos('ti-package', 'Henüz ilanınız yok.', onOpenSell && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}>+ İlan ver</button>)
              : ilanlar.slice(0, 4).map((l) => (
                <button key={l.id} className="kb-hs-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => onSelectProduct(l)}>
                  <span className="th">{l.image ? <IlanResim url={l.image} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                  <span className="tx"><b>{l.title}</b><small>{formatFiyat(l.price)} · {l.date}</small></span>
                  {DURUM_ROZET[l.ilanDurum] ? <span className={`kb-hs-tag ${DURUM_ROZET[l.ilanDurum][1]}`}>{DURUM_ROZET[l.ilanDurum][0]}</span> : <span className="kb-hs-tag ok">Yayında</span>}
                </button>
              ))}
            {ilanlar.length > 4 && <button className="kb-lnk" onClick={() => gehe('ilanlarim')}>Tüm ilanlarım →</button>}
          </div>
          <div className="kb-hs-kart">
            <h2>Kısayollar</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {onOpenSell && <button className="kb-chip" onClick={() => onOpenSell()}><i className="ti ti-plus" /> İlan ver</button>}
              <button className="kb-chip" onClick={onNavigateMessages}><i className="ti ti-message-circle" /> Mesajlar</button>
              <button className="kb-chip" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /> Favoriler</button>
              <button className="kb-chip" onClick={() => gehe('aramalar')}><i className="ti ti-bookmark" /> Kayıtlı aramalar</button>
              <button className="kb-chip" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /> Ayarlar</button>
            </div>
          </div>
        </>
      )
      case 'ilanlarim': {
        const liste = ilanFiltre === 'yayinda' ? yayinda : pasif
        return (
          <>
            <div className="kb-hscroll" style={{ marginBottom: 6 }}>
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'yayinda' ? ' on' : ''}`} onClick={() => setIlanFiltre('yayinda')}>Yayında ({yayinda.length})</button>
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'pasif' ? ' on' : ''}`} onClick={() => setIlanFiltre('pasif')}>Yayında değil ({pasif.length})</button>
              <button className={`kb-chip kb-chip-sm${ilanFiltre === 'arsiv' ? ' on' : ''}`} onClick={() => setIlanFiltre('arsiv')}>Arşiv ({arsiv.length})</button>
            </div>
            {ilanFiltre === 'arsiv' ? (
              arsiv.length === 0 ? bos('ti-archive', 'Arşivde ilan yok.') : (
                <div className="kb-hs-kart">
                  <p className="kb-hs-not" style={{ marginBottom: 6 }}>Sildiğiniz veya yayından kaldırılan ilanlar burada listelenir.</p>
                  {arsiv.map((a) => (
                    <div key={a.id} className="kb-hs-row">
                      <span className="ic"><i className="ti ti-archive" /></span>
                      <div className="tx"><b>{a.baslik}</b><small>{formatFiyat(Number(a.fiyat) || 0)} · {[a.ilce, a.sehir].filter(Boolean).join(', ')} · {tarih(a.created_at)}</small></div>
                      <span className="kb-hs-tag">{ARSIV_GRUND[a.grund] || 'Arşiv'}</span>
                    </div>
                  ))}
                </div>
              )
            ) : liste.length === 0 ? (
              bos('ti-package', ilanFiltre === 'yayinda' ? 'Yayında ilanınız yok.' : 'Yayında olmayan ilanınız yok.',
                onOpenSell && ilanFiltre === 'yayinda' && <>
                  <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}>+ İlan ver</button>
                  <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setHizliOffen(true)}><i className="ti ti-bolt" /> 3 adımda ilan ver</button>
                </>)
            ) : (
              <div className="kb-grid">{liste.map(ilanKarte)}</div>
            )}
          </>
        )
      }
      case 'tekliflerim': return (
        <>
          <div className="kb-hscroll" style={{ marginBottom: 6 }}>
            <button className={`kb-chip kb-chip-sm${teklifRol === 'alici' ? ' on' : ''}`} onClick={() => setTeklifRol('alici')}>Verdiğim teklifler</button>
            <button className={`kb-chip kb-chip-sm${teklifRol === 'satici' ? ' on' : ''}`} onClick={() => setTeklifRol('satici')}>Gelen teklifler</button>
          </div>
          {teklifler.length === 0 ? bos('ti-tag', 'Henüz teklif yok.') : (
            <div className="kb-hs-kart">
              {teklifler.map((t: any) => (
                <div key={t.id} className="kb-hs-row">
                  <span className="th">{t.foto ? <IlanResim url={t.foto} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                  <div className="tx">
                    <b>{t.baslik}</b>
                    <small><strong style={{ color: 'var(--ink)' }}>{formatFiyat(Number(t.teklif_fiyat) || 0)}</strong> · {zamanOnce(t.created_at)}</small>
                    {t.mesaj && <p>{t.mesaj}</p>}
                  </div>
                  <div className="ac">
                    <span className={`kb-hs-tag ${TEKLIF_DURUM[t.status]?.[1] || ''}`}>{TEKLIF_DURUM[t.status]?.[0] || t.status}</span>
                    {teklifRol === 'satici' && t.status === 'bekliyor' && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => teklifStatus(t.id, 'reddedildi')}>Reddet</button>
                        <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => teklifStatus(t.id, 'kabul')}>Kabul</button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="kb-hs-not" style={{ marginTop: 10 }}>Teklif kabul edildiğinde ödeme ve teslimatı kendi aranızda, mesajlaşarak kararlaştırırsınız. Kap Beni satışa taraf değildir.</p>
        </>
      )
      case 'degerlendirmeler': {
        const dgNeu = () => setLoaded((prev) => { const n = new Set(prev); [...n].filter((k) => k.startsWith('degerlendirmeler')).forEach((k) => n.delete(k)); return n })
        return (
          <>
            <div className="kb-hscroll" style={{ marginBottom: 6 }}>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'aldiklarim' ? ' on' : ''}`} onClick={() => setDgReiter('aldiklarim')}>Aldıklarım</button>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'verdiklerim' ? ' on' : ''}`} onClick={() => setDgReiter('verdiklerim')}>Verdiklerim</button>
              <button className={`kb-chip kb-chip-sm${dgReiter === 'bekleyen' ? ' on' : ''}`} onClick={() => setDgReiter('bekleyen')}>Bekleyen{dgBekleyen.length ? ` (${dgBekleyen.length})` : ''}</button>
            </div>
            {dgReiter === 'aldiklarim' && dgOzet && <div className="kb-hs-kart kb-dg-ozet"><PuanRoller puan={dgOzet} /></div>}
            {dgReiter === 'bekleyen' ? (
              dgBekleyen.length === 0 ? bos('ti-star', 'Değerlendirme bekleyen alışverişin yok. Bir ilan için karşı tarafla mesajlaştıktan, teklifin kabul edildikten veya satış işaretlendikten sonra burada görünür.') : (
                <div className="kb-hs-kart">
                  {dgBekleyen.map((b: any) => (
                    <div key={`${b.ilan_id}-${b.karsi_id}`} className="kb-hs-row">
                      <span className="th">{b.foto ? <IlanResim url={b.foto} sizes="56px" /> : <i className="ti ti-photo" />}</span>
                      <div className="tx">
                        <b>{b.baslik}</b>
                        <small>{b.karsi_rol === 'satici' ? 'Satıcı' : 'Alıcı'}: {b.karsi_ad} · {b.kaynak === 'secildi' ? 'satış işaretlendi' : b.kaynak === 'teklif' ? 'teklif kabul edildi' : 'mesajlaştınız'}</small>
                      </div>
                      <div className="ac">
                        <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => setDgModus({ art: 'yaz', ilan_uuid: b.ilan_uuid, baslik: b.baslik, karsi_id: b.karsi_id, karsi_ad: b.karsi_ad, karsi_rol: b.karsi_rol })}>
                          <i className="ti ti-star" /> Değerlendir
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
                      <b>{dgReiter === 'aldiklarim' ? d.degerlendiren_ad : d.degerlendirilen_ad}
                        <span className="kb-hs-tag" style={{ marginLeft: 6 }}>{d.rol === 'satici' ? (dgReiter === 'aldiklarim' ? 'satıcı olarak' : 'satıcıyı') : (dgReiter === 'aldiklarim' ? 'alıcı olarak' : 'alıcıyı')}</span>
                        {d.durum === 'gizli' && <span className="kb-hs-tag red" style={{ marginLeft: 6 }}>Yayından kaldırıldı</span>}
                      </b>
                      <small><Yildiz puan={Number(d.puan) || 0} /> {tarih(d.created_at)}{d.ilan_baslik ? ` · ${d.ilan_baslik}` : ''}</small>
                      {d.yorum && <p>{d.yorum}</p>}
                      {d.cevap && <p className="kb-dg-cevap"><i className="ti ti-corner-down-right" /> {d.cevap}</p>}
                    </div>
                    {dgReiter === 'aldiklarim' && (
                      <div className="ac">
                        {!d.cevap && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setDgModus({ art: 'cevap', id: d.id, yorum: d.yorum || '', ad: d.degerlendiren_ad })}>Yanıtla</button>}
                        <button className="kb-lnk" style={{ fontSize: 12 }} onClick={() => setDgModus({ art: 'sikayet', id: d.id })}>Şikayet et</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className="kb-hs-not" style={{ marginTop: 10 }}>Yalnızca bir ilan için gerçekten iletişimde olduğun kişiyi değerlendirebilirsin (iki taraflı mesajlaşma, kabul edilen teklif veya satıldı olarak işaretlenip alıcı seçilmesi). Her ilan ve kişi için bir değerlendirme.</p>
            <DegerlendirmeSheet modus={dgModus} onKapat={() => setDgModus(null)} onTamam={dgNeu} />
          </>
        )
      }
      case 'aramalar': return aramalar.length === 0 ? bos('ti-bookmark', 'Kayıtlı aramanız yok. Arama sonuçlarında „Aramayı kaydet“ ile ekleyebilirsiniz.') : (
        <div className="kb-hs-kart">
          {aramalar.map((a: any) => (
            <div key={a.id} className="kb-hs-row">
              <span className="ic"><i className="ti ti-search" /></span>
              <button className="tx" style={{ textAlign: 'left' }} disabled={!onAramaAc} onClick={() => onAramaAc?.(a)}>
                <b>{a.arama_terimi || a.kategori_ad || 'Filtre araması'}</b>
                <small>{aramaOzet(a)}</small>
              </button>
              <button className="kb-iconbtn" aria-label="Aramayı sil" onClick={() => aramaSil(a.id)}><i className="ti ti-trash" /></button>
            </div>
          ))}
          <p className="kb-hs-not" style={{ marginTop: 8 }}>Yeni ilan bildirimi: Yakında.</p>
        </div>
      )
      case 'paketler': return (
        <>
          {abonelik && (
            <div className="kb-hs-kart" style={{ marginBottom: 12 }}>
              <h2>Aktif paketim</h2>
              <div className="kb-hs-row">
                <span className="ic"><i className="ti ti-gift" /></span>
                <div className="tx"><b>{abonelik.paket_isim}</b><small>{abonelik.ilan_hakki_kalan ?? '–'} ilan hakkı kaldı · bitiş {tarih(abonelik.bitis)}</small></div>
              </div>
            </div>
          )}
          <div className="kb-hs-kart">
            <h2>Paketler</h2>
            {paketler.length === 0 ? bos('ti-gift', 'Şu anda paket bulunmuyor.') : paketler.map((p: any) => (
              <div key={p.id} className="kb-hs-row">
                <span className="ic"><i className="ti ti-box" /></span>
                <div className="tx"><b>{p.isim}</b><small>{p.ilan_hakki} ilan hakkı · {p.sure_gun} gün · {p.hesap_tipi === 'kurumsal' ? 'Kurumsal' : 'Bireysel'}</small></div>
                <b style={{ fontSize: 15, color: 'var(--ink)', whiteSpace: 'nowrap' }}>{Number(p.fiyat) ? formatFiyat(Number(p.fiyat)) : 'Ücretsiz'}</b>
              </div>
            ))}
            {onOpenPaketler && paketler.length > 0 && <button className="kb-btn kb-btn-red kb-btn-sm" style={{ marginTop: 10 }} onClick={onOpenPaketler}>{IST_APP ? 'Paket ayrıntıları' : 'Paket satın al'}</button>}
            {IST_APP && <p className="kb-hs-not" style={{ marginTop: 10 }}>Paket satın alma web sitesinden yapılır: kapbeni.com</p>}
          </div>
          {siparisler.length > 0 && (
            <div className="kb-hs-kart" style={{ marginTop: 12 }}>
              <h2>Siparişlerim</h2>
              {siparisler.map((s: any) => (
                <div key={s.siparis_no} className="kb-hs-row">
                  <span className="ic"><i className="ti ti-receipt" /></span>
                  <div className="tx"><b>{s.urun_adi}</b><small>{s.siparis_no} · {tarih(s.created_at)}{s.sandbox ? ' · test' : ''}</small></div>
                  <span style={{ textAlign: 'right' }}>
                    <b style={{ fontSize: 14, color: 'var(--ink)', whiteSpace: 'nowrap', display: 'block' }}>{formatFiyat(Number(s.toplam))}</b>
                    <span className={`kb-hs-tag ${s.durum === 'odendi' ? 'ok' : s.durum === 'beklemede' ? 'gold' : ''}`}>{({ odendi: 'Ödendi', beklemede: 'Ödeme bekleniyor', basarisiz: 'Başarısız', iptal: 'İptal', iade: 'İade' } as Record<string, string>)[s.durum] || s.durum}</span>
                  </span>
                </div>
              ))}
              <p className="kb-hs-not" style={{ marginTop: 8 }}>Ödenen siparişlerin faturası e-posta ile gönderilir.</p>
            </div>
          )}
        </>
      )
      case 'kimlik': return <KimlikKart onGsm={onOpenGsm} />
      case 'sikayetlerim': return sikayetler.length === 0 ? bos('ti-flag', 'Henüz şikayet bildirmediniz.') : (
        <div className="kb-hs-kart">
          {sikayetler.map((s: any, i: number) => (
            <div key={s.id ?? i} className="kb-hs-row" style={{ alignItems: 'flex-start' }}>
              <span className="ic"><i className="ti ti-flag" /></span>
              <div className="tx"><b>{s.sikayet_turu}</b><small>{tarih(s.created_at)}</small>{s.aciklama && <p>{s.aciklama}</p>}</div>
              <span className={`kb-hs-tag ${s.durum === 'beklemede' ? 'gold' : 'ok'}`}>{s.durum === 'beklemede' ? 'Beklemede' : s.durum}</span>
            </div>
          ))}
        </div>
      )
    }
  }

  if (!user) return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: 36 }}>
      <i className="ti ti-user-circle" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      <p>Hesabınızı görmek için giriş yapın.</p>
    </div>
  )

  return (
    <div className="kb-hs">
      {/* Seitenleiste (ab 900 px) */}
      <aside className="kb-hs-side" aria-label="Hesabım menüsü">
        <div className="kb-hs-me">
          <span className="kb-hs-av">{u?.avatar_url ? <img src={u.avatar_url} alt="" /> : (displayName[0] || '?').toUpperCase()}</span>
          <div>
            <b>{displayName}</b>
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
        <div className="kb-hs-grp">Diğer</div>
        <div className="kb-hs-navgrid">
        <button className="kb-hs-nav" onClick={onNavigateMessages}><i className="ti ti-message-circle" /><span>Mesajlar</span></button>
        <button className="kb-hs-nav" onClick={() => onNavigateFavorites?.()}><i className="ti ti-heart" /><span>Favoriler</span></button>
        <button className="kb-hs-nav" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /><span>Ayarlar</span></button>
        <button className="kb-hs-nav" onClick={() => { setGbDurum(''); setGbOffen(true) }}><i className="ti ti-message-report" /><span>Geri bildirim</span></button>
        <button className="kb-hs-nav cik" onClick={() => logout()}><i className="ti ti-logout" /><span>Çıkış</span></button>
        </div>
      </aside>

      <section style={{ minWidth: 0 }}>
        <div className="kb-hs-h">
          <div>
            <h1>{tab === 'genel' ? `Merhaba, ${displayName.split(' ')[0]}` : tabEtiket(tab)}</h1>
            {tab === 'genel' && <p>{u?.musteri_no ? `Müşteri no ${u.musteri_no}` : ''}{u?.created_at ? <> {' '}<UyelikChip tarih={u.created_at} /></> : null}</p>}
          </div>
          {tab === 'ilanlarim' && onOpenSell && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => onOpenSell()}><i className="ti ti-plus" /> İlan ver</button>}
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
              <button className="kb-chip kb-chip-sm" onClick={() => onNavigateSettings?.()}><i className="ti ti-settings" /> Ayarlar</button>
            </KbSlider>
          </div>
        )}

        {hata && <div className="kb-hs-hata" role="alert" style={{ marginBottom: 10 }}>{hata}</div>}

        {/* Fehlergrenze: ein Renderfehler nimmt nur den Reiter mit, nicht die ganze Seite */}
        <FehlerGrenze schluessel={tab}>
          <Inhalt render={() => <>{icerik()}</>} />
        </FehlerGrenze>

        {/* nur Handy (am Desktop stehen beide in der Seitenleiste – vorher doppelt, weil .kb-chip
            die Tailwind-Klasse min-[900px]:hidden überstimmte) */}
        {tab !== 'genel' && (
          <div className="kb-hs-mobil" style={{ marginTop: 18 }}>
            <button className="kb-chip kb-chip-sm" onClick={() => { setGbDurum(''); setGbOffen(true) }}><i className="ti ti-message-report" /> Geri bildirim</button>
            <button className="kb-chip kb-chip-sm" onClick={() => logout()} style={{ color: 'var(--red2)' }}><i className="ti ti-logout" /> Çıkış</button>
          </div>
        )}
      </section>

      {gbOffen && (
        <div className="kb-ov" onClick={(e) => { if (e.target === e.currentTarget) gbKapat() }}>
          <div className="kb-sheet" role="dialog" aria-modal="true" aria-label="Geri bildirim ver">
            <div className="grab" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Geri bildirim ver</h3>
              <button className="kb-x" aria-label="Kapat" onClick={gbKapat}><i className="ti ti-x" /></button>
            </div>
            {gbDurum === 'ok' ? (
              <div className="kb-bos" style={{ boxShadow: 'none', padding: '28px 0' }}>
                <i className="ti ti-circle-check" style={{ fontSize: 40, color: 'var(--green)', display: 'block' }} />
                <p>Geri bildiriminiz iletildi. Teşekkürler!</p>
                <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={gbKapat}>Kapat</button>
              </div>
            ) : (
              <>
                <div className="kb-f"><label htmlFor="gb_k">Kategori</label>
                  <div className="kb-in"><select id="gb_k" value={gbKategori} onChange={(e) => setGbKategori(e.target.value)}>
                    <option value="oneri">Öneri</option><option value="hata">Hata bildirimi</option><option value="tesekkur">Teşekkür</option><option value="sikayet">Şikayet</option>
                  </select></div></div>
                <div className="kb-f"><label htmlFor="gb_s">Konu</label><input id="gb_s" className="kb-inp" value={gbKonu} onChange={(e) => setGbKonu(e.target.value)} placeholder="Kısa başlık" maxLength={120} /></div>
                <div className="kb-f"><label htmlFor="gb_m">Mesajınız</label><textarea id="gb_m" className="kb-inp kb-ta" rows={4} value={gbMetin} onChange={(e) => setGbMetin(e.target.value)} placeholder="Görüşünüzü yazın…" maxLength={2000} /></div>
                {gbDurum === 'hata' && <div className="kb-hs-hata" role="alert">Geri bildirim gönderilemedi. Lütfen tekrar deneyin.</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <button className="kb-btn kb-btn-ghost" style={{ flex: 1 }} onClick={gbKapat}>Vazgeç</button>
                  <button className="kb-btn kb-btn-red" style={{ flex: 1 }} disabled={!gbMetin.trim() || gbDurum === 'gonderiliyor'} onClick={gonderGeriBildirim}>{gbDurum === 'gonderiliyor' ? 'Gönderiliyor…' : 'Gönder'}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {onOpenSell && <HizliIlanModal offen={hizliOffen} onKapat={() => setHizliOffen(false)} onIlanVer={onOpenSell} />}
      <OnayModal
        offen={aktion != null}
        titel={aktion ? AKTION_TEXT[aktion.art].titel : ''}
        text={aktionHata || (aktion ? AKTION_TEXT[aktion.art].text : '')}
        bestaetigen={aktion ? AKTION_TEXT[aktion.art].ok : ''}
        icon={aktion ? AKTION_TEXT[aktion.art].icon : 'circle-check'}
        gefaehrlich={aktion?.art === 'sil'}
        laeuft={aktionLaeuft}
        onAbbrechen={() => { setAktion(null); setAktionHata(null) }}
        children={aktion?.art === 'satildi' && aliciAdaylar.length > 0 ? (
          <label className="kb-dg-alici">
            <span>Kime sattın? (isteğe bağlı)</span>
            <select className="kb-inp" value={aliciSecim} onChange={(e) => setAliciSecim(e.target.value)}>
              <option value="">Belirtmek istemiyorum</option>
              {aliciAdaylar.map((a) => <option key={a.id} value={a.id}>{a.ad} ({a.kaynak === 'teklif' ? 'teklif' : 'mesaj'})</option>)}
            </select>
            <small>Seçersen ikiniz de birbirinizi değerlendirebilirsiniz. Kap Beni satışı doğrulamaz.</small>
          </label>
        ) : undefined}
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
              await ve.put(`/ilanlar/${id}/${art}`, art === 'satildi' && aliciSecim ? { alici_id: aliciSecim } : {})
              const neu = art === 'yeniden' ? 'aktif' : art
              setIlanlar((prev) => prev.map((x) => (x.id === id ? { ...x, ilanDurum: neu } : x)))
            }
            setAktion(null)
          } catch (err: any) {
            setAktionHata('İşlem yapılamadı: ' + (err?.message || 'Lütfen tekrar deneyin.'))
          } finally { setAktionLaeuft(false) }
        }}
      />
    </div>
  )
}
