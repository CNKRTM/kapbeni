import { SIRKET } from '../data/sirket'
// DestekMerkezi.tsx — 1:1 rekonstruiert aus dem Live-Bundle ($w, Fw, Iw, Vw, Ow)
// Support-Center-Overlay: Taleplerim (Ticketliste + Chat) | Yeni Talep | Önerileriniz
// UI A Stufe 4: Optik „Entwurf A Pazar“ (kb-ov, kb-chip, kb-btn, kb-inp, Tokens aus
// styles/kb.css) statt Inline-Styles in Navy. Logik und API-Aufrufe unverändert.
// Entfernt: feste Yanıt-Süreleri (2/8/24/72 saat) — nicht belegte Zusagen.
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Send, RefreshCw, Plus, ChevronLeft } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { ve } from '../api'

// ── API-Service (Live: Qs) ─────────────────────────────────────
const destekApi = {
  create: (data: any) => ve.post<any>('/destek/ticket', data),
  getMine: () => ve.get<any>('/destek/ticket/benim'),
  getById: (id: any) => ve.get<any>(`/destek/tickets/${id}`),
  sendMessage: (id: any, metin: string) => ve.post<any>(`/destek/tickets/${id}/mesaj`, { metin }),
  sendOneri: (data: any) => ve.post<any>('/destek/oneri', data),
}

// ── Konfigurationen (Live: cr, hl) ─────────────────────────────
// Farben nur aus den kb-Tokens: color = Schrift, bg = Fläche
const ONCELIKLER: Record<string, { label: string; color: string; bg: string; icon: string }> = {
  dusuk: { label: 'Düşük', color: 'var(--ink2)', bg: 'var(--bg)', icon: 'ti-arrow-down' },
  normal: { label: 'Normal', color: 'var(--ink)', bg: 'var(--bg)', icon: 'ti-minus' },
  yuksek: { label: 'Yüksek', color: 'var(--red2)', bg: 'var(--redsoft)', icon: 'ti-arrow-up' },
  acil: { label: 'Acil', color: '#fff', bg: 'var(--red)', icon: 'ti-alert-triangle' },
}
const DURUMLAR: Record<string, { label: string; color: string; bg: string }> = {
  beklemede: { label: 'Beklemede', color: 'var(--ink)', bg: 'var(--bg)' },
  inceleniyor: { label: 'İnceleniyor', color: 'var(--red2)', bg: 'var(--redsoft)' },
  cevaplandi: { label: 'Cevaplandı', color: '#fff', bg: 'var(--green)' },
  kapatildi: { label: 'Kapatıldı', color: 'var(--mute)', bg: 'var(--bg)' },
}

const ROZET = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap'

function OncelikBadge({ p }: { p: string }) {
  const c = ONCELIKLER[p] || ONCELIKLER.normal
  return (
    <span className={ROZET} style={{ color: c.color, background: c.bg }}>
      <i className={`ti ${c.icon}`} style={{ fontSize: 11 }} />
      {c.label}
    </span>
  )
}

