// Glocke mit Benachrichtigungen (v1.35). Zaehler kommt von aussen
// (lib/bildirimOzet.ts), die Liste laedt beim Oeffnen.
// Klick auf eine Meldung: als gelesen markieren, Fenster zu, zum Ziel springen
// (Navigation ueber App, nicht per location.hash — die App fuehrt ihre History selbst).
// Das Fenster liegt per Portal in <body> (fixed): im Header waere es hinter der
// sticky Kategorieleiste verschwunden (eigener Stapelkontext des Headers).
// Optik „Entwurf A Pazar“ (UI A Stufe 4): kb-Tokens, Zähler kb-cnt; Verhalten unverändert.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell } from 'lucide-react'
import { bildirimlerApi, type Bildirim } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { IST_APP } from '../lib/app'
import { t, yerel } from '../lib/dil'
import { bildirimCevir } from '../lib/bildirimMetin'
import { useAuth } from '../context/AuthContext'
import { umbruchSchutz } from './kb/KeinUmbruch'
import { webPushDurum, webPushAc, type WebPushDurum } from '../lib/webPush'

interface Props {
  sayi: number
  onDegisti: () => void
  onGit: (link: string) => void
  /** 'masaustu' = Knopf in der Navbar, 'menu' = Zeile im Handy-Menue
      (im Handy-Kopf ist kein Platz: das Suchfeld wuerde unter das Logo rutschen) */
  gorunum: 'masaustu' | 'menu'
}

const IKON: Record<string, string> = {
  mesaj: 'ti-message-circle', teklif_yeni: 'ti-tag', teklif_kabul: 'ti-circle-check', teklif_red: 'ti-circle-x',
  ilan_onay: 'ti-rosette-discount-check', ilan_red: 'ti-alert-circle', medya: 'ti-video-off', degerlendirme: 'ti-star',
  admin_uyari: 'ti-info-circle',   // Stufe C2: Hinweis vom Kap-Beni-Team
  duyuru: 'ti-speakerphone',       // P10: Duyuru aus Admin › İçerik
  odeme: 'ti-receipt', iade: 'ti-receipt-refund', super_iptal: 'ti-receipt-refund',   // Fix-Paket 2: Zahlung erhalten / İade erstattet
  benzer_super: 'ti-sparkles', oneri: 'ti-sparkles',   // Fix 7: Rückfall, wenn das Vorschaubild fehlt
}

/** Fix 7: Vorschaubild des İlan statt des Icons; lädt es nicht, bleibt das Icon (kein kaputtes Bildsymbol). */
function Vorschau({ b }: { b: Bildirim }) {
  const [kaputt, setKaputt] = useState(false)
  useEffect(() => { setKaputt(false) }, [b.resim])
  if (b.resim && !kaputt) {
    return (
      <img src={b.resim} alt="" loading="lazy" decoding="async" data-testid="bildirim-resim"
        onError={() => setKaputt(true)}
        className="w-11 h-11 rounded-xl object-cover flex-none bg-[var(--bg)] border border-[var(--line)]" />
    )
  }
  return (
    <span className={`w-9 h-9 rounded-full grid place-items-center flex-none ${b.okundu ? 'bg-[var(--bg)] text-[var(--mute)]' : 'bg-white text-[var(--red)] shadow-[var(--sh)]'}`}>
      <i className={`ti ${IKON[b.tip] || 'ti-bell'} text-lg`} />
    </span>
  )
}

export function zamanOnce(iso: string, simdi = Date.now()): string {
  const ms = new Date(iso).getTime()
  if (!Number.isFinite(ms)) return ''
  const sn = Math.max(0, Math.round((simdi - ms) / 1000))
  if (sn < 60) return t('az önce')
  if (sn < 3600) return t('{n} dk önce', { n: Math.floor(sn / 60) })
  if (sn < 86400) return t('{n} sa önce', { n: Math.floor(sn / 3600) })
  if (sn < 7 * 86400) return t('{n} gün önce', { n: Math.floor(sn / 86400) })
  return new Date(ms).toLocaleDateString(yerel(), { day: 'numeric', month: 'short' })
}

