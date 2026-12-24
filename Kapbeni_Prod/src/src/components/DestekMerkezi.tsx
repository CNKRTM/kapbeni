import { SIRKET } from '../data/sirket'
// DestekMerkezi.tsx — 1:1 rekonstruiert aus dem Live-Bundle ($w, Fw, Iw, Vw, Ow)
// Support-Center-Overlay: Taleplerim (Ticketliste + Chat) | Yeni Talep | Önerileriniz
// UI A Stufe 4: Optik „Entwurf A Pazar“ (kb-ov, kb-chip, kb-btn, kb-inp, Tokens aus
// styles/kb.css) statt Inline-Styles in Navy. Logik und API-Aufrufe unverändert.
// Entfernt: feste Yanıt-Süreleri (2/8/24/72 saat) — nicht belegte Zusagen.
// P2 (07.12.2026): Ticket-Verlauf (GET /destek/tickets/:id, POST …/mesaj) mit sichtbaren Fehlern,
// Taleplerim nur mit Login (kein 401 mehr), Ticket ohne Login mit Name/E-Mail, Reiter „Sık sorulan sorular“ (/api/yardim).
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Send, RefreshCw, Plus, ChevronLeft } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import KbSlider from './kb/KbSlider'
import { ve } from '../api'
import { t, yerel, aktifDil } from '../lib/dil'
import AcKapat from './kb/AcKapat'

// ── API-Service (Live: Qs) ─────────────────────────────────────
const destekApi = {
  create: (data: any) => ve.post<any>('/destek/ticket', data),
  getMine: () => ve.get<any>('/destek/ticket/benim'),
  getById: (id: any) => ve.get<any>(`/destek/tickets/${id}`),
  sendMessage: (id: any, metin: string) => ve.post<any>(`/destek/tickets/${id}/mesaj`, { metin }),
  sendOneri: (data: any) => ve.post<any>('/destek/oneri', data),
  sss: () => ve.get<any>(`/yardim?dil=${aktifDil()}`),
}

// ── Konfigurationen (Live: cr, hl) ─────────────────────────────
// Farben nur aus den kb-Tokens: color = Schrift, bg = Fläche
const ONCELIKLER: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  dusuk: { label: 'Düşük', color: 'var(--ink2)', bg: 'var(--bg)', icon: 'ti-arrow-down' },
  normal: { label: 'Normal', color: 'var(--ink)', bg: 'var(--bg)', icon: 'ti-minus' },
  yuksek: { label: 'Yüksek', color: 'var(--red2)', bg: 'var(--redsoft)', icon: 'ti-arrow-up' },
  acil: { label: 'Acil', color: '#fff', bg: 'var(--red)', icon: 'ti-alert-triangle' },
}
// Werte wie in support_tickets.durum (API und Admin: acik → cevaplandi → kapali)
const DURUMLAR: Record<string, { label: string; color: string; bg: string }> = {
  acik: { label: 'Yanıt bekliyor', color: 'var(--ink)', bg: 'var(--bg)' },
  cevaplandi: { label: 'Cevaplandı', color: '#fff', bg: 'var(--green)' },
  kapali: { label: 'Kapatıldı', color: 'var(--mute)', bg: 'var(--bg)' },
}
const kapaliMi = (d: string) => d === 'kapali' || d === 'kapatildi'

const ROZET = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap'

function OncelikBadge({ p }: { p: string }) {
  const c = ONCELIKLER[p] || ONCELIKLER.normal
  return (
    <span className={ROZET} style={{ color: c.color, background: c.bg }}>
      <i className={`ti ${c.icon}`} style={{ fontSize: 11 }} />
      {t(c.label)}
    </span>
  )
}

function DurumBadge({ s }: { s: string }) {
  const c = DURUMLAR[s] || (kapaliMi(s) ? DURUMLAR.kapali : DURUMLAR.acik)
  return (
    <span className={ROZET} style={{ color: c.color, background: c.bg }}>
      {t(c.label)}
    </span>
  )
}

function Hinweis({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <div className="kb-det-not">
      <i className={`ti ${icon}`} />
      <p>{children}</p>
    </div>
  )
}

