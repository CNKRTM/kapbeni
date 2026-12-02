// ════════════════════════════════════════════════════════════════════════════
//  Mesajlar – UI A Stufe 4 (Entwurf A „Pazar“).
//  Handy: Liste → Chat im Vollbild (Zurück per Browser-History); ab 900 px
//  zweispaltig. Echte API (/mesajlar/konusmalar, /konusma/:id, /konusma/:id/mesaj).
//  Kopf im Chat = das İlan (Foto, Titel, Preis) → Klick öffnet die Detailseite.
//  Kein „Hemen Al“-Vorschlagstext mehr (Stufe 4).
//  G3 (09): fester Sicherheitshinweis, Warnung je Muster (IBAN/Link/Telefon/Kapora/Kodu),
//  Engelle und Şikayet (Dolandırıcılık şüphesi) im Chat-Kopf, „Yeni üye“ beim Gegenüber.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { mesajlarApi, zamanOnce, engelApi } from '../api'
import OnayModal from '../components/OnayModal'
import { useGeriKapat } from '../lib/geriTusu'
import { yeniUyeMi } from '../components/kb/GuvenRozeti'
import { useAuth } from '../context/AuthContext'
import { bildirimYenile } from '../lib/bildirimOzet'
import { formatFiyat } from '../components/ProductCard'
import IlanResim from '../components/IlanResim'

interface MessagesProps {
  /** Konversation, die beim Eintritt geoeffnet werden soll (aus der URL). */
  initialChatId?: string | null
  /** Meldet die Auswahl nach oben — App.tsx braucht sie fuer die Browser-History. */
  onChatChange?: (id: string | null) => void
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
  ['dolandiricilik', 'Dolandırıcılık şüphesi'], ['taciz', 'Hakaret veya taciz'], ['sahte_hesap', 'Sahte hesap / başkası adına'], ['diger', 'Diğer'],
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
    catch (e: any) { setHata(e?.message || 'Şikayet gönderilemedi.') } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label="Kullanıcıyı şikayet et" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label="Kapat" onClick={kapat}><i className="ti ti-x" /></button>
        {ok ? (
          <div className="kb-det-ok">
            <span><i className="ti ti-check" /></span>
            <h3>Şikayetin alındı</h3>
            <p>Ekibimiz konuşmaya bakacak. İstersen kullanıcıyı engelleyebilirsin.</p>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>Kapat</button>
          </div>
        ) : (
          <>
            <h3>Kullanıcıyı şikayet et</h3>
            <div className="kb-det-radio">
              {SIKAYET_NEDEN.map(([v, l]) => (
                <label key={v} className={neden === v ? 'on' : ''}>
                  <input type="radio" name="sh-neden" value={v} checked={neden === v} onChange={() => setNeden(v)} /><span>{l}</span>
                </label>
              ))}
            </div>
            <textarea className="kb-inp kb-ta" rows={3} maxLength={1000} value={metin} onChange={(e) => setMetin(e.target.value)} placeholder="Ne oldu? (isteğe bağlı)" />
            <p className="kb-hs-not" style={{ margin: '6px 0 0' }}>Şikayetler ekibimiz tarafından incelenir. Ekip, gerekirse bu konuşmadaki mesajları görüntüleyebilir.</p>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>Vazgeç</button>
              <button type="button" className="kb-btn kb-btn-red" disabled={laeuft} onClick={gonder}>{laeuft ? 'Gönderiliyor…' : 'Gönder'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

const saat = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '')

export default function Messages({ initialChatId, onChatChange, onCloseChat, onIlanAc, onKesfet, onGiris }: MessagesProps = {}) {
  const { user } = useAuth()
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
  const getName = (chat: any) => (benAlici(chat) ? chat.satici_ad : chat.alici_ad) || 'Üye'

  const loadChats = async () => {
    try {
      const data = await mesajlarApi.getChats()
      setChats(Array.isArray(data) ? data : [])
      setLadeFehler(false)
    } catch { setLadeFehler(true) } finally { setLoading(false) }
  }

  const loadMessages = async (chatId: string | number) => {
    try {
      const data = await mesajlarApi.getChat(String(chatId))
      const neu = Array.isArray(data) ? data : []
      // Beim Laden markiert die API eingehende Nachrichten als gelesen → Zaehler nachziehen
      setMessages((alt) => {
        if (neu.length !== alt.length || alt.length === 0) bildirimYenile()
        return neu
      })
    } catch { /* naechster Abruf versucht es erneut */ }
  }

  useEffect(() => { if (user) loadChats() }, [user])

  useEffect(() => {
    if (!activeChat) return
    setMessages([])
    loadMessages(activeChat.id)
    setChats((cs) => cs.map((c) => (c.id === activeChat.id ? { ...c, okunmamis: 0 } : c)))
    pollRef.current = setInterval(() => { if (document.visibilityState === 'visible') loadMessages(activeChat.id) }, 5000)
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [activeChat])

  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length])

  const sendMessage = async () => {
    if (!input.trim() || !activeChat || sendet) return
    const text = input.trim()
    setInput(''); setSendeFehler(null); setSendet(true)
    try {
      await mesajlarApi.sendMessage(String(activeChat.id), text)
      await loadMessages(activeChat.id)
      loadChats()
    } catch (err: any) {
      // Text zurueck ins Feld UND sichtbar melden
      setInput(text)
      setSendeFehler('Mesaj gönderilemedi' + (err?.message ? ': ' + err.message : '. Lütfen tekrar deneyin.'))
    } finally { setSendet(false) }
  }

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
    } catch (e: any) { setSendeFehler(e?.message || 'İşlem yapılamadı.'); setEngelOnay(false) } finally { setEngelLaeuft(false) }
  }
  const engelli = !!(activeChat?.engelledim || activeChat?.engellendim)

