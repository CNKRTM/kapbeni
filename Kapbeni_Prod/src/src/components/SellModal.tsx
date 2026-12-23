// ════════════════════════════════════════════════════════════════════════════
//  İlan ver – Schritt-Maske (UI A Stufe 3, Vorlage docs/ui_entwurf/entwurf-a-ilan-ver.html)
//  5 Schritte: Kategori → Bilgiler → Fotoğraflar → Fiyat → Kimlik & Yayınla.
//  Ersetzt die lange Maske. Gleiche Endpunkte und Felder wie vorher (POST/PUT
//  /api/ilanlar ueber App.tsx), Felder je Kategorie dynamisch aus
//  GET /api/ilanlar/ozellikler/:id. Gesetzte `vorgabe` = Bearbeiten-Modus.
//  Einzige Pruefung vor dem Veroeffentlichen: geprüfte Kimlik (Paket A, P15 – 06.12.2026): Schritt 5 zeigt
//  den Kimlik-Status + Knopf. Ohne Prüfung speichert der Server das İlan als 'kimlik_bekliyor' (nicht
//  öffentlich) und veröffentlicht es automatisch nach der Prüfung; nach 7 Tagen ohne Prüfung wird es
//  gelöscht (Konto bleibt). App: Knopf startet den Kimlik-Ablauf und kehrt in den Schritt zurück.
//  Web: Hinweis + Download-Link der App. Keine T.C.-Eingabe mehr.
//  Sammelliste 3, Punkt 1 (06.12.2026): In der App zuerst die Wahl „Yapay zekâ desteğiyle“
//  (Foto zuerst → Handy-KI belegt Kategorie, Başlık, Açıklama, Marka/Model vor → prüfen) oder
//  „Kendim seçerim“ (5 Schritte wie bisher). Auf der Website gibt es keine Handy-KI: keine Frage,
//  nur ein Hinweis auf die App im Schritt Kategori.
//  Oberflächentexte über t() (lib/dil.ts), Übersetzungen in src/i18n/<dil>/ilanver.ts.
// ════════════════════════════════════════════════════════════════════════════
import FotoKirp from './kb/FotoKirp'
import ArkaPlanModal, { type ArkaPlanFoto } from './kb/ArkaPlanModal'
import { useEffect, useMemo, useRef, useState } from 'react'
import OnayModal from './OnayModal'
import HukukOverlay from './kb/HukukOverlay'   // Fix 31 (Punkt 8)
import { taslakOku, taslakYaz, taslakSil, taslakDolu, fotolarYaz, fotolarOku, type IlanTaslak } from '../lib/ilanTaslak'
import { Listing, ve, DURUM_SECENEKLERI, DURUM_ETIKET, fiyatTuru } from '../api'
import { useKategoriAgac, dbIdVonSlug, Category, invalidateKategoriAgac } from '../data/kategoriAgac'
import Combobox from './Combobox'
import AdetSec from './kb/AdetSec'
import { firmaOner } from '../lib/firma'
import { useStokMax } from '../lib/stok'   // Fix 35
import IlIlceAlanlari from './IlIlceAlanlari'
import { illerYukle, ilcelerYukle, tuerkischGleich, tuerkischFalten } from '../data/iller'
import { useGeriKapat } from '../lib/geriTusu'
import { KbMehrHinweis } from './kb/KbScrollHint'
import { useAuth } from '../context/AuthContext'
import KatIcon, { KatEtiket } from './kb/KatIcon'
import { bilderVerkleinern } from '../lib/bildVerkleinern'
import { okunurFoto, FotoHatasi } from '../lib/bildFormat'
import { mutlakUrl } from '../lib/app'
import { IlanAsistan, ilanAsistanVar, oneriCikar, base64Oku, FotoOneri, AnalizSonuc, yzEslestir, yzOgren, yzDurum, yzOnayVer, yzBulutTani, yzMetinTani, YzDurum, YzEslesme } from '../lib/ilanAsistan'
import { IST_APP, APP_INDIR_URL, iptalMi } from '../lib/app'
import { kimlikAppBaslat } from '../lib/kimlikAkis'
import { kimlikTamamMi } from '../lib/tcDurum'
import { t, tk, yerel, rtl, aktifDil } from '../lib/dil'
import { superKasseAc, SUPER_MAIL_APP, superBenim, superFiyatlar, superApi, SUPER_DEGISTI } from '../lib/super'
import SuperMailSor from './SuperMailSor'
import { mitWaehrung, wertIsole } from '../lib/bidi'

// Sammelliste 27, P7 (09.12.2026): Suchwörter für die Kategoriesuche der İlan-ver-Maske, die nicht im
// Kategorienamen stehen (Schlüssel = Kategorie-Slug). Nutzerwörter sind Türkisch, deshalb nicht übersetzt.
const KAT_ES_ANLAM: Record<string, string[]> = {
  // E2E4 F9: „gamepad“ fand keine Kategorie (Synonyme fehlten in DB und Liste)
  'konsol-aksesuarlari': ['gamepad', 'oyun kolu', 'joystick', 'kontrolcü', 'kontrolcu', 'controller', 'oyun kumandası', 'oyun kumandasi'],
  'oyun-konsolu': ['playstation', 'ps5', 'ps4', 'xbox', 'nintendo'],
  aydinlatma: ['lamba', 'masa lambası', 'abajur', 'lambader', 'aplik', 'avize', 'spot', 'ampul', 'led şerit'],
  // Fix 11 (N4): Küchen- und Haushaltsgeräte fanden weder „airfryer“ noch „fritöz“
  'elektrikli-ev-aletleri': ['airfryer', 'air fryer', 'fritöz', 'fritoz', 'tost makinesi', 'blender', 'mikser', 'mikrodalga',
    'kettle', 'su ısıtıcı', 'çay makinesi', 'elektrikli süpürge', 'robot süpürge', 'ütü', 'saç kurutma', 'mutfak robotu', 'doğrayıcı'],
  // E2E3 (10.12.2026): „matkap“, „darbeli“, „vidalama“ fanden keine Kategorie (Makita-Akkuschrauber)
  'elektrikli-el-aletleri': ['matkap', 'darbeli', 'vidalama', 'akülü matkap', 'şarjlı matkap', 'tornavida', 'avuç taşlama',
    'spiral', 'dekupaj', 'kırıcı delici', 'hilti', 'zımpara makinesi'],
}

// Grenzen bewusst hier als Konstanten: dieselben Zahlen stehen in
// api/src/routes/ilanlar.js. Weichen sie ab, laeuft der Verkaeufer erst beim
// Absenden in eine Fehlermeldung statt beim Auswaehlen.
const FOTO_MAX = 8
const FOTO_BYTE = 10 * 1024 * 1024
// v1.64: Original darf größer sein, es wird vor dem Hochladen im Browser verkleinert (lib/bildVerkleinern)
const FOTO_ROH_BYTE = 40 * 1024 * 1024
// Cloudflare Free laesst hoechstens 100 MB je Anfrage durch (seit Umzug 03.12.2026).
// Fotos und Video gehen in EINER Anfrage, deshalb zusaetzlich eine Gesamtgrenze.
const VIDEO_BYTE = 90 * 1024 * 1024
const GESAMT_BYTE = 94 * 1024 * 1024   // neue Fotos + Video zusammen, nginx erlaubt 95M
const VIDEO_TYPEN = ['video/mp4', 'video/webm', 'video/quicktime']
const VIDEO_MAX_SN = 60
const BASLIK_MAX = 100
const ACIKLAMA_MAX = 2000

/** Laenge eines gewaehlten Videos ueber HTML5 lesen; NaN, wenn der Browser
 *  das Format nicht kennt (z. B. MOV in Firefox) — dann entscheidet der Server. */
function videoDauer(url: string): Promise<number> {
  return new Promise((fertig) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    const uhr = window.setTimeout(() => fertig(NaN), 8000)
    v.onloadedmetadata = () => { window.clearTimeout(uhr); fertig(v.duration) }
    v.onerror = () => { window.clearTimeout(uhr); fertig(NaN) }
    v.src = url
  })
}

/** Bild in der Maske: Bestandsbild (nur URL) oder neu gewaehlte Datei — EINE Liste (siehe v1.12). */
type Bild =
  | { art: 'bestand'; url: string; id?: number; orijinal?: string | null; bekleyen?: string | null; beyaz?: BeyazFassung; modus?: ApModus }
  | { art: 'neu'; datei: File; vorschau: string; beyaz?: BeyazFassung; modus?: ApModus }
/** Fix 17: auf dem Gerät freigestellte Fassung (weißer Hintergrund), noch nicht gespeichert */
type BeyazFassung = { datei: File; vorschau: string; yerel: boolean }
/** Fix 17: Wahl des Kunden je Foto – „Orijinal arka plan“ oder „Beyaz arka plan“ */
type ApModus = 'orijinal' | 'beyaz'

/** Anfangswerte fuer den Bearbeiten-Modus. Kommt aus GET /api/ilanlar/:uuid. */
export interface IlanVorgabe {
  uuid: string
  baslik: string
  aciklama: string
  fiyat: number | string
  kategoriSlug: string | null
  durum: string            // Code: sifir | yeni_gibi | az_kullanilmis | kullanilmis
  sehir: string
  ilce: string
  fotograflar: string[]    // URLs in Anzeigereihenfolge
  /** Fix 8b (K8): Fotozeilen mit id und ggf. aufbewahrtem Original (für „Arka planı kaldır“) */
  fotoDetay?: { id: number; url: string; orijinal_url?: string | null; arka_plan_bekleyen_url?: string | null }[]
  videoUrl: string | null
  /** Fix-Paket 8a (K6): İlan hat gerade ein aktives bezahltes Süper (API-Feld `super` aus GET /ilanlar/:uuid,
   *  = boost_type='super' AND boost_bitis > now()). Nur dann ist das Video-Feld offen. */
  superAktif?: boolean
  videoSilinme?: string | null
  /** Kategorie-Merkmale { tanim_id: wert } aus GET /api/ilanlar/:uuid */
  ozellikler?: Record<string, string>
  pazarlik?: boolean
  /** Teslim şekli (Stufe A) — nur bei Waren (nicht Emlak/Kiralama) */
  eldenTeslim?: boolean
  kargoVar?: boolean
  /** Fix 35: Stückzahl, nur bei Waren */
  stok?: number
}

/** Was die Maske zusaetzlich zum Listing an App.tsx gibt (Neu anlegen). */
export interface IlanEkstra {
  durum: string
  ozellikler: Record<string, string>
  pazarlik: boolean
  eldenTeslim?: boolean
  kargoVar?: boolean
  /** Fix 35: Stückzahl, nur bei Waren */
  stok?: number
  /** „Farklı ürün“ trotz ähnlicher eigener Anzeige bestätigt */
  farkliUrun?: boolean
}

/** Ein Merkmal-Feld aus GET /api/ilanlar/ozellikler/:kategori_id */
interface OzellikTanim {
  id: number
  alan_adi: string
  etiket: string
  zorunlu: boolean
  tip: 'secim' | 'metin' | 'sayi' | string
  secenekler: string[]
  serbest: boolean
}

/** Was die Maske beim Speichern eines bearbeiteten Inserats zurueckgibt. */
export interface IlanAenderung {
  uuid: string
  baslik: string
  aciklama: string
  fiyat: number
  kategoriSlug: string
  durum: string
  sehir: string
  ilce: string
  /** Vollstaendige Wunschreihenfolge: Bestands-URL oder "#yeni:N". */
  sirala: string[]
  ozellikler: Record<string, string>
  pazarlik: boolean
  eldenTeslim?: boolean
  kargoVar?: boolean
  /** Fix 35: Stückzahl, nur bei Waren */
  stok?: number
  neueDateien: File[]
  video: File | null
  videoEntfernen: boolean
}

interface Props {
  onClose: () => void
  /** Neu anlegen. Gibt die API-Antwort zurueck ({ ilan }) oder wirft mit Grund. */
  onAddListing: (listing: Listing, images?: File[], video?: File | null, ekstra?: IlanEkstra) => Promise<any>
  /** Gesetzt = Bearbeiten-Modus. */
  vorgabe?: IlanVorgabe | null
  /** Muss werfen, wenn das Speichern scheitert — die Maske faengt das ab. */
  onSave?: (aenderung: IlanAenderung) => Promise<void> | void
  /** Darf werfen — die Maske zeigt den Grund dann im Formular. */
  onDelete?: (uuid: string) => Promise<void> | void
  /** Vorwahl einer Kategorie (Slug Ebene 1–3), z. B. aus einer Kategorieseite. */
  kategoriVorwahl?: string | null
  /** Erfolgsbildschirm → „İlanı gör“ */
  onIlanGoster?: (uuid: string) => void
}

/** Alter Code aus der Zeit vor v1.12 -> neuer Code (die DB ist umgeschluesselt). */
const DURUM_ALT: Record<string, string> = { ikinci_el: 'kullanilmis' }
const SCHRITTE = ['Kategori', 'Bilgiler', 'Fotoğraflar', 'Fiyat', 'Yayınla']
/** Diese Merkmale gehoeren in den Schritt „Fiyat“, nicht zu den Bilgiler. */
const PREIS_ALANLAR = new Set(['fiyat_birimi', 'depozito', 'aylik_kira', 'toplu_indirim'])
/** Hauptkategorien ohne Zustand (ilanlar.durum): Immobilien, Vermietung, Fabrikverkauf (eigenes Feld urun_durumu). */
const OHNE_DURUM = new Set(['emlak', 'kiralama', 'fabrika-satisi'])

const fmtZahl = (v: string) => { const d = String(v || '').replace(/\D/g, ''); return d ? Number(d).toLocaleString('tr-TR') : '' }
const nurZiffern = (v: string) => String(v || '').replace(/\D/g, '')
const kleinTr = (s: string) => s.toLocaleLowerCase('tr-TR')


/** Einheit hinter Zahlenfeldern je alan_adi. */
function einheit(alan: string, satisBirimi: string): string {
  if (/^m2/.test(alan)) return 'm²'
  if (alan === 'km') return 'km'
  if (alan === 'aidat' || alan === 'aylik_kira') return '₺ / ' + t('ay')
  if (alan === 'depozito') return '₺'
  if (alan === 'kapasite') return t('kişi')
  if (alan === 'pil_sagligi') return '%'
  if (alan === 'min_siparis' || alan === 'stok_miktari') return kleinTr(satisBirimi || t('adet'))
  return ''
}