function Fehler({ text }: { text: string }) {
  return (
    <div className="kb-au-hata" role="alert" style={{ marginTop: 0 }}>
      <i className="ti ti-alert-circle mr-1.5" />
      {text}
    </div>
  )
}

function Erledigt({ titel, text, children }: { titel: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="text-center px-5 py-12">
      <span className="w-16 h-16 rounded-full grid place-items-center mx-auto mb-4 bg-[var(--red)] text-white">
        <i className="ti ti-check" style={{ fontSize: 30 }} />
      </span>
      <p className="font-extrabold text-base mt-0 mb-2">{titel}</p>
      <p className="text-sm text-[var(--ink2)] m-0">{text}</p>
      {children}
    </div>
  )
}

// ── Yeni Talep Formular (Live: Fw) ─────────────────────────────
function YeniTalepForm({ onCreated }: { onCreated: () => void }) {
  const { isLoggedIn } = useAuth()
  const [isim, setIsim] = useState('')
  const [email, setEmail] = useState('')
  const [konu, setKonu] = useState('')
  const [aciklama, setAciklama] = useState('')
  const [oncelik, setOncelik] = useState('normal')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')

  const submit = async () => {
    if (!konu.trim() || !aciklama.trim()) return
    if (!isLoggedIn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErr(t('Geçerli bir e-posta adresi gir.')); return }
    setSending(true); setErr('')
    try {
      await destekApi.create({
        konu: konu.trim(), aciklama: aciklama.trim(), oncelik,
        ...(isLoggedIn ? {} : { isim: isim.trim() || undefined, email: email.trim() }),
      })
      onCreated()
    } catch (e: any) { setErr(e.message || t('Gönderilemedi, lütfen tekrar deneyin.')) }
    finally { setSending(false) }
  }

  return (
    <div className="flex flex-col gap-1">
      {!isLoggedIn && (
        <>
          <Hinweis icon="ti-info-circle">{t('Giriş yapmadan da talep oluşturabilirsiniz; yanıtımız e-posta adresinize gelir.')}</Hinweis>
          <div className="kb-f">
            <label htmlFor="dm-isim">{t('Adınız')}</label>
            <input id="dm-isim" className="kb-inp" value={isim} onChange={(e) => setIsim(e.target.value)} maxLength={200} autoComplete="name" />
          </div>
          <div className="kb-f">
            <label htmlFor="dm-email">{t('E-posta')}<span className="req">*</span></label>
            <input id="dm-email" type="email" className="kb-inp" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" />
          </div>
        </>
      )}
      <div className="kb-f" style={isLoggedIn ? { marginTop: 0 } : undefined}>
        <label htmlFor="dm-konu">{t('Konu')}<span className="req">*</span></label>
        <input
          id="dm-konu" className="kb-inp"
          value={konu} onChange={(e) => setKonu(e.target.value)} placeholder={t('Talebinizin konusu...')} maxLength={120}
        />
        <p className="kb-f-hint text-right">{konu.length}/120</p>
      </div>
      <div className="kb-f">
        <label>{t('Öncelik')}<span className="req">*</span></label>
        <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2">
          {Object.keys(ONCELIKLER).map((key) => {
            const cfg = ONCELIKLER[key]
            const active = oncelik === key
            return (
              <button
                key={key} type="button" onClick={() => setOncelik(key)}
                aria-pressed={active}
                className={`kb-chip kb-wahl-form justify-center ${active ? 'on' : ''}`}   /* Fix 20: Formularangabe → grün */
                style={{ minHeight: 42 }}
              >
                <i className={`ti ${cfg.icon}`} style={{ fontSize: 15 }} />
                {t(cfg.label)}
              </button>
            )
          })}
        </div>
        {oncelik === 'acil' && (
          <p className="kb-f-hint" style={{ color: 'var(--red2)', fontWeight: 600 }}>
            <i className="ti ti-alert-triangle mr-1" />
            {t('Lütfen yalnızca gerçekten acil durumlarda kullanın.')}
          </p>
        )}
      </div>
      <div className="kb-f">
        <label htmlFor="dm-aciklama">{t('Açıklama')}<span className="req">*</span></label>
        <textarea
          id="dm-aciklama" className="kb-inp kb-ta"
          value={aciklama} onChange={(e) => setAciklama(e.target.value)}
          placeholder={t('Sorununuzu veya talebinizi detaylıca açıklayın...')} rows={5} maxLength={2000}
          style={{ resize: 'vertical', minHeight: 120 }}
        />
        <p className="kb-f-hint text-right">{aciklama.length}/2000</p>
      </div>
      {err && <Fehler text={err} />}
      <button
        type="button"
        onClick={submit} disabled={!konu.trim() || !aciklama.trim() || (!isLoggedIn && !email.trim()) || sending}
        className="kb-btn kb-btn-red w-full mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Send size={16} />
        {sending ? t('Gönderiliyor...') : t('Destek talebi oluştur')}
      </button>
    </div>
  )
}