export default function BildirimZili({ sayi, onDegisti, onGit, gorunum }: Props) {
  const [acik, setAcik] = useState(false)
  const [liste, setListe] = useState<Bildirim[] | null>(null)
  const [hata, setHata] = useState(false)
  // Fix 7: Zeile, deren İlan nicht mehr öffentlich ist – Hinweis statt Sprung (Fenster bleibt offen)
  const [kapaliId, setKapaliId] = useState<number | null>(null)
  const kutu = useRef<HTMLDivElement | null>(null)
  const fenster = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)
  // Android-App: Zurück-Taste schließt das Fenster (Web unverändert)
  useGeriKapat(IST_APP && acik, () => setAcik(false))
  // E2E 26 F1: beim Kontowechsel Liste des vorherigen Kontos verwerfen und Fenster schließen
  const { user } = useAuth()
  const kontoId = user?.id != null ? String(user.id) : ''
  useEffect(() => { setListe(null); setAcik(false); setHata(false) }, [kontoId])

  // Lage des Fensters (Desktop: rechtsbuendig unter der Glocke)
  useEffect(() => {
    if (!acik || gorunum !== 'masaustu') { setPos(null); return }
    const setze = () => {
      const r = kutu.current?.getBoundingClientRect()
      if (!r) return
      // Fix 3: Breite und linke Kante selbst rechnen und in den Viewport klemmen.
      // LTR: rechte Kante buendig mit der Glocke; RTL (Glocke links): linke Kante buendig.
      const vw = document.documentElement.clientWidth || window.innerWidth
      const width = Math.min(360, vw - 24)
      const rtl = getComputedStyle(document.documentElement).direction === 'rtl'
      const wunsch = rtl ? r.left : r.right - width
      const left = Math.min(Math.max(12, wunsch), vw - width - 12)
      setPos({ top: r.bottom + 8, left, width })
    }
    setze()
    window.addEventListener('resize', setze)
    window.addEventListener('scroll', setze, true)
    return () => { window.removeEventListener('resize', setze); window.removeEventListener('scroll', setze, true) }
  }, [acik, gorunum])

  const yukle = async () => {
    setHata(false)
    try { const d = await bildirimlerApi.liste(); setListe(d.bildirimler || []) }
    catch { setHata(true); setListe((l) => l ?? []) }
  }

  useEffect(() => { if (acik) yukle(); else setKapaliId(null) }, [acik])

  // Fix 16: Hinweis „Tarayıcı bildirimlerini aç“ in der Glocke (nur Website, nur wenn noch nicht entschieden).
  // Die Erlaubnis-Abfrage kommt erst beim Klick auf den Knopf (Nutzergeste), nie automatisch.
  const [web, setWeb] = useState<WebPushDurum>('desteklenmiyor')
  useEffect(() => { if (acik && !IST_APP) webPushDurum().then(setWeb).catch(() => {}) }, [acik])
  const webAcTikla = async () => { try { setWeb(await webPushAc()) } catch { /* Zustand bleibt */ } }

  // Aussenklick und Escape schliessen
  useEffect(() => {
    if (!acik) return
    const klick = (e: MouseEvent) => {
      const z = e.target as Node
      if (kutu.current?.contains(z) || fenster.current?.contains(z)) return
      setAcik(false)
    }
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setAcik(false) } }
    // Fix 5 (Punkt 3): bei Hash-Navigation (Link, Zurück, Sprung aus einer anderen Stelle) schließen
    const hash = () => setAcik(false)
    document.addEventListener('mousedown', klick)
    window.addEventListener('keydown', taste)
    window.addEventListener('hashchange', hash)
    return () => { document.removeEventListener('mousedown', klick); window.removeEventListener('keydown', taste); window.removeEventListener('hashchange', hash) }
  }, [acik])

  const tikla = async (b: Bildirim) => {
    if (b.ilan_kapali) {
      // İlan nicht mehr öffentlich: kein toter Link, freundlicher Hinweis in der Zeile
      setKapaliId(b.id)
    } else setAcik(false)
    if (!b.okundu) {
      setListe((l) => l && l.map((x) => (x.id === b.id ? { ...x, okundu: true } : x)))
      try { await bildirimlerApi.oku(b.id) } catch { /* naechster Abgleich holt es nach */ }
      onDegisti()
    }
    if (b.link && !b.ilan_kapali) onGit(b.link)
  }

  const tumunuOku = async () => {
    setListe((l) => l && l.map((x) => ({ ...x, okundu: true })))
    try { await bildirimlerApi.tumunuOku() } catch { /* ignorieren */ }
    onDegisti()
  }

  const rozet = sayi > 0 && (
    <span data-testid="bildirim-sayi" className="kb-cnt absolute -top-1 -right-1" style={{ margin: 0 }}>
      {sayi > 99 ? '99+' : sayi}
    </span>
  )

  return (
    <div className="relative" ref={kutu}>
      {gorunum === 'masaustu' ? (
        <button onClick={() => setAcik((v) => !v)} aria-label={t('Bildirimler')} aria-expanded={acik} title={t('Bildirimler')}
          className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors ${acik ? 'text-[var(--red2)] bg-[var(--redsoft)]' : 'text-[var(--ink2)] hover:bg-[var(--bg)] hover:text-[var(--ink)]'}`}>
          <Bell className="h-5 w-5" />{rozet}
        </button>
      ) : (
        <button onClick={() => setAcik((v) => !v)} aria-label={t('Bildirimler')} aria-expanded={acik}
          className={`w-full flex items-center gap-3 px-2 py-3 min-h-[44px] text-sm font-semibold rounded-xl ${acik ? 'text-[var(--red)] bg-[var(--redsoft)]' : 'text-[var(--ink2)]'}`}>
          <Bell className="h-5 w-5" />
          {t('Bildirimler')}
          {sayi > 0 && (
            <span data-testid="bildirim-sayi" className="kb-cnt ml-auto">
              {sayi > 99 ? '99+' : sayi}
            </span>
          )}
        </button>
      )}

      {acik && createPortal(
        <div role="dialog" aria-label={t('Bildirimler')} ref={fenster}
          style={pos ? { top: pos.top, left: pos.left, width: pos.width } : undefined}
          className={`fixed z-[60] bg-white rounded-[var(--r)] shadow-[var(--sh2)] overflow-hidden text-[var(--ink)] ${pos ? '' : 'left-3 right-3 top-[84px]'}`}>
          <div className="flex items-center justify-between gap-2 px-4 py-2 min-h-[52px] border-b border-[var(--line)]">
            <span className="font-extrabold text-[15px]">{t('Bildirimler')}</span>
            {liste && liste.some((b) => !b.okundu) && (
              <button onClick={tumunuOku} className="kb-lnk" style={{ fontSize: 12.5, minHeight: 40 }}>{t('Tümünü okundu işaretle')}</button>
            )}
          </div>
          {!IST_APP && web === 'kapali' && (
            <div className="flex items-center gap-2 px-4 py-2 border-b border-[var(--line)] bg-[var(--bg)]" data-testid="zil-web-push">
              <i className="ti ti-browser text-[var(--red)]" aria-hidden="true" />
              <span className="flex-1 text-xs text-[var(--ink2)]">{t('Site kapalıyken de bildirim almak ister misin?')}</span>
              <button onClick={webAcTikla} className="kb-lnk" style={{ fontSize: 12.5, minHeight: 36 }}>{t('Tarayıcı bildirimlerini aç')}</button>
            </div>
          )}
          <div className="max-h-[60vh] md:max-h-[420px] overflow-y-auto">
            {liste === null ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--mute)]">{t('Yükleniyor...')}</p>
            ) : hata && liste.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--mute)]">{t('Bildirimler yüklenemedi.')}</p>
            ) : liste.length === 0 ? (
              <div className="px-4 py-10 text-center text-[var(--ink2)]">
                <span className="w-14 h-14 rounded-full grid place-items-center mx-auto mb-3 bg-[var(--redsoft)] text-[var(--red2)]">
                  <Bell className="h-6 w-6" />
                </span>
                <p className="text-sm font-bold text-[var(--ink)]">{t('Henüz bildiriminiz yok')}</p>
                <p className="text-xs mt-1 text-[var(--mute)]">{t('Mesaj, teklif ve ilan durumları burada görünür.')}</p>
              </div>
            ) : (
              liste.map((b) => (
                <button key={b.id} onClick={() => tikla(b)} data-testid="bildirim-satir"
                  className={`w-full text-start px-4 py-3 flex gap-3 items-start border-b border-[var(--line)] last:border-b-0 transition-colors hover:bg-[var(--bg)] ${b.okundu ? '' : 'bg-[var(--redsoft)]'}`}>
                  <Vorschau b={b} />
                  <span className="flex-1 min-w-0">
                    {/* Fix 5 (Punkt 3): Titel bis 2 Zeilen statt einzeilig gekürzt (der Betrag ging verloren: „Ödemeniz alındı: 40,8…“);
                        Bestellnummern brechen nicht am Bindestrich um (KB-000406) */}
                    <span className={`block text-sm line-clamp-2 break-words ${b.okundu ? 'text-[var(--ink2)]' : 'font-bold text-[var(--ink)]'}`} data-testid="bildirim-baslik">{umbruchSchutz(bildirimCevir(b.baslik))}</span>
                    {b.icerik && <span className="block text-xs text-[var(--ink2)] line-clamp-2 break-words">{umbruchSchutz(bildirimCevir(b.icerik))}</span>}
                    <span className="block text-[11px] text-[var(--mute)] mt-0.5">{zamanOnce(b.olusturma_tarihi)}</span>
                    {kapaliId === b.id && (
                      <span role="status" data-testid="bildirim-ilan-kapali"
                        className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-[var(--bg)] px-2 py-1.5 text-xs text-[var(--ink2)]">
                        <i className="ti ti-info-circle text-sm flex-none" />
                        <span>{t('Bu ilan artık yayında değil. Satılmış ya da yayından kaldırılmış olabilir.')}</span>
                      </span>
                    )}
                  </span>
                  {!b.okundu && <span className="w-2 h-2 rounded-full bg-[var(--red)] mt-2 flex-shrink-0" aria-label={t('okunmadı')} />}
                </button>
              ))
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