  const oeffne = (chat: any) => { setActiveChat(chat); onChatChange?.(String(chat.id)) }
  const schliesse = () => { if (onCloseChat) onCloseChat(); else { setActiveChat(null); onChatChange?.(null) } }

  if (!user) {
    return (
      <div className="kb-wrap" style={{ paddingBlock: 24 }}>
        <div className="kb-bos" style={{ padding: 36 }}>
          <i className="ti ti-message-circle" style={{ fontSize: 40, display: 'block', marginBottom: 8, color: 'var(--mute)' }} />
          <p>Mesajlarınızı görmek için giriş yapın.</p>
          {onGiris && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onGiris}>Giriş yap</button>}
        </div>
      </div>
    )
  }

  return (
    <div className="kb-msg">
      {/* Liste */}
      <div className={`kb-msg-l${activeChat ? ' zu' : ''}`}>
        <div className="kb-msg-lh">Mesajlar</div>
        {loading ? (
          <div className="kb-msg-bos">Yükleniyor…</div>
        ) : ladeFehler ? (
          <div className="kb-msg-bos"><div><i className="ti ti-wifi-off" />Mesajlar yüklenemedi.<br /><button className="kb-lnk" onClick={loadChats}>Tekrar dene</button></div></div>
        ) : chats.length === 0 ? (
          <div className="kb-msg-bos"><div>
            <i className="ti ti-message-circle" />Henüz mesajınız yok.<br />Bir ilanda „Mesaj gönder“e dokunarak satıcıya yazabilirsiniz.
            {onKesfet && <div style={{ marginTop: 12 }}><button className="kb-btn kb-btn-red kb-btn-sm" onClick={onKesfet}>İlanları keşfet</button></div>}
          </div></div>
        ) : (
          <div className="kb-msg-ls">
            {chats.map((chat) => (
              <button key={chat.id} onClick={() => oeffne(chat)}
                className={`kb-msg-li${activeChat?.id === chat.id ? ' on' : ''}${chat.okunmamis > 0 ? ' yeni' : ''}`}>
                <span className="th">{chat.ilan_foto ? <IlanResim url={chat.ilan_foto} sizes="52px" /> : <i className="ti ti-photo" />}</span>
                <span className="tx">
                  <b>{getName(chat)}</b>
                  <small>{chat.baslik}</small>
                  <em>{chat.son_mesaj || '–'}</em>
                </span>
                <span className="zm">
                  {chat.son_mesaj_zaman ? zamanOnce(chat.son_mesaj_zaman) : ''}
                  {chat.okunmamis > 0 && <span className="kb-cnt" style={{ margin: 0 }}>{chat.okunmamis}</span>}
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
              <button className="kb-iconbtn min-[900px]:hidden" onClick={schliesse} aria-label="Geri"><i className="ti ti-arrow-left" /></button>
              <button className="kb-msg-ilan" onClick={() => activeChat.ilan_uuid && onIlanAc?.(activeChat.ilan_uuid)} disabled={!onIlanAc} title="İlanı aç">
                <span className="th">{activeChat.ilan_foto ? <IlanResim url={activeChat.ilan_foto} sizes="44px" /> : <i className="ti ti-photo" />}</span>
                <span className="tx">
                  <b>{activeChat.baslik}</b>
                  <small>{activeChat.ilan_fiyat != null && <strong>{formatFiyat(Number(activeChat.ilan_fiyat) || 0)}</strong>} · {getName(activeChat)}{benAlici(activeChat) ? ' (satıcı)' : ' (alıcı)'}
                    {activeChat.ilan_durum && activeChat.ilan_durum !== 'aktif' ? ' · yayında değil' : ''}</small>
                </span>
              </button>
              {yeniUyeMi(activeChat.karsi_kayit) && <span className="kb-yeniuye" title="Son 30 gün içinde üye oldu">Yeni üye</span>}
              <div className="kb-msg-men">
                <button className="kb-iconbtn" aria-label="Diğer işlemler" aria-expanded={menu} onClick={() => setMenu(!menu)}><i className="ti ti-dots-vertical" /></button>
                {menu && (
                  <div className="kb-msg-menl" role="menu" onClick={() => setMenu(false)}>
                    <button role="menuitem" onClick={() => setSikayetId(activeChat.id)}><i className="ti ti-flag" /> Şikayet et</button>
                    <button role="menuitem" onClick={() => (activeChat.engelledim ? engelUmschalten() : setEngelOnay(true))} disabled={!activeChat.karsi_uuid}>
                      <i className="ti ti-ban" /> {activeChat.engelledim ? 'Engeli kaldır' : 'Kullanıcıyı engelle'}
                    </button>
                  </div>
                )}
              </div>
            </div>
            {/* G3: fester Sicherheitshinweis – Kap Beni nimmt kein Geld und ist nicht Partei */}
            <div className="kb-msg-guv"><i className="ti ti-shield-exclamation" aria-hidden="true" />
              <span><b>Kapora göndermeyin, ürünü görmeden ödeme yapmayın.</b> Kap Beni ödeme almaz ve satışa taraf değildir; kod (SMS, kargo) paylaşmayın.</span></div>
            <div className="kb-msg-b" ref={bodyRef}>
              {messages.length === 0 && <div className="kb-msg-bos" style={{ padding: 12 }}>İlk mesajı yazın. Ödeme ve teslimatı kendi aranızda kararlaştırırsınız.</div>}
              {messages.map((msg) => {
                const isMine = String(msg.gonderen_id) === String(user?.id)
                return (
                  <div key={msg.id} className={`kb-msg-m ${isMine ? 'ben' : 'o'}`}>
                    {msg.metin}
                    {/* KI-Pruefung hat die Nachricht als Betrugsmuster markiert — Warnung nur beim Empfaenger */}
                    {!isMine && msg.tehlikeli && (
                      <span className="kb-msg-warn"><i className="ti ti-alert-triangle" />
                        <span>Dikkat: {UYARI[msg.tehlike_turu] || 'Bu mesaj dolandırıcılık belirtisi taşıyor olabilir. Kapora veya IBAN ile ön ödeme yapmayın.'}</span></span>
                    )}
                    {isMine && msg.tehlikeli && <span className="kb-msg-not">Bu mesaj karşı tarafa güvenlik uyarısıyla gösterilir.</span>}
                    <time>{saat(msg.created_at)}</time>
                  </div>
                )
              })}
            </div>
            {sendeFehler && <p role="alert" className="kb-hs-hata" style={{ margin: '8px 12px 0' }}>{sendeFehler}</p>}
            {engelli ? (
              <div className="kb-msg-engel">
                {activeChat.engelledim
                  ? <>Bu kullanıcıyı engelledin. Mesaj gönderemez, teklif veremez. <button className="kb-lnk" onClick={engelUmschalten} disabled={engelLaeuft}>Engeli kaldır</button></>
                  : 'Bu kullanıcıyla iletişim kurulamıyor.'}
              </div>
            ) : (
              <div className="kb-msg-f">
                <textarea rows={1} placeholder="Mesaj yazın…" value={input} aria-label="Mesaj" maxLength={2000}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }} />
                <button onClick={sendMessage} disabled={!input.trim() || sendet} aria-label="Gönder"><i className="ti ti-send" /></button>
              </div>
            )}
            <OnayModal offen={engelOnay} titel="Kullanıcıyı engelle" icon="ban" bestaetigen="Engelle" laeuft={engelLaeuft}
              text={`${getName(activeChat)} sana mesaj gönderemez ve ilanlarına teklif veremez; sen de ona yazamazsın. Engeli istediğin zaman kaldırabilirsin. Karşı tarafa bildirim gitmez.`}
              onBestaetigen={engelUmschalten} onAbbrechen={() => setEngelOnay(false)} />
            <SohbetSikayet konusmaId={sikayetId} onKapat={() => setSikayetId(null)} />
          </>
        ) : (
          <div className="kb-msg-bos"><div><i className="ti ti-messages" />Bir konuşma seçin</div></div>
        )}
      </div>
    </div>
  )
}