// ── Ticket-Detail mit Chat (Live: Iw) ──────────────────────────
function TicketDetail({ ticket, onBack }: { ticket: any; onBack: () => void }) {
  const [mesajlar, setMesajlar] = useState<any[]>(ticket.mesajlar || [])
  const [durum, setDurum] = useState<string>(ticket.durum)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [ladeFehler, setLadeFehler] = useState('')
  const [sendeFehler, setSendeFehler] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  const refresh = async () => {
    setRefreshing(true)
    try {
      const td = await destekApi.getById(ticket.id)
      setMesajlar(Array.isArray(td?.mesajlar) ? td.mesajlar : [])
      if (td?.durum) setDurum(td.durum)
      setLadeFehler('')
    } catch (e: any) { setLadeFehler(e?.message && e.message !== 'Unauthorized' ? e.message : t('Talep yüklenemedi.')) }
    finally { setRefreshing(false) }
  }

  useEffect(() => { refresh() }, [ticket.id])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [mesajlar])

  const send = async () => {
    if (!text.trim() || sending) return
    const metin = text.trim()
    setSending(true); setSendeFehler('')
    try {
      await destekApi.sendMessage(ticket.id, metin)
      setText('')
      await refresh()
    } catch (e: any) { setSendeFehler(e?.message && e.message !== 'Unauthorized' ? e.message : t('Mesaj gönderilemedi.')) }
    finally { setSending(false) }
  }

  const closed = kapaliMi(durum)

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-start gap-2 mb-3">
        <button type="button" onClick={onBack} className="kb-btn kb-btn-ghost kb-btn-sm flex-none" style={{ minHeight: 40, paddingLeft: 10 }}>
          <ChevronLeft size={16} /> {t('Geri')}
        </button>
        <div className="flex-1 min-w-0">
          <p className="font-extrabold text-sm m-0 break-words">{ticket.konu}</p>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <DurumBadge s={durum} />
            <OncelikBadge p={ticket.oncelik} />
            <span className="text-[11px] text-[var(--mute)]">
              {ticket.ticket_no || `#${ticket.id}`} · {new Date(ticket.created_at).toLocaleDateString(yerel())}
            </span>
          </div>
        </div>
        <button type="button" onClick={refresh} disabled={refreshing} className="kb-iconbtn flex-none" title={t('Yenile')} aria-label={t('Yenile')}>
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="rounded-[14px] bg-[var(--bg)] px-3.5 py-2.5 mb-3">
        <p className="text-[11px] font-extrabold text-[var(--mute)] uppercase tracking-wide mt-0 mb-1">{t('İlk açıklama')}</p>
        <p dir="auto" className="text-[13px] text-[var(--ink2)] m-0 leading-relaxed break-words whitespace-pre-line">{ticket.aciklama}</p>
      </div>

      {ladeFehler && <div className="mb-3"><Fehler text={ladeFehler} /></div>}
      <div className="flex-1 overflow-y-auto flex flex-col gap-2.5 mb-3 min-h-[120px]">
        {mesajlar.length === 0 && !ladeFehler && (
          <div className="text-center text-[13px] text-[var(--mute)] py-6">
            <i className="ti ti-message-off block mb-2" style={{ fontSize: 32 }} />
            {t('Henüz mesaj yok. Destek ekibimiz yanıt verdiğinde burada görünür.')}
          </div>
        )}
        {mesajlar.map((m: any) => {
          const isAdmin = m.gonderen === 'admin'
          return (
            <div key={m.id} className={`flex items-end gap-2 ${isAdmin ? 'flex-row' : 'flex-row-reverse'}`}>
              <span
                className="w-[30px] h-[30px] rounded-full grid place-items-center flex-none text-xs"
                style={{ background: isAdmin ? 'var(--ink)' : 'var(--bg)', color: isAdmin ? '#fff' : 'var(--ink2)' }}
              >
                <i className={`ti ${isAdmin ? 'ti-headset' : 'ti-user'}`} />
              </span>
              <div
                className={`max-w-[75%] px-3.5 py-2.5 ${isAdmin ? 'rounded-[18px] rounded-bl-[6px]' : 'rounded-[18px] rounded-br-[6px]'}`}
                style={{ background: isAdmin ? 'var(--ink)' : 'var(--redsoft)', color: isAdmin ? '#fff' : 'var(--ink)' }}
              >
                {isAdmin && <p className="text-[10px] font-bold mt-0 mb-1" style={{ color: 'rgba(255,255,255,.6)' }}>{t('KapBeni Destek')}</p>}
                <p dir="auto" className="text-[13px] m-0 leading-relaxed break-words whitespace-pre-line">{m.metin}</p>
                <p className="text-[10px] mt-1 mb-0" style={{ color: isAdmin ? 'rgba(255,255,255,.5)' : 'var(--mute)' }}>
                  {m.created_at ? new Date(m.created_at).toLocaleString(yerel(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                </p>
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {closed ? (
        <div className="rounded-[14px] bg-[var(--bg)] px-3.5 py-3 text-center text-[13px] text-[var(--ink2)]">
          <i className="ti ti-lock mr-1.5" />
          {t('Bu talep kapatılmıştır.')}
        </div>
      ) : (
        <>
        {sendeFehler && <div className="mb-2"><Fehler text={sendeFehler} /></div>}
        <div className="flex gap-2 items-end">
          <textarea
            value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Mesajınızı yazın...')} rows={2}
            aria-label={t('Mesaj')}
            className="kb-inp kb-ta flex-1 min-w-0"
            style={{ minHeight: 48 }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
          />
          <button
            type="button"
            onClick={send} disabled={!text.trim() || sending}
            aria-label={t('Gönder')}
            className="w-12 h-12 rounded-full grid place-items-center flex-none text-white bg-[var(--red)] hover:bg-[var(--red2)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send size={18} />
          </button>
        </div>
        </>
      )}
    </div>
  )
}

// ── Taleplerim-Liste (Live: Vw) ────────────────────────────────
function TaleplerimList({ onNew, onSss }: { onNew: () => void; onSss: () => void }) {
  const { isLoggedIn, oturumYukleniyor } = useAuth() as any
  const [tickets, setTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [fehler, setFehler] = useState('')
  const [selected, setSelected] = useState<any>(null)
  const [filter, setFilter] = useState('hepsi')

  const load = async () => {
    // Ohne Login nicht abfragen (vorher 401 auf /destek/ticket/benim)
    if (!isLoggedIn) { setTickets([]); setLoading(false); return }
    setLoading(true); setFehler('')
    try {
      const liste = await destekApi.getMine()
      setTickets(Array.isArray(liste) ? liste : [])
    } catch (e: any) { setTickets([]); setFehler(e?.message && e.message !== 'Unauthorized' ? e.message : t('Talepleriniz yüklenemedi.')) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [isLoggedIn])

  if (!isLoggedIn) {
    if (oturumYukleniyor) return null
    return (
      <div className="kb-bos" style={{ boxShadow: 'none', background: 'var(--bg)', padding: '28px 16px' }}>
        <span className="kb-bos-ic"><i className="ti ti-lock" /></span>
        <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">{t('Taleplerinizi görmek ve yanıt yazmak için giriş yapın.')}</p>
        <p className="text-xs m-0">{t('Giriş yapmadan da talep oluşturabilirsiniz; yanıtımız e-posta adresinize gelir.')}</p>
        <div className="flex gap-2 justify-center flex-wrap mt-4">
          <button type="button" onClick={onNew} className="kb-btn kb-btn-red kb-btn-sm" style={{ minHeight: 40 }}>
            <Plus size={14} /> {t('Yeni talep')}
          </button>
          <button type="button" onClick={onSss} className="kb-btn kb-btn-ghost kb-btn-sm" style={{ minHeight: 40 }}>
            <i className="ti ti-help-circle" /> {t('Sık sorulan sorular')}
          </button>
        </div>
      </div>
    )
  }

  if (selected) return <TicketDetail ticket={selected} onBack={() => { setSelected(null); load() }} />

  const filtered = filter === 'hepsi' ? tickets
    : tickets.filter((x) => (filter === 'kapali' ? kapaliMi(x.durum) : x.durum === filter))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <KbSlider chips gap={6} className="flex-1 min-w-0">
          {['hepsi', 'acik', 'cevaplandi', 'kapali'].map((f) => (
            <button
              key={f} type="button" onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`kb-chip ${filter === f ? 'on' : ''}`}
              style={{ minHeight: 40 }}
            >
              {f === 'hepsi' ? t('Hepsi') : t(DURUMLAR[f].label)}
            </button>
          ))}
        </KbSlider>
        <button type="button" onClick={load} className="kb-iconbtn flex-none" title={t('Yenile')} aria-label={t('Yenile')}>
          <RefreshCw size={16} />
        </button>
      </div>

      {loading && (
        <div className="text-center py-8 text-[var(--mute)] text-sm">
          <span className="block w-8 h-8 mx-auto mb-3 rounded-full border-[3px] border-[var(--line)] border-t-[var(--red)] animate-spin" />
          {t('Talepler yükleniyor...')}
        </div>
      )}

      {!loading && fehler && <Fehler text={fehler} />}

      {!loading && !fehler && filtered.length === 0 && (
        <div className="kb-bos" style={{ boxShadow: 'none', background: 'var(--bg)', padding: '28px 16px' }}>
          <span className="kb-bos-ic"><i className="ti ti-ticket-off" /></span>
          <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">
            {filter === 'hepsi' ? t('Henüz destek talebiniz yok') : t('{durum} durumda talep yok', { durum: t(DURUMLAR[filter].label) })}
          </p>
          <p className="text-xs m-0">{t('Bir sorunuz mu var? Yeni talep oluşturun.')}</p>
          <button type="button" onClick={onNew} className="kb-btn kb-btn-red kb-btn-sm mt-4" style={{ minHeight: 40 }}>
            <Plus size={14} /> {t('Yeni talep')}
          </button>
        </div>
      )}

      {!loading && filtered.map((tk: any) => (
        <button
          key={tk.id} type="button" onClick={() => setSelected(tk)}
          className="w-full text-left bg-white rounded-[var(--r)] px-4 py-3.5 flex gap-3 items-start transition-shadow hover:shadow-[inset_0_0_0_1.5px_var(--ink)]"
          style={{ boxShadow: 'inset 0 0 0 1.5px var(--line)' }}
        >
          <span className="w-1 self-stretch rounded flex-none" style={{ background: tk.oncelik === 'acil' || tk.oncelik === 'yuksek' ? 'var(--red)' : 'var(--line)' }} />
          <span className="flex-1 min-w-0">
            <span className="flex items-start justify-between gap-2 mb-1">
              <span className="font-extrabold text-[13.5px] text-[var(--ink)] truncate flex-1">{tk.konu}</span>
              <span className="text-[11px] text-[var(--mute)] flex-none">{tk.ticket_no || `#${tk.id}`}</span>
            </span>
            <span dir="auto" className="block text-xs text-[var(--ink2)] truncate mb-2">{tk.aciklama}</span>
            <span className="flex items-center gap-1.5 flex-wrap">
              <DurumBadge s={tk.durum} />
              <OncelikBadge p={tk.oncelik} />
              <span className="text-[11px] text-[var(--mute)]">{new Date(tk.created_at).toLocaleDateString(yerel())}</span>
            </span>
          </span>
          <i className="ti ti-chevron-right text-lg text-[var(--mute)] flex-none mt-0.5" />
        </button>
      ))}
    </div>
  )
}

// ── Sık sorulan sorular (P2): Inhalte aus /api/yardim in der aktiven Sprache ──
function SssListe({ onNew }: { onNew: () => void }) {
  const [liste, setListe] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [fehler, setFehler] = useState('')
  const [offen, setOffen] = useState<string | null>(null)

  const load = async () => {
    setLoading(true); setFehler('')
    try {
      const r = await destekApi.sss()
      setListe(Array.isArray(r) ? r : [])
    } catch (e: any) { setFehler(e?.message || t('Sorular yüklenemedi.')) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [])

  if (loading) {
    return (
      <div className="text-center py-8 text-[var(--mute)] text-sm">
        <span className="block w-8 h-8 mx-auto mb-3 rounded-full border-[3px] border-[var(--line)] border-t-[var(--red)] animate-spin" />
        {t('Sorular yükleniyor...')}
      </div>
    )
  }
  // Gruppiert nach Kategorie in der Reihenfolge der API (sira)
  const gruppen: { kategori: string; sorular: any[] }[] = []
  for (const s of liste) {
    const g = gruppen.find((x) => x.kategori === s.kategori)
    if (g) g.sorular.push(s); else gruppen.push({ kategori: s.kategori, sorular: [s] })
  }
  return (
    <div className="flex flex-col gap-3">
      {fehler && (
        <>
          <Fehler text={fehler} />
          <button type="button" onClick={load} className="kb-btn kb-btn-ghost kb-btn-sm self-start" style={{ minHeight: 40 }}>
            <RefreshCw size={14} /> {t('Yenile')}
          </button>
        </>
      )}
      {!fehler && liste.length === 0 && <p className="text-sm text-[var(--mute)] text-center py-6 m-0">{t('Henüz soru eklenmedi.')}</p>}
      {gruppen.map((g) => (
        <div key={g.kategori || '-'}>
          {g.kategori && <p className="text-[11px] font-extrabold text-[var(--mute)] uppercase tracking-wide mt-1 mb-2">{g.kategori}</p>}
          <div className="flex flex-col gap-2">
            {g.sorular.map((s) => {
              const acik = offen === s.slug
              return (
                <div key={s.slug} className="bg-white rounded-[var(--r)]" style={{ boxShadow: 'inset 0 0 0 1.5px var(--line)' }}>
                  <button
                    type="button" onClick={() => setOffen(acik ? null : s.slug)} aria-expanded={acik}
                    className="w-full text-start px-4 py-3 flex items-center gap-3 min-h-[48px]"
                  >
                    <span className="flex-1 font-bold text-[13.5px] text-[var(--ink)]">{s.baslik}</span>
                    <AcKapat acik={acik} />
                  </button>
                  {acik && (
                    <p className="px-4 pb-4 m-0 text-[13px] text-[var(--ink2)] leading-relaxed whitespace-pre-line break-words">{s.icerik}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {!loading && (
        <div className="kb-bos" style={{ boxShadow: 'none', background: 'var(--bg)', padding: '20px 16px' }}>
          <p className="font-extrabold text-[var(--ink)] mt-0 mb-1">{t('Sorunuzun cevabını bulamadınız mı?')}</p>
          <button type="button" onClick={onNew} className="kb-btn kb-btn-red kb-btn-sm mt-2" style={{ minHeight: 40 }}>
            <Plus size={14} /> {t('Yeni talep')}
          </button>
        </div>
      )}
    </div>
  )
}

// ── Öneriler-Tab (Live: Ow) ────────────────────────────────────
function OnerilerForm({ musteriNo }: { musteriNo?: string }) {
  const { user } = useAuth()
  const [konu, setKonu] = useState('')
  const [mesaj, setMesaj] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)

  const submit = async () => {
    if (!konu.trim() || !mesaj.trim()) return
    setSending(true); setErr('')
    try {
      await destekApi.sendOneri({
        konu: konu.trim(),
        mesaj: mesaj.trim(),
        musteri_no: musteriNo || (user as any)?.musteri_no,
        ad: user ? [user.ad, user.soyad].filter(Boolean).join(' ') : undefined,
        email: user?.email,
      })
      setDone(true)
    } catch (e: any) { setErr(e.message || t('Gönderilemedi, lütfen tekrar deneyin.')) }
    finally { setSending(false) }
  }

  if (done) {
    return (
      <Erledigt titel={t('Teşekkürler!')} text={t('Öneriniz ekibimize iletildi.')}>
        <button
          type="button"
          onClick={() => { setKonu(''); setMesaj(''); setDone(false) }}
          className="kb-btn kb-btn-ghost kb-btn-sm mt-5"
          style={{ minHeight: 40 }}
        >
          {t('Yeni öneri gönder')}
        </button>
      </Erledigt>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <Hinweis icon="ti-bulb">
        <b className="text-[var(--ink)]">{t('Önerinizi paylaşın.')}</b> {t('Platformu geliştirmemize yardımcı olun; öneriler ekibimiz tarafından okunur.')}
      </Hinweis>
      <div className="kb-f">
        <label htmlFor="dm-oneri-konu">{t('Konu')}<span className="req">*</span></label>
        <input
          id="dm-oneri-konu" className="kb-inp"
          value={konu} onChange={(e) => setKonu(e.target.value)} placeholder={t('Önerinizin konusu...')} maxLength={120}
        />
        <p className="kb-f-hint text-right">{konu.length}/120</p>
      </div>
      <div className="kb-f">
        <label htmlFor="dm-oneri-mesaj">{t('Öneri / görüş')}<span className="req">*</span></label>
        <textarea
          id="dm-oneri-mesaj" className="kb-inp kb-ta"
          value={mesaj} onChange={(e) => setMesaj(e.target.value)}
          placeholder={t('Önerinizi veya görüşünüzü detaylıca yazın...')} rows={5} maxLength={2000}
          style={{ resize: 'vertical', minHeight: 120 }}
        />
        <p className="kb-f-hint text-right">{mesaj.length}/2000</p>
      </div>
      {err && <Fehler text={err} />}
      <button
        type="button"
        onClick={submit} disabled={!konu.trim() || !mesaj.trim() || sending}
        className="kb-btn kb-btn-red w-full mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Send size={16} />
        {sending ? t('Gönderiliyor...') : t('Öneriyi gönder')}
      </button>
    </div>
  )
}

// ── Haupt-Overlay (Live: $w) ───────────────────────────────────
interface Props {
  onClose: () => void
  musteriNo?: string
  initialTab?: 'taleplerim' | 'yeni' | 'oneriler' | 'sss'
}

const REITER = [
  { id: 'taleplerim', label: 'Taleplerim', icon: 'ti-list' },
  { id: 'yeni', label: 'Yeni talep', icon: 'ti-plus' },
  { id: 'sss', label: 'Sık sorulan sorular', icon: 'ti-help-circle' },
  { id: 'oneriler', label: 'Önerileriniz', icon: 'ti-bulb' },
]

export default function DestekMerkezi({ onClose, musteriNo, initialTab = 'taleplerim' }: Props) {
  const [tab, setTab] = useState<string>(initialTab)
  const [created, setCreated] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleCreated = () => {
    setCreated(true)
    setTimeout(() => { setCreated(false); setTab('taleplerim') }, 2000)
  }

  return createPortal(
    // z-index 95 wie bisher (über den übrigen Fenstern); ab 700 px zentriert (kb-ov)
    <div className="kb-ov min-[700px]:p-4" style={{ zIndex: 95 }} onClick={onClose}>
      <div
        className="relative bg-white w-full max-w-[860px] h-[92vh] min-[700px]:h-[min(680px,90vh)] rounded-t-[22px] min-[700px]:rounded-[22px] flex overflow-hidden shadow-[var(--sh2)] text-[var(--ink)]"
        role="dialog"
        aria-modal="true"
        aria-label={t('Destek Merkezi')}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Seitenleiste mit Foto (nur Desktop) */}
        <div
          style={{ width: 250, backgroundImage: 'url(/kacheln/destek.webp)', backgroundSize: 'cover', backgroundPosition: 'center' }}
          className="hidden md:flex flex-col flex-none relative"
        >
          <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(15,17,23,.55) 0%, rgba(15,17,23,.2) 50%, rgba(15,17,23,.75) 100%)' }} />
          <div className="relative px-5 pt-6">
            <span className="w-10 h-10 rounded-full grid place-items-center bg-[var(--red)] text-white mb-3">
              <i className="ti ti-headset text-xl" />
            </span>
            <p className="text-white font-extrabold text-lg leading-tight m-0">{t('Destek')}<br />{t('Merkezi')}</p>
            {musteriNo && (
              <span className="inline-block mt-2 text-[11px] font-bold text-white/80 bg-white/15 rounded-full px-2 py-0.5">
                <bdi dir="ltr">{musteriNo}</bdi>
              </span>
            )}
          </div>
          <div className="relative px-5 pb-6 mt-auto flex flex-col gap-1">
            <a href={SIRKET.telefonHref} className="flex items-center gap-2 text-xs font-semibold text-white/90 min-h-[36px]">
              <i className="ti ti-phone text-sm" />
              <bdi dir="ltr">{SIRKET.telefon}</bdi>
            </a>
            <a href="mailto:destek@compendus.com" className="flex items-center gap-2 text-xs font-semibold text-white/90 min-h-[36px]">
              <i className="ti ti-mail text-sm" />
              destek@compendus.com
            </a>
          </div>
        </div>

        {/* Hauptbereich */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          <div className="flex-none px-4 min-[700px]:px-5 pt-3 min-[700px]:pt-5 pb-3 border-b border-[var(--line)]">
            <div className="w-[42px] h-[5px] rounded-[3px] bg-[var(--line)] mx-auto mb-3 min-[700px]:hidden" />
            <div className="flex items-center gap-3">
              <span className="kb-avatar md:hidden" aria-hidden="true"><i className="ti ti-headset text-lg" /></span>
              <div className="min-w-0 flex-1">
                <h3 className="text-xl font-extrabold tracking-tight m-0">{t('Destek Merkezi')}</h3>
                {musteriNo && <span className="text-xs text-[var(--mute)] md:hidden"><bdi dir="ltr">{musteriNo}</bdi></span>}
              </div>
              <button type="button" onClick={onClose} className="kb-x" aria-label={t('Kapat')}>
                <X size={18} />
              </button>
            </div>
            <KbSlider chips gap={6} className="mt-3">
              {REITER.map((r) => (
                <button
                  key={r.id} type="button" onClick={() => setTab(r.id)}
                  aria-pressed={tab === r.id}
                  className={`kb-chip ${tab === r.id ? 'on' : ''}`}
                  style={{ minHeight: 40 }}
                >
                  <i className={`ti ${r.icon}`} style={{ fontSize: 15 }} />
                  {t(r.label)}
                </button>
              ))}
            </KbSlider>
          </div>

          <div className="flex-1 overflow-y-auto p-4 min-[700px]:p-5">
            {tab === 'yeni' && !created && <YeniTalepForm onCreated={handleCreated} />}
            {tab === 'yeni' && created && (
              <Erledigt titel={t('Talebiniz oluşturuldu')} text={t('Destek ekibimiz yanıt verdiğinde Taleplerim bölümünde görünür.')} />
            )}
            {tab === 'taleplerim' && <TaleplerimList onNew={() => setTab('yeni')} onSss={() => setTab('sss')} />}
            {tab === 'sss' && <SssListe onNew={() => setTab('yeni')} />}
            {tab === 'oneriler' && <OnerilerForm musteriNo={musteriNo} />}
          </div>

          <div
            className="md:hidden flex-none flex flex-wrap gap-x-4 border-t border-[var(--line)] bg-[var(--bg)] px-4"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <a href={SIRKET.telefonHref} className="kb-lnk" style={{ color: 'var(--ink2)', minHeight: 44, fontSize: 12.5 }}>
              <i className="ti ti-phone" />
              <bdi dir="ltr">{SIRKET.telefon}</bdi>
            </a>
            <a href="mailto:destek@compendus.com" className="kb-lnk" style={{ color: 'var(--ink2)', minHeight: 44, fontSize: 12.5 }}>
              <i className="ti ti-mail" />
              destek@compendus.com
            </a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