function DurumBadge({ s }: { s: string }) {
  const c = DURUMLAR[s] || DURUMLAR.beklemede
  return (
    <span className={ROZET} style={{ color: c.color, background: c.bg }}>
      {c.label}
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
  const [konu, setKonu] = useState('')
  const [aciklama, setAciklama] = useState('')
  const [oncelik, setOncelik] = useState('normal')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')

  const submit = async () => {
    if (!konu.trim() || !aciklama.trim()) return
    setSending(true); setErr('')
    try {
      await destekApi.create({ konu: konu.trim(), aciklama: aciklama.trim(), oncelik })
      onCreated()
    } catch (e: any) { setErr(e.message || 'Gönderilemedi, lütfen tekrar deneyin.') }
    finally { setSending(false) }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="kb-f" style={{ marginTop: 0 }}>
        <label htmlFor="dm-konu">Konu<span className="req">*</span></label>
        <input
          id="dm-konu" className="kb-inp"
          value={konu} onChange={(e) => setKonu(e.target.value)} placeholder="Talebinizin konusu..." maxLength={120}
        />
        <p className="kb-f-hint text-right">{konu.length}/120</p>
      </div>
      <div className="kb-f">
        <label>Öncelik<span className="req">*</span></label>
        <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2">
          {Object.keys(ONCELIKLER).map((key) => {
            const cfg = ONCELIKLER[key]
            const active = oncelik === key
            return (
              <button
                key={key} type="button" onClick={() => setOncelik(key)}
                aria-pressed={active}
                className={`kb-chip justify-center ${active ? 'on' : ''}`}
                style={{ minHeight: 42 }}
              >
                <i className={`ti ${cfg.icon}`} style={{ fontSize: 15 }} />
                {cfg.label}
              </button>
            )
          })}
        </div>
        {oncelik === 'acil' && (
          <p className="kb-f-hint" style={{ color: 'var(--red2)', fontWeight: 600 }}>
            <i className="ti ti-alert-triangle mr-1" />
            Lütfen yalnızca gerçekten acil durumlarda kullanın.
          </p>
        )}
      </div>
      <div className="kb-f">
        <label htmlFor="dm-aciklama">Açıklama<span className="req">*</span></label>
        <textarea
          id="dm-aciklama" className="kb-inp kb-ta"
          value={aciklama} onChange={(e) => setAciklama(e.target.value)}
          placeholder="Sorununuzu veya talebinizi detaylıca açıklayın..." rows={5} maxLength={2000}
          style={{ resize: 'vertical', minHeight: 120 }}
        />
        <p className="kb-f-hint text-right">{aciklama.length}/2000</p>
      </div>
      {err && <Fehler text={err} />}
      <button
        type="button"
        onClick={submit} disabled={!konu.trim() || !aciklama.trim() || sending}
        className="kb-btn kb-btn-red w-full mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Send size={16} />
        {sending ? 'Gönderiliyor...' : 'Destek talebi oluştur'}
      </button>
    </div>
  )
}

// ── Ticket-Detail mit Chat (Live: Iw) ──────────────────────────
function TicketDetail({ ticket, onBack }: { ticket: any; onBack: () => void }) {
  const [mesajlar, setMesajlar] = useState<any[]>(ticket.mesajlar || [])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const refresh = async () => {
    setRefreshing(true)
    try {
      const t = await destekApi.getById(ticket.id)
      setMesajlar(t.mesajlar || [])
    } catch { /* silent */ }
    finally { setRefreshing(false) }
  }

  useEffect(() => { refresh() }, [ticket.id])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [mesajlar])

  const send = async () => {
    if (!text.trim() || sending) return
    const t = text.trim()
    setSending(true)
    try {
      await destekApi.sendMessage(ticket.id, t)
      setText('')
      await refresh()
    } catch { /* silent */ }
    finally { setSending(false) }
  }

  const closed = ticket.durum === 'kapatildi'

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-start gap-2 mb-3">
        <button type="button" onClick={onBack} className="kb-btn kb-btn-ghost kb-btn-sm flex-none" style={{ minHeight: 40, paddingLeft: 10 }}>
          <ChevronLeft size={16} /> Geri
        </button>
        <div className="flex-1 min-w-0">
          <p className="font-extrabold text-sm m-0 break-words">{ticket.konu}</p>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <DurumBadge s={ticket.durum} />
            <OncelikBadge p={ticket.oncelik} />
            <span className="text-[11px] text-[var(--mute)]">
              #{ticket.id} · {new Date(ticket.created_at).toLocaleDateString('tr-TR')}
            </span>
          </div>
        </div>
        <button type="button" onClick={refresh} disabled={refreshing} className="kb-iconbtn flex-none" title="Yenile" aria-label="Yenile">
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="rounded-[14px] bg-[var(--bg)] px-3.5 py-2.5 mb-3">
        <p className="text-[11px] font-extrabold text-[var(--mute)] uppercase tracking-wide mt-0 mb-1">İlk açıklama</p>
        <p className="text-[13px] text-[var(--ink2)] m-0 leading-relaxed break-words whitespace-pre-line">{ticket.aciklama}</p>
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col gap-2.5 mb-3 min-h-[120px]">
        {mesajlar.length === 0 && (
          <div className="text-center text-[13px] text-[var(--mute)] py-6">
            <i className="ti ti-message-off block mb-2" style={{ fontSize: 32 }} />
            Henüz mesaj yok. Destek ekibimiz yanıt verdiğinde burada görünür.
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
                {isAdmin && <p className="text-[10px] font-bold mt-0 mb-1" style={{ color: 'rgba(255,255,255,.6)' }}>KapBeni Destek</p>}
                <p className="text-[13px] m-0 leading-relaxed break-words whitespace-pre-line">{m.metin}</p>
                <p className="text-[10px] mt-1 mb-0" style={{ color: isAdmin ? 'rgba(255,255,255,.5)' : 'var(--mute)' }}>
                  {m.created_at ? new Date(m.created_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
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
          Bu talep kapatılmıştır.
        </div>
      ) : (
        <div className="flex gap-2 items-end">
          <textarea
            value={text} onChange={(e) => setText(e.target.value)} placeholder="Mesajınızı yazın..." rows={2}
            aria-label="Mesaj"
            className="kb-inp kb-ta flex-1 min-w-0"
            style={{ minHeight: 48 }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
          />
          <button
            type="button"
            onClick={send} disabled={!text.trim() || sending}
            aria-label="Gönder"
            className="w-12 h-12 rounded-full grid place-items-center flex-none text-white bg-[var(--red)] hover:bg-[var(--red2)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Send size={18} />
          </button>
        </div>
      )}
    </div>
  )
}

// ── Taleplerim-Liste (Live: Vw) ────────────────────────────────
function TaleplerimList({ onNew }: { onNew: () => void }) {
  const [tickets, setTickets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<any>(null)
  const [filter, setFilter] = useState('hepsi')

  const load = async () => {
    setLoading(true)
    try {
      const t = await destekApi.getMine()
      setTickets(Array.isArray(t) ? t : [])
    } catch { setTickets([]) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  if (selected) return <TicketDetail ticket={selected} onBack={() => { setSelected(null); load() }} />

  const filtered = filter === 'hepsi' ? tickets : tickets.filter((t) => t.durum === filter)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div className="kb-hscroll flex-1 min-w-0" style={{ gap: 6, padding: '2px 2px 4px' }}>
          {['hepsi', 'beklemede', 'inceleniyor', 'cevaplandi', 'kapatildi'].map((f) => (
            <button
              key={f} type="button" onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`kb-chip ${filter === f ? 'on' : ''}`}
              style={{ minHeight: 40 }}
            >
              {f === 'hepsi' ? 'Hepsi' : DURUMLAR[f].label}
            </button>
          ))}
        </div>
        <button type="button" onClick={load} className="kb-iconbtn flex-none" title="Yenile" aria-label="Yenile">
          <RefreshCw size={16} />
        </button>
      </div>

      {loading && (
        <div className="text-center py-8 text-[var(--mute)] text-sm">
          <span className="block w-8 h-8 mx-auto mb-3 rounded-full border-[3px] border-[var(--line)] border-t-[var(--red)] animate-spin" />
          Talepler yükleniyor...
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="kb-bos" style={{ boxShadow: 'none', background: 'var(--bg)', padding: '28px 16px' }}>
          <span className="kb-bos-ic"><i className="ti ti-ticket-off" /></span>
          <p className="font-extrabold text-[var(--ink)] mt-3 mb-1">
            {filter === 'hepsi' ? 'Henüz destek talebiniz yok' : `${DURUMLAR[filter].label} durumda talep yok`}
          </p>
          <p className="text-xs m-0">Bir sorunuz mu var? Yeni talep oluşturun.</p>
          <button type="button" onClick={onNew} className="kb-btn kb-btn-red kb-btn-sm mt-4" style={{ minHeight: 40 }}>
            <Plus size={14} /> Yeni talep
          </button>
        </div>
      )}

      {!loading && filtered.map((t: any) => (
        <button
          key={t.id} type="button" onClick={() => setSelected(t)}
          className="w-full text-left bg-white rounded-[var(--r)] px-4 py-3.5 flex gap-3 items-start transition-shadow hover:shadow-[inset_0_0_0_1.5px_var(--ink)]"
          style={{ boxShadow: 'inset 0 0 0 1.5px var(--line)' }}
        >
          <span className="w-1 self-stretch rounded flex-none" style={{ background: t.oncelik === 'acil' || t.oncelik === 'yuksek' ? 'var(--red)' : 'var(--line)' }} />
          <span className="flex-1 min-w-0">
            <span className="flex items-start justify-between gap-2 mb-1">
              <span className="font-extrabold text-[13.5px] text-[var(--ink)] truncate flex-1">{t.konu}</span>
              <span className="text-[11px] text-[var(--mute)] flex-none">#{t.id}</span>
            </span>
            <span className="block text-xs text-[var(--ink2)] truncate mb-2">{t.aciklama}</span>
            <span className="flex items-center gap-1.5 flex-wrap">
              <DurumBadge s={t.durum} />
              <OncelikBadge p={t.oncelik} />
              <span className="text-[11px] text-[var(--mute)]">{new Date(t.created_at).toLocaleDateString('tr-TR')}</span>
            </span>
          </span>
          <i className="ti ti-chevron-right text-lg text-[var(--mute)] flex-none mt-0.5" />
        </button>
      ))}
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
    } catch (e: any) { setErr(e.message || 'Gönderilemedi, lütfen tekrar deneyin.') }
    finally { setSending(false) }
  }

  if (done) {
    return (
      <Erledigt titel="Teşekkürler!" text="Öneriniz ekibimize iletildi.">
        <button
          type="button"
          onClick={() => { setKonu(''); setMesaj(''); setDone(false) }}
          className="kb-btn kb-btn-ghost kb-btn-sm mt-5"
          style={{ minHeight: 40 }}
        >
          Yeni öneri gönder
        </button>
      </Erledigt>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <Hinweis icon="ti-bulb">
        <b className="text-[var(--ink)]">Önerinizi paylaşın.</b> Platformu geliştirmemize yardımcı olun; öneriler ekibimiz tarafından okunur.
      </Hinweis>
      <div className="kb-f">
        <label htmlFor="dm-oneri-konu">Konu<span className="req">*</span></label>
        <input
          id="dm-oneri-konu" className="kb-inp"
          value={konu} onChange={(e) => setKonu(e.target.value)} placeholder="Önerinizin konusu..." maxLength={120}
        />
        <p className="kb-f-hint text-right">{konu.length}/120</p>
      </div>
      <div className="kb-f">
        <label htmlFor="dm-oneri-mesaj">Öneri / görüş<span className="req">*</span></label>
        <textarea
          id="dm-oneri-mesaj" className="kb-inp kb-ta"
          value={mesaj} onChange={(e) => setMesaj(e.target.value)}
          placeholder="Önerinizi veya görüşünüzü detaylıca yazın..." rows={5} maxLength={2000}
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
        {sending ? 'Gönderiliyor...' : 'Öneriyi gönder'}
      </button>
    </div>
  )
}

// ── Haupt-Overlay (Live: $w) ───────────────────────────────────
interface Props {
  onClose: () => void
  musteriNo?: string
  initialTab?: 'taleplerim' | 'yeni' | 'oneriler'
}

const REITER = [
  { id: 'taleplerim', label: 'Taleplerim', icon: 'ti-list' },
  { id: 'yeni', label: 'Yeni talep', icon: 'ti-plus' },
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
        aria-label="Destek Merkezi"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Seitenleiste mit Foto (nur Desktop) */}
        <div
          style={{ width: 250, backgroundImage: 'url(/kacheln/destek.png)', backgroundSize: 'cover', backgroundPosition: 'center' }}
          className="hidden md:flex flex-col flex-none relative"
        >
          <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgba(15,17,23,.55) 0%, rgba(15,17,23,.2) 50%, rgba(15,17,23,.75) 100%)' }} />
          <div className="relative px-5 pt-6">
            <span className="w-10 h-10 rounded-full grid place-items-center bg-[var(--red)] text-white mb-3">
              <i className="ti ti-headset text-xl" />
            </span>
            <p className="text-white font-extrabold text-lg leading-tight m-0">Destek<br />Merkezi</p>
            {musteriNo && (
              <span className="inline-block mt-2 text-[11px] font-bold text-white/80 bg-white/15 rounded-full px-2 py-0.5">
                {musteriNo}
              </span>
            )}
          </div>
          <div className="relative px-5 pb-6 mt-auto flex flex-col gap-1">
            <a href={SIRKET.telefonHref} className="flex items-center gap-2 text-xs font-semibold text-white/90 min-h-[36px]">
              <i className="ti ti-phone text-sm" />
              {SIRKET.telefon}
            </a>
            <a href="mailto:destek@kapbeni.com" className="flex items-center gap-2 text-xs font-semibold text-white/90 min-h-[36px]">
              <i className="ti ti-mail text-sm" />
              destek@kapbeni.com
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
                <h3 className="text-xl font-extrabold tracking-tight m-0">Destek Merkezi</h3>
                {musteriNo && <span className="text-xs text-[var(--mute)] md:hidden">{musteriNo}</span>}
              </div>
              <button type="button" onClick={onClose} className="kb-x" aria-label="Kapat" style={{ width: 40, height: 40 }}>
                <X size={18} />
              </button>
            </div>
            <div className="kb-hscroll mt-3" style={{ gap: 6, padding: '2px 2px 2px' }}>
              {REITER.map((t) => (
                <button
                  key={t.id} type="button" onClick={() => setTab(t.id)}
                  aria-pressed={tab === t.id}
                  className={`kb-chip ${tab === t.id ? 'on' : ''}`}
                  style={{ minHeight: 40 }}
                >
                  <i className={`ti ${t.icon}`} style={{ fontSize: 15 }} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 min-[700px]:p-5">
            {tab === 'yeni' && !created && <YeniTalepForm onCreated={handleCreated} />}
            {tab === 'yeni' && created && (
              <Erledigt titel="Talebiniz oluşturuldu" text="Destek ekibimiz yanıt verdiğinde Taleplerim bölümünde görünür." />
            )}
            {tab === 'taleplerim' && <TaleplerimList onNew={() => setTab('yeni')} />}
            {tab === 'oneriler' && <OnerilerForm musteriNo={musteriNo} />}
          </div>

          <div
            className="md:hidden flex-none flex flex-wrap gap-x-4 border-t border-[var(--line)] bg-[var(--bg)] px-4"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <a href={SIRKET.telefonHref} className="kb-lnk" style={{ color: 'var(--ink2)', minHeight: 44, fontSize: 12.5 }}>
              <i className="ti ti-phone" />
              {SIRKET.telefon}
            </a>
            <a href="mailto:destek@kapbeni.com" className="kb-lnk" style={{ color: 'var(--ink2)', minHeight: 44, fontSize: 12.5 }}>
              <i className="ti ti-mail" />
              destek@kapbeni.com
            </a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
