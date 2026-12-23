// ════════════════════════════════════════════════════════════════════════════
//  Mesajlar – UI A Stufe 4 (Entwurf A „Pazar“).
//  Handy: Liste → Chat im Vollbild (Zurück per Browser-History); ab 900 px
//  zweispaltig. Echte API (/mesajlar/konusmalar, /konusma/:id, /konusma/:id/mesaj).
//  Kopf im Chat = das İlan (Foto, Titel, Preis) → Klick öffnet die Detailseite.
//  Kein „Hemen Al“-Vorschlagstext mehr (Stufe 4).
//  G3 (09): fester Sicherheitshinweis, Warnung je Muster (IBAN/Link/Telefon/Kapora/Kodu),
//  Engelle und Şikayet (Dolandırıcılık şüphesi) im Chat-Kopf, „Yeni üye“ beim Gegenüber.
//  Sammelliste 3, Punkt 2 (06.12.2026): Verkäufer teilt Kargo-Firma + Takip-Nummer (Barcode per
//  Handy-Kamera oder Eingabe). Kap Beni verfolgt nichts; der Link führt zur Takip-Seite der Firma.
//  Paket B (07.12.2026, Sammelliste 4 Punkte 4/5/6/13): Liste nach Person gruppiert, Auswahl der
//  İlanlar dieser Person im Chat-Kopf, „Başka bir ilanı sor“, Bankdaten-Karte (nur Verkäufer, erst
//  nach Anlaşma), Systemhinweise, „Bu ürünü aldım“ + Bestätigung, „Değerlendir“, Emoji-Auswahl,
//  roter Hinweis für den Absender bei Zahlungsdaten, Geri bildirim mit vorbelegtem Konu.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { mesajlarApi, zamanOnce, engelApi, saticiApi, KargoFirma, kargoLink } from '../api'
import DegerlendirmeSheet, { type DgModus } from '../components/DegerlendirmeSheet'
import GeriBildirimSheet, { ilanKonu, type GbVorgabe } from '../components/GeriBildirimSheet'
import { BANKA_HINWEIS } from '../components/kb/BankaBilgileri'
import { git } from '../components/TeklifAksiyon'
import { t, yerel, rtl } from '../lib/dil'
import { wertIsole } from '../lib/bidi'
import { IlanAsistan, ilanAsistanVar, base64Oku } from '../lib/ilanAsistan'
import OnayModal from '../components/OnayModal'
import { useGeriKapat } from '../lib/geriTusu'
import { yeniUyeMi } from '../components/kb/GuvenRozeti'
import { useAuth } from '../context/AuthContext'
import { bildirimYenile, SAYAC_DEGISTI } from '../lib/bildirimOzet'
import { formatFiyat } from '../components/ProductCard'
import IlanResim from '../components/IlanResim'
import { inZwischenablage } from '../components/PaylasMenu'

interface MessagesProps {
  /** Konversation, die beim Eintritt geoeffnet werden soll (aus der URL). */
  initialChatId?: string | null
  /** Meldet die Auswahl nach oben — App.tsx braucht sie fuer die Browser-History. */
  onChatChange?: (id: string | null, opt?: { ersetzen?: boolean }) => void
  /** Zurueck-Pfeil im Chat: eine History-Station zurueck statt eine neue anzulegen. */
  onCloseChat?: () => void
  /** İlan-Kopf im Chat angeklickt → Detailseite (uuid) */
  onIlanAc?: (uuid: string) => void
  /** Leerzustand → Startseite/Keşfet */
  onKesfet?: () => void
  /** nicht angemeldet → Anmeldung öffnen */
  onGiris?: () => void
}

// Warntext je Muster/KI-Kategorie (nur beim Empfänger). Ehrlich „olabilir“, nie „dolandırıcı“.
const UYARI: Record<string, string> = {
  pesin_odeme: 'Bu mesaj kapora, IBAN veya ön ödeme isteği içeriyor olabilir. Kapora göndermeyin, ürünü görmeden ödeme yapmayın.',
  iletisim_yonlendirme: 'Bu mesaj sizi platform dışına (bağlantı, telefon, WhatsApp) yönlendiriyor olabilir. Tanımadığınız bağlantılara tıklamayın.',
  sahte_odeme: 'Bu mesaj sizden bir kod (kargo, SMS, onay kodu) veya ödeme bildirimi istiyor olabilir. Kodları kimseyle paylaşmayın.',
  sahte_acele: 'Bu mesaj acele ettirmeye çalışıyor olabilir. Ürünü görmeden karar vermeyin.',
}
const SIKAYET_NEDEN: [string, string][] = [
  ['dolandiricilik', 'Dolandırıcılık şüphesi'], ['taciz', 'Hakaret veya taciz'], ['sahte_hesap', 'Sahte hesap / başkası adına'], ['ticari_satis', 'Bu satıcı ticari satış yapıyor'], ['diger', 'Diğer'],
]

