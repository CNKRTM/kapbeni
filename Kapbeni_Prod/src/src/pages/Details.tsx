import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Listing, ve, fiyatBirimiEk, fiyatTuru, durumSinifi, cokIstekMi } from '../api'
import { formatFiyat } from '../components/ProductCard'
import { invalidateKategoriAgac } from '../data/kategoriAgac'
import { useAuth } from '../context/AuthContext'
import BenzerIlanlar, { SaticiDigerIlanlar } from '../components/BenzerIlanlar'
import PaylasMenu from '../components/PaylasMenu'
import { KbMehrHinweis } from '../components/kb/KbScrollHint'
import OnayModal from '../components/OnayModal'
import { PuanRoller } from '../components/kb/Puan'
import PuanAcilir from '../components/kb/PuanAcilir'
import GuvenRozeti, { kurumsalDogrulandi } from '../components/kb/GuvenRozeti'
import { hochformatMarkieren } from '../components/IlanResim'

// +905312345671 → 0531 234 56 71
function telefonGoster(e164: string): string {
  const d = e164.replace(/\D/g, '').replace(/^90/, '')
  return d.length === 10 ? `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : e164
}
import { UyelikChip, MusteriNo } from '../components/UyeRozeti'
import IlanResim, { MedyaIsleniyor } from '../components/IlanResim'
import { useGeriKapat } from '../lib/geriTusu'
import GeriBildirimSheet, { ilanKonu, type GbVorgabe } from '../components/GeriBildirimSheet'
import { t, tk, yerel } from '../lib/dil'
import { BILDIRIM_YENILE } from '../lib/bildirimOzet'
import { eksikAlanaGit } from '../lib/ileri'
// Sitzung 21: „Süper yap“ für den Besitzer
import SuperSahipKutu from '../components/SuperSahipKutu'
import { superUzatAl } from '../lib/super'
// Paket P3: Nicht-gefunden-Fall (İlan gelöscht/abgelaufen, während die Seite offen ist oder aus einer Liste)
import BulunamadiSayfa from '../components/kb/BulunamadiSayfa'
import { kimlikGerekliHatasi } from '../components/kb/KimlikGerekliModal'
// Fix 29: Rückfrage „Ürününü sattın mı? / Ürünü aldın mı?“
import { stokText } from '../lib/stok'
import SatildiSoruKutu from '../components/kb/SatildiSoruKutu'

interface Props {
  listing: Listing
  onBack: () => void
  onToggleFavorite: (id: string, e: React.MouseEvent) => void
  onStartChat: (listing: Listing) => void
  onViewSeller?: (id: string) => void
  /** Ein Inserat aus "Benzer Ilanlar" oeffnen — erzeugt eine eigene History-Station. */
  onSelectListing?: (listing: Listing) => void
  /** Kategorie-Chip unter "Benzer Ilanlar" — wechselt in die Kategorieansicht. */
  onSelectCategory?: (slug: string) => void
  /** Bearbeiten — nur fuer den Ersteller sichtbar, siehe isOwner. */
  onEdit?: (ilanId: string) => void
  /** Nach erfolgreichem Loeschen: Liste bereinigen und Ansicht verlassen. */
  onDeleted?: (ilanId: string) => void
  /** Paket P3: Knöpfe der „İlan bulunamadı“-Ansicht */
  onAnasayfa?: () => void
  onKesfet?: () => void
  /** Fix 29: Knopf „İlan ver“ im Örnek-Hinweis */
  onOpenSell?: () => void
}

// Gleiche Status-Farben und Etiketten wie im Panel (pages/Dashboard.tsx),
// damit ein Gebot ueberall identisch aussieht.
const TEKLIF_DURUM_RENK: Record<string, [string, string]> = {
  bekliyor: ['#92400e', '#fef3c7'], kabul: ['#15803d', '#f0fdf4'],
  reddedildi: ['#dc2626', '#fef2f2'], suresi_doldu: ['#6b7280', '#f3f4f6'], karsi: ['#B61722', '#FDECEC'],
}
const TEKLIF_DURUM_ETIKET: Record<string, string> = {
  bekliyor: 'Cevap Bekliyor', kabul: 'Kabul Edildi',
  reddedildi: 'Reddedildi', suresi_doldu: 'Süresi Doldu', karsi: 'Karşı teklif',
}

const REPORT_TYPES = [
  { v: 'platformda_olmamali', l: 'Bu ilan platformda olmamalı' },
  { v: 'yasa_disi', l: 'Yasa dışı ürün veya içerik' },
  { v: 'dolandiricilik', l: 'Dolandırıcılık şüphesi' },
  { v: 'yaniltici_ilan', l: 'Yanıltıcı veya eksik ilan bilgisi' },
  { v: 'spam', l: 'Spam veya tekrarlayan ilan' },
  { v: 'ticari_satis', l: 'Bu satıcı ticari satış yapıyor' },
  { v: 'diger', l: 'Diğer' },
]

export default function Details({ listing, onBack, onToggleFavorite, onStartChat, onViewSeller, onSelectListing, onSelectCategory, onEdit, onDeleted, onAnasayfa, onKesfet, onOpenSell }: Props) {
  const [showPhone, setShowPhone] = useState(false)
  // Paket P3: die Detail-API kennt das İlan nicht (mehr) → „İlan bulunamadı“
  const [yok, setYok] = useState(false)
  // Fix 31 (Punkt 1): Anfragelimit (429) → „Çok fazla istek“ mit Tekrar dene statt „İlan bulunamadı“
  const [cokIstek, setCokIstek] = useState(false)
  const [yenidenDene, setYenidenDene] = useState(0)
  const { user } = useAuth()
  const [isOwner, setIsOwner] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [sellerAvatar, setSellerAvatar] = useState<string | null>(null)
  // „T.C. kimlik doğrulandı“ nur bei echter Prüfung (API: satici_tc_dogrulandi), sonst nichts anzeigen
  const [tcDogrulandi, setTcDogrulandi] = useState(false)
  const [ilanNo, setIlanNo] = useState<string | null>(null)
  // E2E4 F5: Listen ohne Beschreibung (z. B. Startseite/Glocke) → Açıklama aus der Detail-Antwort nachziehen
  const [aciklamaDetay, setAciklamaDetay] = useState('')
  // Paket B (P13): Geri bildirim zu diesem İlan (Konu fest: Titel + İlan-Nr., İlan angehängt)
  const [gbVorgabe, setGbVorgabe] = useState<GbVorgabe | null>(null)
  const [kurumsal, setKurumsal] = useState<any>(null)
  // Kundennummer + Registrierung des Verkaeufers (Auftragssammlung L)
  const [ozellikler, setOzellikler] = useState<{ tanim_id: number; alan_adi: string; etiket: string; deger: string; tip?: string }[]>([])
  const [durumEtiket, setDurumEtiket] = useState<string | null>(null)
  // Stufe A (07): Fiyat türü, Teklif-Freigabe, Teslim şekli, Kategorie-Pfad, Satıcı-T.C. hinterlegt.
  // null = Detail-Antwort noch nicht da (dann weder Teklif-Knopf noch Etikett, kein Flackern).
  const [ek, setEk] = useState<null | {
    pazarlik: boolean; teklifeAcik: boolean; ilanDurum: string; stok: number; satilan: number; eldenTeslim: boolean; kargoVar: boolean
    tcKayitli: boolean; aktifIlan: number; anaSlug: string; kategoriYolu: string; kiralikArac: boolean; telefon: string | null; durumKod: string
    ornek: boolean
    ornekVitrin: boolean
  }>(null)
  const [saticiBilgi, setSaticiBilgi] = useState<{ no: string | null; kayit: string | null }>({ no: null, kayit: null })
  // G1: Bewertungen des Verkäufers je Rolle
  const [saticiPuan, setSaticiPuan] = useState<any>(null)
  const [sellerUuid, setSellerUuid] = useState<string | null>(null)
  const [ilanNumId, setIlanNumId] = useState<number | null>(null)
  const [takip, setTakip] = useState(false)
  const [takipSayisi, setTakipSayisi] = useState(0)
  const [teklifModal, setTeklifModal] = useState(false)
  const [teklifFiyat, setTeklifFiyat] = useState('')
  const [teklifMesaj, setTeklifMesaj] = useState('')
  const [teklifGonderildi, setTeklifGonderildi] = useState(false)
  const [teklifOk, setTeklifOk] = useState(false)
  // Verlauf der eigenen Gebote zu diesem Inserat. Die API kennt keine
  // Gegenangebote — es gibt eine Zeile je abgegebenem Gebot, chronologisch.
  const [teklifGecmisi, setTeklifGecmisi] = useState<any[]>([])
  const [showReport, setShowReport] = useState(false)
  // Teklif- und Şikayet-Fenster mit eigenem History-Eintrag (Zurück schließt, K)
  const teklifZu = useGeriKapat(teklifModal, () => { setTeklifModal(false); setTeklifHata('') }, { escape: true })
  const reportZu = useGeriKapat(showReport, () => { setShowReport(false); setReportHata('') }, { escape: true })
  const teklifRef = useRef<HTMLDivElement>(null)
  const reportRef = useRef<HTMLDivElement>(null)
  const [reportType, setReportType] = useState('')
  const [reportDesc, setReportDesc] = useState('')
  const [reportSent, setReportSent] = useState(false)
  const [reportHata, setReportHata] = useState('')
  // E2E 1: Meldungen im Fenster statt alert() (Teklif im Sheet, Takip/Sil als Hinweis unten)
  const [teklifHata, setTeklifHata] = useState('')
  const [islemHata, setIslemHata] = useState('')
  useEffect(() => { if (!islemHata) return; const zt = setTimeout(() => setIslemHata(''), 5000); return () => clearTimeout(zt) }, [islemHata])
  // Galerie: Fotos und optionales Video kommen aus derselben Detail-Antwort,
  // die weiter unten ohnehin geholt wird — keine zusaetzliche Anfrage.
  // poster/isleniyor/hata: Medya Motoru (v1.28) — Video wird asynchron umgerechnet.
  const [medien, setMedien] = useState<{ fotos: string[]; video: string | null; poster?: string | null; isleniyor?: boolean; hata?: string | null }>({ fotos: [], video: null })
  const [aktiv, setAktiv] = useState(0)
  const [lightbox, setLightbox] = useState(false)
  // Lightbox mit eigenem History-Eintrag (K, v1.30): Zurück schließt sie
  const lightboxZu = useGeriKapat(lightbox, () => setLightbox(false))

  // Stationen der Galerie: erst die Fotos, dann das Video (es gibt hoechstens
  // eines). Solange die Detail-Antwort unterwegs ist, steht das Titelbild aus
  // der Liste da, damit kein leerer Rahmen entsteht.
  //
  // Das stand frueher in einer sofort ausgefuehrten Funktion mitten im JSX.
  // Dort war es aus einem useEffect (Tastatur) und aus einem ausserhalb
  // gerenderten Modal nicht erreichbar — deshalb jetzt auf Komponentenebene.
  const stationen = useMemo(() => {
    const fotos = medien.fotos.length ? medien.fotos : (listing.image ? [listing.image] : [])
    return [
      ...fotos.map((u) => ({ art: 'foto' as const, url: u })),
      ...(medien.video ? [{ art: 'video' as const, url: medien.video }] : []),
      // Video noch in der Engine: eigene Station „Medya işleniyor…" statt eines kaputten Players.
      ...(!medien.video && medien.isleniyor ? [{ art: 'isleniyor' as const, url: '#medya-isleniyor' }] : []),
    ]
  }, [medien, listing.image])

  const i = Math.min(aktiv, Math.max(0, stationen.length - 1))
  const jetzt = stationen[i]
  // Vom GEKLAMMERTEN Index aus weiterzaehlen, nicht vom rohen `aktiv`: liefert
  // die Detail-Antwort weniger Stationen als vorher, stuende `aktiv` sonst
  // ausserhalb und der Pfeil spraenge von einer unsichtbaren Position aus.
  const springe = useCallback(
    (d: number) => setAktiv(() => {
      if (!stationen.length) return 0
      const jetztIdx = Math.min(aktiv, stationen.length - 1)
      return (jetztIdx + d + stationen.length) % stationen.length
    }),
    [aktiv, stationen.length]
  )

  // Tastatur — nur solange die Lightbox offen ist, damit die Pfeiltasten sonst
  // das normale Scrollen nicht stoeren.
  useEffect(() => {
    if (!lightbox) return
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') lightboxZu()
      else if (e.key === 'ArrowLeft') springe(-1)
      else if (e.key === 'ArrowRight') springe(1)
    }
    document.addEventListener('keydown', taste)
    return () => document.removeEventListener('keydown', taste)
  }, [lightbox, springe])

  // Hintergrund nicht mitscrollen lassen, solange die Lightbox offen ist.
  useEffect(() => {
    if (!lightbox) return
    const vorher = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = vorher }
  }, [lightbox])

  // Wischen auf dem Telefon. Es gibt im Projekt noch keine Geste, deshalb
  // bewusst schlicht: nur die waagerechte Strecke zaehlt, und erst ab 50 px.
  const wischStart = useRef<{ x: number; y: number } | null>(null)
  const wischAnfang = (e: React.TouchEvent) => {
    const tp = e.touches[0]
    wischStart.current = { x: tp.clientX, y: tp.clientY }
  }
  const wischEnde = (e: React.TouchEvent) => {
    const a = wischStart.current
    wischStart.current = null
    if (!a) return
    const tp = e.changedTouches[0]
    const dx = tp.clientX - a.x
    const dy = tp.clientY - a.y
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return
    springe(dx < 0 ? 1 : -1)
  }

  useEffect(() => {
    let active = true
    setIsOwner(false)
    setSellerAvatar(null)
    setIlanNo(null)
    setKurumsal(null)
    setSaticiBilgi({ no: null, kayit: null })
    setOzellikler([])
    setTcDogrulandi(false)
    setDurumEtiket(null)
    setEk(null)
    setMedien({ fotos: [], video: null })
    setAktiv(0)
    setYok(false)
    setCokIstek(false)
    if (!listing?.id) return
    // Ueber den Client `ve`, NICHT ueber rohes fetch: die API kennt keinen
    // Cookie-Pfad, `credentials:'include'` schickt also keinen Token mit. Ohne
    // Authorization-Header greift die Eigentuemer-Ausnahme der Detail-Route
    // nicht — der Eigentuemer bekaeme fuer sein eigenes zurueckgezogenes
    // Inserat 404 und damit weder Düzenle noch Sil zu sehen.
    ve.get<any>(`/ilanlar/${listing.id}`)
      .then((data: any) => {
        if (!active || !data) return
        setSellerAvatar(data.avatar_url || null)
        setTcDogrulandi(data.satici_tc_dogrulandi === true)
        setIlanNo(data.ilan_no || null)
        setAciklamaDetay(typeof data.aciklama === 'string' ? data.aciklama : '')
        setKurumsal({ hesap_tipi: data.hesap_tipi, firma_adi: data.firma_adi, kayitli: data.satici_kayitli_satici === true, tcDurumu: data.satici_tc_durumu || null })
        setSaticiBilgi({ no: data.satici_musteri_no || null, kayit: data.satici_kayit_tarihi || null })
        setSaticiPuan({
          satici: { ort: Number(data.satici_puan_ort) || 0, say: Number(data.satici_puan_say) || 0 },
          alici: { ort: Number(data.alici_puan_ort) || 0, say: Number(data.alici_puan_say) || 0 },
        })
        setOzellikler(Array.isArray(data.ozellikler) ? data.ozellikler : [])
        setDurumEtiket(data.durum_etiket || null)
        setEk({
          pazarlik: data.pazarlik === true,
          teklifeAcik: data.teklife_acik !== false,
          ilanDurum: String(data.ilan_durum || ''),
          stok: Number(data.stok_adet ?? 1), satilan: Number(data.satilan_adet ?? 0),   // Fix 35
          eldenTeslim: data.elden_teslim !== false,
          kargoVar: data.kargo_var !== false,
          tcKayitli: data.satici_tc_kayitli === true,
          aktifIlan: Number(data.satici_aktif_ilan) || 0,
          anaSlug: String(data.ana_kategori_slug || ''),
          kategoriYolu: String(data.kategori_yolu || '').split(' › ').filter(Boolean).map((x) => tk(x)).join(' › '),
          kiralikArac: data.kiralik_arac === true,
          telefon: data.satici_telefon || null,
          durumKod: String(data.durum || ''),
          ornek: data.ornek_vitrin === true,   // Fix 31 (Punkt 5): Örnek nur über ornek_vitrin
          ornekVitrin: data.ornek_vitrin === true,
        })
        setSellerUuid(data.satici_uuid || (data.user_id != null ? String(data.user_id) : null))
        setIlanNumId(data.id != null ? Number(data.id) : null)
        // sira kommt sortiert aus der API; ana_foto nach vorn, falls doch nicht.
        const fotos = (Array.isArray(data.fotograflar) ? data.fotograflar : [])
          .slice()
          .sort((a: any, b: any) => (b.ana_foto ? 1 : 0) - (a.ana_foto ? 1 : 0) || (a.sira ?? 0) - (b.sira ?? 0))
          .map((f: any) => f.url)
          .filter(Boolean)
        setMedien({ fotos, video: data.video_url || null, poster: data.video_poster_url || null,
          isleniyor: data.video_durum === 'isleniyor', hata: data.video_durum === 'hata' ? (data.video_hata || 'Video işlenemedi.') : null })
        if (user) setIsOwner(data.satici_id === user.id || data.user_id === user.id)
      })
      // Paket P3: Antwort der API mit Fehler (404 u. a.) → nicht gefunden; Netzfehler (TypeError) und
      // abgelaufene Sitzung ändern nichts an der Ansicht.
      .catch((e: unknown) => {
        if (!active) return
        if (cokIstekMi(e)) { setCokIstek(true); return }
        if (!(e instanceof TypeError) && (e as Error)?.message !== 'Unauthorized') setYok(true)
      })
    return () => { active = false }
  }, [user, listing?.id, yenidenDene])

  // Fix 27 (Punkt 1): Bildirim/Push „Süper İlan süren …“ auf ein İlan, das nicht (mehr) yayında ist →
  // SuperSahipKutu erscheint nicht; dem Besitzer kurz sagen, warum. Bei aktivem İlan übernimmt SuperSahipKutu.
  useEffect(() => {
    if (!ek || !user || !listing?.id) return
    if (isOwner && ek.ilanDurum === 'aktif') return
    if (!superUzatAl(listing.id)) return
    if (isOwner) window.dispatchEvent(new CustomEvent('kapbeni:toast', { detail: { metin: t('Bu ilan yayında değil. Süper İlan yalnızca yayındaki ilanlar için kullanılabilir.'), art: 'hata' } }))   // Fix 31: kein grüner Haken
  }, [ek, isOwner, user, listing?.id])

  // „Medya işleniyor…“ aktualisiert sich selbst: solange die Engine am Video rechnet,
  // alle 5 s nachfragen (hoechstens 3 min). Vorher musste der Nutzer neu laden
  // (Backlog Medien, E2E-Test v1.33.5). `?medya=1` zaehlt keinen Seitenaufruf.
  useEffect(() => {
    if (!medien.isleniyor || !listing?.id) return
    let active = true
    let n = 0
    const iv = setInterval(() => {
      if (++n > 36) { clearInterval(iv); return }
      ve.get<any>(`/ilanlar/${listing.id}?medya=1`)
        .then((data: any) => {
          if (!active || !data || data.video_durum === 'isleniyor') return
          setMedien((m) => ({ ...m, video: data.video_url || null, poster: data.video_poster_url || null, isleniyor: false,
            hata: data.video_durum === 'hata' ? (data.video_hata || 'Video işlenemedi.') : null }))
        })
        .catch(() => {})
    }, 5000)
    return () => { active = false; clearInterval(iv) }
  }, [medien.isleniyor, listing?.id])

  // overnight5: Görüntülenme sayacı (öffentlich) + Takip durumu (Token-Auth über ve)
  useEffect(() => {
    if (!ilanNumId) return
    fetch(`/api/ilanlar/${ilanNumId}/view`, { method: 'POST' }).catch(() => {})
    if (!user) { setTakip(false); return }
    let active = true
    ve.get<{ takip: boolean; sayi: number }>(`/ilanlar/${ilanNumId}/takip`)
      .then((d) => { if (active && d) { setTakip(!!d.takip); setTakipSayisi(d.sayi || 0) } })
      .catch(() => {})
    return () => { active = false }
  }, [ilanNumId, user])

  const handleTakip = async () => {
    if (!ilanNumId || !user) return
    try {
      const d = await ve.post<{ takip: boolean }>(`/ilanlar/${ilanNumId}/takip`)
      setTakip(!!d.takip)
      setTakipSayisi((p) => (d.takip ? p + 1 : Math.max(0, p - 1)))
    } catch (err: any) {
      if (kimlikGerekliHatasi(err)) return // Hinweis-Fenster statt Fehlertext
      setIslemHata(err?.message && err.message !== 'Unauthorized' ? err.message : t('İşlem tamamlanamadı. Lütfen tekrar deneyin.'))
    }
  }

  const teklifGecmisiYukle = () => {
    if (!user) return
    ve.get<any[]>(`/teklifler?rol=alici&ilan_uuid=${listing.id}`)
      .then((d) => setTeklifGecmisi(Array.isArray(d) ? d : []))
      .catch(() => setTeklifGecmisi([]))
  }

  // Fix 8a (E8): Stand des eigenen letzten Teklif laden (auch nach Neuladen) und beim Zurückkehren
  // in den Tab/bei neuen Benachrichtigungen auffrischen – vorher blieb „Teklifin iletildi…“ stehen,
  // obwohl der Verkäufer längst abgelehnt hatte.
  useEffect(() => {
    if (!user || !listing?.id) return
    let aktiv = true
    const laden = () => {
      ve.get<any[]>(`/teklifler?rol=alici&ilan_uuid=${listing.id}`)
        .then((d) => { if (aktiv) setTeklifGecmisi(Array.isArray(d) ? d : []) })
        .catch(() => {})
    }
    laden()
    const sichtbar = () => { if (document.visibilityState === 'visible') laden() }
    window.addEventListener('focus', laden)
    window.addEventListener(BILDIRIM_YENILE, laden)
    document.addEventListener('visibilitychange', sichtbar)
    return () => {
      aktiv = false
      window.removeEventListener('focus', laden)
      window.removeEventListener(BILDIRIM_YENILE, laden)
      document.removeEventListener('visibilitychange', sichtbar)
    }
  }, [user, listing?.id])

  // overnight6 Phase 3c: Teklif gönder (echtes Backend erwartet ilan_uuid = listing.id, Token-Auth über ve)
  const handleTeklifGonder = async () => {
    if (!teklifFiyat || parseFloat(teklifFiyat) <= 0) return
    setTeklifHata('')
    try {
      await ve.post('/teklifler', {
        ilan_uuid: listing.id,
        teklif_fiyat: parseFloat(teklifFiyat),
        mesaj: teklifMesaj,
      })
      setTeklifGonderildi(true)
      setTeklifOk(true)
      teklifGecmisiYukle()
      // E2E-1 F23: Bestätigung bleibt auch nach dem Schließen sichtbar (Meldung unten + Hinweis am Knopf)
      setTimeout(() => {
        teklifZu(); setTeklifGonderildi(false); setTeklifFiyat(''); setTeklifMesaj('')
        window.dispatchEvent(new CustomEvent('kapbeni:toast', { detail: t('Teklifin iletildi') }))
      }, 1800)
    } catch (err: any) {
      setTeklifHata(err?.message && err.message !== 'Unauthorized' ? err.message : t('Teklif gönderilemedi. Lütfen tekrar deneyin.'))
    }
  }

  const [loeschFrage, setLoeschFrage] = useState(false)

  const handleDelete = async () => {
    // Bestaetigung laeuft ueber OnayModal, nicht ueber window.confirm() —
    // siehe components/OnayModal.tsx.
    setIsDeleting(true)
    try {
      await ve.del(`/ilanlar/${listing.id}`)
      invalidateKategoriAgac()   // Kategorie-Zaehler nach dem Loeschen auffrischen
      // onDeleted nimmt das Inserat aus der Liste und geht zurueck. Frueher
      // lief nur onBack() — die Startseite laedt ihre Liste aber nicht neu,
      // das geloeschte Inserat stand danach weiter da und das Loeschen sah
      // wirkungslos aus.
      if (onDeleted) onDeleted(listing.id)
      else onBack()
    } catch (err: any) {
      // Die API schreibt den Grund nach `hata`; der Client liest ihn seit dem
      // Fix in api/index.ts auch aus, statt immer 'Hata oluştu' zu melden.
      setLoeschFrage(false)
      setIslemHata(err?.message === 'Unauthorized'
        ? t('Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.')
        : (err?.message || t('İlan silinemedi. Lütfen tekrar deneyin.')))
      setIsDeleting(false)
    }
  }

  const handleReport = async () => {
    if (!reportType) return
    try {
      await ve.post('/sikayet', {
        ilan_uuid: listing.id,
        sikayet_tipi: reportType,
        aciklama: reportDesc,
      })
      setReportSent(true); setReportHata('')
    } catch (err: any) {
      // Statt Browser-alert: Meldung im Fenster (z. B. „Bu ilanı zaten şikayet ettiniz“ vom Server)
      setReportHata(err?.message && err.message !== 'Unauthorized' ? err.message : t('Şikayet gönderilemedi. Lütfen tekrar deneyin.'))
    }
  }

  // Preis mit Einheit (Kiralama: /gün, /hafta, /ay · Fabrika Satışı: / adet …)
  const ozMap = Object.fromEntries(ozellikler.map((o) => [o.alan_adi, o.deger]))
  const birim = listing.price ? t(fiyatBirimiEk(ozMap)) : ''
  const sayiGoster = (o: { tip?: string; deger: string }) => {
    if (o.tip !== 'sayi') return tk(o.deger) // Auswahlwerte übersetzt, Freitext/Marken bleiben wie eingegeben
    const n = Number(String(o.deger).replace(/[.\s]/g, ''))
    return Number.isFinite(n) ? n.toLocaleString(yerel()) : o.deger
  }
  const kurumsalMi = kurumsal?.hesap_tipi === 'kurumsal'
  // Kiralama (und „Kiralık Araçlar“ unter Araba, ohne Umleitung): fester Preis, kein Teklif,
  // keine Buchung — Details klären ilan sahibi und Interessent in Mesajlar (Punkte 5, 7).
  const kiraArt = !!ek && (ek.anaSlug === 'kiralama' || ek.kiralikArac)
  // Teklif nur bei „Pazarlık payı var“ und aktivem İlan (Punkt 8; die API prüft dasselbe)
  const teklifMoeglich = !!ek && ek.pazarlik && ek.teklifeAcik && ek.ilanDurum === 'aktif' && !kiraArt
  const satildi = ek?.ilanDurum === 'satildi'
  const adetText = ek && !satildi ? stokText(ek.stok, ek.satilan) : ''   // Fix 35
  // Fix 29: Örnek-Vitrin – kein Mesaj/Teklif/Kauf/Takip, kein Kimlik-Häkchen, kein Puan; Hinweis „Sen de ilan ver!“
  const ornekV = !!ek?.ornekVitrin || !!listing.ornekVitrin
  const turEtiket = ek && listing.price ? t(fiyatTuru(ek.pazarlik && !kiraArt)) : ''
  // Teslim şekli nur bei Waren (nicht Emlak/Kiralama)
  const teslimText = ek && ek.anaSlug && !kiraArt && ek.anaSlug !== 'emlak'
    ? [ek.eldenTeslim && t('Elden teslim'), ek.kargoVar && t('Kargo ile gönderim')].filter(Boolean).join(' · ')
    : ''
  const digerIlan = ek ? Math.max(0, ek.aktifIlan - (ek.ilanDurum === 'aktif' ? 1 : 0)) : 0
  const saticiAdi = (kurumsalMi && kurumsal?.firma_adi) || listing.sellerName

  if (cokIstek) return <BulunamadiSayfa tur="cok_istek" onAnasayfa={onAnasayfa || onBack} onKesfet={onKesfet || onBack} onTekrar={() => setYenidenDene((n) => n + 1)} />
  if (yok) return <BulunamadiSayfa tur="ilan" onAnasayfa={onAnasayfa || onBack} onKesfet={onKesfet || onBack} />

  return (
    <div className="kb-det">
      {/* Kopfzeile: Zurück, Aktionen */}
      <div className="kb-det-top">
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onBack}>
          <i className="ti ti-chevron-left" /> {t('Geri')}
        </button>
        <div className="kb-det-act">
          <PaylasMenu ilanId={listing.id} baslik={listing.title} fiyat={listing.price} />
          {/* Fix 31 (Punkt 6): Örnek-İlan ohne Favori (nicht im Verkauf); „İlanı şikayet et“ bleibt immer möglich */}
          {!ornekV && (
          <button type="button" className={`kb-iconbtn${listing.isFavorite ? ' on' : ''}`} aria-pressed={!!listing.isFavorite}
            aria-label={listing.isFavorite ? t('Favorilerden çıkar') : t('Favorilere ekle')} onClick={(e) => onToggleFavorite(listing.id, e)} data-testid="det-favori">
            <i className={`ti ${listing.isFavorite ? 'ti-heart-filled' : 'ti-heart'}`} />
          </button>
          )}
          {isOwner && onEdit && (
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => onEdit(listing.id)}>
              <i className="ti ti-pencil" /> {t('Düzenle')}
            </button>
          )}
          {isOwner && (
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm kb-det-sil" onClick={() => setLoeschFrage(true)} disabled={isDeleting}>
              <i className="ti ti-trash" /> {t('Sil')}
            </button>
          )}
        </div>
      </div>

      <div className="kb-det-grid">
        {/* Links: Galerie, Açıklama, Özellikler, Konum */}
        <div className="kb-det-l">
          <div className={`kb-det-gal${jetzt?.art === 'foto' ? ' zoom' : ''}`} onTouchStart={wischAnfang} onTouchEnd={wischEnde}>
            {jetzt?.art === 'isleniyor' ? (
              <MedyaIsleniyor />
            ) : jetzt?.art === 'video' ? (
              <video src={jetzt.url} poster={medien.poster || undefined} preload="metadata" controls playsInline />
            ) : (
              // Nur Fotos öffnen die Lightbox; beim Video kollidierte der Klick mit den Bedienelementen.
              <img alt={listing.title} src={jetzt?.url || listing.image} referrerPolicy="no-referrer" onClick={() => setLightbox(true)} onLoad={hochformatMarkieren} />
            )}
            {(durumEtiket || listing.condition) && <span className={`kb-badge${durumSinifi(ek?.durumKod || listing.durumKod)}`}>{t(durumEtiket || listing.condition)}</span>}
            {(ek?.ornek || listing.ornek) && <span className="kb-badge orn">{t('Örnek')}</span>}
            {stationen.length > 1 && (
              <>
                <button type="button" className="kb-det-pf l" aria-label={t('Önceki')} onClick={() => springe(-1)}><i className="ti ti-chevron-left" /></button>
                <button type="button" className="kb-det-pf r" aria-label={t('Sonraki')} onClick={() => springe(1)}><i className="ti ti-chevron-right" /></button>
                <span className="kb-det-z" dir="ltr">{/* Fix 8a (E9a): in AR nicht „2/1“ */}<bdi dir="ltr">{i + 1} / {stationen.length}</bdi></span>
              </>
            )}
            {jetzt?.art === 'foto' && (
              <button type="button" className="kb-det-lupe" aria-label={t('Büyüt')} onClick={() => setLightbox(true)}><i className="ti ti-arrows-maximize" /></button>
            )}
          </div>

          {stationen.length > 1 && (
            <div className="kb-det-th">
              {stationen.map((st, idx) => (
                <button key={st.url + idx} type="button" className={idx === i ? 'on' : ''} onClick={() => setAktiv(idx)}
                  aria-label={st.art === 'video' ? t('Video') : t('Fotoğraf {n}', { n: idx + 1 })}>
                  {st.art === 'isleniyor' ? <MedyaIsleniyor klein />
                    : st.art === 'video' ? (
                      <span className="vid">
                        {medien.poster && <img src={medien.poster} alt="" />}
                        <i className="ti ti-player-play-filled" />
                      </span>
                    ) : <IlanResim url={st.url} sizes="72px" />}
                </button>
              ))}
            </div>
          )}

          {medien.hata && isOwner && (
            <div className="kb-det-hata">
              <i className="ti ti-alert-triangle" />
              <span><b>{t('Video işlenemedi.')}</b> {t(medien.hata)} {t('İlanınız videosuz yayında; düzenleyerek yeni bir video yükleyebilirsiniz.')}</span>
            </div>
          )}

          <div className="kb-det-card">
            <h2>{t('Açıklama')}</h2>
            <p className="kb-det-aciklama" dir="auto">{listing.description || aciklamaDetay || t('Satıcı açıklama eklememiş.')}</p>
          </div>

          <div className="kb-det-card">
            <h2>{t('Özellikler')}</h2>
            <div className="kb-kv">
              {(durumEtiket || listing.condition) && <div>{t('Durum')}<b>{t(durumEtiket || listing.condition)}</b></div>}
              {ozellikler.map((o) => <div key={o.tanim_id}>{tk(o.etiket)}<b>{sayiGoster(o)}</b></div>)}
              {adetText && <div>{t('Mevcut adet')}<b>{adetText}</b></div>}
              {turEtiket && <div>{t('Fiyat türü')}<b>{turEtiket}</b></div>}
              {teslimText && <div>{t('Teslim şekli')}<b>{teslimText}</b></div>}
              {(ek?.kategoriYolu || listing.category) && <div>{t('Kategori')}<b>{ek?.kategoriYolu || listing.category}</b></div>}
              {listing.date && <div>{t('İlan tarihi')}<b>{listing.date}</b></div>}
              {ilanNo && <div>{t('İlan no')}<b><bdi dir="ltr">#{ilanNo}</bdi></b></div>}
            </div>
          </div>

          {listing.location && (
            <div className="kb-det-card kb-det-konum">
              <span className="kb-det-pin"><i className="ti ti-map-pin" /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ margin: 0 }}>{t('Konum')}</h2>
                <p>{listing.location}</p>
              </div>
              {/* Bewusst keine eingebettete Karte (kein Drittanbieter-Request beim Seitenaufruf) */}
              <a className="kb-btn kb-btn-ghost kb-btn-sm" href={`https://www.google.com/maps/search/${encodeURIComponent(listing.location)}`} target="_blank" rel="noopener noreferrer">
                <i className="ti ti-map-2" /> {t('Haritada gör')}
              </a>
            </div>
          )}
        </div>

        {/* Rechts: Titel, Preis, Aktionen, Satıcı */}
        <aside className="kb-det-r">
          <div className="kb-det-card kb-det-kopf">
            {listing.category && <span className="kb-eyebrow">{listing.category}</span>}
            <h1 dir="auto">{listing.title}</h1>
            <div className="kb-det-fiyat">{formatFiyat(listing.price)}{birim && <small className="kb-birim">{birim}</small>}</div>
            {ornekV ? (
              <div className="kb-ornek-kutu" role="note" data-testid="ornek-kutu">
                <p><i className="ti ti-flask" /> {t('Bu bir örnek ilandır. Sen de ilan ver!')}</p>
                <span className="kb-det-ornek" style={{ margin: 0 }}>{t('Örnek ilanlar sitenin görünümünü gösterir; satışta değildir. Mesaj, teklif ve satın alma kapalıdır.')}</span>
                {onOpenSell && (
                  <button type="button" className="kb-btn kb-btn-red" onClick={() => onOpenSell()} data-testid="ornek-ilan-ver">
                    <i className="ti ti-plus" /> {t('İlan ver')}
                  </button>
                )}
              </div>
            ) : (ek?.ornek || listing.ornek) && (
              <p className="kb-det-ornek" role="note"><i className="ti ti-flask" /> {t('Örnek ilan: sitenin görünümünü göstermek için eklenmiş test verisidir, satışta değildir.')}</p>
            )}
            {adetText && <p className="kb-det-adet" data-testid="det-adet"><i className="ti ti-stack-2" aria-hidden="true" /> {adetText}</p>}
            {(turEtiket || satildi) && (
              <div className="kb-det-ft">
                {satildi && <span className="kb-det-tag kur">{t('Satıldı')}</span>}
                {turEtiket && <span className={`kb-det-tag${ek?.pazarlik && !kiraArt ? ' vhb' : ''}`}><i className={`ti ${ek?.pazarlik && !kiraArt ? 'ti-arrows-exchange' : 'ti-lock'}`} /> {turEtiket}</span>}
              </div>
            )}
            <div className="kb-det-meta">
              {listing.location && <span><i className="ti ti-map-pin" />{listing.location}</span>}
              {listing.date && <span><i className="ti ti-clock" />{listing.date}</span>}
            </div>
            {/* Sitzung 21: Besitzer einer yayındaki İlan – Kasten „İlanını öne çıkar“ */}
            {isOwner && ek?.ilanDurum === 'aktif' && <SuperSahipKutu ilanId={listing.id} ilanNumId={ilanNumId} />}

            {/* Fix 29 (Punkt 12): Frage „Ürününü sattın mı? / Ürünü aldın mı?“ – solange offen */}
            {user && !ornekV && ek?.ilanDurum === 'aktif' && (
              <SatildiSoruKutu ilanUuid={String(listing.id)} cokAdet={(ek?.stok ?? 1) > 1} onDegisti={(d, stok) => {
                if (d === 'stok_dustu') setEk((e) => (e ? { ...e, stok: stok ?? e.stok - 1, satilan: e.satilan + 1 } : e))
                if (d === 'satildi' || d === 'zaten_satildi') setEk((e) => (e ? { ...e, ilanDurum: 'satildi' } : e))
              }} />
            )}
            {/* Fix 29 (Punkt 9): verkauft – keine neue Nachricht, kein Teklif, kein Kauf */}
            {!isOwner && satildi && !ornekV && (
              <p className="kb-satildi-kutu" role="note" data-testid="satildi-kutu"><i className="ti ti-circle-check" />
                <span>{t('Bu ürün satıldı. Satıcıya bu ilan için yeni mesaj veya teklif gönderilemez. Önceki mesajlaşmalarına Mesajlar bölümünden ulaşabilirsin.')}</span></p>
            )}
            {!isOwner && !ornekV && !satildi && (
              <div className={`kb-det-knopf${teklifMoeglich ? '' : ' tek'}`}>
                <button type="button" className="kb-btn kb-btn-red" onClick={() => onStartChat(listing)}>
                  <i className="ti ti-message-circle" /> {t('Mesaj gönder')}
                </button>
                {teklifMoeglich && (
                  <button type="button" className="kb-btn kb-btn-ghost"
                    onClick={() => { if (!user) { onStartChat(listing); return } setTeklifGecmisi([]); setTeklifModal(true); teklifGecmisiYukle() }}>
                    <i className="ti ti-tag" /> {t('Teklif ver')}
                  </button>
                )}
              </div>
            )}
            {/* Fix 8a (E8): Hinweis nach dem Stand des letzten eigenen Teklif statt immer „iletildi“ */}
            {!isOwner && !ornekV && (() => {
              const son = teklifGecmisi[0]
              const st = son ? String(son.status || '') : (teklifOk ? 'bekliyor' : '')
              if (!st) return null
              if (st === 'bekliyor') return <p className="kb-det-hint" role="status"><i className="ti ti-check" aria-hidden="true" /> {t('Teklifin iletildi. Durumunu Hesabım › Tekliflerim bölümünde görebilirsin.')}</p>
              if (st === 'karsi') return <p className="kb-det-hint" role="status"><i className="ti ti-arrows-exchange" aria-hidden="true" /> {t('Satıcı karşı teklif verdi: {fiyat}. Hesabım › Tekliflerim bölümünden kabul edebilir veya reddedebilirsin.', { fiyat: formatFiyat(Number(son?.karsi_fiyat) || 0) })}</p>
              if (st === 'kabul') return <p className="kb-det-hint" role="status"><i className="ti ti-circle-check" aria-hidden="true" /> {t('Teklifin kabul edildi. Ayrıntıları satıcıyla mesajlaşarak konuşabilirsin.')}</p>
              if (st === 'reddedildi') return <p className="kb-det-hint" role="status"><i className="ti ti-info-circle" aria-hidden="true" /> {teklifMoeglich ? t('Teklifin kabul edilmedi. İstersen yeni bir teklif verebilirsin.') : t('Teklifin kabul edilmedi.')}</p>
              if (st === 'suresi_doldu' || st === 'suresi-doldu') return <p className="kb-det-hint" role="status"><i className="ti ti-clock" aria-hidden="true" /> {teklifMoeglich ? t('Teklifinin süresi doldu. İstersen yeni bir teklif verebilirsin.') : t('Teklifinin süresi doldu.')}</p>
              return null
            })()}
            {!isOwner && ek && !satildi && !ornekV && (kiraArt
              ? <p className="kb-det-hint">{t('Fiyat, tarih ve teslim detaylarını ilan sahibiyle Mesajlar üzerinden konuşun.')}</p>
              : !ek.pazarlik && listing.price > 0 && <p className="kb-det-hint">{t('Sabit fiyatlı ilan: teklif verilemez. Sorularını ilan sahibine Mesajlar üzerinden iletebilirsin.')}</p>)}
            {user && !isOwner && ilanNumId && !ornekV && (!satildi || takip) && (
              <button type="button" className={`kb-det-takip${takip ? ' on' : ''}`} onClick={handleTakip} aria-pressed={takip}>
                <i className={`ti ${takip ? 'ti-bell-ringing' : 'ti-bell'}`} />
                {takip ? t('Takip ediliyor') : t('İlanı takip et')}{takipSayisi > 0 ? ` · ${takipSayisi}` : ''}
              </button>
            )}
          </div>

          <div className="kb-det-card">
            <div className="kb-det-satici">
              <span className="av">{sellerAvatar ? <img src={sellerAvatar} alt="" /> : (saticiAdi || '?').charAt(0)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* Fix 9 (G10): Nutzername/Firmenname als eigene Richtungseinheit (bdi = dir auto, lib/bidi.ts) – in AR stand
                    der Punkt von „Ltd. Şti.“ sonst am falschen Ende */}
                {/* Fix 11 (G6): Name führt zum Satıcı-Profil/Mağaza – auch für den Eigentümer (eigene Mağaza) */}
                {sellerUuid && onViewSeller
                  ? <b><button type="button" className="kb-lnk" style={{ font: 'inherit', color: 'inherit', textAlign: 'start' }}
                      onClick={() => onViewSeller(sellerUuid)} data-testid="satici-adi-link"><bdi>{saticiAdi}</bdi></button></b>
                  : <b><bdi>{saticiAdi}</bdi></b>}
                {kurumsalMi && kurumsal?.firma_adi && listing.sellerName && listing.sellerName !== kurumsal.firma_adi && <small><bdi>{listing.sellerName}</bdi></small>}
                {/* Fix 29: Örnek-Vitrin – kein Kimlik-Häkchen, kein Rozet */}
                {!ornekV && <div className="tags">
                  {/* Fix 16: geprüfter Geschäftskunde → nur der grüne Block (GuvenRozeti), kein schwarzer Chip davor */}
                  {!kurumsalDogrulandi(kurumsalMi, kurumsal?.kayitli, tcDogrulandi ? 'dogrulandi' : null) &&
                    <span className={`kb-det-tag${kurumsalMi ? ' kur' : ''}`}>{kurumsalMi ? t('Kurumsal satıcı') : t('Bireysel satıcı')}</span>}
                  {/* G2/G3: grünes Abzeichen mit Tooltip „Üyelik tarihi“, ehrlich abgestuft; „Yeni üye“ < 30 Tage */}
                  <GuvenRozeti kurumsal={kurumsalMi} kayitliSatici={kurumsalMi && kurumsal?.kayitli} kayitTarihi={saticiBilgi.kayit}
                    tcDurumu={tcDogrulandi ? 'dogrulandi' : ek?.tcKayitli ? 'bekliyor' : null} />
                  {tcDogrulandi && <a className="kb-det-how" href="#/kimlik-dogrulama">{t('Nasıl doğrulanır?')}</a>}
                </div>}
                {ornekV && <div className="tags"><span className="kb-det-tag">{t('Örnek satıcı')}</span></div>}
              </div>
            </div>
            {/* Paket B (P4): aufklappbar mit Verteilung, Teilnoten und Kommentaren */}
            {ornekV ? null : saticiPuan && sellerUuid && (saticiPuan.satici?.say || 0) > 0
              ? <div style={{ marginTop: 10 }}><PuanAcilir kullaniciId={sellerUuid} rol="satici" ort={saticiPuan.satici.ort} say={saticiPuan.satici.say} /></div>
              : saticiPuan && <div className="kb-dg-ozet" style={{ marginTop: 10 }}><PuanRoller puan={saticiPuan} /></div>}
            <div className="kb-det-uye">
              <UyelikChip tarih={saticiBilgi.kayit} />
              <MusteriNo no={saticiBilgi.no} />
            </div>
            <div className="kb-det-sbtn">
              {sellerUuid && onViewSeller && !isOwner && (
                <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => onViewSeller(sellerUuid)}>
                  <i className="ti ti-user" /> {digerIlan > 0 ? t('Satıcının diğer ilanları ({n})', { n: digerIlan }) : t('Satıcı profili')}
                </button>
              )}
              {sellerUuid && onViewSeller && isOwner && (
                <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => onViewSeller(sellerUuid)} data-testid="kendi-magaza">
                  <i className={`ti ${kurumsalMi ? 'ti-building-store' : 'ti-user'}`} /> {kurumsalMi ? t('Mağazamı gör') : t('Profilimi gör')}
                </button>
              )}
              {/* Sammelliste 2, Punkt 10: Nummer nur, wenn der Verkäufer „Telefonla aranmak istiyorum“ gewählt hat; Anruf mit einem Tipp */}
              {!isOwner && !ornekV && ek?.telefon && (showPhone ? (
                <a className="kb-btn kb-btn-ghost kb-btn-sm" href={`tel:${ek.telefon}`} data-testid="satici-ara">
                  <i className="ti ti-phone-call" /> {telefonGoster(ek.telefon)}
                </a>
              ) : (
                <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setShowPhone(true)}>
                  <i className="ti ti-phone" /> {t('Numarayı göster')}
                </button>
              ))}
            </div>
          </div>

          {/* Neutraler Hinweis: Kap Beni ist nur Plattform (kein Treuhand, keine Zahlung/Lieferung) */}
          <div className="kb-det-not">
            <i className="ti ti-info-circle" />
            <p>{kiraArt
              ? t('Kap Beni yalnızca ilan platformudur ve kiralamaya taraf değildir. Tarih, ödeme ve teslimi ilan sahibi ile kiracı kendi aralarında belirler.')
              : t('Kap Beni yalnızca ilan platformudur. Ödeme ve teslimatı alıcı ile satıcı kendi aralarında yapar; Kap Beni satışa taraf değildir.')}</p>
          </div>

          {!isOwner && (
            // E2E 1: ohne Anmeldung erst das Anmeldefenster (vorher Formular ausfüllen → Browser-alert „gönderilemedi“)
            <button type="button" className="kb-det-sikayet" onClick={() => { if (!user) { onStartChat(listing); return } setShowReport(true) }}>
              <i className="ti ti-flag" /> {t('İlanı şikayet et')}
            </button>
          )}
          <button type="button" className="kb-det-sikayet" onClick={() => { if (!user) { onStartChat(listing); return } setGbVorgabe({ konu: ilanKonu(listing.title, ilanNo), ilan_uuid: String(listing.id) }) }}>
            <i className="ti ti-message-report" /> {t('Geri bildirim gönder')}
          </button>
          <GeriBildirimSheet vorgabe={gbVorgabe} onKapat={() => setGbVorgabe(null)} />
        </aside>
      </div>

      {/* Lightbox – dieselbe Datenquelle wie die Galerie (stationen), per Portal an body */}
      {lightbox && jetzt && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/90 flex flex-col" data-kb-dunkel role="dialog" aria-modal="true" aria-label={t('Fotoğraflar')} onClick={lightboxZu}>
          <div className="flex items-center justify-between px-4 py-3 text-white/90 flex-shrink-0">
            <span className="text-sm font-bold">{stationen.length > 1 ? `${i + 1} / ${stationen.length}` : ''}</span>
            <button onClick={lightboxZu} aria-label={t('Kapat')} className="kb-x">
              <i className="ti ti-x" style={{ fontSize: 20 }} />
            </button>
          </div>
          <div className="flex-1 min-h-0 relative flex items-center justify-center px-2" onClick={(e) => e.stopPropagation()} onTouchStart={wischAnfang} onTouchEnd={wischEnde}>
            {jetzt.art === 'isleniyor' ? (
              <div className="w-64 h-64 rounded-2xl overflow-hidden"><MedyaIsleniyor /></div>
            ) : jetzt.art === 'video' ? (
              <video src={jetzt.url} poster={medien.poster || undefined} controls playsInline autoPlay className="max-w-full max-h-full" />
            ) : (
              <img src={jetzt.url} alt={listing.title} className="w-full h-full object-contain select-none" referrerPolicy="no-referrer" draggable={false} />
            )}
            {stationen.length > 1 && (
              <>
                <button onClick={() => springe(-1)} aria-label={t('Önceki')} className="absolute left-2 md:left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-[var(--red)] hover:bg-[var(--red2)] text-white shadow-[0_4px_14px_rgba(229,57,53,.35)] flex items-center justify-center transition-colors cursor-pointer">
                  <i className="ti ti-chevron-left" style={{ fontSize: 22 }} />
                </button>
                <button onClick={() => springe(1)} aria-label={t('Sonraki')} className="absolute right-2 md:right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-[var(--red)] hover:bg-[var(--red2)] text-white shadow-[0_4px_14px_rgba(229,57,53,.35)] flex items-center justify-center transition-colors cursor-pointer">
                  <i className="ti ti-chevron-right" style={{ fontSize: 22 }} />
                </button>
              </>
            )}
          </div>
          {stationen.length > 1 && (
            <div className="flex gap-2 overflow-x-auto px-4 py-3 flex-shrink-0 justify-start md:justify-center" style={{ scrollbarWidth: 'none' }} onClick={(e) => e.stopPropagation()}>
              {stationen.map((st, idx) => (
                <button key={st.url + idx} onClick={() => setAktiv(idx)} aria-label={st.art === 'video' ? t('Video') : t('Fotoğraf {n}', { n: idx + 1 })}
                  className={`relative w-14 h-14 flex-shrink-0 rounded-xl overflow-hidden border-2 transition-colors cursor-pointer ${idx === i ? 'border-primary' : 'border-white/25 hover:border-white/60'}`}>
                  {st.art === 'isleniyor' ? <MedyaIsleniyor klein />
                    : st.art === 'video' ? (
                      <span className="w-full h-full bg-gray-900 flex items-center justify-center relative">
                        {medien.poster && <img src={medien.poster} alt="" className="absolute inset-0 w-full h-full object-cover opacity-80" />}
                        <i className="ti ti-player-play-filled relative" style={{ color: '#fff', fontSize: 16 }} />
                      </span>
                    ) : <IlanResim url={st.url} sizes="56px" className="w-full h-full object-cover" />}
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body,
      )}

      {islemHata && createPortal(
        <div role="alert" className="kb-hs-hata" style={{ position: 'fixed', left: 16, right: 16, bottom: 88, zIndex: 120, maxWidth: 420, margin: '0 auto' }}>{islemHata}</div>,
        document.body,
      )}

      <OnayModal
        offen={loeschFrage}
        titel={t('İlanı sil')}
        text={t('Bu ilan kalıcı olarak silinecek. Fotoğrafları ve videosu da kaldırılacak. Emin misiniz?')}
        bestaetigen={t('Evet, sil')}
        gefaehrlich
        icon="trash"
        laeuft={isDeleting}
        onBestaetigen={handleDelete}
        onAbbrechen={() => setLoeschFrage(false)}
      />

      {/* E-Fix: Reihe mit den übrigen İlanlar des Verkäufers (nicht beim eigenen İlan) */}
      {onSelectListing && sellerUuid && !isOwner && digerIlan > 0 && (
        <SaticiDigerIlanlar saticiId={sellerUuid} ausser={listing.id} onSelect={onSelectListing} onToggleFavorite={onToggleFavorite}
          onAlle={onViewSeller ? () => onViewSeller(sellerUuid) : undefined} />
      )}

      {/* Benzer İlanlar — Auswahl kommt vom Server, siehe components/BenzerIlanlar.tsx */}
      {onSelectListing && onSelectCategory && listing.id && (
        <BenzerIlanlar ilanId={listing.id} onSelect={onSelectListing} onToggleFavorite={onToggleFavorite} onSelectCategory={onSelectCategory} />
      )}

      {/* Teklif ver — vorhandene API POST /teklifler, Verlauf GET /teklifler?rol=alici&ilan_uuid= */}
      {teklifModal && createPortal(
        <div className="kb-ov" onClick={teklifZu}>
          <div ref={teklifRef} className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Teklif ver')} onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={teklifZu}><i className="ti ti-x" /></button>
            {teklifGonderildi ? (
              <div className="kb-det-ok"><span><i className="ti ti-check" /></span><h3>{t('Teklifin iletildi')}</h3><p>{t('Satıcı cevap verdiğinde bildirim alırsın.')}</p></div>
            ) : (
              <>
                <h3>{t('Teklif ver')}</h3>
                <p className="kb-det-sub"><bdi dir="auto">{listing.title}</bdi> · {t('İlan fiyatı')} {formatFiyat(listing.price)}{birim}</p>
                {teklifGecmisi.length > 0 && (
                  <div className="kb-det-gecmis">
                    <b>{t('Önceki tekliflerin')}</b>
                    {teklifGecmisi.map((tk: any) => {
                      const [renk, arka] = TEKLIF_DURUM_RENK[tk.status] || TEKLIF_DURUM_RENK.bekliyor
                      return (
                        <div key={tk.id}>
                          <span>{formatFiyat(Number(tk.teklif_fiyat))}{tk.karsi_fiyat != null ? ` → ${formatFiyat(Number(tk.karsi_fiyat))}` : ''}</span>
                          <span className="st" style={{ background: arka, color: renk }}>{t(TEKLIF_DURUM_ETIKET[tk.status] || 'Cevap Bekliyor')}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
                <label className="kb-det-lbl" htmlFor="teklif-tutar">{t('Teklif tutarı (₺)')}</label>
                <input id="teklif-tutar" className="kb-inp" inputMode="numeric" value={teklifFiyat}
                  onChange={(e) => setTeklifFiyat(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder={listing.price ? t('ör. {tutar}', { tutar: Math.round(listing.price * 0.9).toLocaleString(yerel()) }) : t('Tutar gir')} />
                <label className="kb-det-lbl" htmlFor="teklif-mesaj">{t('Mesaj')} <span>{t('(isteğe bağlı)')}</span></label>
                <textarea id="teklif-mesaj" dir="auto" className="kb-inp kb-ta" rows={3} value={teklifMesaj} onChange={(e) => setTeklifMesaj(e.target.value)} placeholder={t('Kısa bir not ekleyebilirsin…')} />
                {teklifHata && <p role="alert" className="kb-hs-hata">{teklifHata}</p>}
                <div className="kb-det-mbtn">
                  <button type="button" className="kb-btn kb-btn-ghost" onClick={teklifZu}>{t('Vazgeç')}</button>
                  <button type="button" className={`kb-btn kb-btn-red kb-ileri${teklifFiyat && parseFloat(teklifFiyat) > 0 ? '' : ' eksik'}`} style={{ flex: 1 }}
                    aria-disabled={!(teklifFiyat && parseFloat(teklifFiyat) > 0) || undefined}
                    onClick={(e) => (teklifFiyat && parseFloat(teklifFiyat) > 0 ? handleTeklifGonder() : eksikAlanaGit((e.currentTarget.closest('.kb-sheet') as HTMLElement | null)?.querySelector('input') as HTMLElement | null))}>{t('Teklifi gönder')}</button>
                </div>
              </>
            )}
            <KbMehrHinweis ziel={teklifRef} />
          </div>
        </div>,
        document.body,
      )}

      {/* Şikayet */}
      {showReport && createPortal(
        <div className="kb-ov" onClick={reportZu}>
          <div ref={reportRef} className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('İlanı şikayet et')} onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={reportZu}><i className="ti ti-x" /></button>
            {reportSent ? (
              <div className="kb-det-ok">
                <span><i className="ti ti-check" /></span><h3>{t('Şikayetin alındı')}</h3><p>{t('Ekibimiz en kısa sürede bakacak.')}</p>
                <button type="button" className="kb-btn kb-btn-red" onClick={() => { reportZu(); setReportSent(false); setReportType(''); setReportDesc('') }}>{t('Kapat')}</button>
              </div>
            ) : (
              <>
                <h3>{t('İlanı şikayet et')}</h3>
                <div className="kb-det-radio">
                  {REPORT_TYPES.filter((rt) => rt.v !== 'ticari_satis' || !listing.kurumsal).map((rt) => (
                    <label key={rt.v} className={reportType === rt.v ? 'on' : ''}>
                      <input type="radio" name="report" value={rt.v} checked={reportType === rt.v} onChange={() => setReportType(rt.v)} />
                      <span>{t(rt.l)}</span>
                    </label>
                  ))}
                </div>
                <textarea className="kb-inp kb-ta" rows={3} value={reportDesc} onChange={(e) => setReportDesc(e.target.value)} placeholder={t('Ek açıklama (isteğe bağlı)…')} />
                {reportHata && <p role="alert" className="kb-hs-hata">{reportHata}</p>}
                <div className="kb-det-mbtn">
                  <button type="button" className="kb-btn kb-btn-ghost" onClick={reportZu}>{t('Vazgeç')}</button>
                  <button type="button" className={`kb-btn kb-btn-red kb-ileri${reportType ? '' : ' eksik'}`} style={{ flex: 1 }} aria-disabled={!reportType || undefined}
                    onClick={(e) => (reportType ? handleReport() : eksikAlanaGit((e.currentTarget.closest('.kb-sheet') as HTMLElement | null)?.querySelector('select, [role="radiogroup"], input') as HTMLElement | null))}>{t('Şikayeti gönder')}</button>
                </div>
              </>
            )}
            <KbMehrHinweis ziel={reportRef} />
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