// ── Rad (Scroll-Snap) wie im Entwurf: Wert = mittlere Zeile ──────────────────
function Rad({ werte, wert, start, onChange, label }: { werte: string[]; wert: string; start: number; onChange: (v: string) => void; label: string }) {
  const liste = useRef<HTMLDivElement>(null)
  const beruehrt = useRef(false)
  const uhr = useRef<number | undefined>(undefined)
  const idxWert = wert ? werte.indexOf(wert) : -1
  const [mitte, setMitte] = useState(idxWert >= 0 ? idxWert : Math.min(start, werte.length - 1))
  useEffect(() => {
    const i = idxWert >= 0 ? idxWert : Math.min(start, werte.length - 1)
    if (liste.current) liste.current.scrollTop = Math.max(0, i) * 44
    setMitte(Math.max(0, i))
    // nur beim Einhaengen bzw. bei geaenderter Liste positionieren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [werte.length])
  const setzen = () => {
    if (!liste.current) return
    const i = Math.max(0, Math.min(werte.length - 1, Math.round(liste.current.scrollTop / 44)))
    setMitte(i)
    if (beruehrt.current && werte[i] !== wert) onChange(werte[i])
  }
  const anfassen = () => { beruehrt.current = true }
  return (
    <div className={`iv-wh${wert ? '' : ' unset'}`}>
      <span className="iv-whh">{t('kaydır')}</span>
      <div ref={liste} className="iv-whl" tabIndex={0} aria-label={label} role="listbox"
        onScroll={() => { window.clearTimeout(uhr.current); uhr.current = window.setTimeout(setzen, 110) }}
        onPointerDown={anfassen} onWheel={anfassen} onTouchStart={anfassen}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault(); beruehrt.current = true
          const i = Math.max(0, Math.min(werte.length - 1, mitte + (e.key === 'ArrowDown' ? 1 : -1)))
          if (liste.current) liste.current.scrollTop = i * 44
          setMitte(i); onChange(werte[i])
        }}>
        {werte.map((v, n) => (
          <div key={v} role="option" aria-selected={n === mitte}
            className={n === mitte ? 'on' : ''}
            onClick={() => { beruehrt.current = true; if (liste.current) liste.current.scrollTop = n * 44; setMitte(n); onChange(v) }}>
            {tk(v)}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Aeussere Huelle: ein History-Eintrag (Browser-Zurueck schliesst), Scrollsperre, „Yeni ilan“ = neue Runde. */
export default function SellModal(props: Props) {
  // Fix 3 (Punkt 8): Zurück/Escape fragt nach, solange ungespeicherte Eingaben da sind (Maske setzt die Prüfung)
  const abfangenRef = useRef<() => boolean>(() => false)
  const onClose = useGeriKapat(true, props.onClose, { escape: true, abfangen: () => abfangenRef.current() })
  const [runde, setRunde] = useState(0)
  const ivmRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const alt = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = alt }
  }, [])
  return (
    <div ref={ivmRef} className="kb-ivm" role="dialog" aria-modal="true" aria-label={props.vorgabe ? t('İlanı düzenle') : t('İlan ver')}>
      <Maske key={runde} {...props} ivmRef={ivmRef} schliessen={onClose} abfangenRef={abfangenRef} neueRunde={() => setRunde((r) => r + 1)} />
    </div>
  )
}

function Maske({ vorgabe, onAddListing, onSave, onDelete, kategoriVorwahl, onIlanGoster, schliessen, neueRunde, ivmRef, abfangenRef }:
  Props & { schliessen: () => void; neueRunde: () => void; ivmRef: React.RefObject<HTMLDivElement>; abfangenRef: React.MutableRefObject<() => boolean> }) {
  const bearbeiten = !!vorgabe
  const { kategoriler } = useKategoriAgac()
  const { user, refreshUser } = useAuth()
  const kutu = useRef<HTMLDivElement>(null)

  // ── Zustand ──
  const [schritt, setSchritt] = useState(() => {
    if (bearbeiten) return 1
    const vorwahlDa = !!kategoriVorwahl || (typeof window !== 'undefined' && !!new URLSearchParams(window.location.search).get('k'))
    return !vorwahlDa && ilanAsistanVar() ? -1 : 0
  })
  const [hauptId, setHauptId] = useState('')          // Ebene 1 (Slug)
  const [slug, setSlug] = useState('')                // feinste gewaehlte Ebene (Gruppe oder Unterpunkt)
  const [blick, setBlick] = useState('')              // im Schritt Kategorie geoeffnete Hauptkategorie
  const [blick3, setBlick3] = useState('')            // Fix 18: geöffnete Ebene-3-Kategorie mit Ebene-4-Kindern
  const [suche, setSuche] = useState('')
  const [title, setTitle] = useState(vorgabe?.baslik || '')
  const [price, setPrice] = useState(vorgabe ? nurZiffern(String(Math.round(Number(vorgabe.fiyat) || 0) || '')) : '')
  const [pazarlik, setPazarlik] = useState(!!vorgabe?.pazarlik)
  // Fix 35: Stückzahl; tekrar = Server meldet eine gleiche eigene Anzeige (409 TEKRAR_ILAN)
  const [stok, setStok] = useState(vorgabe?.stok || 1)
  const [tekrar, setTekrar] = useState<{ kesin: boolean; ilan: { uuid: string; baslik: string; stok_adet: number }; tamam?: number } | null>(null)
  const [eldenTeslim, setEldenTeslim] = useState(vorgabe?.eldenTeslim !== false)
  const [kargoVar, setKargoVar] = useState(vorgabe?.kargoVar !== false)
  const [city, setCity] = useState(vorgabe?.sehir || '')
  const [district, setDistrict] = useState(vorgabe?.ilce || '')
  const [condition, setCondition] = useState(vorgabe ? (DURUM_ALT[vorgabe.durum] || vorgabe.durum || '') : '')
  const [tanimlar, setTanimlar] = useState<OzellikTanim[]>([])
  const [ozellikDeger, setOzellikDeger] = useState<Record<string, string>>(vorgabe?.ozellikler || {})
  const [kiOneri, setKiOneri] = useState<string | null>(null)
  const [kiLaeuft, setKiLaeuft] = useState(false)
  // Fotoğraftan doldur (App 0.3.6): Vorschlag aus dem Kapak-Foto, auf dem Gerät erzeugt
  const asistanVar = useMemo(() => ilanAsistanVar(), [])
  const [fotoOneri, setFotoOneri] = useState<FotoOneri | null>(null)
  const [fotoOneriKey, setFotoOneriKey] = useState('')
  const [fotoOkunuyor, setFotoOkunuyor] = useState(false)
  const [fotoOneriHata, setFotoOneriHata] = useState<string | null>(null)
  const [fotoYazilan, setFotoYazilan] = useState<string[]>([])
  // YZ-Weg (Punkt 1): läuft die Analyse, Hinweis nach der Analyse, Marke/Modell bis die Felder geladen sind
  const [yzLaeuft, setYzLaeuft] = useState(false)
  const [yzHinweis, setYzHinweis] = useState<'' | 'kategori' | 'bilgiler' | 'bos' | 'yasakli'>('')
  // Paket E: letzte Geräte-Analyse (für Server-Zuordnung/Cloud-Hinweise), Zustand der Cloud-Stufe, Einwilligungsfenster
  const analizRef = useRef<AnalizSonuc | null>(null)
  const [yzBulut, setYzBulut] = useState<YzDurum | null>(null)
  const [bulutOnayFrage, setBulutOnayFrage] = useState(false)
  const [bulutLaeuft, setBulutLaeuft] = useState(false)
  const [yzYeniKat, setYzYeniKat] = useState(false)
  // Fix 8b K5: letzte zweistufige Erkennung (erkanntes Produkt, gewählte Kategorie, 2–3 Vorschläge)
  const [yzTani, setYzTani] = useState<YzEslesme | null>(null)
  const [yzBekleyen, setYzBekleyen] = useState<{ marka?: string; model?: string } | null>(null)
  const [description, setDescription] = useState(vorgabe?.aciklama || '')
  const [bilder, setBilder] = useState<Bild[]>(() => (vorgabe?.fotograflar || []).map((url) => {
    const d = vorgabe?.fotoDetay?.find((f) => f.url === url)
    return { art: 'bestand' as const, url, id: d?.id, orijinal: d?.orijinal_url || null, bekleyen: d?.arka_plan_bekleyen_url || null }
  }))
  const [video, setVideo] = useState<File | null>(null)
  const [videoVorschau, setVideoVorschau] = useState<string | null>(vorgabe?.videoUrl || null)
  const [videoBestand, setVideoBestand] = useState<boolean>(!!vorgabe?.videoUrl)
  const [konumLaeuft, setKonumLaeuft] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [bad, setBad] = useState<Set<string>>(new Set())
  const [speichert, setSpeichert] = useState(false)
  const [kural, setKural] = useState(bearbeiten)
  // Fix 31 (Punkt 8): geöffneter Rechtstext (Overlay) aus Schritt 5
  const [hukukSlug, setHukukSlug] = useState<string | null>(null)
  const [fertig, setFertig] = useState<{ uuid: string; aktif: boolean; silme?: string | null } | null>(null)
  const [kimlikLaeuft, setKimlikLaeuft] = useState(false)
  const [kimlikHata, setKimlikHata] = useState<string | null>(null)
  const [vorbelegen, setVorbelegen] = useState<string | null>(null)   // Label der gewaehlten Ebene fuer die Vorbelegung
  const [loeschFrage, setLoeschFrage] = useState(false)
  const [loescht, setLoescht] = useState(false)

  const fileRef = useRef<HTMLInputElement>(null)
  const yzFileRef = useRef<HTMLInputElement>(null)
  const yzKameraRef = useRef<HTMLInputElement>(null)
  // YZ-Start: erst Quelle wählen (Kamera/Galerie), dann das erste Foto zuschneiden (Burak 06.12.2026)
  const [yzKaynak, setYzKaynak] = useState(false)
  const [kirp, setKirp] = useState<{ datei: File; rest: File[] } | null>(null)
  // YZ-Test Y3/Y4: Meldung auf der Startseite statt Stille; Hinweis während einer Formatumwandlung
  const [yzFotoHata, setYzFotoHata] = useState('')
  const [fotoHazirlaniyor, setFotoHazirlaniyor] = useState<'' | 'okunuyor' | 'donusum'>('')
  const secimBekliyor = useRef(false)
  const startMitWahl = useRef(schritt === -1).current
  const videoRef = useRef<HTMLInputElement>(null)
  // Fix-Paket 8a (K4): in der App bei JEDEM Foto (bis 8) die Wahl Kamera oder Galerie wie beim ersten;
  // ein Kamerafoto geht wie beim ersten durch „Fotoğrafı ayarla“ (FotoKirp, Standard Orijinal)
  const kameraRef = useRef<HTMLInputElement>(null)
  const [fotoKaynak, setFotoKaynak] = useState(false)
  const [fotoKirp, setFotoKirp] = useState<File | null>(null)
  // Fix-Paket 8a (K6): Video nur bei aktivem bezahltem Süper (beim Neuanlegen nie)
  const videoErlaubt = bearbeiten && !!vorgabe?.superAktif
  // Fix-Paket 8b (K8) + Fix 17 (11.12.2026): „Arka planı kaldır“ bleibt Süper İlan vorbehalten (Burak 09.12.,
  // App und Web), ist aber jetzt schon beim Einstellen sichtbar: je Foto der Schalter „Orijinal arka plan /
  // Beyaz arka plan“. Gesperrt (Schloss + Hinweis), bis der Kunde Süper wählt – beim Einstellen über
  // „Süper hakkımı kullan“ (Kontingent) bzw. im Web/bei der Startaktion „Süper İlan seç“ (Kasse nach dem
  // Veröffentlichen). Das Freistellen läuft vorher auf dem Gerät; beim Speichern gehen die weißen Fassungen
  // mit bekleyen=1 an den Server: ist das Süper aktiv, gelten sie sofort, sonst werden sie vorgemerkt und beim
  // Aktivieren des Süper übernommen (Server superIlan.superUzat). Das Original bleibt immer erhalten.
  const superAktiv = bearbeiten && !!vorgabe?.superAktif
  const [superHak, setSuperHak] = useState<number | null>(null)
  const [kampanyaAktif, setKampanyaAktif] = useState(false)
  const [superPlan, setSuperPlan] = useState<'' | 'hak' | 'satin'>('')
  const [apHinweis, setApHinweis] = useState<string>('')
  useEffect(() => {
    if (!user || superAktiv) return
    let aus = false
    superBenim().then((d) => { if (!aus) setSuperHak(d.kontingent?.birim_kalan || 0) }).catch(() => { if (!aus) setSuperHak(0) })
    superFiyatlar().then((f) => { if (!aus) setKampanyaAktif(!!f?.kampanya?.aktif) }).catch(() => {})
    return () => { aus = true }
  }, [user?.id, superAktiv])
  // Welche Süper-Wege gibt es? App: nur ohne Geldfluss (Kontingent, Startaktion) – Google-Play-Regeln
  const hakVar = (superHak || 0) > 0
  const satinYolu = !hakVar && (!IST_APP || kampanyaAktif)
  const arkaPlanErlaubt = superAktiv || superPlan !== ''
  const [arkaPlan, setArkaPlan] = useState<ArkaPlanFoto | null>(null)
  const [apYerel, setApYerel] = useState<number | null>(null)   // Index des Fotos, das gerade auf dem Gerät freigestellt wird
  const [arkaPlanGeri, setArkaPlanGeri] = useState<number | null>(null)
  const fotoErsetzen = (id: number, neu: ArkaPlanFoto) =>
    setBilder((p) => p.map((b) => (b.art === 'bestand' && b.id === id ? { art: 'bestand' as const, url: neu.url, id, orijinal: neu.orijinal_url || null, bekleyen: (neu as any).arka_plan_bekleyen_url || null } : b)))
  const orijinalGeri = async (id: number) => {
    if (!vorgabe || arkaPlanGeri != null) return
    setArkaPlanGeri(id); setErrors((p) => ({ ...p, foto: '' }))
    try {
      const r = await ve.post<{ foto: ArkaPlanFoto }>(`/ilanlar/${vorgabe.uuid}/fotograflar/${id}/orijinal`, {})
      fotoErsetzen(id, r.foto)
    } catch (e: any) { setErrors((p) => ({ ...p, foto: e?.message ? t(e.message) : t('Fotoğraf geri yüklenemedi.') })) }
    finally { setArkaPlanGeri(null) }
  }
  /** Aktuelle Wahl eines Fotos (Bestand: freigestellt bzw. vorgemerkt = Beyaz) */
  const apModus = (b: Bild): ApModus => {
    if (b.modus) return b.modus
    if (b.art === 'bestand' && (b.orijinal || b.bekleyen)) return 'beyaz'
    return 'orijinal'
  }
  const apSetzen = (idx: number, modus: ApModus, beyaz?: BeyazFassung) =>
    setBilder((p) => p.map((b, i) => (i === idx ? { ...b, modus, ...(beyaz ? { beyaz } : {}) } as Bild : b)))
  /** Schalter umlegen. Orijinal ↔ Beyaz jederzeit; Beyaz ohne fertige Fassung öffnet das Freistellen. */
  const apWaehlen = (idx: number, modus: ApModus) => {
    const b = bilder[idx]
    if (!b || apModus(b) === modus) return
    if (modus === 'beyaz' && !arkaPlanErlaubt) return
    setErrors((p) => ({ ...p, foto: '' }))
    if (b.art === 'bestand' && b.id != null && superAktiv && !b.beyaz) {
      // laufendes Süper: wie bisher sofort auf dem Server (Freistellen bzw. Original zurück)
      if (modus === 'beyaz') setArkaPlan({ id: b.id, url: b.orijinal || b.url, orijinal_url: b.orijinal })
      else if (b.orijinal || b.bekleyen) void orijinalGeri(b.id)
      return
    }
    if (modus === 'orijinal') {
      // Vorgemerkte Server-Fassung verwerfen (Bestand ohne Süper), lokale Fassung bleibt für Vorher/Nachher
      if (b.art === 'bestand' && b.id != null && (b.bekleyen || b.orijinal) && !b.beyaz) { void orijinalGeri(b.id); return }
      apSetzen(idx, 'orijinal'); return
    }
    if (b.beyaz) { apSetzen(idx, 'beyaz'); return }
    setApYerel(idx)
  }
  /** Süper-Wahl zurücknehmen → alle noch nicht gespeicherten weißen Fassungen zurück auf Original */
  const superPlanSetzen = (p: '' | 'hak' | 'satin') => {
    setSuperPlan(p)
    if (!p && !superAktiv) setBilder((alt) => alt.map((b) => (b.modus === 'beyaz' ? { ...b, modus: 'orijinal' as const } : b)))
  }
  const beyazSayisi = bilder.filter((b) => apModus(b) === 'beyaz').length
  /** Nach dem Speichern: gewählte weiße Fassungen hochladen (bekleyen=1), dann ggf. Süper-Hak einlösen. → Hinweis */
  const arkaPlanNachziehen = async (uuid: string, alleBilder: Bild[]): Promise<string> => {
    const offen = alleBilder.map((b, i) => ({ b, i })).filter(({ b }) => b.beyaz && apModus(b) === 'beyaz')
    const hinweise: string[] = []
    if (offen.length) {
      try {
        const d = await ve.get<any>(`/ilanlar/${uuid}?medya=1`)
        const fotos = [...(d?.fotograflar || [])].sort((x: any, y: any) => (x.sira ?? 0) - (y.sira ?? 0) || x.id - y.id)
        let fehler = 0
        for (const { b, i } of offen) {
          const f = fotos[i]
          if (!f?.id || !b.beyaz) { fehler++; continue }
          const fd = new FormData()
          fd.append('bekleyen', '1')
          if (b.beyaz.yerel) fd.append('yerel', '1')
          fd.append('foto', b.beyaz.datei, 'arka-plan.jpg')
          try { await ve.postForm(`/ilanlar/${uuid}/fotograflar/${f.id}/arka-plan`, fd) } catch { fehler++ }
        }
        if (fehler) hinweise.push(t('{n} fotoğrafın beyaz arka planı kaydedilemedi. İlanı düzenleyerek tekrar deneyebilirsin.', { n: fehler }))
      } catch { hinweise.push(t('Beyaz arka plan kaydedilemedi. İlanı düzenleyerek tekrar deneyebilirsin.')) }
    }
    if (superPlan === 'hak' && !superAktiv) {
      try {
        await superApi.kontingentKullan(uuid)
        hinweise.push(t('Süper İlan hakkın kullanıldı; ilanın artık Süper İlan.'))
      } catch (e: any) {
        hinweise.push(`${e?.message || t('Süper İlan hakkı kullanılamadı.')} ${offen.length ? t('Beyaz arka plan, ilanın Süper İlan olunca otomatik uygulanır.') : ''}`.trim())
      }
    } else if (superPlan === 'satin' && !superAktiv && offen.length) {
      hinweise.push(t('Beyaz arka plan, ilanın Süper İlan olunca otomatik uygulanır.'))
    }
    try { window.dispatchEvent(new CustomEvent(SUPER_DEGISTI)) } catch { /* alt */ }
    return hinweise.join(' ')
  }

  // ── Fix 3 (Punkt 8): Entwurf lokal sichern, beim Schließen nachfragen, beim Öffnen anbieten ──
  const konto = user?.id != null ? String(user.id) : ''
  const stokMax = useStokMax(konto)
  const [taslakTeklif, setTaslakTeklif] = useState<IlanTaslak | null>(null)
  const teklifGeprueft = useRef(false)
  useEffect(() => {
    if (bearbeiten || !konto || teklifGeprueft.current) return
    teklifGeprueft.current = true
    const d = taslakOku(konto)
    if (d) setTaslakTeklif(d)
  }, [bearbeiten, konto])
  const [cikisFrage, setCikisFrage] = useState(false)
  const zuRef = useRef(false)
  const neueDateien = useMemo(() => bilder.flatMap((b) => (b.art === 'neu' ? [b.datei] : [])), [bilder])
  const taslakDaten = {
    schritt: Math.max(0, schritt), hauptId, slug, title, price, pazarlik, eldenTeslim, kargoVar, stok,
    city, district, condition, ozellikDeger, description, fotoSayisi: neueDateien.length,
  }
  const taslakJson = JSON.stringify(taslakDaten)
  const dolu = !bearbeiten && !fertig && taslakDolu(taslakDaten)
  // Selbst sichern (entprellt). Solange das Angebot „Taslağa devam et“ offen ist, den alten Entwurf nicht überschreiben.
  useEffect(() => {
    if (!dolu || !konto || taslakTeklif) return
    const z = window.setTimeout(() => taslakYaz(konto, JSON.parse(taslakJson)), 400)
    return () => window.clearTimeout(z)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taslakJson, dolu, konto, taslakTeklif])
  useEffect(() => {
    if (!dolu || !konto || taslakTeklif) return
    void fotolarYaz(konto, neueDateien)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neueDateien, konto, taslakTeklif])
  // Zurück/Escape/× bei ungespeicherten Eingaben → Rückfrage statt still schließen
  abfangenRef.current = () => {
    if (zuRef.current || !dolu || speichert) return false
    setCikisFrage(true)
    return true
  }
  const versuchSchliessen = () => { if (!abfangenRef.current()) schliessen() }
  const taslakKaydetCik = () => {
    if (konto) { taslakYaz(konto, taslakDaten); void fotolarYaz(konto, neueDateien) }
    zuRef.current = true; setCikisFrage(false); schliessen()
  }
  const taslakSilCik = () => {
    if (konto) taslakSil(konto)
    zuRef.current = true; setCikisFrage(false); schliessen()
  }
  const taslakDevam = async () => {
    const d = taslakTeklif
    if (!d) return
    setHauptId(d.hauptId); setSlug(d.slug); setBlick(d.hauptId)
    setTitle(d.title); setPrice(d.price); setPazarlik(d.pazarlik); setEldenTeslim(d.eldenTeslim); setKargoVar(d.kargoVar); setStok(d.stok || 1)
    setCity(d.city); setDistrict(d.district); setCondition(d.condition); setOzellikDeger(d.ozellikDeger || {})
    setDescription(d.description)
    const fotos = d.fotoSayisi > 0 && konto ? await fotolarOku(konto) : []
    if (fotos.length) setBilder(fotos.map((f) => ({ art: 'neu' as const, datei: f, vorschau: URL.createObjectURL(f) })))
    setSchritt(d.slug ? Math.min(Math.max(0, d.schritt), 4) : 0)
    setTaslakTeklif(null)
  }
  const taslakYeni = () => { if (konto) taslakSil(konto); setTaslakTeklif(null) }

  // ── Fix-Paket 8a (K3): İl/İlçe vorbelegen – zuletzt verwendeter Ort (neueste eigene Anzeige, auch pasif),
  // sonst Profil (Hesabım). Nur beim Neuanlegen und nur, solange das Feld noch leer ist; bleibt änderbar.
  const konumRef = useRef({ city, district })
  konumRef.current = { city, district }
  const konumVorbelegt = useRef(false)
  useEffect(() => {
    if (bearbeiten || !konto || konumVorbelegt.current) return
    konumVorbelegt.current = true
    const profil = { il: String(user?.sehir || '').trim(), ilce: String(user?.ilce || '').trim() }
    ve.get<{ il: string | null; ilce: string | null }>('/ilanlar/son-konum')
      .then((d) => (d && d.il ? { il: String(d.il).trim(), ilce: String(d.ilce || '').trim() } : profil))
      .catch(() => profil)
      .then((k) => {
        if (!k.il || konumRef.current.city.trim()) return
        setCity(k.il); setDistrict(k.ilce)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bearbeiten, konto])

  // P15: nur eine geprüfte Kimlik zählt (Status vom Server, die T.C. selbst kommt nie an)
  const kimlikOk = kimlikTamamMi(user)
  /** App: nativen Kimlik-Ablauf starten, danach Nutzer neu laden und im Schritt bleiben. */
  const kimlikBaslat = async () => {
    setKimlikHata(null); setKimlikLaeuft(true)
    try {
      const r = await kimlikAppBaslat()
      if (r?.durum === 'hatali') setKimlikHata(t('Kimlik doğrulanamadı. Lütfen tekrar dene.'))
    } catch (e: any) {
      if (!iptalMi(e)) setKimlikHata(e?.message || t('Kimlik doğrulaması başlatılamadı.'))
    } finally {
      await refreshUser().catch(() => {})
      setKimlikLaeuft(false)
    }
  }

  // Vorwahl (Bearbeiten: Slug des Inserats; Neu: Kategorieseite oder ?k=) erst, wenn der Baum geladen ist.
  const vorwahl = vorgabe?.kategoriSlug || kategoriVorwahl
    || (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('k') : null)
  useEffect(() => {
    if (!vorwahl || !kategoriler.length || hauptId || blick) return
    const haupt = kategoriler.find((k) => k.id === vorwahl || k.sub.some((x) => x.id === vorwahl))
    if (!haupt) return
    if (bearbeiten) { setHauptId(haupt.id); setSlug(vorwahl) }
    else setBlick(haupt.id)
  }, [vorwahl, kategoriler, hauptId, blick, bearbeiten])

  const haupt: Category | undefined = kategoriler.find((k) => k.id === hauptId)
  const pfad = useMemo(() => {
    if (!haupt) return [] as string[]
    if (slug === haupt.id) return [haupt.label]
    // Fix 18: bis Ebene 4
    const gruppe = haupt.gruppen.find((g) => g.id === slug || g.sub.some((s) => s.id === slug || (s.sub || []).some((x) => x.id === slug)))
    const sub = gruppe?.sub.find((s) => s.id === slug || (s.sub || []).some((x) => x.id === slug))
    const blatt = sub?.sub?.find((x) => x.id === slug)
    return [haupt.label, gruppe?.label, sub?.label, blatt?.label].filter(Boolean) as string[]
  }, [haupt, slug])

  // Merkmale der feinsten Ebene laden (die API haengt die Felder der Eltern an).
  const kategorieDbId = dbIdVonSlug(kategoriler, slug || null)
  useEffect(() => {
    if (!kategorieDbId) { setTanimlar([]); return }
    let aktiv = true
    ve.get<OzellikTanim[]>(`/ilanlar/ozellikler/${kategorieDbId}`)
      .then((td) => {
        if (!aktiv) return
        const liste = Array.isArray(td) ? td : []
        setTanimlar(liste)
        const ids = new Set(liste.map((x) => String(x.id)))
        setOzellikDeger((p) => {
          const neu = Object.fromEntries(Object.entries(p).filter(([k]) => ids.has(k)))
          // Vorbelegung aus der gewaehlten Unterkategorie (Entwurf: İlan tipi bei Emlak, Marke bei Araba)
          if (vorbelegen) {
            for (const d of liste) {
              if (d.tip !== 'secim' || neu[String(d.id)]) continue
              const treffer = d.secenekler.find((o) => tuerkischGleich(o, vorbelegen))
                || (d.alan_adi === 'ilan_tipi' ? d.secenekler.find((o) =>
                  (/günlük/i.test(vorbelegen) && /günlük/i.test(o)) ||
                  (!/günlük/i.test(vorbelegen) && kleinTr(vorbelegen).includes(kleinTr(o)))) : undefined)
              if (treffer) neu[String(d.id)] = treffer
            }
          }
          return neu
        })
      })
      .catch(() => { if (aktiv) setTanimlar([]) })
    return () => { aktiv = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kategorieDbId])

  const wertVon = (alan: string) => {
    const td = tanimlar.find((x) => x.alan_adi === alan)
    return td ? String(ozellikDeger[String(td.id)] || '') : ''
  }
  const maske: 'emlak' | 'kira' | 'fab' | 'gen' =
    hauptId === 'emlak' ? 'emlak' : hauptId === 'kiralama' ? 'kira' : hauptId === 'fabrika-satisi' ? 'fab' : 'gen'
  const durumNoetig = !!hauptId && !OHNE_DURUM.has(hauptId)
  // Stufe A (Punkte 5, 7): Kiralama und „Kiralık Araçlar“ (unter Araba, ohne Umleitung) = ein fester
  // Preis (+ Einheit), keine Wahl Sabit/Pazarlık, kein Teklif, kein Takvim. Alles Weitere klären
  // ilan sahibi und kiracı in Mesajlar.
  const kiraArt = maske === 'kira' || /^kiralik-araclar(-|$)/.test(slug)
  // Teslim şekli nur bei Waren (allgemein + Fabrika Satışı)
  const teslimSichtbar = (maske === 'gen' || maske === 'fab') && !kiraArt
  const pazarlikAktiv = pazarlik && !kiraArt
  const ilanTipi = wertVon('ilan_tipi')
  const satisBirimi = wertVon('satis_birimi')

  const bilgiFelder = tanimlar.filter((td) => !PREIS_ALANLAR.has(td.alan_adi))
  const preisFeldSichtbar = (td: OzellikTanim) => {
    if (maske !== 'emlak') return true
    if (td.alan_adi === 'depozito') return /Kiralık/.test(ilanTipi)
    if (td.alan_adi === 'aylik_kira') return ilanTipi === 'Devren'
    return true
  }
  const preisFelder = tanimlar.filter((td) => PREIS_ALANLAR.has(td.alan_adi) && preisFeldSichtbar(td))

  /** Preisbeschriftung + Einheit je Kategorie */
  const preisInfo = (() => {
    if (maske === 'emlak') {
      if (ilanTipi === 'Kiralık') return { label: 'Aylık kira', u: '₺ / ' + t('ay'), per: '/ ' + t('ay') }
      if (ilanTipi === 'Devren') return { label: 'Devir bedeli', u: '₺', per: '' }
      if (ilanTipi === 'Günlük Kiralık') return { label: 'Günlük fiyat', u: '₺ / ' + t('gün'), per: '/ ' + t('gün') }
      return { label: 'Satış fiyatı', u: '₺', per: '' }
    }
    if (kiraArt) {  // auch Kiralık Araçlar unter Araba (fiyat_birimi seit Stufe B)
      const b = wertVon('fiyat_birimi')
      const M: Record<string, [string, string]> = { 'Günlük': ['gün', 'Günlük fiyat'], 'Haftalık': ['hafta', 'Haftalık fiyat'], 'Aylık': ['ay', 'Aylık fiyat'] }
      const m = M[b]
      return m ? { label: m[1], u: '₺ / ' + t(m[0]), per: '/ ' + t(m[0]) } : { label: 'Kiralama fiyatı', u: '₺', per: '' }
    }
    if (maske === 'fab') {
      const b = kleinTr(satisBirimi || t('adet'))
      return { label: 'Toptan birim fiyat', u: '₺ / ' + b, per: '/ ' + b }
    }
    return { label: 'Fiyat', u: '₺', per: '' }
  })()

  const ozellikSetzen = (id: number, v: string) => {
    setOzellikDeger((p) => ({ ...p, [String(id)]: v }))
    setBad((p) => { const n = new Set(p); n.delete('oz' + id); return n })
  }
  const badWeg = (k: string) => setBad((p) => { if (!p.has(k)) return p; const n = new Set(p); n.delete(k); return n })

  // ── Kategorie waehlen ──
  const waehle = (h: Category, neuerSlug: string, label: string) => {
    const gleich = slug === neuerSlug
    setHauptId(h.id); setSlug(neuerSlug); setSuche('')
    if (!gleich) { setVorbelegen(label); setBad(new Set()) }
    if (OHNE_DURUM.has(h.id)) setCondition('')
    geheZu(1)
  }

  const treffer = useMemo(() => {
    // E2E3 (10.12.2026): ohne Türkisch-Faltung fand „hoparlor“ (Tastatur ohne ö) keine Kategorie – jetzt
    // werden Suchtext, Name und Suchwörter gleich gefaltet (ö→o, ş→s, ı→i …, Leerzeichen/Zeichen weg).
    const q = tuerkischFalten(suche.trim())
    if (q.length < 2) return []
    // Sammelliste 27, P7: Name ODER ein Suchwort aus KAT_ES_ANLAM (z. B. „lamba“ → Aydınlatma)
    // Fix 18: zusätzlich die Suchwörter der Kategorie aus der DB (es) und Ebene 4; Namenstreffer zuerst
    type Treffer = { h: Category; slug: string; titel: string; pfad: string; name: boolean }
    const sammle = (q: string): Treffer[] => {
      const wortPasst = (w: string) => { const k = tuerkischFalten(w); return k.length > 1 && (k.startsWith(q) || q.startsWith(k)) }
      const passt = (label: string, slug: string, es?: string[]) =>
        tuerkischFalten(label).includes(q) || (KAT_ES_ANLAM[slug] || []).some(wortPasst) || (es || []).some(wortPasst)
      const out: Treffer[] = []
      const dazu = (h: Category, slug: string, titel: string, pfad: string) => out.push({ h, slug, titel, pfad, name: tuerkischFalten(titel).includes(q) })
      for (const h of kategoriler) {
        if (passt(h.label, h.id)) dazu(h, h.id, h.label, h.label)
        for (const g of h.gruppen) {
          if (passt(g.label, g.id, g.es)) dazu(h, g.id, g.label, `${h.label} › ${g.label}`)
          for (const s of g.sub) {
            if (passt(s.label, s.id, s.es)) dazu(h, s.id, s.label, `${h.label} › ${g.label} › ${s.label}`)
            for (const v of s.sub || []) if (passt(v.label, v.id, v.es)) dazu(h, v.id, v.label, `${h.label} › ${g.label} › ${s.label} › ${v.label}`)
          }
        }
      }
      return out.sort((a, b) => Number(b.name) - Number(a.name)).slice(0, 30)
    }
    const ganz = sammle(q)
    if (ganz.length) return ganz.slice(0, 30)
    // E2E4 F7: „bluetooth hoparlor“ fand nichts, weil der ganze Text an einem Namen passen musste.
    // Bei mehreren Wörtern ohne Treffer: je Wort suchen, sortiert nach Zahl der passenden Wörter.
    const woerter = suche.trim().split(/\s+/).map((w) => tuerkischFalten(w)).filter((w) => w.length > 2)
    if (woerter.length < 2) return []
    const zaehl = new Map<string, { x: Treffer; n: number }>()
    for (const w of woerter) for (const x of sammle(w)) { const z = zaehl.get(x.slug); if (z) z.n++; else zaehl.set(x.slug, { x, n: 1 }) }
    return [...zaehl.values()].sort((a, b) => b.n - a.n || Number(b.x.name) - Number(a.x.name)).map((z) => z.x).slice(0, 30)
  }, [suche, kategoriler])

  // ── Medien ──
  // Fix 17: gewählte weiße Fassung auch in Kachel und Vorschau zeigen (Vorher/Nachher über den Schalter)
  const quelle = (b: Bild) => (b.beyaz && b.modus === 'beyaz' ? b.beyaz.vorschau
    : b.art === 'bestand' ? ((b.modus === 'orijinal' && b.orijinal) ? b.orijinal : (!b.modus && b.bekleyen) ? b.bekleyen : b.url) : b.vorschau)
  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const roh = Array.from(e.target.files || [])
    if (e.target) e.target.value = ''
    await dateienUebernehmen(roh)
  }
  /** Fehlertext zu einem nicht lesbaren Foto (YZ-Test Y3/Y4: immer eine Meldung, nie Stille). */
  const fotoHataMetni = (e: unknown, ad?: string): string => {
    const kod = e instanceof FotoHatasi ? e.kod : 'okunamadi'
    const n = ad ? ` (${ad})` : ''
    if (kod === 'bos') return t('Seçilen fotoğraf boş geldi{n}. Lütfen fotoğrafı tekrar seç.', { n })
    if (kod === 'format') return t('Bu dosya desteklenen bir fotoğraf değil{n}. JPEG, PNG, WebP, AVIF veya HEIC seçebilirsin.', { n })
    if (kod === 'giris') return t('Lütfen giriş yapın.')
    if (kod === 'donusum') return t('Bu fotoğraf biçimi dönüştürülemedi{n}. Fotoğrafı JPEG olarak kaydedip tekrar dene.', { n })
    return t('Fotoğraf açılamadı. Başka bir fotoğraf seç.')
  }
  /** Fotos prüfen (Format, ggf. Umwandlung), verkleinern und anhängen; gibt die übernommenen Dateien zurück (YZ-Weg analysiert die erste). */
  const dateienUebernehmen = async (roh: File[]): Promise<File[]> => {
    const kandidaten = roh.filter((f) => f.size <= FOTO_ROH_BYTE).slice(0, Math.max(0, FOTO_MAX - bilder.length) + 2)
    const lesbar: File[] = []
    let formatHata = ''
    let formatAtlandi = 0
    for (const f of kandidaten) {
      try { lesbar.push(await okunurFoto(f, { onDonusum: () => setFotoHazirlaniyor('donusum') })) }
      catch (e) { formatAtlandi++; formatHata = fotoHataMetni(e, f.name) }
    }
    setFotoHazirlaniyor('')
    const gewaehlt = await bilderVerkleinern(lesbar).then((v) => [...v, ...roh.filter((f) => f.size > FOTO_ROH_BYTE)])
    const brauchbar = gewaehlt.filter((f) => f.type.startsWith('image/') && f.size <= FOTO_BYTE)
    const uebersprungen = gewaehlt.length - brauchbar.length
    const platz = Math.max(0, FOTO_MAX - bilder.length)
    const nehmen = brauchbar.slice(0, platz)
    const abgeschnitten = brauchbar.length - nehmen.length
    setErrors((p) => {
      const { foto, ...rest } = p
      if (formatAtlandi > 0) return { ...rest, foto: formatAtlandi > 1 ? `${formatHata} ${t('{n} dosya atlandı.', { n: formatAtlandi })}` : formatHata }
      if (uebersprungen > 0) return { ...rest, foto: t('{n} dosya atlandı (en fazla 10MB, sadece görsel).', { n: uebersprungen }) }
      if (abgeschnitten > 0) return { ...rest, foto: t('En fazla {n} fotoğraf eklenebilir.', { n: FOTO_MAX }) }
      return rest
    })
    if (!nehmen.length) return []
    badWeg('foto')
    setBilder((p) => [...p, ...nehmen.map((datei) => ({ art: 'neu' as const, datei, vorschau: URL.createObjectURL(datei) }))])
    return nehmen
  }
  /** K4: Kamerafoto prüfen (Format/HEIC wie beim ersten) und zum Zuschnitt geben */
  const kameraFotoSecildi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const roh = Array.from(e.target.files || [])
    if (e.target) e.target.value = ''
    if (!roh.length) return
    setFotoHazirlaniyor('okunuyor')
    try {
      setFotoKirp(await okunurFoto(roh[0], { onDonusum: () => setFotoHazirlaniyor('donusum') }))
    } catch (err) {
      setErrors((p) => ({ ...p, foto: fotoHataMetni(err, roh[0].name) }))
    } finally { setFotoHazirlaniyor('') }
  }
  const removeImage = (idx: number) => {
    setBilder((p) => {
      const weg = p[idx]
      if (weg && weg.art === 'neu') URL.revokeObjectURL(weg.vorschau)
      if (weg?.beyaz) URL.revokeObjectURL(weg.beyaz.vorschau)
      return p.filter((_, i) => i !== idx)
    })
    setErrors((p) => { const { foto, ...rest } = p; return rest })
  }
  // Kapak = erstes Bild (wird ana_foto)
  const kapakYap = (idx: number) => setBilder((p) => { const k = [...p]; const [b] = k.splice(idx, 1); return [b, ...k] })

  const handleVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = (e.target.files || [])[0]
    if (e.target) e.target.value = ''
    if (!f) return
    if (!videoErlaubt) { setErrors((p) => ({ ...p, video: t("Video, Süper İlan'a özeldir.") })); return }
    if (!VIDEO_TYPEN.includes(f.type)) { setErrors((p) => ({ ...p, video: t('Sadece MP4, WebM veya MOV yükleyebilirsiniz.') })); return }
    if (f.size > VIDEO_BYTE) { setErrors((p) => ({ ...p, video: t('Video en fazla 90MB olabilir (seçilen: {mb}MB).', { mb: (f.size / 1048576).toFixed(1) }) })); return }
    const neueUrl = URL.createObjectURL(f)
    const dauer = await videoDauer(neueUrl)
    if (Number.isFinite(dauer) && dauer > VIDEO_MAX_SN + 0.5) {
      URL.revokeObjectURL(neueUrl)
      setErrors((p) => ({ ...p, video: t('Video en fazla {n} saniye olabilir (seçilen: {s} sn). Lütfen videoyu kısaltın.', { n: VIDEO_MAX_SN, s: Math.round(dauer) }) }))
      return
    }
    setErrors((p) => { const { video, ...rest } = p; return rest })
    if (videoVorschau && !videoBestand) URL.revokeObjectURL(videoVorschau)
    setVideo(f); setVideoBestand(false); setVideoVorschau(neueUrl)
  }
  const removeVideo = () => {
    if (videoVorschau && !videoBestand) URL.revokeObjectURL(videoVorschau)
    setVideo(null); setVideoBestand(false); setVideoVorschau(null)
    setErrors((p) => { const { video, ...rest } = p; return rest })
  }

  // ── Konum ueber den eigenen Server (GET /api/iller/konum), wie bisher ──
  const konumuKullan = () => {
    if (!navigator.geolocation) { setErrors((p) => ({ ...p, konum: t('Tarayıcınız konum özelliğini desteklemiyor.') })); return }
    setKonumLaeuft(true)
    setErrors((p) => { const { konum, ...rest } = p; return rest })
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const d = await ve.get<{ il: string; ilce: string | null }>(`/iller/konum?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`)
          const iller = await illerYukle()
          const il = iller.find((c) => tuerkischGleich(c.ad, d.il))
          if (!il) { setErrors((p) => ({ ...p, konum: t('Konumunuz bulundu ({il}), ancak listede yok. Lütfen elle seçin.', { il: d.il }) })); return }
          setCity(il.ad); badWeg('il')
          const bezirk = d.ilce ? (await ilcelerYukle(il.kod)).find((x) => tuerkischGleich(x, d.ilce!)) : null
          setDistrict(bezirk || '')
          if (d.ilce && !bezirk) setErrors((p) => ({ ...p, konum: t('{il} seçildi. İlçe ({ilce}) listede bulunamadı, lütfen seçin.', { il: il.ad, ilce: d.ilce || '' }) }))
        } catch (err: any) {
          setErrors((p) => ({ ...p, konum: err?.message || t('Konum belirlenemedi. Lütfen elle seçin.') }))
        } finally { setKonumLaeuft(false) }
      },
      (err) => {
        setKonumLaeuft(false)
        setErrors((p) => ({ ...p, konum: err.code === err.PERMISSION_DENIED ? t('Konum izni verilmedi. İl ve ilçeyi elle seçebilirsiniz.') : t('Konum alınamadı. Lütfen elle seçin.') }))
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    )
  }

  // ── KI-Vorschlag (vorhandene Route /ilanlar/ai/aciklama-oner) ──
  const kiOner = async () => {
    if (!title.trim()) { setErrors((p) => ({ ...p, description: t('Öneri için önce başlık girin.') })); return }
    setKiLaeuft(true); setKiOneri(null)
    setErrors((p) => { const { description, ...rest } = p; return rest })
    try {
      const marka = wertVon('marka')
      // Fix 8b K5: parallel Produkt + Kategorie aus Titel/Beschreibung bestimmen (legt ggf. fehlende Kategorie an)
      if (yzBulut?.metin && user && !bearbeiten)
        void yzMetinTani({ baslik: title, aciklama: description, marka }).then(async (r) => {
          if (!r || r.yasakli || !(r.urun || r.oneriler?.length)) return
          if (r.yeni_kategori || (r.kategori && !kategoriTreffer(r.kategori.slug))) await invalidateKategoriAgac()
          setYzTani(r)
        })
      const d = await ve.post<{ aciklama: string }>('/ilanlar/ai/aciklama-oner', {
        baslik: [marka, title].filter(Boolean).join(' '),
        durum: DURUM_ETIKET[condition] || '',
        fiyat: price || '',
      })
      if (d?.aciklama) setKiOneri(d.aciklama)
      else setErrors((p) => ({ ...p, description: t('Şu anda öneri oluşturulamadı. Lütfen kendiniz yazın.') }))
    } catch (err: any) {
      setErrors((p) => ({ ...p, description: err?.message === 'Unauthorized' ? t('Lütfen giriş yapın.') : t('Şu anda öneri oluşturulamadı.') }))
    } finally { setKiLaeuft(false) }
  }

  // ── Fotoğraftan doldur (nur App, natives Plugin IlanAsistan; Foto bleibt auf dem Gerät) ──
  // Leere Felder werden direkt gefüllt, belegte nur als Öneri angeboten. Preis nie.
  type OneriAlan = 'baslik' | 'aciklama' | 'marka' | 'model'
  const ozTanim = (alan: string) => tanimlar.find((x) => x.alan_adi === alan)
  // E2E-1 F9: Marke mit freier Eingabe (serbest) auch übernehmen, wenn sie nicht in der Liste steht (z. B. „Mchose“)
  const ozPassend = (td: OzellikTanim, v: string) =>
    td.tip === 'secim' ? (td.secenekler.find((o) => tuerkischGleich(o, v)) || (td.serbest ? v.trim().slice(0, 120) : '')) : td.tip === 'sayi' ? '' : v.slice(0, 120)
  // E2E-1 F10: Platzhalter für „Model“ passend zur Hauptkategorie (Auto-Beispiel nur bei Fahrzeugen)
  const modelOrnek = () => hauptId === 'araba' || hauptId === 'diger-araclar' ? t('ör. Clio 1.0 TCe')
    : hauptId === 'motosiklet' ? t('ör. PCX 125')
    : hauptId === 'telefon' ? t('ör. iPhone 15 Pro')
    : t('ör. model adı veya numarası')
  // Paket E: auch Ebene 3; `liste` für den frisch geladenen Baum nach einer neu angelegten Kategorie
  const kategoriTreffer = (k?: string, liste: Category[] = kategoriler) => {
    if (!k) return null
    for (const h of liste) {
      if (h.id === k) return { h, slug: h.id, label: h.label }
      for (const g of h.gruppen) {
        if (g.id === k) return { h, slug: g.id, label: `${h.label} › ${g.label}` }
        const u = g.sub.find((x) => x.id === k)
        if (u) return { h, slug: u.id, label: `${h.label} › ${g.label} › ${u.label}` }
        // Fix 18: Ebene 4
        for (const s of g.sub) { const v = (s.sub || []).find((x) => x.id === k); if (v) return { h, slug: v.id, label: `${h.label} › ${g.label} › ${s.label} › ${v.label}` } }
      }
    }
    return null
  }
  // Server-Zuordnung (Referenz-Taxonomie, /api/yz/eslestir) über die lokale Heuristik legen.
  // Verbotene Produkte bekommen nie eine Kategorie. Neue Unterkategorie → Baum neu laden.
  const yzZuordnen = async (r: YzEslesme | null, o: FotoOneri): Promise<{ o: FotoOneri; liste: Category[]; yasakli: boolean }> => {
    if (!r) return { o, liste: kategoriler, yasakli: false }
    if (r.yasakli) { setYzTani(null); return { o: { ...o, kategoriSlug: undefined, kategoriGrund: undefined }, liste: kategoriler, yasakli: true } }
    // Fix 8b K5: schwache freie Zuordnung (z. B. Krem-Tiegel → Mutfak %69) nie automatisch übernehmen, nur vorschlagen
    if (r.kategori && !r.urun && (r.guven ?? 0) < 0.75) r = { ...r, oneriler: [{ ...r.kategori, guven: r.guven }, ...(r.oneriler || [])], kategori: null }
    setYzTani(r.urun || r.oneriler?.length ? r : null)
    // E2E5: Server unsicher (nur Vorschläge) → keine Hauptkategorie aus der lokalen Bildbegriff-Heuristik vorwählen
    // (Gamepad: „Bag 95 %“ setzte sonst Giyim & Aksesuar), der Verkäufer wählt aus den Vorschlägen.
    if (!r.kategori) return { o: r.oneriler?.length ? { ...o, kategoriSlug: undefined, kategoriGrund: undefined } : o, liste: kategoriler, yasakli: false }
    let liste = kategoriler
    if (r.yeni_kategori || !kategoriTreffer(r.kategori.slug)) { liste = await invalidateKategoriAgac(); setYzYeniKat(!!r.yeni_kategori) }
    const grund = r.guven != null ? `${t('YZ eşleştirmesi')} %${Math.round(Math.min(1, r.guven) * 100)}` : t('YZ eşleştirmesi')
    // YZ-Test 22 (Başlık/Açıklama trotz Kategorie leer): ohne Nano entsteht ein Titel nur aus Fototext.
    // Fehlt er, Vorschlag aus Marke/Modell + Name der erkannten Kategorie – bei jeder Ebene und jedem Güven,
    // denn die Kategorie selbst wird ja übernommen. Açıklama ohne Nano: nur belegte Angaben (Titel, Kategorie),
    // nichts erfunden. Beides bleibt eine Öneri, die der Verkäufer ändert.
    const td = kategoriTreffer(r.kategori.slug, liste)
    const katAd = td ? td.label.split(' › ').pop() || r.kategori.ad : r.kategori.ad
    let baslik = o.baslik
    if (!baslik) baslik = [o.marka, o.model, katAd].filter(Boolean).join(' ').slice(0, BASLIK_MAX)
    let aciklama = o.aciklama
    if (!aciklama && baslik)
      // E2E4 F3: kein „Kategori: Elektronik › …“ mehr im Text – die Kategorie steht ohnehin im İlan
      aciklama = t('{urun} satılık.', { urun: baslik }).slice(0, ACIKLAMA_MAX)
    return { o: { ...o, baslik, aciklama, kategoriSlug: r.kategori.slug, kategoriGrund: grund }, liste, yasakli: false }
  }
  // Fix 8b K5: auch im Web laden (Fotoğraftan doldur über die Cloud-Stufe, Text-Erkennung bei der YZ-Beschreibung)
  useEffect(() => { if (!bearbeiten) yzDurum().then(setYzBulut) }, [bearbeiten, user?.id])
  const yzTaniHole = async (analiz: AnalizSonuc, o0: FotoOneri): Promise<YzEslesme | null> => {
    const r = await yzEslestir(analiz, o0)
    if (r?.yasakli || (r?.kategori && (r.guven ?? 0) >= 0.75) || !yzBulut?.metin || !user) return r
    // E2E3 (10.12.2026): ohne Titel, Marke und Fototext lehnt /yz/tanimla mit 400 ab (nur Etiketten reichen
    // dem Server nicht) – dann gar nicht erst fragen, sonst steht bei jedem Foto ohne Text ein 400 im Log.
    if (!o0.baslik && !o0.marka && !(analiz.metin || '').trim()) return r
    const m = await yzMetinTani({ baslik: o0.baslik, marka: o0.marka, model: o0.model, metin: (analiz.metin || '').slice(0, 600), etiketler: (analiz.etiketler || []).slice(0, 8) })
    return m && (m.kategori || m.oneriler?.length || m.yasakli) ? m : r
  }
  const kategoriPasst = (k: string) => {
    const td = kategoriTreffer(k)
    if (!td) return true   // unbekannter Slug → kein Vorschlag
    if (td.slug === td.h.id) return hauptId === td.h.id
    return slug === td.slug || !!td.h.gruppen.find((x) => x.id === td.slug)?.sub.some((x) => x.id === slug || (x.sub || []).some((y) => y.id === slug))
      || !!td.h.gruppen.flatMap((x) => x.sub).find((x) => x.id === td.slug)?.sub?.some((y) => y.id === slug)
  }
  const fotoOneriUygula = (alan: OneriAlan, v: string) => {
    if (alan === 'baslik') { setTitle(v.slice(0, BASLIK_MAX)); badWeg('baslik') }
    else if (alan === 'aciklama') { setDescription(v.slice(0, ACIKLAMA_MAX)); badWeg('aciklama') }
    else { const td = ozTanim(alan); const w = td ? ozPassend(td, v) : ''; if (td && w) ozellikSetzen(td.id, w) }
  }
  const fotodanDoldur = async () => {
    const b = bilder[0]
    if (!b) return
    setFotoOkunuyor(true); setFotoOneri(null); setFotoOneriHata(null); setFotoYazilan([])
    try {
      const blob = b.art === 'neu' ? b.datei
        : await fetch(mutlakUrl(b.url)).then((r) => { if (!r.ok) throw new Error('foto'); return r.blob() })
      const analiz = await IlanAsistan.analiz({ base64: await base64Oku(blob) })
      analizRef.current = analiz
      const o0 = oneriCikar(analiz)
      const z = await yzZuordnen(await yzTaniHole(analiz, o0), o0)
      // E2E4 F2: yasaklı → keine Felder füllen, Hinweis direkt im Foto-Schritt; sonst alten yasaklı-Hinweis löschen
      if (z.yasakli) { setYzHinweis('yasakli'); setFotoOneri(null); setFotoOneriKey(quelle(b)); return }
      setYzHinweis((h) => h === 'yasakli' ? '' : h)
      const o = z.o
      const yazilan: string[] = []
      if (o.baslik && !title.trim()) { fotoOneriUygula('baslik', o.baslik); yazilan.push('baslik') }
      if (o.aciklama && !description.trim()) { fotoOneriUygula('aciklama', o.aciklama); yazilan.push('aciklama') }
      if (o.durum && !condition && durumNoetig) { setCondition(o.durum); badWeg('durum'); yazilan.push('durum') }
      for (const alan of ['marka', 'model'] as const) {
        const v = o[alan]; const td = ozTanim(alan)
        if (v && td && !String(ozellikDeger[String(td.id)] || '').trim() && ozPassend(td, v)) { fotoOneriUygula(alan, v); yazilan.push(alan) }
      }
      setFotoYazilan(yazilan); setFotoOneri(o); setFotoOneriKey(quelle(b))
      if (!o.baslik && !o.aciklama && !o.marka && !o.model && !o.kategoriSlug && !o.barkod && !o.metin)
        setFotoOneriHata(t('Bu fotoğraftan öneri çıkmadı. Bilgileri kendin girebilirsin.'))
    } catch {
      setFotoOneriHata(t('Fotoğraf okunamadı. Bilgileri kendin girebilirsin.'))
    } finally { setFotoOkunuyor(false) }
  }
  // ── Paket E: Cloud-Stufe „Daha iyi tanı“ (nur wenn im Admin eingeschaltet, nach Einwilligung) ──
  // Das Foto geht verkleinert an den Kap-Beni-Server und von dort an Claude (Anthropic, ABD); es wird nicht gespeichert.
  const bulutTani = async (onayJetzt = false) => {
    const b = bilder[0]
    if (!b || !yzBulut?.bulut) return
    setBulutLaeuft(true); setFotoOneriHata(null)
    try {
      if (onayJetzt) { await yzOnayVer(yzBulut.onay_surum); setYzBulut({ ...yzBulut, onay: true }) }
      else if (!yzBulut.onay) { setBulutOnayFrage(true); return }
      setBulutOnayFrage(false)
      const blob = b.art === 'neu' ? b.datei
        : await fetch(mutlakUrl(b.url)).then((r) => { if (!r.ok) throw new Error('foto'); return r.blob() })
      const r = await yzBulutTani(blob, analizRef.current, fotoOneri)
      if (typeof r.kalan === 'number') setYzBulut((p) => p ? { ...p, kalan: r.kalan } : p)
      const basis: FotoOneri = { ...(fotoOneri || { kaynak: 'cihaz' }), baslik: r.baslik || fotoOneri?.baslik, marka: r.marka || fotoOneri?.marka, model: r.model || fotoOneri?.model }
      const z = await yzZuordnen(r, basis)
      // E2E4 F2: yasaklı → keine Felder (vorher wurde z. B. Marke „Bird“ geschrieben), Hinweis im Foto-Schritt
      if (z.yasakli) { setYzHinweis('yasakli'); setFotoOneri(null); setFotoOneriKey(quelle(b)); return }
      // E2E4 F2: auch „Bu fotoğraftan öneri çıkmadı“ der Geräte-Erkennung ist nach einem Cloud-Ergebnis überholt
      setYzHinweis((h) => h === 'yasakli' || (h === 'bos' && (z.o.baslik || z.o.kategoriSlug)) ? '' : h)
      const o = z.o
      const yazilan: string[] = []
      if (o.baslik && !title.trim()) { fotoOneriUygula('baslik', o.baslik); yazilan.push('baslik') }
      for (const alan of ['marka', 'model'] as const) {
        const v = o[alan]; const td = ozTanim(alan)
        if (v && td && !String(ozellikDeger[String(td.id)] || '').trim() && ozPassend(td, v)) { fotoOneriUygula(alan, v); yazilan.push(alan) }
      }
      setFotoYazilan((p) => [...p, ...yazilan]); setFotoOneri(o); setFotoOneriKey(quelle(b))
    } catch (e: any) {
      setFotoOneriHata(e?.message === 'Unauthorized' ? t('Lütfen giriş yapın.') : (e?.message || t('Bulut tanıma şu anda yapılamadı.')))
    } finally { setBulutLaeuft(false) }
  }
  const bulutOnayKutusu = () => bulutOnayFrage ? (
    <div className="iv-hint" role="dialog" aria-label={t('Daha iyi tanı')} style={{ display: 'block', background: '#fff', padding: 12, borderRadius: 12, marginTop: 8, lineHeight: 1.55 }}>
      <b>{t('Fotoğrafın buluta gönderilsin mi?')}</b>
      <p style={{ margin: '6px 0' }}>{t("Daha iyi tanıma için kapak fotoğrafın küçültülerek Kap Beni sunucusuna, oradan yapay zekâ hizmeti Anthropic'e (ABD) gönderilir. Bu, kişisel verilerin yurt dışına aktarılması anlamına gelir (KVKK m. 9). Fotoğraf kaydedilmez ve yapay zekâ eğitiminde kullanılmaz; yalnızca öneri oluşturmak için işlenir. Fotoğrafta yüz, kimlik veya adres olmamasına dikkat et.")}</p>
      <p style={{ margin: '0 0 8px', fontSize: 12 }}>{t('Günlük hak: {n}. Bu onayı istediğin zaman geri alabilirsin; geri almak için bize yaz.', { n: yzBulut?.gunluk_limit ?? 0 })} <a href="#/kvkk" target="_blank" rel="noopener noreferrer">{t('KVKK Aydınlatma Metni')}</a></p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="kb-btn kb-btn-red kb-btn-sm" disabled={bulutLaeuft} onClick={() => void bulutTani(true)}>{t('Kabul ediyorum, gönder')}</button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setBulutOnayFrage(false)}>{t('Vazgeç')}</button>
      </div>
    </div>
  ) : null
  // ── YZ-Weg (Sammelliste 3, Punkt 1): Foto zuerst, dann belegt die Handy-KI vor ──
  // YZ-Test Y4: Das Foto wird vor dem Zuschnitt geprüft (Format, leer, lesbar; HEIC → Server-Umwandlung).
  // Jeder Fehler erscheint als Meldung auf der Startseite statt still zu bleiben.
  const yzFotoSecildi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    secimBekliyor.current = false
    const roh = Array.from(e.target.files || [])
    if (e.target) e.target.value = ''
    setYzFotoHata('')
    if (!roh.length) return   // leere Auswahl = Abbruch (ältere WebViews melden ihn als change ohne Datei)
    setYzKaynak(false)
    setFotoHazirlaniyor('okunuyor')
    try {
      const datei = await okunurFoto(roh[0], { onDonusum: () => setFotoHazirlaniyor('donusum') })
      setKirp({ datei, rest: roh.slice(1) })
    } catch (err) {
      setYzFotoHata(fotoHataMetni(err, roh[0].name))
    } finally { setFotoHazirlaniyor('') }
  }
  // Rückkehr aus der Systemauswahl ohne change- und ohne cancel-Ereignis = Foto kam nicht an → Meldung.
  useEffect(() => {
    if (!asistanVar) return
    let zeit = 0
    const zurueckGekommen = () => {
      if (!secimBekliyor.current) return
      window.clearTimeout(zeit)
      zeit = window.setTimeout(() => {
        if (!secimBekliyor.current) return
        secimBekliyor.current = false
        setYzFotoHata(t('Seçtiğin fotoğraf uygulamaya ulaşmadı. Lütfen tekrar seç; olmazsa kamerayla çek veya başka bir klasörden seç.'))
      }, 4000)
    }
    const abgebrochen = () => { secimBekliyor.current = false }
    const sichtbar = () => { if (document.visibilityState === 'visible') zurueckGekommen() }
    window.addEventListener('focus', zurueckGekommen)
    document.addEventListener('visibilitychange', sichtbar)
    const inputs = [yzFileRef.current, yzKameraRef.current].filter(Boolean) as HTMLInputElement[]
    inputs.forEach((i) => i.addEventListener('cancel', abgebrochen))
    let abo: { remove: () => void } | null = null
    let aktiv = true
    import('@capacitor/app').then(({ App }) => App.addListener('resume', zurueckGekommen))
      .then((h) => { if (aktiv) abo = h; else h.remove() }).catch(() => {})
    return () => {
      aktiv = false; window.clearTimeout(zeit)
      window.removeEventListener('focus', zurueckGekommen)
      document.removeEventListener('visibilitychange', sichtbar)
      inputs.forEach((i) => i.removeEventListener('cancel', abgebrochen))
      abo?.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asistanVar, schritt])
  const yzSecimAc = (ref: React.RefObject<HTMLInputElement>) => {
    setYzFotoHata('')
    secimBekliyor.current = true
    ref.current?.click()
  }
  const yzVerarbeiten = async (roh: File[]) => {
    setYzLaeuft(true); setFotoOneriHata(null); setYzFotoHata('')
    try {
      const neu = await dateienUebernehmen(roh)
      if (!neu.length) { setYzLaeuft(false); setYzFotoHata(t('Fotoğraf eklenemedi. Lütfen tekrar dene veya başka bir fotoğraf seç.')); return }
      const analiz = await IlanAsistan.analiz({ base64: await base64Oku(neu[0]) })
      analizRef.current = analiz
      const o0 = oneriCikar(analiz)
      const z = await yzZuordnen(await yzTaniHole(analiz, o0), o0)
      // YZ-Test 22: ohne erkannte Kategorie, aber mit Titel aus dem Fototext → Açıklama nur aus dem Titel,
      // damit sie nach der eigenen Kategoriewahl nicht leer bleibt (mit Kategorie macht das yzZuordnen)
      const o = !z.yasakli && !z.o.aciklama && z.o.baslik
        ? { ...z.o, aciklama: t('{urun} satılık.', { urun: z.o.baslik }).slice(0, ACIKLAMA_MAX) } : z.o
      const yazilan: string[] = []
      if (o.baslik && !title.trim()) { fotoOneriUygula('baslik', o.baslik); yazilan.push('baslik') }
      if (o.aciklama && !description.trim()) { fotoOneriUygula('aciklama', o.aciklama); yazilan.push('aciklama') }
      // Zustand nur, wenn das Gerätemodell (Nano) einen Hinweis gibt; ML Kit allein erkennt keinen Zustand
      if (o.durum && !condition) { setCondition(o.durum); yazilan.push('durum') }
      // Marke/Modell erst, wenn die Felder der Kategorie geladen sind (Effekt unten)
      if (o.marka || o.model) setYzBekleyen({ marka: o.marka, model: o.model })
      setFotoYazilan(yazilan); setFotoOneri(o)
      setBilder((p) => { if (p[0]) setFotoOneriKey(quelle(p[0])); return p })
      const kat = kategoriTreffer(o.kategoriSlug, z.liste)
      const etwas = !!(o.baslik || o.aciklama || o.marka || o.model || o.durum || kat)
      if (z.yasakli) { setYzHinweis('yasakli'); geheZu(0) }
      else if (kat) { setYzHinweis('bilgiler'); waehle(kat.h, kat.slug, kat.label) }
      else { setYzHinweis(etwas ? 'kategori' : 'bos'); geheZu(0) }
    } catch {
      setYzHinweis('bos'); geheZu(0)
    } finally { setYzLaeuft(false) }
  }
  useEffect(() => {
    if (!yzBekleyen || !tanimlar.length) return
    const yaz: string[] = []
    for (const alan of ['marka', 'model'] as const) {
      const v = yzBekleyen[alan]; const td = ozTanim(alan)
      if (v && td && !String(ozellikDeger[String(td.id)] || '').trim() && ozPassend(td, v)) { fotoOneriUygula(alan, v); yaz.push(alan) }
    }
    if (yaz.length) setFotoYazilan((p) => [...p, ...yaz])
    setYzBekleyen(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tanimlar, yzBekleyen])

  // YZ-Test Y2/Y5: was die YZ vorgeschlagen hat, sofort und vollständig zeigen – auch die Kategorie mit Güven
  // und Başlık/Açıklama, wenn noch keine Kategorie gewählt ist (vorher erst nach eigener Kategoriewahl sichtbar).
  const yzOneriListesi = () => {
    const o = fotoOneri
    if (!o) return null
    const kat = kategoriTreffer(o.kategoriSlug)
    const durumEt = o.durum ? DURUM_SECENEKLERI.find((d) => d.kod === o.durum)?.etiket : undefined
    const zeilen: [string, string][] = []
    if (kat) zeilen.push([t('Kategori'), `${kat.label}${o.kategoriGrund ? ` (${o.kategoriGrund})` : ''}`])
    else if (o.kategoriGrund) zeilen.push([t('Güven'), o.kategoriGrund])
    if (o.baslik) zeilen.push([t('Başlık'), o.baslik])
    if (o.aciklama) zeilen.push([t('Açıklama'), o.aciklama.length > 160 ? o.aciklama.slice(0, 160) + '…' : o.aciklama])
    if (o.marka) zeilen.push([t('Marka'), o.marka])
    if (o.model) zeilen.push([t('Model'), o.model])
    if (durumEt) zeilen.push([t('Durum'), t(durumEt)])
    if (!zeilen.length) return null
    return (
      <span style={{ display: 'block', marginTop: 8 }} data-f="yzOneri">
        {zeilen.map(([k, v]) => (
          <span key={k} style={{ display: 'block', fontSize: 13, lineHeight: 1.5 }}><b>{k}:</b> {v}</span>
        ))}
      </span>
    )
  }
  // Fix 8b K5: „Tanınan ürün: El kremi → Kozmetik › Kremler (%92)“, 2–3 Vorschläge, jederzeit änderbar
  // Fix 19: `ohneKnopf` = Slug, für den der Foto-Vorschlag darüber schon „Bu kategoriye geç“ zeigt (Knopf nur einmal)
  const yzTaniKutusu = (ohneKnopf?: string) => {
    const r = yzTani
    if (!r) return null
    const urun = (r.urun_ceviri && r.urun_ceviri[aktifDil()]) || r.urun
    const kat = r.kategori ? kategoriTreffer(r.kategori.slug) : null
    const oneriler = (r.oneriler || []).map((x) => ({ x, td: kategoriTreffer(x.slug) })).filter((y) => y.td && y.td.slug !== slug)
    const yuzde = (g?: number) => (g != null ? ` %${Math.round(Math.min(1, g) * 100)}` : '')
    return (
      <span style={{ display: 'block', marginTop: 8, fontSize: 13, lineHeight: 1.55 }} data-f="yzTani">
        {urun && <span style={{ display: 'block' }}><b>{t('Tanınan ürün:')}</b> {urun}{kat ? <> → {kat.label}<span style={{ color: 'var(--mute)' }}>{yuzde(r.guven)}</span></> : null}</span>}
        {kat && slug !== kat.slug && kat.slug !== ohneKnopf && (
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" style={{ marginTop: 6 }} onClick={() => waehle(kat.h, kat.slug, kat.label)}>{t('Bu kategoriye geç')}</button>
        )}
        {r.yeni_kategori && kat && <span style={{ display: 'block', marginTop: 4 }}>{r.yeni_ana ? t('Bu ürün için yeni bir ana kategori oluşturuldu; herkes görebilir.') : t('Bu ürün için yeni bir alt kategori oluşturuldu.')}</span>}
        {oneriler.length > 0 && (
          <span style={{ display: 'block', marginTop: 6 }}>
            <span style={{ display: 'block', marginBottom: 4 }}>{kat ? t('Başka bir kategori mi?') : t('Yapay zekâ emin değil. Uygun kategoriyi seç:')}</span>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {oneriler.map(({ x, td }) => (
                <button key={x.slug} type="button" className="kb-chip kb-chip-umbruch" onClick={() => waehle(td!.h, td!.slug, td!.label)}>{td!.label}<span style={{ color: 'var(--mute)', fontWeight: 500 }}>{yuzde(x.guven)}</span></button>
              ))}
            </span>
          </span>
        )}
        <small style={{ display: 'block', marginTop: 4, color: 'var(--mute)' }}>{t('Kategoriyi istediğin zaman değiştirebilirsin.')}</small>
      </span>
    )
  }
  const yzHinweisKutusu = () => yzHinweis && (schritt === 0 || schritt === 1) ? (
    <div className="iv-ki" style={{ background: '#F4F1FF', whiteSpace: 'normal', marginBottom: 12 }} role="status">
      <div style={{ alignItems: 'flex-start', marginTop: 0 }}>
        <i className="ti ti-sparkles" aria-hidden="true" style={{ color: 'var(--red)', fontSize: 18 }} />
        <span style={{ flex: 1 }}>
          {yzHinweis === 'bilgiler' && t('Yapay zekâ fotoğrafından kategori ve bilgileri önerdi. Lütfen kontrol et ve eksikleri tamamla; son söz senin.')}
          {yzHinweis === 'kategori' && t('Yapay zekâ kategoriyi bulamadı. Bulduğu bilgiler aşağıda; kategoriyi seçince forma aktarılır.')}
          {yzHinweis === 'bos' && t('Bu fotoğraftan öneri çıkmadı. Kategoriyi ve bilgileri kendin seçebilirsin; fotoğrafın eklendi.')}
          {yzHinweis === 'yasakli' && t("Bu ürün yasaklı ürünler listesindeki bir gruba benziyor; bu yüzden kategori önerilmedi. Yasaklı ürünler Kap Beni'de ilan edilemez.")}
          {yzHinweis === 'bilgiler' && yzYeniKat && !yzTani && <><br />{t('Bu ürün için yeni bir alt kategori oluşturuldu.')}</>}
          {(yzHinweis === 'bilgiler' || yzHinweis === 'kategori') && yzOneriListesi()}
          {(yzHinweis === 'bilgiler' || yzHinweis === 'kategori') && yzTaniKutusu()}
        </span>
        <button type="button" className="kb-x kb-x-xs" aria-label={t('Kapat')} onClick={() => setYzHinweis('')}><i className="ti ti-x" /></button>
      </div>
    </div>
  ) : null

  const sBasla = () => (
    <div className="iv-box iv-basla">
      <h2>{t('Nasıl başlamak istersin?')}<small>{t('Yapay zekâ desteğiyle mi ilan vermek istersin, yoksa kendin mi seçersin?')}</small></h2>
      {/* YZ-Test Y3/Y4: image/* (auch AVIF/HEIC in der Systemauswahl) und nur EIN Foto – so kehrt die
          Systemauswahl beim ersten Tippen zurück; weitere Fotos kommen in Schritt „Fotoğraflar“ dazu. */}
      <input ref={yzFileRef} type="file" accept="image/*" hidden onChange={(e) => void yzFotoSecildi(e)} />
      <input ref={yzKameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void yzFotoSecildi(e)} />
      <div className="iv-basla-sec">
        {/* Fix 17e: Formular-Auswahl (grün mit Haken), gewählt solange die Foto-Quelle offen ist */}
        <button type="button" aria-pressed={yzKaynak} aria-expanded={yzKaynak} onClick={() => setYzKaynak((v) => !v)} disabled={yzLaeuft || !!fotoHazirlaniyor}>
          <i className="ti ti-sparkles" aria-hidden="true" />
          <b>{yzLaeuft ? t('Fotoğraf telefonunda okunuyor…') : fotoHazirlaniyor ? t('Fotoğraf hazırlanıyor…') : t('Yapay zekâ desteğiyle')}</b>
          <small>{t('Önce fotoğrafı çek veya seç. Telefonun kategori, başlık, açıklama ve marka/model önerir; sen kontrol edip tamamlarsın.')}</small>
        </button>
        <button type="button" onClick={() => geheZu(0)} disabled={yzLaeuft}>
          <i className="ti ti-list-check" aria-hidden="true" />
          <b>{t('Kendim seçerim')}</b>
          <small>{t('Kategoriyi seç, bilgileri doldur, fotoğraf ekle, fiyatı belirle.')}</small>
        </button>
      </div>
      {yzKaynak && !yzLaeuft && (
        <div role="group" aria-label={t('Fotoğrafı nereden eklemek istersin?')}>
          <p className="iv-note" style={{ marginTop: 12 }}>{t('Fotoğrafı nereden eklemek istersin?')}</p>
          <div className="iv-yz-kaynak">
            <button type="button" onClick={() => yzSecimAc(yzKameraRef)}><i className="ti ti-camera" aria-hidden="true" />{t('Kamerayla çek')}</button>
            <button type="button" onClick={() => yzSecimAc(yzFileRef)}><i className="ti ti-photo" aria-hidden="true" />{t('Galeriden seç')}</button>
          </div>
        </div>
      )}
      {fotoHazirlaniyor === 'donusum' && (
        <p className="iv-note" role="status">{t('Bu fotoğraf biçimi telefonda açılamıyor; Kap Beni sunucusunda JPEG’e dönüştürülüyor (kaydedilmez)…')}</p>
      )}
      {yzFotoHata && <div className="iv-hint" role="alert" style={{ display: 'block', marginTop: 12 }}>{yzFotoHata}</div>}
      {kirp && (
        <FotoKirp datei={kirp.datei}
          onAbbruch={() => setKirp(null)}
          onFertig={(f) => { const rest = kirp.rest; setKirp(null); void yzVerarbeiten([f, ...rest]) }} />
      )}
      <p className="iv-note">{t('Fotoğrafın telefonunda okunur ve telefondan çıkmaz; kategori için yalnızca tanınan kelimeler Kap Beni sunucusuna, gerekirse yapay zekâ hizmetine (Anthropic, ABD) gönderilir. İlanın içeriğini sen belirlersin.')}</p>
    </div>
  )

  const fotoOneriKutusu = () => {
    const o = fotoOneri && bilder[0] && fotoOneriKey === quelle(bilder[0]) ? fotoOneri : null
    const ROZET: React.CSSProperties = { fontSize: 10.5, fontWeight: 800, color: 'var(--red)', boxShadow: 'inset 0 0 0 1.2px var(--red)', borderRadius: 999, padding: '1px 7px', textTransform: 'uppercase', letterSpacing: '.03em' }
    const satir = (alan: OneriAlan, etiket: string, deger: string | undefined, simdiki: string) => deger ? (
      // Sammelliste 4 (P9): Zeile bricht um – Etikett + Aktion oben, Wert in eigener Zeile (CSS .iv-os)
      <div key={alan} className="iv-os">
        <span style={ROZET}>{t('Öneri')}</span>
        <b>{etiket}</b>
        <span className="w">{alan === 'aciklama' && deger.length > 160 ? deger.slice(0, 160) + '…' : deger}</span>
        {fotoYazilan.includes(alan) ? <span className="iv-opt a">{t('boş alana yazıldı')}</span>
          : simdiki.trim() === deger.trim() ? <span className="iv-opt a">{t('alanda')}</span>
          : <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm a" onClick={() => { fotoOneriUygula(alan, deger); setFotoYazilan((p) => [...p, alan]) }}>{t('Kullan')}</button>}
      </div>
    ) : null
    const kat = o?.kategoriSlug ? kategoriTreffer(o.kategoriSlug) : null
    const katPasst = !!(o?.kategoriSlug && kategoriPasst(o.kategoriSlug))
    return (
      <div className="iv-ki" data-f="fotoOneri" style={{ background: '#F4F1FF', marginTop: 12, whiteSpace: 'normal' }}>
        {yzHinweis === 'yasakli' && (
          // E2E4 F2: vorher sah der Verkäufer im Foto-Schritt nichts, der Hinweis tauchte erst später auf
          <div className="iv-hint" role="alert" style={{ display: 'block', marginBottom: 8 }}>
            {t("Bu ürün yasaklı ürünler listesindeki bir gruba benziyor; bu yüzden kategori önerilmedi. Yasaklı ürünler Kap Beni'de ilan edilemez.")}
          </div>
        )}
        <div style={{ alignItems: 'center', flexWrap: 'wrap', marginTop: 0 }}>
          {asistanVar ? (
            <button type="button" className="iv-mini" onClick={fotodanDoldur} disabled={fotoOkunuyor}>
              <i className="ti ti-sparkles" aria-hidden="true" />{fotoOkunuyor ? t('Fotoğraf telefonunda okunuyor…') : t('Fotoğraftan doldur')}
            </button>
          ) : (
            <button type="button" className="iv-mini" onClick={() => void bulutTani()} disabled={bulutLaeuft || yzBulut?.kalan === 0}>
              <i className="ti ti-sparkles" aria-hidden="true" />{bulutLaeuft ? t('Yapay zekâ inceliyor…') : t('Fotoğraftan doldur')}
              {typeof yzBulut?.kalan === 'number' && <span className="iv-opt"> ({t('bugün {n} hak', { n: yzBulut.kalan })})</span>}
            </button>
          )}
          {!o && !fotoOkunuyor && <span style={{ fontSize: 12, color: 'var(--mute)' }}>{t('Kapak fotoğrafından başlık, marka ve kategori önerisi')}</span>}
          {asistanVar && yzBulut?.bulut && o && (
            <button type="button" className="iv-mini" onClick={() => void bulutTani()} disabled={bulutLaeuft || fotoOkunuyor || yzBulut.kalan === 0}>
              <i className="ti ti-cloud" aria-hidden="true" />{bulutLaeuft ? t('Yapay zekâ inceliyor…') : t('Daha iyi tanı')}
              {typeof yzBulut.kalan === 'number' && <span className="iv-opt"> ({t('bugün {n} hak', { n: yzBulut.kalan })})</span>}
            </button>
          )}
        </div>
        {bulutOnayKutusu()}
        {fotoOneriHata && <div className="iv-hint">{fotoOneriHata}</div>}
        {o && (
          <div style={{ display: 'block' }}>
            {satir('baslik', t('Başlık'), o.baslik, title)}
            {satir('aciklama', t('Açıklama'), o.aciklama, description)}
            {ozTanim('marka') && satir('marka', t('Marka'), o.marka, wertVon('marka'))}
            {ozTanim('model') && satir('model', t('Model'), o.model, wertVon('model'))}
            {kat && (
              <div className="iv-os">
                <span style={ROZET}>{t('Öneri')}</span>
                <b>{t('Kategori')}</b>
                <span className="w">{kat.label}{o.kategoriGrund ? <span className="iv-opt"> ({o.kategoriGrund})</span> : null}</span>
                {katPasst ? <span className="iv-opt a">{t('seçili')}</span>
                  : <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm a" onClick={() => waehle(kat.h, kat.slug, kat.label)}>{t('Bu kategoriye geç')}</button>}
              </div>
            )}
            {o.barkod && <div className="iv-hint" style={{ display: 'block' }}>{t('Barkod:')} {o.barkod}</div>}
            {o.metin && <div className="iv-hint" style={{ display: 'block' }}>{t('Fotoğraftaki yazı:')} {o.metin}</div>}
          </div>
        )}
        {o && yzTaniKutusu(kat && !katPasst ? kat.slug : undefined)}
        <small style={{ display: 'block', marginTop: 8, color: 'var(--mute)' }}>{asistanVar
          ? t('Fotoğrafın telefonunda okunur ve telefondan çıkmaz; kategori için yalnızca tanınan kelimeler Kap Beni sunucusuna, gerekirse yapay zekâ hizmetine (Anthropic, ABD) gönderilir. İlanın içeriğini sen belirlersin.')
          : t('Fotoğraf yalnızca onayınla, küçültülerek yapay zekâ hizmetine gönderilir ve kaydedilmez. İlanın içeriğini sen belirlersin.')}</small>
      </div>
    )
  }

  // ── Pruefung je Schritt ──
  // Groesse dessen, was beim Speichern hochgeladen wird (nur neue Fotos + neues Video)
  const medienBytes = () => bilder.reduce((s, b) => s + (b.art === 'neu' ? b.datei.size : 0), 0) + (video ? video.size : 0)
  const pruefe = (n: number): string[] => {
    const b: string[] = []
    if (n === 0 && !slug) b.push('kat')
    if (n === 1) {
      bilgiFelder.forEach((td) => { if (td.zorunlu && !String(ozellikDeger[String(td.id)] || '').trim()) b.push('oz' + td.id) })
      if (durumNoetig && !condition) b.push('durum')
      if (!title.trim()) b.push('baslik')
      if (description.trim().length < 10) b.push('aciklama')
      if (!city.trim()) b.push('il')
    }
    if (n === 2 && !bilder.length) b.push('foto')
    if (n === 2 && medienBytes() > GESAMT_BYTE) b.push('medienGroesse')
    if (n === 3) {
      if (!(Number(price) > 0)) b.push('fiyat')
      preisFelder.forEach((td) => { if (td.zorunlu && !String(ozellikDeger[String(td.id)] || '').trim()) b.push('oz' + td.id) })
      if (teslimSichtbar && !eldenTeslim && !kargoVar) b.push('teslim')
    }
    if (n === 4 && !bearbeiten) {
      if (!kural) b.push('kural')
    }
    return b
  }
  const markiere = (b: string[]) => {
    setBad(new Set(b))
    if (!b.length) return true
    window.setTimeout(() => {
      const el = kutu.current?.querySelector(`[data-f="${b[0]}"]`) as HTMLElement | null
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 30)
    return false
  }
  const nachOben = () => { const s = kutu.current?.closest('.kb-ivm'); if (s) s.scrollTo({ top: 0, behavior: 'smooth' }) }
  const geheZu = (n: number) => { setSchritt(n); setBad(new Set()); nachOben() }
  const weiter = () => {
    if (!markiere(pruefe(schritt))) return
    if (schritt < 4) geheZu(schritt + 1)
    else absenden()
  }

  // Nur Werte sichtbarer Felder der aktuellen Kategorie senden
  const ozellikPaket = () => {
    const sichtbar = [...bilgiFelder, ...preisFelder]
    return Object.fromEntries(sichtbar.map((td) => [String(td.id), String(ozellikDeger[String(td.id)] || '').trim()]).filter(([, v]) => v))
  }

  const absenden = async (farkliUrun = false) => {
    setTekrar(null)
    // Bis hierher alle Schritte pruefen (bei Bearbeiten springt man frei)
    for (let n = 0; n <= 4; n++) {
      const b = pruefe(n)
      if (b.length) { setSchritt(n); window.setTimeout(() => markiere(b), 0); return }
    }
    setSpeichert(true)
    setErrors((p) => { const { speichern, ...rest } = p; return rest })
    const ozellikler = ozellikPaket()
    const fiyat = Number(price)
    const pazarlikWert = pazarlikAktiv   // Kiralama hat keine Wahl Sabit/Pazarlık (Server erzwingt das ebenfalls)
    const teslim = teslimSichtbar ? { eldenTeslim, kargoVar, stok } : {}
    try {
      if (bearbeiten && vorgabe && onSave) {
        const neueDateien: File[] = []
        const sirala = bilder.map((b) => {
          if (b.art === 'bestand') return b.url
          neueDateien.push(b.datei)
          return `#yeni:${neueDateien.length - 1}`
        })
        const bilderStand = bilder
        await Promise.resolve(onSave({
          uuid: vorgabe.uuid, baslik: title.trim(), aciklama: description.trim(), fiyat, kategoriSlug: slug,
          durum: durumNoetig ? condition : '', sehir: city, ilce: district, sirala, ozellikler, pazarlik: pazarlikWert, ...teslim,
          neueDateien, video: videoErlaubt ? video : null, videoEntfernen: !!vorgabe.videoUrl && !videoVorschau,
        }))
        // Fix 17: weiße Fassungen (und ggf. Süper-Hak) nach dem Speichern übernehmen
        if (bilderStand.some((b) => b.beyaz && apModus(b) === 'beyaz') || superPlan === 'hak') {
          const h = await arkaPlanNachziehen(vorgabe.uuid, bilderStand)
          const plan = superPlan
          if (plan === 'satin' && !IST_APP) superKasseAc({ mod: 'bireysel', ilanId: vorgabe.uuid })
          if (h) setApHinweis(h)
        }
        return
      }
      const dateien = bilder.filter((b): b is Extract<Bild, { art: 'neu' }> => b.art === 'neu').map((b) => b.datei)
      const listing: Listing = {
        id: `listing_${Date.now()}`,
        title: title.trim(),
        price: fiyat,
        category: pfad.join(' > '),
        categorySlug: slug,
        location: district ? `${city}, ${district}` : city,
        date: 'Şimdi',
        image: (bilder[0] && quelle(bilder[0])) || '',
        description: description.trim(),
        sellerName: 'Siz',
        sellerPhone: '',
        isFavorite: false,
        condition: DURUM_ETIKET[condition] || '',
      }
      const sonuc = await onAddListing(listing, dateien.length ? dateien : undefined, videoErlaubt ? video : null, { durum: durumNoetig ? condition : '', ozellikler, pazarlik: pazarlikWert, ...teslim, farkliUrun })
      // Fix 17: gewählte weiße Fassungen hochladen und ggf. den Süper-Hak einlösen, bevor „Yayında“ erscheint
      if (sonuc?.ilan?.uuid && (beyazSayisi > 0 || superPlan === 'hak')) setApHinweis(await arkaPlanNachziehen(sonuc.ilan.uuid, bilder))
      if (sonuc?.ilan?.uuid) setFertig({ uuid: sonuc.ilan.uuid, aktif: sonuc.ilan.ilan_durum === 'aktif', silme: sonuc.silme_tarihi || null })
      // Fix 3: veröffentlicht → Entwurf verwerfen
      if (sonuc?.ilan?.uuid && konto) taslakSil(konto)
      // Paket E (Stufe 2): bestätigte Kategorie zu Marke/Modell lernen
      if (sonuc?.ilan?.uuid && kategorieDbId) yzOgren(kategorieDbId, wertVon('marka'), wertVon('model'))
      nachOben()
    } catch (err: any) {
      if (err?.kod === 'TEKRAR_ILAN' && err?.daten?.ilan) { setTekrar({ kesin: !!err.daten.kesin, ilan: err.daten.ilan }); return }   // Fix 35
      // Verbotenes Produkt (Burak 22.12.2026): Server sperrt die Veröffentlichung. Felder bleiben
      // bearbeitbar; der Hinweis erscheint übersetzt, nicht als roher türkischer Servertext.
      if (err?.kod === 'yasakli_urun') {
        setErrors((p) => ({ ...p, speichern: t("Bu ürün Kap Beni'de yasaklı ürünler arasında olduğu için ilan yayınlanamaz. Ayrıntılar: Yasaklı Ürünler.") }))
        setYzHinweis('yasakli')
        return
      }
      const m = err?.message || t('İlan kaydedilemedi.')
      setErrors((p) => ({ ...p, speichern: m === 'Unauthorized' ? t('Oturumunuz sona ermiş. Lütfen yeniden giriş yapın.') : m }))
    } finally { setSpeichert(false) }
  }

  // Hinweis ins Bild holen: der Knopf „Yayınla“ klebt unten, der Kasten kann außerhalb liegen
  useEffect(() => { if (tekrar) document.querySelector('.iv-tekrar')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [tekrar])
  const tekrarZiel = Math.min((tekrar?.ilan.stok_adet || 0) + stok, stokMax)
  const tekrarArtir = async () => {
    if (!tekrar) return
    setSpeichert(true)
    try {
      const r = await ve.patch<{ stok_adet: number }>(`/ilanlar/${tekrar.ilan.uuid}/stok`, { adet: tekrarZiel })
      setTekrar({ ...tekrar, tamam: r.stok_adet })
    } catch (err: any) { setErrors((p) => ({ ...p, speichern: err?.message || t('İşlem yapılamadı. Lütfen tekrar deneyin.') })) }
    finally { setSpeichert(false) }
  }

  const handleDelete = async () => {
    if (!vorgabe || !onDelete) return
    setLoescht(true)
    try { await Promise.resolve(onDelete(vorgabe.uuid)) }
    catch (err: any) { setLoeschFrage(false); setErrors((prev) => ({ ...prev, speichern: err?.message || t('İlan silinemedi.') })) }
    finally { setLoescht(false) }
  }

  // ── Bausteine ──
  const lab = (text: string, pflicht: boolean) => (
    <span className="iv-lb">{text}{pflicht ? <span className="iv-req">*</span> : <>{' '}<span className="iv-opt">{t('isteğe bağlı')}</span></>}</span>
  )
  const cls = (k: string, breit = false) => `iv-f${breit ? '' : ' w'}${bad.has(k) ? ' bad' : ''}`

  const feld = (td: OzellikTanim) => {
    const wert = ozellikDeger[String(td.id)] || ''
    const k = 'oz' + td.id
    // Fix 6: Textfelder (Marke, Model …) bekommen „wt“ → auf schmalen Handys volle Breite, damit Platzhalter nicht abgeschnitten werden
    if (td.serbest) return (
      <div key={td.id} className={cls(k) + ' wt'} data-f={k}>
        {lab(tk(td.etiket), td.zorunlu)}
        <Combobox value={wert} onChange={(v) => ozellikSetzen(td.id, v)} secenekler={td.secenekler}
          placeholder={t('Seçin veya yazın')} className="iv-cb" ariaLabel={tk(td.etiket)} />
      </div>
    )
    if (td.tip === 'secim' && td.secenekler.length > 12) return (
      <div key={td.id} className={cls(k)} data-f={k}>
        {lab(tk(td.etiket), td.zorunlu)}
        <Rad werte={td.secenekler} wert={wert} start={Math.min(5, td.secenekler.length - 1)} label={tk(td.etiket)} onChange={(v) => ozellikSetzen(td.id, v)} />
      </div>
    )
    if (td.tip === 'secim') return (
      <div key={td.id} className={cls(k, td.secenekler.length > 3 || td.secenekler.some((o) => o.length > 12))} data-f={k}>
        {lab(tk(td.etiket), td.zorunlu)}
        <div className="iv-chs" role="radiogroup" aria-label={tk(td.etiket)}>
          {td.secenekler.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={wert === o} className={`iv-ch${wert === o ? ' on' : ''}`}
              onClick={() => ozellikSetzen(td.id, wert === o && !td.zorunlu ? '' : o)}>{tk(o)}</button>
          ))}
        </div>
      </div>
    )
    if (td.tip === 'sayi' && td.alan_adi === 'yil') {
      const buYil = new Date().getFullYear()
      const jahre = Array.from({ length: buYil + 1 - 1960 }, (_, i) => String(buYil + 1 - i))
      return (
        <div key={td.id} className={cls(k)} data-f={k}>
          {lab(tk(td.etiket), td.zorunlu)}
          <Rad werte={jahre} wert={wert} start={7} label={tk(td.etiket)} onChange={(v) => ozellikSetzen(td.id, v)} />
        </div>
      )
    }
    if (td.tip === 'sayi') {
      const u = einheit(td.alan_adi, satisBirimi)
      return (
        <div key={td.id} className={cls(k)} data-f={k}>
          <label htmlFor={`iv_${td.id}`}>{lab(u ? tk(td.etiket).replace(/\s*\((₺|m²|km|%)[^)]*\)/, '') : tk(td.etiket), td.zorunlu)}</label>
          <div className="iv-inp">
            <input id={`iv_${td.id}`} inputMode="numeric" autoComplete="off" placeholder="0" maxLength={11}
              value={fmtZahl(wert)} onChange={(e) => ozellikSetzen(td.id, nurZiffern(e.target.value).slice(0, 9))} />
            {u && <u>{u}</u>}
          </div>
        </div>
      )
    }
    return (
      <div key={td.id} className={cls(k) + ' wt'} data-f={k}>
        <label htmlFor={`iv_${td.id}`}>{lab(tk(td.etiket), td.zorunlu)}</label>
        <div className="iv-inp">
          <input id={`iv_${td.id}`} autoComplete="off" maxLength={120} value={wert}
            placeholder={td.alan_adi === 'uretim_yeri' ? t('İl / ilçe, ör. Denizli') : td.alan_adi === 'model' ? modelOrnek() : ''}
            onChange={(e) => ozellikSetzen(td.id, e.target.value)} />
        </div>
      </div>
    )
  }

  const pfadBox = haupt && (
    <div className="iv-path">
      <KatIcon icon={haupt.icon} />
      <b>{pfad.join(' › ')}{(haupt.yeni || haupt.yakinda) && <> <KatEtiket kat={haupt} /></>}</b>
      <button type="button" onClick={() => { setBlick(haupt.id); geheZu(0) }}>{t('Değiştir')}</button>
    </div>
  )

  // ── Live-Önizleme ──
  const vorschauKarte = () => {
    const tags = tanimlar
      .filter((td) => (td.tip === 'secim' || td.tip === 'sayi') && !PREIS_ALANLAR.has(td.alan_adi) && td.alan_adi !== 'ilan_tipi' && ozellikDeger[String(td.id)])
      .map((td) => {
        const v = ozellikDeger[String(td.id)]
        const u = td.tip === 'sayi' && td.alan_adi !== 'yil' ? einheit(td.alan_adi, satisBirimi) : ''
        return td.tip === 'sayi' && td.alan_adi !== 'yil' ? `${fmtZahl(v)}${u ? ' ' + u : ''}` : tk(v)
      })
    if (durumNoetig && condition) tags.unshift(DURUM_ETIKET[condition] ? t(DURUM_ETIKET[condition]) : '')
    const rozet = ilanTipi ? t(ilanTipi) : (maske === 'kira' ? t('Kiralık') : '')
    return (
      <div className="iv-pv">
        <div className="im">
          {bilder[0] ? <img src={quelle(bilder[0])} alt="" /> : <i className={`ti ${haupt?.icon?.startsWith('ti-') ? haupt.icon : 'ti-photo'}`} aria-hidden="true" />}
          {rozet && <span className="tip">{rozet}</span>}
        </div>
        <div className="bd">
          <div className="pr">{Number(price) > 0 ? mitWaehrung(fmtZahl(price)) : t('Fiyat')} {Number(price) > 0 && preisInfo.per && <small>{preisInfo.per}</small>}</div>
          <div className="tt">{title.trim() || <span style={{ color: 'var(--mute)' }}>{t('İlan başlığı')}</span>}</div>
          <div className="lo">{[district, city].filter(Boolean).join(', ') || t('Konum')} · {haupt?.label || t('Kategori')}{Number(price) > 0 ? ` · ${t(fiyatTuru(pazarlikAktiv))}` : ''}</div>
          {tags.filter(Boolean).length > 0 && <div className="tg">{tags.filter(Boolean).slice(0, 5).map((td, i) => <span key={i}>{td}</span>)}</div>}
        </div>
      </div>
    )
  }

  // ── Schritte ──
  const sKategori = () => {
    const offen = kategoriler.find((k) => k.id === blick)
    return (
      <div className="iv-box">
        {yzHinweisKutusu()}
        <h2>{t('Ne satıyorsun?')}<small>{t('Ana kategoriyi seç, sonra alt kategoriye dokun ya da aşağıdan ara.')}</small></h2>
        {!IST_APP && !bearbeiten && (
          // E2E4 F1: im selben Tab blieb die Maske unsichtbar offen und „+ İlan ver“ reagierte nicht mehr
          <a href="/#/uygulama" target="_blank" rel="noopener noreferrer" className="iv-app-not">
            <i className="ti ti-sparkles" aria-hidden="true" />
            <span>{t('Fotoğraftan yapay zekâ önerisiyle ilan vermek Kap Beni uygulamasında mümkün olacak.')}</span>
          </a>
        )}
        <div className="iv-ks" data-f="kat">
          <i className="ti ti-search" aria-hidden="true" />
          <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder={t('Kategori ara: ör. daire, gulet, iPhone')} autoComplete="off" aria-label={t('Kategori ara')} />
        </div>
        {suche.trim().length > 1 ? (
          treffer.length ? (
            <div className="iv-khit">
              {treffer.map((x) => (
                <button key={x.slug} type="button" onClick={() => waehle(x.h, x.slug, x.titel)}>
                  <KatIcon icon={x.h.icon} /><span><b>{x.titel}</b><small>{x.pfad}</small></span>
                </button>
              ))}
            </div>
          ) : <p className="iv-note">{t('“{q}” için kategori bulunamadı.', { q: wertIsole(suche.trim(), rtl()) })}</p>
        ) : !offen ? (
          <div className="iv-kt">
            {kategoriler.map((c) => (
              <button key={c.id} type="button" onClick={() => (c.gruppen.length ? setBlick(c.id) : waehle(c, c.id, c.label))}>
                <KatIcon icon={c.icon} />{c.label}<KatEtiket kat={c} />
              </button>
            ))}
            {!kategoriler.length && <p className="iv-note" style={{ gridColumn: '1/-1' }}>{t('Kategoriler yükleniyor…')}</p>}
          </div>
        ) : (
          <>
            <button type="button" className="iv-kback" onClick={() => { setBlick(''); setBlick3('') }}>{t('‹ Tüm kategoriler')}</button>
            <div className="iv-path" style={{ marginBottom: 10 }}><KatIcon icon={offen.icon} /><b>{offen.label}{(offen.yeni || offen.yakinda) && <> <KatEtiket kat={offen} /></>}</b></div>
            {(() => {
              // Fix 18: Ebene 3 mit Ebene-4-Kindern – eigene Auswahl (die Ebene-3-Kategorie selbst oder ein Kind)
              const g3 = offen.gruppen.find((g) => g.sub.some((s) => s.id === blick3))
              const s3 = g3?.sub.find((s) => s.id === blick3)
              if (!g3 || !s3 || !s3.sub?.length) return null
              return (
                <div className="iv-kgi" style={{ marginBottom: 12 }}>
                  <button type="button" className="iv-kback" onClick={() => setBlick3('')}>{t('‹ {kat}', { kat: g3.label })}</button>
                  <button type="button" onClick={() => waehle(offen, s3.id, s3.label)}>{s3.label}<span>{t('Tümü →')}</span></button>
                  <div className="iv-subs">
                    {s3.sub.map((v) => <button key={v.id} type="button" onClick={() => waehle(offen, v.id, v.label)}>{v.label}</button>)}
                  </div>
                </div>
              )
            })()}
            <div className="iv-kgl">
              {offen.gruppen.map((g, n) => (
                <div key={g.id} className="iv-kgi" style={{ animationDelay: `${n * 30}ms` }}>
                  <button type="button" onClick={() => waehle(offen, g.id, g.label)}>{g.label}<span>{g.sub.length ? t('Tümü →') : t('Seç →')}</span></button>
                  {g.sub.length > 0 && (
                    <div className="iv-subs">
                      {g.sub.map((s) => <button key={s.id} type="button" aria-expanded={s.sub?.length ? blick3 === s.id : undefined}
                        onClick={() => (s.sub?.length ? setBlick3(s.id) : waehle(offen, s.id, s.label))}>{s.label}{s.sub?.length ? ' ›' : ''}</button>)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    )
  }

  const sBilgiler = () => {
    const raeder = bilgiFelder.filter((td) => (td.tip === 'secim' && !td.serbest && td.secenekler.length > 12) || (td.tip === 'sayi' && td.alan_adi === 'yil'))
    const titel = maske === 'emlak' ? (hauptId === 'emlak' && /arsa/i.test(slug) ? 'Arsa bilgileri' : 'Emlak bilgileri')
      : maske === 'kira' ? 'Kiralama bilgileri' : maske === 'fab' ? 'Fabrika satışı bilgileri' : 'Ürün bilgileri'
    return (
      <>
        {yzHinweisKutusu()}
        <div className="iv-box">
          {pfadBox}
          <h2 style={{ marginTop: 16 }}>{t(titel)}<KatEtiket kat={haupt} />
            <small><span style={{ color: 'var(--red)' }}>*</span> {raeder.length
              ? t('zorunlu alan. Seçenekler dokunarak, {alanlar} kaydırarak seçilir.', { alanlar: raeder.map((td) => kleinTr(td.etiket)).join(' ' + t('ve') + ' ') })
              : t('zorunlu alan. Seçenekler dokunarak seçilir.')}</small>
          </h2>
          <div className="iv-fg">
            {durumNoetig && (
              <div className={cls('durum', true)} data-f="durum">
                {lab(t('Durum'), true)}
                <div className="iv-chs" role="radiogroup" aria-label={t('Durum')}>
                  {DURUM_SECENEKLERI.map((d) => (
                    <button key={d.kod} type="button" role="radio" aria-checked={condition === d.kod} title={t(d.aciklama)}
                      className={`iv-ch${condition === d.kod ? ' on' : ''}`} onClick={() => { setCondition(d.kod); badWeg('durum') }}>{t(d.etiket)}</button>
                  ))}
                </div>
              </div>
            )}
            {bilgiFelder.map(feld)}
          </div>
        </div>
        <div className="iv-box">
          <h2>{t('İlan metni ve konum')}</h2>
          <div className="iv-fg">
            <div className={cls('baslik', true)} data-f="baslik">
              <label htmlFor="iv_baslik">{lab(t('İlan başlığı'), true)}</label>
              <div className="iv-inp"><input id="iv_baslik" maxLength={BASLIK_MAX} value={title} autoComplete="off"
                placeholder={maske === 'emlak' ? t('ör. Satılık 3+1 daire, deniz manzaralı') : t('ör. Tertemiz iPhone 15 Pro, 256 GB')}
                onChange={(e) => { setTitle(e.target.value); badWeg('baslik') }} /></div>
              <div className="iv-cnt">{title.length} / {BASLIK_MAX}</div>
            </div>
            <div className={cls('aciklama', true)} data-f="aciklama">
              <div className="iv-lbrow">
                <label htmlFor="iv_aciklama">{lab(t('Açıklama'), true)}</label>
                <button type="button" className="iv-mini" onClick={kiOner} disabled={kiLaeuft}>
                  <i className="ti ti-sparkles" aria-hidden="true" />{kiLaeuft ? t('Hazırlanıyor…') : t('YZ ile açıklama öner')}
                </button>
              </div>
              {kiOneri && (
                <div className="iv-ki">
                  {kiOneri}
                  <div style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={() => { setDescription(kiOneri.slice(0, ACIKLAMA_MAX)); setKiOneri(null); badWeg('aciklama') }}>{t('Kullan')}</button>
                    <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setKiOneri(null)}>{t('Kapat')}</button>
                  </div>
                  <small style={{ display: 'block', marginTop: 6, color: 'var(--mute)' }}>{t('Öneriyi kontrol et; telefon, IBAN veya WhatsApp bilgisi ekleme.')}</small>
                </div>
              )}
              {yzTani && !fotoOneri && <div className="iv-ki" style={{ background: '#F4F1FF', whiteSpace: 'normal' }} role="status">{yzTaniKutusu()}</div>}
              <div className="iv-inp"><textarea id="iv_aciklama" maxLength={ACIKLAMA_MAX} value={description}
                placeholder={t('Ürünü, durumunu ve önemli detayları anlat.')}
                onChange={(e) => { setDescription(e.target.value); badWeg('aciklama') }} /></div>
              <div className="iv-cnt">{description.length} / {ACIKLAMA_MAX}{description.trim().length > 0 && description.trim().length < 10 ? ' · ' + t('en az 10 karakter') : ''}</div>
              {errors.description && <div className="iv-err">{errors.description}</div>}
            </div>
            <div className="iv-f">
              <div className="iv-lbrow">
                <span className="iv-lb">{t('Konum')}</span>
                <button type="button" className="iv-mini" onClick={konumuKullan} disabled={konumLaeuft}>
                  <i className="ti ti-current-location" aria-hidden="true" />{konumLaeuft ? t('Alınıyor…') : t('Konumu kullan')}
                </button>
              </div>
              {errors.konum && <div className="iv-hint">{errors.konum}</div>}
            </div>
            <div className={`iv-f${bad.has('il') ? ' bad' : ''}`} data-f="il" style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 12 }}>
              <IlIlceAlanlari il={city} ilce={district} onIl={(v) => { setCity(v); badWeg('il') }} onIlce={setDistrict}
                inputCls="iv-cb" labelCls="iv-lb" ilLabel={t('İl') + ' *'} ilceLabel={t('İlçe')} />
            </div>
          </div>
        </div>
      </>
    )
  }

  // Fix 17 + Fix 36c (Burak 22.12.2026): Erklärung + Süper-Wahl zum Arka-plan-Schalter als
  // Dualblock – links die Hintergrund-Erklärung, rechts die Süper-Wahl (nicht mehr allein unten).
  const apKutusu = () => (
    <div className="iv-ap-box iv-ap-dual" id="iv-ap-box" data-testid="iv-ap-box">
      <div className="iv-ap-sol">
        <h3><i className="ti ti-wand" aria-hidden="true" />{t('Arka plan: Orijinal veya Beyaz')}</h3>
        <p>{t('Her fotoğraf için seç: “Orijinal arka plan” fotoğrafı olduğu gibi bırakır, “Beyaz arka plan” ürünün dışındaki her şeyi beyaz yapar. Orijinal her zaman saklanır; istediğin zaman geri dönebilirsin.')}</p>
      </div>
      <div className="iv-ap-sag">
      {superAktiv ? (
        <p data-testid="iv-arka-plan-not" style={{ margin: 0 }}><i className="ti ti-star" aria-hidden="true" /> {t('İlanın Süper İlan; beyaz arka planı hemen kullanabilirsin.')}</p>
      ) : (
        <>
          {!superPlan && (
            <div className="iv-ap-kilit" data-testid="iv-arka-plan-super" role="note">
              <i className="ti ti-lock" aria-hidden="true" />
              <span><b>{t("Süper İlan'a özel")}</b> · {t('Beyaz arka plan, Süper İlan seçtiğinde açılır.')}</span>
            </div>
          )}
          <div className="iv-ap-secim" role="group" aria-label={t('Süper İlan')}>
            {hakVar && (
              <button type="button" role="checkbox" aria-checked={superPlan === 'hak'} className="kb-wahl" data-testid="iv-super-hak"
                onClick={() => superPlanSetzen(superPlan === 'hak' ? '' : 'hak')}>
                ★ {t('Süper hakkımı kullan ({n} kaldı)', { n: superHak || 0 })}
              </button>
            )}
            {satinYolu && (
              <button type="button" role="checkbox" aria-checked={superPlan === 'satin'} className="kb-wahl" data-testid="iv-super-sec"
                onClick={() => superPlanSetzen(superPlan === 'satin' ? '' : 'satin')}>
                ★ {kampanyaAktif ? t('Süper İlan seç (ücretsiz)') : t('Süper İlan seç')}
              </button>
            )}
          </div>
          {superPlan === 'hak' && <p style={{ margin: '8px 0 0' }}>{t('Yayınladığında 1 Süper İlan hakkın kullanılır ve beyaz arka plan hemen uygulanır.')}</p>}
          {superPlan === 'satin' && <p style={{ margin: '8px 0 0' }}>{t('Yayınladıktan sonra Süper İlan’ı tamamlarsın; beyaz arka plan Süper İlan başlayınca otomatik uygulanır. Süper olmazsa ilan orijinal fotoğraflarla yayında kalır.')}</p>}
          {!hakVar && !satinYolu && superHak != null && (
            <p style={{ margin: '8px 0 0' }} data-testid="iv-super-yok">{t('Süper İlan hakkın olduğunda burada kullanabilirsin.')}</p>
          )}
        </>
      )}
      </div>
    </div>
  )

  const sFotos = () => (
    <div className="iv-box">
      <h2>{t('Fotoğraflar')}<span style={{ color: 'var(--red)' }}>*</span>
        <small>{t('En az 1, en fazla {n} fotoğraf. JPG, PNG veya WebP, en fazla 10MB. İlk fotoğraf kapak olur.', { n: FOTO_MAX })}</small></h2>
      <input ref={fileRef} type="file" multiple accept="image/*" hidden onChange={handleFiles} />
      <input ref={kameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void kameraFotoSecildi(e)} />
      <div className="iv-ph mit-ap" data-f="foto">
        {bilder.map((b, i) => {
          const m = apModus(b)
          const laeuft = b.art === 'bestand' && b.id != null && arkaPlanGeri === b.id
          return (
          <div key={b.art === 'bestand' ? b.url : b.vorschau} className="iv-phz" data-testid="iv-foto">
            <div className="iv-phq">
              <img src={quelle(b)} alt={t('Fotoğraf {n}', { n: i + 1 })} />
              {i === 0 ? <span className="cv">{t('Kapak')}</span> : <button type="button" className="mk" onClick={() => kapakYap(i)}>{t('Kapak yap')}</button>}
              <button type="button" className="rm kb-x kb-x-sm" onClick={() => removeImage(i)} aria-label={t('Fotoğrafı kaldır')}><i className="ti ti-x" /></button>
              {/* neu auf dem Gerät freistellen (andere Objekte wählen), solange Beyaz gewählt ist */}
              {arkaPlanErlaubt && m === 'beyaz' && (b.beyaz || (b.art === 'bestand' && superAktiv)) && (
                <button type="button" className="ap" data-testid="iv-arka-plan" title={t('Yeniden seç')} aria-label={t('Arka planı yeniden seç')}
                  onClick={() => (b.art === 'bestand' && superAktiv && b.id != null && !b.beyaz) ? setArkaPlan({ id: b.id, url: b.orijinal || b.url, orijinal_url: b.orijinal }) : setApYerel(i)}><i className="ti ti-wand" aria-hidden="true" /></button>
              )}
            </div>
            {/* Fix 17: Schalter je Foto – für alle sichtbar, ohne Süper gesperrt (Schloss) */}
            <div className="iv-ap" role="radiogroup" aria-label={t('Arka plan')} data-testid="iv-ap-schalter">
              <button type="button" role="radio" aria-checked={m === 'orijinal'} className="kb-wahl" data-testid="iv-ap-orijinal"
                disabled={laeuft} onClick={() => apWaehlen(i, 'orijinal')}>{t('Orijinal arka plan')}</button>
              <button type="button" role="radio" aria-checked={m === 'beyaz'} className="kb-wahl" data-testid="iv-ap-beyaz"
                aria-disabled={!arkaPlanErlaubt || undefined} disabled={laeuft}
                title={arkaPlanErlaubt ? undefined : t("Süper İlan'a özel")}
                onClick={() => (arkaPlanErlaubt ? apWaehlen(i, 'beyaz') : document.getElementById('iv-ap-box')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))}>
                {!arkaPlanErlaubt && <i className="ti ti-lock" aria-hidden="true" />}{t('Beyaz arka plan')}
              </button>
            </div>
          </div>
          )
        })}
        {bilder.length < FOTO_MAX && (
          <button type="button" className="add" data-testid="iv-foto-ekle" aria-expanded={IST_APP ? fotoKaynak : undefined}
            onClick={() => (IST_APP ? setFotoKaynak((v) => !v) : fileRef.current?.click())} disabled={!!fotoHazirlaniyor}>
            <i className="ti ti-camera-plus" aria-hidden="true" />{t('Fotoğraf ekle')}
            <small style={{ fontWeight: 600, color: 'var(--mute)' }}>{bilder.length} / {FOTO_MAX}</small>
          </button>
        )}
      </div>
      {IST_APP && fotoKaynak && bilder.length < FOTO_MAX && (
        <div role="group" aria-label={t('Fotoğrafı nereden eklemek istersin?')} data-testid="iv-foto-kaynak">
          <p className="iv-note" style={{ marginTop: 12 }}>{t('Fotoğrafı nereden eklemek istersin?')}</p>
          <div className="iv-yz-kaynak">
            <button type="button" onClick={() => { setFotoKaynak(false); kameraRef.current?.click() }}><i className="ti ti-camera" aria-hidden="true" />{t('Kamerayla çek')}</button>
            <button type="button" onClick={() => { setFotoKaynak(false); fileRef.current?.click() }}><i className="ti ti-photo" aria-hidden="true" />{t('Galeriden seç')}</button>
          </div>
        </div>
      )}
      {bilder.length > 0 && apKutusu()}
      {arkaPlan && vorgabe && (
        <ArkaPlanModal ilanUuid={vorgabe.uuid} foto={arkaPlan} bildUrl={mutlakUrl(arkaPlan.url)}
          onAbbruch={() => setArkaPlan(null)}
          onFertig={(neu) => { const id = arkaPlan.id; setArkaPlan(null); fotoErsetzen(id, neu) }} />
      )}
      {apYerel != null && bilder[apYerel] && (() => {
        const b = bilder[apYerel]
        return (
          <ArkaPlanModal datei={b.art === 'neu' ? b.datei : undefined} bildUrl={b.art === 'bestand' ? mutlakUrl(b.orijinal || b.url) : undefined}
            onAbbruch={() => setApYerel(null)}
            onYerel={(blob) => {
              const idx = apYerel; setApYerel(null)
              const datei = new File([blob], 'arka-plan.jpg', { type: 'image/jpeg' })
              const alt = bilder[idx]?.beyaz
              if (alt) URL.revokeObjectURL(alt.vorschau)
              apSetzen(idx, 'beyaz', { datei, vorschau: URL.createObjectURL(datei), yerel: b.art === 'neu' })
            }} />
        )
      })()}
      {fotoKirp && (
        <FotoKirp datei={fotoKirp}
          onAbbruch={() => setFotoKirp(null)}
          onFertig={(f) => { setFotoKirp(null); void dateienUebernehmen([f]) }} />
      )}
      {bad.has('foto') && <div className="iv-err">{t('En az bir fotoğraf ekle.')}</div>}
      {fotoHazirlaniyor === 'donusum' && <p className="iv-note" role="status">{t('Bu fotoğraf biçimi telefonda açılamıyor; Kap Beni sunucusunda JPEG’e dönüştürülüyor (kaydedilmez)…')}</p>}
      {errors.foto && <div className="iv-err" role="alert">{errors.foto}</div>}
      {(asistanVar || (yzBulut?.bulut && !bearbeiten)) && bilder.length > 0 && fotoOneriKutusu()}
      {bad.has('medienGroesse') && medienBytes() > GESAMT_BYTE && <div className="iv-err">{t('Fotoğraflar ve video birlikte en fazla 94MB olabilir (şu an: {mb}MB). Videoyu kısaltın veya fotoğraf çıkarın.', { mb: (medienBytes() / 1048576).toFixed(1) })}</div>}

      <div className="iv-vid">
        <div className="iv-lbrow"><span className="iv-lb">{t('Video')}{' '}<span className="iv-opt">{t('isteğe bağlı')}</span></span><span className="iv-opt">{videoVorschau ? '1 / 1' : '0 / 1'}</span></div>
        <input ref={videoRef} type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={handleVideo} disabled={!videoErlaubt} />
        {/* Fix-Paket 8a (K6): ohne aktives Süper sichtbar, aber gesperrt (beim Neuanlegen immer). Ein schon
            vorhandenes Video bleibt sichtbar und lässt sich entfernen, aber nicht ersetzen. */}
        {!videoErlaubt && !videoVorschau ? (
          <button type="button" className="add" disabled aria-disabled="true" data-testid="iv-video-kilitli" style={{ opacity: 0.55, cursor: 'not-allowed' }}>
            <i className="ti ti-lock" aria-hidden="true" />{t('Video ekle')}
          </button>
        ) : videoVorschau ? (
          <div style={{ position: 'relative' }}>
            <video src={videoVorschau} controls playsInline />
            <button type="button" onClick={removeVideo} aria-label={t('Videoyu kaldır')}
              className="kb-x kb-x-sm" style={{ position: 'absolute', right: 8, top: 8 }}><i className="ti ti-x" /></button>
          </div>
        ) : (
          <button type="button" className="add" onClick={() => videoRef.current?.click()}><i className="ti ti-video-plus" aria-hidden="true" />{t('Video ekle')}</button>
        )}
        {videoErlaubt
          ? <div className="iv-hint">{t('1 video, en fazla 60 saniye ve 90MB (MP4, WebM, MOV). Kaydettikten sonra en fazla 10MB olacak şekilde küçültülür (720p); orijinal dosya saklanmaz.')}</div>
          : <div className="iv-hint" data-testid="iv-video-super"><i className="ti ti-lock" aria-hidden="true" /> {t("Video, Süper İlan'a özeldir.")}{' '}
              {bearbeiten ? t('İlanın Süper olduğunda video ekleyebilirsin.') : t('İlanın yayına girdikten sonra Süper yapıp video ekleyebilirsin.')}</div>}
        {bearbeiten && !videoErlaubt && videoVorschau && vorgabe?.videoSilinme && (
          <div className="iv-hint" data-testid="iv-video-gizli"><i className="ti ti-eye-off" aria-hidden="true" />{' '}
            {t('Videonuz gizlendi: video yalnız Süper İlanlarda görünür. {tarih} tarihine kadar Süper alınmazsa video silinir.', { tarih: new Date(vorgabe.videoSilinme).toLocaleDateString(yerel()) })}</div>
        )}
        {errors.video && <div className="iv-err">{errors.video}</div>}
      </div>
      <p className="iv-note">{t('İpucu: Gün ışığında, sade bir arka planla ve farklı açılardan çek.')}{maske === 'emlak' ? ' ' + t('Emlakta her odadan bir fotoğraf iyi olur.') : ''}</p>
    </div>
  )

  const sFiyat = () => (
    <div className="iv-box">
      {pfadBox}
      <h2 style={{ marginTop: 16 }}>{t('Fiyat')}</h2>
      <div className="iv-fg">
        {/* Kiralama: Einheit zuerst, damit das Preisfeld die richtige Beschriftung trägt */}
        {preisFelder.filter((td) => td.alan_adi === 'fiyat_birimi').map(feld)}
        <div className={`iv-f iv-big${bad.has('fiyat') ? ' bad' : ''}`} data-f="fiyat">
          <label htmlFor="iv_fiyat">{lab(t(preisInfo.label), true)}</label>
          <div className="iv-inp">
            <input id="iv_fiyat" inputMode="numeric" autoComplete="off" placeholder="0" maxLength={14}
              value={fmtZahl(price)} onChange={(e) => { setPrice(nurZiffern(e.target.value).slice(0, 11)); badWeg('fiyat') }} />
            <u>{preisInfo.u}</u>
          </div>
          {kiraArt && <div className="iv-hint">{kiraArt
            ? t('Tek bir sabit fiyat ve birim (günlük, haftalık, aylık) girilir. Fiyatı istediğin zaman ilanını düzenleyerek güncelleyebilirsin.')
            : t('Tek bir sabit fiyat girilir. Fiyatı istediğin zaman ilanını düzenleyerek güncelleyebilirsin.')}</div>}
        </div>
        {preisFelder.filter((td) => td.alan_adi !== 'fiyat_birimi').map(feld)}
      </div>
      {teslimSichtbar && (
        <div className="iv-f" style={{ marginTop: 18 }} data-testid="iv-adet">
          {lab(t('Adet'), false)}
          <AdetSec deger={stok} max={Math.max(stokMax, vorgabe?.stok || 1)} onDegis={setStok} />
          <div className="iv-pnote">{t('Aynı üründen birden fazla varsa ayrı ilan açma, adedini buraya yaz. Satıldıkça İlanlarım sayfasından değiştirebilirsin.')} {t('En fazla {n} adet girebilirsin.', { n: stokMax })}
            {stok >= stokMax && !!user && (user as any).hesap_tipi !== 'kurumsal' && <> <button type="button" className="kb-lnk" onClick={() => firmaOner({ kod: 'STOK_COK', sinir: stokMax })} data-testid="adet-firma">{t('Daha fazlası için kurumsal hesap')}</button></>}</div>
        </div>
      )}
      {!kiraArt && (
        <div className="iv-f" style={{ marginTop: 18 }}>
          {lab(t('Fiyat türü'), true)}
          <div className={`iv-seg${pazarlik ? ' r' : ''}`} role="radiogroup" aria-label={t('Fiyat türü')}>
            <button type="button" role="radio" aria-checked={!pazarlik} onClick={() => setPazarlik(false)}>{t('Sabit fiyat')}</button>
            <button type="button" role="radio" aria-checked={pazarlik} onClick={() => setPazarlik(true)}>{t('Pazarlık payı var')}</button>
          </div>
          <div className="iv-pnote">{pazarlik
            ? t('Alıcılar teklif verebilir, fiyatta kendi aranızda anlaşırsınız.')
            : t('İlanda “Sabit fiyat” yazar, teklif verilemez. Alıcılar sorularını Mesajlar üzerinden iletir.')}</div>
        </div>
      )}
      {teslimSichtbar && (
        <div className={`iv-f${bad.has('teslim') ? ' bad' : ''}`} style={{ marginTop: 18 }} data-f="teslim">
          {lab(t('Teslim şekli'), true)}
          <div className="iv-chs" role="group" aria-label={t('Teslim şekli')}>
            <button type="button" role="checkbox" aria-checked={eldenTeslim} className={`iv-ch${eldenTeslim ? ' on' : ''}`}
              onClick={() => { setEldenTeslim(!eldenTeslim); badWeg('teslim') }}>{t('Elden teslim')}</button>
            <button type="button" role="checkbox" aria-checked={kargoVar} className={`iv-ch${kargoVar ? ' on' : ''}`}
              onClick={() => { setKargoVar(!kargoVar); badWeg('teslim') }}>{t('Kargo ile gönderim')}</button>
          </div>
          <div className="iv-pnote">{t('İkisini birden seçebilirsin.')}</div>
          {bad.has('teslim') && <div className="iv-err">{t('En az bir teslim şekli seç.')}</div>}
        </div>
      )}
      <p className="iv-note">{kiraArt
        ? t('Kap Beni kiralamaya taraf değildir: tarih, süre, teslim ve ödemeyi kiracıyla Mesajlar üzerinden kendi aranızda konuşursunuz.')
        : t('Kap Beni satışa taraf değildir: ödemeyi ve teslimatı alıcıyla kendi aranızda belirlersiniz.')}</p>
    </div>
  )

  const sYayinla = () => (
    <>
      <div className="iv-box">
        {/* Fix-Paket 8a (K7): geprüfte Kimlik → keine Kimlik-Karte, kein „doğrulandı“-Hinweis, Titel nur „Yayınla“ */}
        <h2>{kimlikOk ? t('Yayınla') : t('Kimlik ve yayın')}</h2>
        {!kimlikOk && <div className="iv-tcb">
          <i className="ti ti-id" aria-hidden="true" />
          <div>
            <b>{t('Kimlik doğrulama')}</b>
            <p>{t('Kap Beni’de tek kontrol satıcının kimliğidir. Kimliğin, kartının çipinden okunur ve yüzünle eşleştirilir; numaran kimseye gösterilmez.')}
              {(user as any)?.hesap_tipi === 'kurumsal' ? ' ' + t('(kurumsal hesaplarda yetkili kişinin)') : ''}</p>
          </div>
        </div>}
        {kimlikOk || bearbeiten ? null : (
          <div className="iv-kimlik-bekliyor" data-testid="iv-kimlik-bekliyor"
            style={{ border: '1px solid #f59e0b', background: '#fffbeb', borderRadius: 12, padding: '12px 14px', margin: '10px 0' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 800, color: '#b45309' }}>
              <i className="ti ti-clock" aria-hidden="true" />{t('Kimlik doğrulama bekliyor')}
            </div>
            <p style={{ margin: '6px 0 10px', fontSize: 13, lineHeight: 1.5 }}>
              {t('İlanın kaydedilir ve kimliğin doğrulanınca otomatik olarak yayına girer. 7 gün içinde doğrulanmazsa bekleyen ilan silinir; hesabın kalır.')}
            </p>
            {IST_APP ? (
              <button type="button" className="kb-btn kb-btn-red kb-ileri" onClick={kimlikBaslat} disabled={kimlikLaeuft}>
                <i className="ti ti-id" aria-hidden="true" /> {kimlikLaeuft ? t('Kimlik doğrulanıyor…') : t('Kimliğimi şimdi doğrula')}
              </button>
            ) : (
              <>
                <p style={{ margin: '0 0 8px', fontSize: 13 }}>{t('Kimlik doğrulama Kap Beni uygulamasında yapılır.')}</p>
                <a className="kb-btn kb-btn-red" href={APP_INDIR_URL} target="_blank" rel="noopener">
                  <i className="ti ti-download" aria-hidden="true" /> {t('Uygulamayı indir')}
                </a>
                <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--mute)' }}>{t('Uygulama yüklüyse: Hesabım › Kimlik bölümünde kod oluşturup uygulamada girebilirsin.')}</p>
              </>
            )}
            {kimlikHata && <div className="iv-err" role="alert">{kimlikHata}</div>}
          </div>
        )}
        {!bearbeiten && (
          <>
          {/* Fix 31 (Punkt 8): kurzer Text ohne Links im Label – Antippen von Text oder Kästchen setzt den Haken.
              Die Texte öffnen darunter als Overlay über dem Assistenten (components/kb/HukukOverlay). */}
          <label className={`iv-chk${bad.has('kural') ? ' bad' : ''}`} data-f="kural" data-testid="iv-kural">
            <input type="checkbox" checked={kural} onChange={(e) => { setKural(e.target.checked); badWeg('kural') }} />
            <span>
              {t('İlan verme kurallarını ve kullanım koşullarını okudum, kabul ediyorum.')}
              <span className="iv-req">*</span>
            </span>
          </label>
          <div className="iv-kural-links" data-testid="iv-kural-links">
            <button type="button" className="kb-lnk" onClick={() => setHukukSlug('ilan-verme-kurallari')}>{t('İlan verme kuralları')}</button>
            <span aria-hidden="true">·</span>
            <button type="button" className="kb-lnk" onClick={() => setHukukSlug('yasakli-urunler')}>{t('Yasaklı ürünler')}</button>
            <span aria-hidden="true">·</span>
            <button type="button" className="kb-lnk" onClick={() => setHukukSlug('kullanim-kosullari')}>{t('Kullanım koşulları')}</button>
          </div>
          {hukukSlug && <HukukOverlay slug={hukukSlug} onClose={() => setHukukSlug(null)} />}
          </>
        )}
        <p className="iv-note">{kiraArt
          ? t('Kap Beni yalnızca ilan sahibi ile kiracıyı buluşturan bir platformdur. Detayları Mesajlar üzerinden kendi aranızda konuşursunuz.')
          : t('Kap Beni yalnızca alıcı ve satıcıyı buluşturan bir platformdur. Ödeme ve teslimat alıcı ile satıcı arasında belirlenir.')}</p>
        {/* Fix 17: Zusammenfassung Süper / Arka plan vor dem Veröffentlichen, mit Weg zurück zum Foto-Schritt */}
        {(superPlan || beyazSayisi > 0) && (
          <div className="iv-ap-box" data-testid="iv-ap-ozet">
            <h3><i className="ti ti-star" aria-hidden="true" />{t('Süper İlan ve arka plan')}</h3>
            <p style={{ margin: 0 }}>
              {superPlan === 'hak' ? t('Yayınladığında 1 Süper İlan hakkın kullanılır.') : superPlan === 'satin' ? t('Yayınladıktan sonra Süper İlan’ı tamamlarsın.') : superAktiv ? t('İlanın Süper İlan.') : null}
              {beyazSayisi > 0 ? ' ' + t('Beyaz arka plan: {n} fotoğraf.', { n: beyazSayisi }) : ' ' + t('Tüm fotoğraflar orijinal arka planla.')}
              {' '}<button type="button" className="kb-lnk" onClick={() => geheZu(2)}>{t('Değiştir')}</button>
            </p>
          </div>
        )}
        {/* Fix 35: gleicher Artikel schon eingestellt → Stückzahl erhöhen statt zweiter Anzeige */}
        {tekrar && (
          <div className="iv-tekrar" role="alert" data-testid="tekrar-kutu">
            {tekrar.tamam ? (<>
              <b><i className="ti ti-circle-check" aria-hidden="true" /> {t('İlanının adedi {n} oldu.', { n: tekrar.tamam })}</b>
              <div className="kn"><button type="button" className="kb-btn kb-btn-red" onClick={taslakSilCik}>{t('Tamam')}</button></div>
            </>) : (<>
              <b>{t('Bu ürün için zaten bir ilanın var')}</b>
              <p>{t('Yeni ilan açmak yerine “{baslik}” ilanının adedini artırabilirsin.', { baslik: tekrar.ilan.baslik })}</p>
              <div className="kn">
                {tekrar.ilan.stok_adet < stokMax && <button type="button" className="kb-btn kb-btn-red" disabled={speichert} onClick={tekrarArtir} data-testid="tekrar-artir">{t('Adedi {n} yap', { n: tekrarZiel })}</button>}
                {!tekrar.kesin && <button type="button" className="kb-btn kb-btn-ghost" disabled={speichert} onClick={() => absenden(true)} data-testid="tekrar-farkli">{t('Farklı ürün, yine de yayınla')}</button>}
              </div>
            </>)}
          </div>
        )}
        {errors.speichern && <div className="iv-alert" role="alert">{errors.speichern}</div>}
        {bearbeiten && onDelete && (
          <button type="button" className="iv-del" onClick={() => setLoeschFrage(true)}><i className="ti ti-trash" aria-hidden="true" />{t('İlanı sil')}</button>
        )}
      </div>
      <div className="iv-box">
        <h3 style={{ fontSize: 14, fontWeight: 800, margin: '0 0 10px' }}>{t('Önizleme')}</h3>
        <div style={{ maxWidth: 360 }}>{vorschauKarte()}</div>
      </div>
    </>
  )

  const sFertig = () => (
    <div className="iv-box iv-done">
      <div className="ok"><i className="ti ti-check" aria-hidden="true" /></div>
      <h2>{fertig?.aktif ? t('İlanın yayında!') : t('İlanın kaydedildi – kimliğin doğrulanınca yayına girer')}</h2>
      <p>{fertig?.aktif
        ? `${pazarlikAktiv ? t('İlgilenenler sana mesaj yazabilir veya teklif verebilir.') : t('İlgilenenler sana Mesajlar üzerinden yazabilir.')} ${t('İlanını “Hesabım › İlanlarım” bölümünden düzenleyebilirsin.')}`
        : t('Kimliğini Kap Beni uygulamasında doğrula. 7 gün içinde doğrulanmazsa bu ilan silinir; hesabın kalır.')}</p>
      {!fertig?.aktif && !kimlikOk && (
        IST_APP
          ? <div className="row" style={{ marginBottom: 12 }}><button type="button" className="kb-btn kb-btn-red kb-ileri" onClick={kimlikBaslat} disabled={kimlikLaeuft}>
              <i className="ti ti-id" aria-hidden="true" /> {kimlikLaeuft ? t('Kimlik doğrulanıyor…') : t('Kimliğimi şimdi doğrula')}</button></div>
          : <div className="row" style={{ marginBottom: 12 }}><a className="kb-btn kb-btn-red" href={APP_INDIR_URL} target="_blank" rel="noopener">
              <i className="ti ti-download" aria-hidden="true" /> {t('Uygulamayı indir')}</a></div>
      )}
      {!fertig?.aktif && kimlikOk && <p className="iv-note">{t('Kimliğin doğrulandı ✓')} {t('İlanın yayına alınıyor.')}</p>}
      {kimlikHata && <div className="iv-err" role="alert">{kimlikHata}</div>}
      {apHinweis && <p className="iv-note" role="status" data-testid="iv-ap-hinweis" style={{ maxWidth: 420, margin: '0 auto 14px' }}>{apHinweis}</p>}
      <div style={{ maxWidth: 320, margin: '0 auto 18px', textAlign: 'left' }}>{vorschauKarte()}</div>
      {/* App 0.7.0 (Direkt-APK): statt der Kasse die Frage „Süper İlan'a çevirmek ister misiniz?“ –
          Mail mit Login-Link (einmal, 30 min) in İlanlarım/Kasse. Play-Variante (KAPBENI_PLAY=1) blendet aus. */}
      {/* Fix 17: Süper-Hak schon eingelöst → İlan ist Süper, keine Süper-Frage mehr (Handy-Durchklick 11.12.2026) */}
      {fertig?.aktif && !bearbeiten && SUPER_MAIL_APP && superPlan !== 'hak' && (
        <div style={{ maxWidth: 420, margin: '0 auto 18px', textAlign: 'left' }}><SuperMailSor ilanId={fertig.uuid} /></div>
      )}
      <div className="row">
        {fertig && onIlanGoster && <button type="button" className="kb-btn kb-btn-red" onClick={() => onIlanGoster(fertig.uuid)}>{t('İlanı gör')}</button>}
        {/* Süper İlan direkt nach dem Veröffentlichen anbieten (nur bei aktivem İlan, nicht beim Bearbeiten, nie in der App) */}
        {/* Fix 17: beim Einstellen „Süper İlan seç“ gewählt → Knopf rot hervorgehoben (App nur bei der 0-TL-Startaktion) */}
        {fertig?.aktif && !bearbeiten && (!IST_APP || (superPlan === 'satin' && kampanyaAktif)) && superPlan !== 'hak' && (
          <button type="button" className={`kb-btn ${superPlan === 'satin' ? 'kb-btn-red' : 'kb-btn-ghost'}`} data-testid="iv-fertig-super"
            onClick={() => { const id = fertig.uuid; schliessen(); superKasseAc({ mod: 'bireysel', ilanId: id, ucretsiz: IST_APP }) }}>★ {t('Süper yap')}</button>
        )}
        <button type="button" className="kb-btn kb-btn-ghost" onClick={neueRunde}>{t('+ Yeni ilan ver')}</button>
        <button type="button" className="kb-btn kb-btn-ghost" onClick={schliessen}>{t('Kapat')}</button>
      </div>
    </div>
  )

  const seitenPanel = () => {
    if (fertig) return null
    if (schritt === -1) return (
      <div className="iv-box" style={{ margin: 0 }}>
        <h2 style={{ fontSize: 16 }}>{t('Nasıl çalışır?')}</h2>
        <p className="iv-note">{t('Yapay zekâ desteğiyle: 1. Fotoğraf · 2. Öneriyi kontrol et · 3. Fiyatı belirle · 4. Kimliğini doğrula ve yayınla.')}</p>
      </div>
    )
    if (schritt === 0) return (
      <div className="iv-box" style={{ margin: 0 }}>
        <h2 style={{ fontSize: 16 }}>{t('Nasıl çalışır?')}</h2>
        <p className="iv-note">{t('1. Kategoriyi seç · 2. Bilgileri doldur · 3. Fotoğraf ekle · 4. Fiyatı belirle · 5. Kimliğini doğrula ve yayınla.')}</p>
      </div>
    )
    if (schritt === 4) return null
    return <><h3>{t('Önizleme')}</h3>{vorschauKarte()}<p className="iv-note">{t('Alıcılar ilanını böyle görür.')}</p></>
  }

  return (
    <>
      <div className="iv-top">
        <div className="kb-wrap">
          <b>{bearbeiten ? t('İlanı düzenle') : t('İlan ver')}</b>
          <button type="button" className="kb-x" onClick={versuchSchliessen} aria-label={t('Kapat')}><i className="ti ti-x" aria-hidden="true" /></button>
        </div>
      </div>
      <div className="kb-wrap">
        <div className="iv" ref={kutu}>
          <div style={{ minWidth: 0 }}>
            {fertig ? sFertig() : (
              <>
                <div className="iv-h">
                  <span className="kb-eyebrow">{bearbeiten ? t('İlanı düzenle') : t('İlan ver')}</span>
                  <h1>{bearbeiten ? t('İlanını güncelle') : t('Birkaç adımda ilanını yayınla')}</h1>
                  <p>{kimlikOk ? t('Kategori, bilgiler, fotoğraflar ve fiyat.') : t('Kategori, bilgiler, fotoğraflar, fiyat ve kimlik.')}</p>
                </div>
                {taslakTeklif && (
                  <div className="iv-box" role="status" data-testid="taslak-teklif" style={{ margin: '0 0 14px' }}>
                    <b>{t('Kaydedilmiş bir taslağın var')}</b>
                    <p className="iv-note" style={{ margin: '4px 0 10px' }}>
                      {t('{zaman} tarihinde kaydedildi.', { zaman: new Date(taslakTeklif.zeit).toLocaleString(yerel(), { dateStyle: 'short', timeStyle: 'short' }) })}
                      {taslakTeklif.title ? <> · <bdi dir="auto">{taslakTeklif.title}</bdi></> : null}
                    </p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={() => void taslakDevam()}>{t('Taslağa devam et')}</button>
                      <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={taslakYeni}>{t('Yeni başla')}</button>
                    </div>
                  </div>
                )}
                {schritt >= 0 && <nav className="iv-stp" aria-label={t('Adımlar')}>
                  {SCHRITTE.map((td, i) => {
                    const frei = bearbeiten ? !!slug : i < schritt
                    return (
                      <button key={td} type="button" className={i === schritt ? 'on' : i < schritt ? 'done' : ''}
                        disabled={!frei || i === schritt} aria-current={i === schritt ? 'step' : undefined}
                        onClick={() => geheZu(i)}>
                        <i /><span>{i + 1}. {t(td)}</span>
                      </button>
                    )
                  })}
                </nav>}
                {schritt === -1 && sBasla()}
                {schritt === 0 && sKategori()}
                {schritt === 1 && sBilgiler()}
                {schritt === 2 && sFotos()}
                {schritt === 3 && sFiyat()}
                {schritt === 4 && sYayinla()}
                {/* Fix-Paket 8a (E7): die Pille verdeckte in Schritt 2 die Beschreibung und in Schritt 5 die Vorschau –
                    sie verschwindet, sobald eines dieser Elemente in den sichtbaren Bereich kommt; in Schritt 5 ganz aus */}
                {schritt !== 4 && <KbMehrHinweis ziel={ivmRef} unten={84} abh={[schritt]} frei="#iv_aciklama, .iv-vid, [data-f='kural'], [data-f='il']" />}
                {schritt >= 0 && <div className="iv-act">
                  <button type="button" className="kb-btn kb-btn-ghost" style={{ visibility: schritt || startMitWahl ? 'visible' : 'hidden' }} onClick={() => geheZu(schritt === 0 ? -1 : Math.max(0, schritt - 1))}>{t('‹ Geri')}</button>
                  <small>{schritt ? t('Adım {n} / 5 · {ad}', { n: schritt + 1, ad: t(SCHRITTE[schritt]) }) : ''}</small>
                  {schritt > 0 && (
                    // P8 (Sammelliste 4): rot + pulsierend, wenn der Schritt vollständig ist; sonst grau, Klick springt zum fehlenden Feld
                    <button type="button" className={`kb-btn kb-btn-red kb-ileri${pruefe(schritt).length ? ' eksik' : ''}`} aria-disabled={pruefe(schritt).length > 0 || undefined} onClick={weiter} disabled={speichert}>
                      {schritt < 4 ? t('Devam →') : speichert ? t('Kaydediliyor…') : bearbeiten ? t('Değişiklikleri kaydet') : t('Yayınla')}
                    </button>
                  )}
                </div>}
              </>
            )}
          </div>
          <aside className="iv-pvw side" aria-label={t('Önizleme')}>{seitenPanel()}</aside>
        </div>
      </div>
      <OnayModal
        offen={cikisFrage}
        titel={t('İlan vermekten vazgeçiyor musun?')}
        text={t('Girdiklerin bu cihazda taslak olarak saklanır. İlan ver’i yeniden açtığında kaldığın yerden devam edebilirsin.')}
        bestaetigen={t('Taslağı kaydet ve çık')}
        abbrechen={t('Düzenlemeye devam et')}
        icon="file-pencil"
        onBestaetigen={taslakKaydetCik}
        onAbbrechen={() => setCikisFrage(false)}
      >
        <button type="button" className="kb-lnk" style={{ marginTop: 8, minHeight: 40 }} onClick={taslakSilCik}>{t('Taslağı silip çık')}</button>
      </OnayModal>
      <OnayModal
        offen={loeschFrage}
        titel={t('İlanı sil')}
        text={t('Bu ilan kalıcı olarak silinecek. Fotoğrafları ve videosu da kaldırılacak. Emin misiniz?')}
        bestaetigen={t('Evet, sil')}
        gefaehrlich
        icon="trash"
        laeuft={loescht}
        onBestaetigen={handleDelete}
        onAbbrechen={() => setLoeschFrage(false)}
      />
    </>
  )
}