/** Şikayet aus dem Chat: eigenes Fenster (kb-sheet), eigener History-Eintrag. */
function SohbetSikayet({ konusmaId, onKapat }: { konusmaId: string | number | null; onKapat: () => void }) {
  const offen = konusmaId != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [neden, setNeden] = useState('dolandiricilik')
  const [metin, setMetin] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [ok, setOk] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  useEffect(() => { if (offen) { setNeden('dolandiricilik'); setMetin(''); setOk(false); setHata(null) } }, [offen])
  if (!offen) return null
  const gonder = async () => {
    setLaeuft(true); setHata(null)
    try { await engelApi.sohbetSikayet(konusmaId!, neden, metin.trim() || undefined); setOk(true) }
    catch (e: any) { setHata(e?.message || t('Şikayet gönderilemedi.')) } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Kullanıcıyı şikayet et')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        {ok ? (
          <div className="kb-det-ok">
            <span><i className="ti ti-check" /></span>
            <h3>{t('Şikayetin alındı')}</h3>
            <p>{t('Ekibimiz konuşmaya bakacak. İstersen kullanıcıyı engelleyebilirsin.')}</p>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
          </div>
        ) : (
          <>
            <h3>{t('Kullanıcıyı şikayet et')}</h3>
            <div className="kb-det-radio">
              {SIKAYET_NEDEN.map(([v, l]) => (
                <label key={v} className={neden === v ? 'on' : ''}>
                  <input type="radio" name="sh-neden" value={v} checked={neden === v} onChange={() => setNeden(v)} /><span>{t(l)}</span>
                </label>
              ))}
            </div>
            <textarea className="kb-inp kb-ta" rows={3} maxLength={1000} value={metin} onChange={(e) => setMetin(e.target.value)} placeholder={t('Ne oldu? (isteğe bağlı)')} />
            <p className="kb-hs-not" style={{ margin: '6px 0 0' }}>{t('Şikayetler ekibimiz tarafından incelenir. Ekip, gerekirse bu konuşmadaki mesajları görüntüleyebilir.')}</p>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
              <button type="button" className="kb-btn kb-btn-red kb-ileri" disabled={laeuft} onClick={gonder}>{laeuft ? t('Gönderiliyor…') : t('Gönder')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

const saat = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString(yerel(), { hour: '2-digit', minute: '2-digit' }) : '')

/** Firmenliste einmal je Sitzung laden (kommt aus api/src/lib/kargo.js). */
let kargoListe: Promise<KargoFirma[]> | null = null
const kargoFirmalariYukle = () => (kargoListe ||= mesajlarApi.kargoFirmalari().then((l) => (Array.isArray(l) ? l : [])).catch(() => { kargoListe = null; return [] }))
const KARGO_HINWEIS = 'Kap Beni gönderi takibi yapmaz. Takip numarası satıcı tarafından paylaşılır; gönderinin durumu kargo firmasının sayfasında görüntülenir.'

/** Kargo-Nachricht im Chat: Firma, Nummer (kopierbar), Link zur Takip-Seite der Firma, Hinweis. */
function KargoKarte({ msg, firmalar, benim }: { msg: any; firmalar: KargoFirma[]; benim: boolean }) {
  const ek = msg.ek || {}
  const f = firmalar.find((x) => x.kod === ek.firma)
  const [kopyalandi, setKopyalandi] = useState(false)
  const kopyala = async () => {
    if (await inZwischenablage(ek.takip_no)) { setKopyalandi(true); window.setTimeout(() => setKopyalandi(false), 1800) }
  }
  return (
    <div className="kb-msg-kargo">
      <div className="hd"><i className="ti ti-truck-delivery" aria-hidden="true" />
        <b>{benim ? t('Kargo bilgisini paylaştın') : t('Satıcı kargo bilgisini paylaştı')}</b></div>
      <dl>
        <dt>{t('Kargo firması')}</dt><dd>{f?.ad || ek.firma}</dd>
        <dt>{t('Takip numarası')}</dt><dd><code>{ek.takip_no}</code>
          <button type="button" className={`kb-lnk${kopyalandi ? ' kb-kopy-ok' : ''}`} onClick={kopyala}>{kopyalandi ? <><i className="ti ti-check" aria-hidden="true" /> {t('Kopyalandı')}</> : t('Kopyala')}</button></dd>
      </dl>
      {f && <a className="kb-btn kb-btn-white kb-btn-sm" href={kargoLink(f, ek.takip_no)} target="_blank" rel="noopener noreferrer">
        <i className="ti ti-external-link" aria-hidden="true" />{t('{firma} sayfasında takip et', { firma: f.ad })}</a>}
      {f && !f.derin && <small>{t('Takip numarasını kopyalayıp firmanın sayfasına yapıştır.')}</small>}
      <small>{t(KARGO_HINWEIS)}</small>
    </div>
  )
}

/** Fenster „Kargo bilgisi paylaş“ (nur Verkäufer): Firma wählen, Nummer eingeben oder vom Beleg lesen. */
function KargoPaylas({ konusmaId, onKapat, onGonderildi }: { konusmaId: string | number | null; onKapat: () => void; onGonderildi: () => void }) {
  const offen = konusmaId != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [firmalar, setFirmalar] = useState<KargoFirma[]>([])
  const [firma, setFirma] = useState('')
  const [no, setNo] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [okunuyor, setOkunuyor] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const kamera = useRef<HTMLInputElement>(null)
  const asistan = ilanAsistanVar()
  useEffect(() => { if (offen) { setFirma(''); setNo(''); setHata(null); kargoFirmalariYukle().then(setFirmalar) } }, [offen])
  if (!offen) return null
  // Barcode bzw. längste Ziffern-/Buchstabenfolge vom Foto des Kargo-Belegs (läuft nur auf dem Handy)
  const fotodanOku = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const d = (e.target.files || [])[0]
    if (e.target) e.target.value = ''
    if (!d) return
    setOkunuyor(true); setHata(null)
    try {
      const r = await IlanAsistan.analiz({ base64: await base64Oku(d), nano: false })
      const aday = (r.barkod || '').replace(/\s+/g, '') ||
        ((r.metin || '').replace(/\s+/g, ' ').match(/[A-Z0-9-]{8,40}/gi) || []).sort((a, b) => (b.replace(/\D/g, '').length - a.replace(/\D/g, '').length))[0] || ''
      if (aday) setNo(aday.slice(0, 40)); else setHata(t('Fotoğrafta takip numarası bulunamadı. Numarayı elle yazabilirsin.'))
    } catch { setHata(t('Fotoğraf okunamadı. Numarayı elle yazabilirsin.')) } finally { setOkunuyor(false) }
  }
  const gonder = async () => {
    if (!firma) { setHata(t('Lütfen kargo firmasını seçin.')); return }
    const temiz = no.replace(/\s+/g, '')
    if (!/^[A-Za-z0-9-]{6,40}$/.test(temiz)) { setHata(t('Takip numarası 6–40 karakter olmalı (harf, rakam, tire).')); return }
    setLaeuft(true); setHata(null)
    try { await mesajlarApi.kargoPaylas(String(konusmaId), firma, temiz); onGonderildi(); kapat() }
    catch (err: any) { setHata(err?.message || t('Kargo bilgisi gönderilemedi.')) } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Kargo bilgisi paylaş')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        <h3>{t('Kargo bilgisi paylaş')}</h3>
        <p className="kb-hs-not" style={{ margin: '0 0 10px' }}>{t('Alıcıya kargo firmasını ve takip numarasını gönderirsin. Alıcı bir mesaj ve bildirim alır.')}</p>
        <label className="kb-lbl" htmlFor="kg-firma">{t('Kargo firması')}</label>
        <select id="kg-firma" className="kb-inp" value={firma} onChange={(e) => setFirma(e.target.value)}>
          <option value="">{t('Seçin')}</option>
          {firmalar.map((f) => <option key={f.kod} value={f.kod}>{f.ad}</option>)}
        </select>
        <label className="kb-lbl" htmlFor="kg-no" style={{ marginTop: 10 }}>{t('Takip numarası')}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input id="kg-no" className="kb-inp" inputMode="text" autoComplete="off" maxLength={48} value={no}
            onChange={(e) => setNo(e.target.value)} placeholder={t('ör. 1234567890')} style={{ flex: 1 }} />
          {asistan && (
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => kamera.current?.click()} disabled={okunuyor}>
              <i className="ti ti-barcode" aria-hidden="true" />{okunuyor ? t('Okunuyor…') : t('Fişten oku')}
            </button>
          )}
          <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={fotodanOku} />
        </div>
        <p className="kb-hs-not" style={{ margin: '10px 0 0' }}>{t(KARGO_HINWEIS)}</p>
        {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
        <div className="kb-det-mbtn">
          <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
          <button type="button" className="kb-btn kb-btn-red kb-ileri" disabled={laeuft} onClick={gonder}>{laeuft ? t('Gönderiliyor…') : t('Gönder')}</button>
        </div>
      </div>
    </div>
  )
}

/** Zahlungsdaten im eigenen Entwurf? (IBAN-Muster oder das Wort IBAN) – nur Hinweis, sperrt nicht. */
const ODEME_RE = /\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b|\biban\b|\bkapora\b|\bhavale\b|\beft\b/i
const EMOJIS = ['😀', '😊', '🙂', '😉', '😍', '🤝', '👍', '👌', '🙏', '👋', '😅', '😂', '🤔', '😮', '😢', '🎉', '✅', '❌', '📦', '🚚', '📍', '⏰', '💬', '❤️']

/** Bankdaten-Karte im Chat (tip 'banka'): drei kopierbare Zeilen, roter Hinweis. Löst keine IBAN-Warnung aus. */
function BankaKarte({ msg, benim }: { msg: any; benim: boolean }) {
  const ek = msg.ek || {}
  const [kopiert, setKopiert] = useState<string | null>(null)
  const [kopyaHata, setKopyaHata] = useState(false)
  // E2E-1 F17: in der App-WebView scheiterte navigator.clipboard still → Rückfallweg + sichtbare Rückmeldung
  const kopyala = async (k: string, wert: string) => {
    const ok = await inZwischenablage(wert)
    setKopyaHata(!ok)
    if (ok) { setKopiert(k); window.setTimeout(() => setKopiert(null), 2200) }
  }
  const zeilen: [string, string, string, string][] = [
    ['iban', 'IBAN', String(ek.iban || '').replace(/(.{4})/g, '$1 ').trim(), String(ek.iban || '').replace(/\s+/g, '')],
    ['sahip', ek.kurumsal ? t('Hesap sahibi (ticari unvan)') : t('Hesap sahibi'), ek.hesap_sahibi || '', ek.hesap_sahibi || ''],
    ['acik', t('Açıklama'), ek.aciklama || '', ek.aciklama || ''],
  ]
  return (
    <div className="kb-msg-banka">
      <div className="hd"><i className="ti ti-building-bank" aria-hidden="true" />
        <b>{benim ? t('Banka bilgilerini paylaştın') : t('Satıcı banka bilgilerini paylaştı')}</b></div>
      <dl>
        {zeilen.filter((z) => z[2]).map(([k, l, g, w]) => (
          <div key={k}><dt>{l}</dt><dd><code>{g}</code>
            <button type="button" className={`kb-lnk${kopiert === k ? ' kb-kopy-ok' : ''}`} onClick={() => kopyala(k, w)}>{kopiert === k ? <><i className="ti ti-check" aria-hidden="true" /> {t('Kopyalandı')}</> : t('Kopyala')}</button></dd></div>
        ))}
      </dl>
      {kopyaHata && <p role="alert" className="kb-hs-hata" style={{ margin: 0 }}>{t('Kopyalanamadı. Metni basılı tutup kopyalayabilirsin.')}</p>}
      <span className="kb-sr" aria-live="polite">{kopiert ? t('Kopyalandı') : ''}</span>
      <p className="uy" role="note"><i className="ti ti-alert-triangle" aria-hidden="true" />
        {benim ? t(BANKA_HINWEIS) : t('Ödemeyi yalnızca ürünü gördüğünde veya teslim aldığında yap. Hesap sahibi adını bankanın gösterdiği adla karşılaştır. Kap Beni bu ödemeye aracılık etmez ve satışa taraf değildir.')}</p>
    </div>
  )
}

/** „Başka bir ilanı sor“ (Käufer): weitere İlanlar desselben Verkäufers, Klick startet eine neue Konversation. */
function BaskaIlanSheet({ saticiUuid, haric, aktuell, onSec, onKapat }: {
  saticiUuid: string | null; haric: Set<string>; aktuell?: string | null; onSec: (uuid: string) => Promise<void>; onKapat: () => void
}) {
  const offen = saticiUuid != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [liste, setListe] = useState<any[] | null>(null)
  const [hata, setHata] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState<string | null>(null)
  useEffect(() => {
    if (!offen) return
    setListe(null); setHata(null)
    // E2E-1 F1: `durum` ist hier der Artikelzustand (kullanilmis/yeni_gibi), nicht der İlan-Status.
    // /satici/:id/ilanlar liefert ohnehin nur öffentliche İlanlar → nur das aktuelle İlan ausblenden.
    saticiApi.getIlanlar(saticiUuid!).then((d) => setListe((d?.ilanlar || []).filter((x: any) => x.uuid !== aktuell)))
      .catch(() => setHata(t('İlanlar yüklenemedi.')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, saticiUuid])
  if (!offen) return null
  const sec = async (uuid: string) => {
    setLaeuft(uuid); setHata(null)
    try { await onSec(uuid); kapat() } catch (e: any) { setHata(e?.message || t('Konuşma açılamadı.')) } finally { setLaeuft(null) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Başka bir ilanı sor')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        <h3>{t('Başka bir ilanı sor')}</h3>
        <p className="kb-hs-not" style={{ margin: '0 0 10px' }}>{t('Satıcının diğer ilanlarından birini seç; bu ilan için ayrı bir konuşma açılır.')}</p>
        {hata && <p role="alert" className="kb-hs-hata">{hata}</p>}
        {!liste ? <p className="kb-hs-not">{t('Yükleniyor…')}</p> : liste.length === 0 ? <p className="kb-hs-not">{t('Satıcının başka aktif ilanı yok.')}</p> : (
          <div className="kb-msg-baska">
            {liste.map((x) => (
              <button key={x.uuid} type="button" disabled={!!laeuft} onClick={() => sec(x.uuid)}>
                <span className="th">{x.ana_foto ? <IlanResim url={x.ana_foto} sizes="48px" /> : <i className="ti ti-photo" />}</span>
                <span className="tx"><b dir="auto">{x.baslik}</b><small>{formatFiyat(Number(x.fiyat) || 0)}{haric.has(x.uuid) ? ' · ' + t('konuşma var') : ''}</small></span>
                <i className={`ti ${laeuft === x.uuid ? 'ti-loader-2' : 'ti-chevron-right'}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function Messages({ initialChatId, onChatChange, onCloseChat, onIlanAc, onKesfet, onGiris }: MessagesProps = {}) {
  const { user, oturumYukleniyor } = useAuth()
  const [chats, setChats] = useState<any[]>([])
  const [activeChat, setActiveChat] = useState<any>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [ladeFehler, setLadeFehler] = useState(false)
  const [sendet, setSendet] = useState(false)
  const [sendeFehler, setSendeFehler] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // G3: Engelle / Şikayet
  const [engelOnay, setEngelOnay] = useState(false)
  const [engelLaeuft, setEngelLaeuft] = useState(false)
  const [sikayetId, setSikayetId] = useState<string | number | null>(null)
  const [menu, setMenu] = useState(false)
  const [kargoId, setKargoId] = useState<string | number | null>(null)
  const [kargoFirmalar, setKargoFirmalar] = useState<KargoFirma[]>([])
  // Paket B
  const [emoji, setEmoji] = useState(false)
  const [bankaOnay, setBankaOnay] = useState(false)
  const [bankaLaeuft, setBankaLaeuft] = useState(false)
  const [aldimSec, setAldimSec] = useState(false)
  const [dealLaeuft, setDealLaeuft] = useState(false)
  const [dgModus, setDgModus] = useState<DgModus | null>(null)
  const [gbVorgabe, setGbVorgabe] = useState<GbVorgabe | null>(null)
  const [baskaUuid, setBaskaUuid] = useState<string | null>(null)
  const msgLenRef = useRef(0)
  const textRef = useRef<HTMLTextAreaElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  // Aus der URL vorgegebene Konversation oeffnen bzw. schliessen (Zurück im Browser)
  useEffect(() => {
    if (!initialChatId) { if (activeChat) setActiveChat(null); return }
    if (!chats.length) return
    if (activeChat && String(activeChat.id) === String(initialChatId)) return
    const treffer = chats.find((c: any) => String(c.id) === String(initialChatId))
    if (treffer) setActiveChat(treffer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialChatId, chats])

  const benAlici = (chat: any) => user && String(chat.alici_id) === String(user.id)
  const getName = (chat: any) => (benAlici(chat) ? chat.satici_ad : chat.alici_ad) || t('Üye')

  const loadChats = async () => {
    try {
      const data = await mesajlarApi.getChats()
      const liste = Array.isArray(data) ? data : []
      setChats(liste)
      // offene Konversation mit frischen Feldern (Anlaşma, Satış, Bewertung) versorgen
      setActiveChat((a: any) => (a ? (liste.find((c: any) => String(c.id) === String(a.id)) || a) : a))
      setLadeFehler(false)
    } catch { setLadeFehler(true) } finally { setLoading(false) }
  }

  const loadMessages = async (chatId: string | number) => {
    try {
      const data = await mesajlarApi.getChat(String(chatId))
      const neu = Array.isArray(data) ? data : []
      // Beim Laden markiert die API eingehende Nachrichten als gelesen → Zaehler nachziehen
      setMessages((alt) => {
        // Fix 31 (Punkt 10): eigene, noch laufende oder gescheiterte Nachrichten (nur lokal) bleiben unten stehen
        const lokal = alt.filter((m) => m._yerel && !m._gonderildi
          // schon beim Server angekommen (Abruf kam vor der Antwort) → nicht doppelt zeigen
          && !(m._bekliyor && neu.some((n: any) => String(n.gonderen_id) === String(m.gonderen_id) && n.metin === m.metin
            && new Date(n.created_at).getTime() >= new Date(m.created_at).getTime() - 60000)))
        const server = alt.filter((m) => !m._yerel)
        if (neu.length !== server.length || server.length === 0) bildirimYenile()
        return lokal.length ? [...neu, ...lokal] : neu
      })
      // neue Nachricht (auch Systemhinweis der Gegenseite) → Kopf-/Deal-Zustand nachladen
      if (msgLenRef.current && neu.length !== msgLenRef.current) loadChats()
      msgLenRef.current = neu.length
    } catch { /* naechster Abruf versucht es erneut */ }
  }

  useEffect(() => { if (user) loadChats() }, [user])
  // Sammelliste 4 (P7): neuer Zählerstand per Socket → Liste und offene Konversation sofort nachladen
  const aktivIdRef = useRef<string | number | null>(null)
  aktivIdRef.current = activeChat?.id ?? null
  useEffect(() => {
    if (!user) return
    const f = () => { loadChats(); if (aktivIdRef.current != null) loadMessages(aktivIdRef.current) }
    window.addEventListener(SAYAC_DEGISTI, f)
    // Paket D1 (P26): Sofort-Ereignis einer neuen Nachricht (ohne 150-ms-Zählerpause) → offene Unterhaltung sofort laden
    const o = (e: Event) => {
      const d = (e as CustomEvent<{ tip?: string; konusma_id?: number }>).detail
      if (d?.tip !== 'mesaj') return
      if (aktivIdRef.current != null && String(aktivIdRef.current) === String(d.konusma_id)) loadMessages(aktivIdRef.current)
      else loadChats()
    }
    window.addEventListener('kapbeni:olay', o)
    return () => { window.removeEventListener(SAYAC_DEGISTI, f); window.removeEventListener('kapbeni:olay', o) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])
  useEffect(() => { if (messages.some((m) => m.tip === 'kargo') && !kargoFirmalar.length) kargoFirmalariYukle().then(setKargoFirmalar) }, [messages, kargoFirmalar.length])

  useEffect(() => {
    if (!activeChat) return
    setMessages([]); msgLenRef.current = 0; setEmoji(false); setAldimSec(false)
    loadMessages(activeChat.id)
    setChats((cs) => cs.map((c) => (c.id === activeChat.id ? { ...c, okunmamis: 0 } : c)))
    pollRef.current = setInterval(() => { if (document.visibilityState === 'visible') loadMessages(activeChat.id) }, 5000)
    // Paket D1: offene Unterhaltung für den In-App-Hinweis merken (kein Hinweis für genau diese)
    window.__kbAktifKonusma = Number(activeChat.id) || null
    return () => { if (pollRef.current) clearInterval(pollRef.current); window.__kbAktifKonusma = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChat?.id])

  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  // Fix 31 (Punkt 10, Burak 20.12.2026): Die gesendete Nachricht erscheint sofort (optimistisch, Zustand
  // „Gönderiliyor…“). Antwortet der Server, ersetzt die echte Nachricht den Platzhalter; scheitert es, bleibt sie
  // mit Fehlerzustand stehen („Gönderilemedi“ + Tekrar dene / Sil). Küfür-Sperre: Text zurück ins Feld zum Ändern.
  const gonderYerel = async (text: string, yerelId: string) => {
    const chatId = activeChat.id
    const setze = (f: (m: any) => any) => setMessages((alt) => alt.map((m) => (m.id === yerelId ? f(m) : m)))
    setze((m) => ({ ...m, _hata: false }))
    setSendeFehler(null); setSendet(true)
    try {
      const r = await mesajlarApi.sendMessage(String(chatId), text)
      const echt = r && (r as any).mesaj
      // echte Nachricht übernehmen (gleiche Stelle, kein Springen); bis zum nächsten Laden als gesendet markiert
      setze((m) => (echt && echt.id != null ? { ...echt, _yerel: true, _gonderildi: true } : { ...m, _bekliyor: false, _gonderildi: true }))
      await loadMessages(chatId)
      loadChats()
    } catch (err: any) {
      if (err?.kod === 'kufur') {
        // Moderasyon: Küfür-Sperre → nur der freundliche Hinweis, Text bleibt zum Ändern im Feld
        setMessages((alt) => alt.filter((m) => m.id !== yerelId))
        setInput(text)
        setSendeFehler(err.message)
      } else {
        setze((m) => ({ ...m, _bekliyor: false, _hata: true }))
        setSendeFehler(err?.message ? t('Mesaj gönderilemedi: {hata}', { hata: err.message }) : t('Mesaj gönderilemedi. Lütfen tekrar deneyin.'))
      }
    } finally { setSendet(false) }
  }
  const sendMessage = async () => {
    if (!input.trim() || !activeChat || sendet) return
    const text = input.trim()
    const yerelId = `yerel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setInput('')
    setMessages((alt) => [...alt, { id: yerelId, _yerel: true, _bekliyor: true, gonderen_id: user?.id, metin: text, tip: 'metin', created_at: new Date().toISOString() }])
    await gonderYerel(text, yerelId)
  }
  const yerelSil = (id: string) => { setMessages((alt) => alt.filter((m) => m.id !== id)); setSendeFehler(null) }

  const engelUmschalten = async () => {
    if (!activeChat?.karsi_uuid) return
    setEngelLaeuft(true)
    try {
      if (activeChat.engelledim) await engelApi.kaldir(activeChat.karsi_uuid)
      else await engelApi.engelle(activeChat.karsi_uuid)
      const neu = { ...activeChat, engelledim: !activeChat.engelledim }
      setActiveChat(neu)
      setChats((cs) => cs.map((c) => (c.id === neu.id ? neu : c)))
      setEngelOnay(false)
    } catch (e: any) { setSendeFehler(e?.message || t('İşlem yapılamadı.')); setEngelOnay(false) } finally { setEngelLaeuft(false) }
  }
  const engelli = !!(activeChat?.engelledim || activeChat?.engellendim)

  // ── Paket B: Bankdaten, „Bu ürünü aldım“, Bewertung, weitere İlanlar ──
  const nachAktion = async () => { if (activeChat) { await loadMessages(activeChat.id); loadChats() } }
  const bankaKlick = () => {
    if (!activeChat) return
    if (!activeChat.banka_var) { git('/#/panel/banka'); return }
    if (!activeChat.anlasma) { setSendeFehler(t('Banka bilgileri yalnızca anlaşma sağlandıktan sonra (kabul edilen teklif veya satıldı) gönderilebilir.')); return }
    setBankaOnay(true)
  }
  const bankaGonder = async () => {
    setBankaLaeuft(true); setSendeFehler(null)
    try { await mesajlarApi.bankaGonder(activeChat.id); setBankaOnay(false); await nachAktion() }
    catch (e: any) { setBankaOnay(false); setSendeFehler(e?.message || t('Banka bilgileri gönderilemedi.')) } finally { setBankaLaeuft(false) }
  }
  const aldim = async (teslim: 'elden' | 'kargo') => {
    setDealLaeuft(true); setSendeFehler(null)
    try { await mesajlarApi.aldim(activeChat.id, teslim); setAldimSec(false); await nachAktion() }
    catch (e: any) { setSendeFehler(e?.message || t('İşlem yapılamadı.')) } finally { setDealLaeuft(false) }
  }
  const aldimOnay = async (onay: boolean) => {
    setDealLaeuft(true); setSendeFehler(null)
    try { await mesajlarApi.aldimOnay(activeChat.id, onay, activeChat.satis?.teslim_sekli || undefined); await nachAktion() }
    catch (e: any) { setSendeFehler(e?.message || t('İşlem yapılamadı.')) } finally { setDealLaeuft(false) }
  }
  const degerlendir = () => {
    if (!activeChat?.karsi_uuid) return
    const alici = benAlici(activeChat)
    setDgModus({ art: 'yaz', ilan_uuid: activeChat.ilan_uuid, baslik: activeChat.baslik, karsi_id: activeChat.karsi_uuid,
      karsi_ad: getName(activeChat), karsi_rol: alici ? 'satici' : 'alici', teslim_sekli: activeChat.satis?.teslim_sekli || null })
  }
  const baskaIlanSec = async (uuid: string) => {
    const r = await mesajlarApi.konusmaBaslat(uuid)
    const id = r?.konusma_id ?? r?.id
    const data = await mesajlarApi.getChats()
    const liste = Array.isArray(data) ? data : []
    setChats(liste)
    const ziel = liste.find((c: any) => String(c.id) === String(id))
    if (ziel) oeffne(ziel)
  }
  const emojiEin = (e: string) => {
    const el = textRef.current
    if (el && typeof el.selectionStart === 'number') {
      const a = el.selectionStart, b = el.selectionEnd ?? a
      const neu = input.slice(0, a) + e + input.slice(b)
      setInput(neu.slice(0, 2000))
      window.setTimeout(() => { el.focus(); el.setSelectionRange(a + e.length, a + e.length) }, 0)
    } else setInput((x) => (x + e).slice(0, 2000))
  }
  // Liste: eine Zeile je Person (neueste Konversation), „+N ilan“
  const gruppen: { chat: any; anzahl: number; ungelesen: number }[] = []
  {
    const idx = new Map<string, number>()
    for (const c of chats) {
      const key = String(c.karsi_uuid || 'k' + c.id)
      const i = idx.get(key)
      if (i == null) { idx.set(key, gruppen.length); gruppen.push({ chat: c, anzahl: 1, ungelesen: Number(c.okunmamis) || 0 }) }
      else { gruppen[i].anzahl++; gruppen[i].ungelesen += Number(c.okunmamis) || 0 }
    }
  }
  // E2E-1 F13: nach Kabul den vereinbarten Preis im Kopf zeigen (Listenpreis als Tooltip)
  const kopfPreis = activeChat ? (activeChat.anlasma_fiyat != null ? activeChat.anlasma_fiyat : activeChat.ilan_fiyat) : null
  const kisiChats = activeChat ? chats.filter((c) => c.karsi_uuid && c.karsi_uuid === activeChat.karsi_uuid) : []
  const odemeEntwurf = ODEME_RE.test(input)

  const oeffne = (chat: any, ersetzen = false) => { setActiveChat(chat); onChatChange?.(String(chat.id), { ersetzen }) }
  const schliesse = () => { if (onCloseChat) onCloseChat(); else { setActiveChat(null); onChatChange?.(null) } }

  if (!user && oturumYukleniyor) return <div className="kb-wrap" style={{ paddingBlock: 24 }}><div className="kb-bos" style={{ padding: 36 }}>{t('Yükleniyor…')}</div></div>
  if (!user) {
    return (
      <div className="kb-wrap" style={{ paddingBlock: 24 }}>
        <div className="kb-bos" style={{ padding: 36 }}>
          <i className="ti ti-message-circle" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--mute)' }} />
          <p>{t('Mesajlarınızı görmek için giriş yapın.')}</p>
          {onGiris && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onGiris}>{t('Giriş yap')}</button>}
        </div>
      </div>
    )
  }

  return (
    <div className={`kb-msg${activeChat ? ' vollbild' : ''}`}>
      {/* Liste */}
      <div className={`kb-msg-l${activeChat ? ' zu' : ''}`}>
        <div className="kb-msg-lh">{t('Mesajlar')}</div>
        {loading ? (
          <div className="kb-msg-bos">{t('Yükleniyor…')}</div>
        ) : ladeFehler ? (
          <div className="kb-msg-bos"><div><i className="ti ti-wifi-off" />{t('Mesajlar yüklenemedi.')}<br /><button className="kb-lnk" onClick={loadChats}>{t('Tekrar dene')}</button></div></div>
        ) : chats.length === 0 ? (
          <div className="kb-msg-bos"><div>
            <i className="ti ti-message-circle" />{t('Henüz mesajınız yok.')}<br />{t('Bir ilanda “Mesaj gönder”e dokunarak satıcıya yazabilirsiniz.')}
            {onKesfet && <div style={{ marginTop: 12 }}><button className="kb-btn kb-btn-red kb-btn-sm" onClick={onKesfet}>{t('İlanları keşfet')}</button></div>}
          </div></div>
        ) : (
          <div className="kb-msg-ls">
            {gruppen.map(({ chat, anzahl, ungelesen }) => (
              <button key={chat.id} onClick={() => oeffne(chat)}
                className={`kb-msg-li${activeChat && activeChat.karsi_uuid && activeChat.karsi_uuid === chat.karsi_uuid ? ' on' : activeChat?.id === chat.id ? ' on' : ''}${ungelesen > 0 ? ' yeni' : ''}`}>
                <span className="th">{chat.ilan_foto ? <IlanResim url={chat.ilan_foto} sizes="52px" /> : <i className="ti ti-photo" />}</span>
                <span className="tx">
                  <b><bdi dir="auto">{getName(chat)}</bdi></b>
                  {/* E2E-1 F3: Titel kürzt sich, der Chip „+N ilan“ bleibt immer sichtbar; F16: <bdi> isoliert lateinische Inhalte in RTL */}
                  <small><bdi className="ttl" dir="auto">{chat.baslik}</bdi>{anzahl > 1 && <span className="kb-msg-plus">{t('+{n} ilan', { n: anzahl - 1 })}</span>}</small>
                  <em dir="auto">{chat.son_mesaj ? t(chat.son_mesaj) : '–'}</em>
                </span>
                <span className="zm">
                  {chat.son_mesaj_zaman ? zamanOnce(chat.son_mesaj_zaman) : ''}
                  {ungelesen > 0 && <span className="kb-cnt" style={{ margin: 0 }}>{ungelesen}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Chat */}
      <div className={`kb-msg-c${activeChat ? ' auf' : ''}`}>
        {activeChat ? (
          <>
            <div className="kb-msg-ch">
              <button className="kb-iconbtn min-[900px]:hidden" onClick={schliesse} aria-label={t('Geri')}><i className="ti ti-arrow-left" /></button>
              <button className="kb-msg-ilan" onClick={() => activeChat.ilan_uuid && onIlanAc?.(activeChat.ilan_uuid)} disabled={!onIlanAc} title={t('İlanı aç')}>
                <span className="th">{activeChat.ilan_foto ? <IlanResim url={activeChat.ilan_foto} sizes="44px" /> : <i className="ti ti-photo" />}</span>
                <span className="tx">
                  <b dir="auto">{activeChat.baslik}</b>
                  <small>{kopfPreis != null && <strong>{formatFiyat(Number(kopfPreis) || 0)}</strong>}{activeChat.anlasma_fiyat != null && ' (' + t('anlaşılan fiyat') + ')'} · <bdi dir="auto">{getName(activeChat)}</bdi>{benAlici(activeChat) ? ' (' + t('satıcı') + ')' : ' (' + t('alıcı') + ')'}
                    {activeChat.ilan_durum && activeChat.ilan_durum !== 'aktif' ? ' · ' + t('yayında değil') : ''}</small>
                </span>
              </button>
              {yeniUyeMi(activeChat.karsi_kayit) && <span className="kb-yeniuye" title={t('Son 30 gün içinde üye oldu')}>{t('Yeni üye')}</span>}
              <div className="kb-msg-men">
                <button className="kb-iconbtn" aria-label={t('Diğer işlemler')} aria-expanded={menu} onClick={() => setMenu(!menu)}><i className="ti ti-dots-vertical" /></button>
                {menu && (
                  <div className="kb-msg-menl" role="menu" onClick={() => setMenu(false)}>
                    {benAlici(activeChat) && activeChat.karsi_uuid && !engelli && (
                      <button role="menuitem" onClick={() => setBaskaUuid(activeChat.karsi_uuid)}><i className="ti ti-message-plus" /> {t('Başka bir ilanı sor')}</button>
                    )}
                    <button role="menuitem" onClick={() => setGbVorgabe({ konu: ilanKonu(activeChat.baslik, activeChat.ilan_no || activeChat.ilan_numarasi), ilan_uuid: activeChat.ilan_uuid, konusma_id: activeChat.id })}>
                      <i className="ti ti-message-report" /> {t('Geri bildirim gönder')}</button>
                    <button role="menuitem" onClick={() => setSikayetId(activeChat.id)}><i className="ti ti-flag" /> {t('Şikayet et')}</button>
                    <button role="menuitem" onClick={() => (activeChat.engelledim ? engelUmschalten() : setEngelOnay(true))} disabled={!activeChat.karsi_uuid}>
                      <i className="ti ti-ban" /> {activeChat.engelledim ? t('Engeli kaldır') : t('Kullanıcıyı engelle')}
                    </button>
                  </div>
                )}
              </div>
            </div>
            {/* G3: fester Sicherheitshinweis – Kap Beni nimmt kein Geld und ist nicht Partei */}
            <div className="kb-msg-guv"><i className="ti ti-shield-exclamation" aria-hidden="true" />
              <span><b>{t('Kapora göndermeyin, ürünü görmeden ödeme yapmayın.')}</b> {t('Kap Beni ödeme almaz ve satışa taraf değildir; kod (SMS, kargo) paylaşmayın.')}</span></div>
            {kisiChats.length > 1 && (
              <div className="kb-msg-kisi">
                <label htmlFor="msg-kisi"><i className="ti ti-list" aria-hidden="true" /> {t('{ad} ile {n} ilan', { ad: wertIsole(getName(activeChat), rtl()), n: kisiChats.length })}</label>
                <select id="msg-kisi" className="kb-inp" value={String(activeChat.id)}
                  onChange={(e) => { const z = kisiChats.find((c) => String(c.id) === e.target.value); if (z) oeffne(z, true) }}>
                  {kisiChats.map((c) => <option key={c.id} value={String(c.id)} dir="auto">{c.baslik}{c.okunmamis > 0 ? ` (${c.okunmamis})` : ''}</option>)}
                </select>
              </div>
            )}
            {!engelli && (() => {
              const s = activeChat.satis
              const alici = benAlici(activeChat)
              const dgAcik = (activeChat.anlasma || s?.durum === 'onaylandi') && !activeChat.dg_yapildi
              const zeigeAldim = alici && (!s || s.durum === 'reddedildi' || s.durum === 'iptal')
              const onayBekliyor = s?.durum === 'bekliyor' && s?.kaynak === 'aldim'
              if (!dgAcik && !zeigeAldim && !onayBekliyor) return null
              return (
                <div className="kb-msg-deal">
                  {onayBekliyor && !alici && (
                    <div className="sat">
                      <span><i className="ti ti-package" aria-hidden="true" /> {s.teslim_sekli === 'kargo' ? t('Alıcı ürünü kargoyla aldığını bildirdi.') : t('Alıcı ürünü elden aldığını bildirdi.')}</span>
                      <span className="bt">
                        <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={dealLaeuft} onClick={() => aldimOnay(false)}>{t('Onaylamıyorum')}</button>
                        <button className="kb-btn kb-btn-red kb-btn-sm" disabled={dealLaeuft} onClick={() => aldimOnay(true)}>{t('Onayla')}</button>
                      </span>
                    </div>
                  )}
                  {onayBekliyor && alici && <div className="sat"><span><i className="ti ti-clock" aria-hidden="true" /> {t('Satıcının onayı bekleniyor.')}</span></div>}
                  {zeigeAldim && (
                    aldimSec ? (
                      <div className="sat">
                        <span>{t('Ürünü nasıl teslim aldın?')}</span>
                        <span className="bt">
                          <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={dealLaeuft} onClick={() => aldim('elden')}><i className="ti ti-hand-finger" /> {t('Elden')}</button>
                          <button className="kb-btn kb-btn-ghost kb-btn-sm" disabled={dealLaeuft} onClick={() => aldim('kargo')}><i className="ti ti-truck-delivery" /> {t('Kargo')}</button>
                          <button className="kb-lnk" onClick={() => setAldimSec(false)}>{t('Vazgeç')}</button>
                        </span>
                      </div>
                    ) : (
                      <div className="sat">
                        <span>{t('Ürünü aldıysan satıcıya bildir; onaylayınca birbirinizi değerlendirebilirsiniz.')}</span>
                        <span className="bt"><button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setAldimSec(true)}><i className="ti ti-circle-check" /> {t('Bu ürünü aldım')}</button></span>
                      </div>
                    )
                  )}
                  {dgAcik && (
                    <div className="sat">
                      <span><i className="ti ti-star" aria-hidden="true" /> {alici ? t('Satıcıyı değerlendirebilirsin.') : t('Alıcıyı değerlendirebilirsin.')}</span>
                      <span className="bt"><button className="kb-btn kb-btn-red kb-btn-sm" onClick={degerlendir}>{t('Değerlendir')}</button></span>
                    </div>
                  )}
                </div>
              )
            })()}
            <div className="kb-msg-b" ref={bodyRef}>
              {messages.length === 0 && <div className="kb-msg-bos" style={{ padding: 12 }}>{t('İlk mesajı yazın. Ödeme ve teslimatı kendi aranızda kararlaştırırsınız.')}</div>}
              {messages.map((msg) => {
                const isMine = String(msg.gonderen_id) === String(user?.id)
                if (msg.tip === 'sistem') return <div key={msg.id} className="kb-msg-sys" role="note"><span>{t(msg.metin)}</span><time>{saat(msg.created_at)}</time></div>
                return (
                  <div key={msg.id} dir="auto" className={`kb-msg-m ${isMine ? 'ben' : 'o'}${msg.tip === 'kargo' || msg.tip === 'banka' ? ' kg' : ''}${msg._bekliyor ? ' bekliyor' : ''}${msg._hata ? ' hata' : ''}`}>
                    {msg.tip === 'kargo' ? <KargoKarte msg={msg} firmalar={kargoFirmalar} benim={isMine} />
                      : msg.tip === 'banka' ? <BankaKarte msg={msg} benim={isMine} /> : msg.metin}
                    {/* KI-Pruefung hat die Nachricht als Betrugsmuster markiert — Warnung nur beim Empfaenger */}
                    {!isMine && msg.tehlikeli && msg.tip !== 'banka' && (
                      <span className="kb-msg-warn"><i className="ti ti-alert-triangle" />
                        <span>{t('Dikkat:')} {UYARI[msg.tehlike_turu] ? t(UYARI[msg.tehlike_turu]) : t('Bu mesaj dolandırıcılık belirtisi taşıyor olabilir. Kapora veya IBAN ile ön ödeme yapmayın.')}</span></span>
                    )}
                    {isMine && msg.tehlikeli && <span className="kb-msg-not">{t('Bu mesaj karşı tarafa güvenlik uyarısıyla gösterilir.')}</span>}
                    {/* Fix 31 (Punkt 10): Zustand der eigenen, gerade gesendeten Nachricht */}
                    {msg._hata ? (
                      <span className="kb-msg-durum hata" role="alert" data-testid="mesaj-hata">
                        <i className="ti ti-alert-circle" aria-hidden="true" /> {t('Gönderilemedi')}
                        <button type="button" onClick={() => gonderYerel(msg.metin, msg.id)} disabled={sendet}>{t('Tekrar dene')}</button>
                        <button type="button" onClick={() => yerelSil(msg.id)}>{t('Sil')}</button>
                      </span>
                    ) : msg._bekliyor ? (
                      <span className="kb-msg-durum" data-testid="mesaj-gonderiliyor"><i className="ti ti-clock" aria-hidden="true" /> {t('Gönderiliyor…')}</span>
                    ) : <time>{saat(msg.created_at)}</time>}
                  </div>
                )
              })}
            </div>
            {sendeFehler && <p role="alert" className="kb-hs-hata" style={{ margin: '8px 12px 0' }}>{sendeFehler}</p>}
            {engelli ? (
              <div className="kb-msg-engel">
                {activeChat.engelledim
                  ? <>{t('Bu kullanıcıyı engelledin. Mesaj gönderemez, teklif veremez.')} <button className="kb-lnk" onClick={engelUmschalten} disabled={engelLaeuft}>{t('Engeli kaldır')}</button></>
                  : t('Bu kullanıcıya mesaj gönderemezsin.')}
              </div>
            ) : (
              <>
              {odemeEntwurf && (
                <p className="kb-msg-odeme" role="note"><i className="ti ti-alert-triangle" aria-hidden="true" />
                  {t('Mesajın ödeme bilgisi içeriyor. Kap Beni ödeme almaz ve satışa taraf değildir; ödemeyi karşı tarafla kendiniz kararlaştırırsınız.')}</p>
              )}
              {emoji && (
                <div className="kb-msg-emol" role="listbox" aria-label={t('Emoji seç')}>
                  {EMOJIS.map((e) => <button key={e} type="button" role="option" aria-selected="false" onClick={() => emojiEin(e)}>{e}</button>)}
                </div>
              )}
              <div className="kb-msg-f">
                {!benAlici(activeChat) && (
                  <button type="button" className="kg" onClick={() => setKargoId(activeChat.id)} aria-label={t('Kargo bilgisi paylaş')} title={t('Kargo bilgisi paylaş')}>
                    <i className="ti ti-truck-delivery" />
                  </button>
                )}
                {!benAlici(activeChat) && (
                  <button type="button" className={`kg${activeChat.banka_var && activeChat.anlasma ? '' : ' pasif'}`} onClick={bankaKlick}
                    aria-label={t('Banka bilgilerini gönder')}
                    title={!activeChat.banka_var ? t('Önce Hesabım › Banka bilgilerim bölümünde IBAN bilgini kaydet.') : !activeChat.anlasma ? t('Anlaşma sağlandıktan sonra gönderilebilir.') : t('Banka bilgilerini gönder')}>
                    <i className="ti ti-building-bank" />
                  </button>
                )}
                <button type="button" className={`kg emo${emoji ? ' on' : ''}`} onClick={() => setEmoji(!emoji)} aria-label={t('Emoji')} aria-expanded={emoji}>
                  <i className="ti ti-mood-smile" />
                </button>
                <textarea ref={textRef} rows={1} dir="auto" placeholder={t('Mesaj yazın…')} value={input} aria-label={t('Mesaj')} maxLength={2000}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }} />
                <button onClick={() => { setEmoji(false); sendMessage() }} disabled={!input.trim() || sendet} aria-label={t('Gönder')}><i className="ti ti-send" /></button>
              </div>
              </>
            )}
            <OnayModal offen={engelOnay} titel={t('Kullanıcıyı engelle')} icon="ban" bestaetigen={t('Engelle')} laeuft={engelLaeuft}
              text={t('{ad} sana mesaj gönderemez ve ilanlarına teklif veremez; sen de ona yazamazsın. Engeli istediğin zaman kaldırabilirsin. Karşı tarafa bildirim gitmez.', { ad: wertIsole(getName(activeChat), rtl()) })}
              onBestaetigen={engelUmschalten} onAbbrechen={() => setEngelOnay(false)} />
            <SohbetSikayet konusmaId={sikayetId} onKapat={() => setSikayetId(null)} />
            <OnayModal offen={bankaOnay} titel={t('Banka bilgilerini gönder')} icon="building-bank" bestaetigen={t('Gönder')} laeuft={bankaLaeuft}
              text={t('Hesabım’da kayıtlı IBAN, hesap sahibi ve açıklama bu sohbete kart olarak gönderilir. Kap Beni bu ödemeye aracılık etmez.')}
              onBestaetigen={bankaGonder} onAbbrechen={() => setBankaOnay(false)} />
            <BaskaIlanSheet saticiUuid={baskaUuid} haric={new Set(kisiChats.map((c) => c.ilan_uuid))} aktuell={activeChat.ilan_uuid} onSec={baskaIlanSec} onKapat={() => setBaskaUuid(null)} />
            <GeriBildirimSheet vorgabe={gbVorgabe} onKapat={() => setGbVorgabe(null)} />
            <DegerlendirmeSheet modus={dgModus} onKapat={() => setDgModus(null)} onTamam={(art) => {
              // Fix-Paket 2 (Punkt 6): „Değerlendir“ sofort ausblenden (bereits bewertet), dann frisch laden
              if (art === 'yaz' && activeChat) { setActiveChat((a: any) => (a ? { ...a, dg_yapildi: true } : a)); setChats((cs) => cs.map((c) => (c.id === activeChat.id ? { ...c, dg_yapildi: true } : c))) }
              loadChats()
            }} />
            <KargoPaylas konusmaId={kargoId} onKapat={() => setKargoId(null)}
              onGonderildi={() => { if (activeChat) { loadMessages(activeChat.id); loadChats() } }} />
          </>
        ) : (
          <div className="kb-msg-bos"><div><i className="ti ti-messages" />{t('Bir konuşma seçin')}</div></div>
        )}
      </div>
    </div>
  )
}
