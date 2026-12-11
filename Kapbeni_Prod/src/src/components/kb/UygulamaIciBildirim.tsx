// ════════════════════════════════════════════════════════════════════════════
//  Hinweis + Ton in der offenen App/Website (Paket D1, Sammelliste 4 P26, 07.12.2026).
//  Quellen:
//   - Socket-Ereignis 'olay' (lib/bildirimOzet → Window-Event 'kapbeni:olay'), kommt sofort beim
//     Speichern einer Nachricht (api/src/lib/canli.js olay()).
//   - Push im Vordergrund (lib/push → 'kapbeni:push').
//  Gleiches Ereignis aus beiden Quellen nur einmal (Schlüssel olay bzw. mesaj:<id>).
//  Kein Hinweis, wenn genau diese Unterhaltung offen ist (window.__kbAktifKonusma, Messages.tsx).
//  Ton: /sounds/kb_msg.mp3, außer Einstellung „Sessiz“ (localStorage kb_ses, Hesabım › Bildirimler).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t } from '../../lib/dil'
import { bildirimCevir } from '../../lib/bildirimMetin'
import { API_KOK } from '../../lib/app'

declare global { interface Window { __kbAktifKonusma?: number | null } }

export const OLAY = 'kapbeni:olay'
const SES_KEY = 'kb_ses'
export const sesTercihiYaz = (s: string) => { try { localStorage.setItem(SES_KEY, s) } catch { /* privat */ } }
const sesTercihi = () => { try { return localStorage.getItem(SES_KEY) || 'kapbeni' } catch { return 'kapbeni' } }

let sonSes = 0
/** Kurzer Kap-Beni-Ton (höchstens alle 1,5 s). zorla = auch bei „Sessiz“ (Vorhören). */
export function sesCal(zorla = false): void {
  if (!zorla && sesTercihi() === 'sessiz') return
  if (!zorla && Date.now() - sonSes < 1500) return
  sonSes = Date.now()
  try {
    const a = new Audio((import.meta.env.BASE_URL || '/') + 'sounds/kb_msg.mp3')
    a.volume = 0.8
    a.play().catch(() => { /* ohne Nutzergeste blockiert */ })
  } catch { /* alt */ }
}

interface Hinweis { id: string; baslik: string; icerik: string; link?: string; tur?: string; resim?: string | null }
interface OlayVeri { tip?: string; konusma_id?: number; mesaj_id?: number; baslik?: string; icerik?: string; link?: string; olay?: string; tur?: string; resim?: string | null }
// Fix 9 (G8): Android zeigt eine Push bei offener App nicht in der Leiste (FCM liefert sie nur an die App).
// Fix 10: Ab App 0.18.0 erscheint sie nativ zusätzlich in der Leiste; der Banner bleibt (Web, ältere Apps).
// Teklif/Hesap/Değerlendirme bleiben deshalb länger stehen als Chat-Hinweise und haben ein eigenes Symbol.
const DAUER = (tur?: string) => (tur && tur !== 'mesajlar' ? 12000 : 6000)
const IKON: Record<string, string> = { teklifler: 'ti-tag', hesap: 'ti-user-check', degerlendirme: 'ti-star', fiyat: 'ti-bell', oneri: 'ti-sparkles' }

export default function UygulamaIciBildirim({ onLink }: { onLink: (link: string) => void }) {
  const [liste, setListe] = useState<Hinweis[]>([])
  const gesehen = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    const neu = (schluessel: string, h: Omit<Hinweis, 'id'>, konusma?: number) => {
      const jetzt = Date.now()
      for (const [k, z] of gesehen.current) if (jetzt - z > 120000) gesehen.current.delete(k)
      if (gesehen.current.has(schluessel)) return
      gesehen.current.set(schluessel, jetzt)
      // Genau diese Unterhaltung ist offen → Messages lädt selbst nach, kein Hinweis
      if (konusma && window.__kbAktifKonusma === konusma && document.visibilityState === 'visible') return
      if (document.visibilityState === 'visible') sesCal()
      const id = schluessel + ':' + jetzt
      setListe((l) => [...l.slice(-2), { id, ...h }])
      setTimeout(() => setListe((l) => l.filter((x) => x.id !== id)), DAUER(h.tur))
    }
    const ausLink = (link?: string) => { const m = String(link || '').match(/mesajlar\/(\d+)/); return m ? Number(m[1]) : undefined }
    const olay = (e: Event) => {
      const d = (e as CustomEvent<OlayVeri>).detail || {}
      // Fix 16 (E2E3): Teklif & Co. live auf der Website – Socket-Ereignis 'bildirim' (api lib/bildirim.js canliOlay),
      // Schlüssel = olay der Push (bildirim:<id>:<tip>) → mit der Vordergrund-Push der App nur einmal
      if (d.tip === 'bildirim' && d.olay) {
        neu(d.olay, { baslik: d.baslik || 'Kap Beni', icerik: d.icerik || '', link: d.link, tur: d.tur, resim: d.resim })
        return
      }
      if (d.tip !== 'mesaj' || !d.mesaj_id) return
      neu('mesaj:' + d.mesaj_id, { baslik: d.baslik || t('Yeni mesaj'), icerik: d.icerik || '', link: d.link }, d.konusma_id)
    }
    const push = (e: Event) => {
      const d = (e as CustomEvent<OlayVeri>).detail || {}
      // Server-olay „mesaj:<id>“ ist derselbe Schlüssel wie beim Socket-Ereignis
      const k = d.olay || ('push:' + (d.baslik || '') + (d.icerik || ''))
      neu(k, { baslik: d.baslik || 'Kap Beni', icerik: d.icerik || '', link: d.link, tur: d.tur }, ausLink(d.link))
    }
    window.addEventListener(OLAY, olay)
    window.addEventListener('kapbeni:push', push)
    return () => { window.removeEventListener(OLAY, olay); window.removeEventListener('kapbeni:push', push) }
  }, [])

  if (!liste.length) return null
  return (
    <div className="kb-uib" aria-live="polite">
      {liste.map((h) => (
        <div key={h.id} className="kb-uib-k" role="status">
          <button className="kb-uib-ic" onClick={() => { setListe((l) => l.filter((x) => x.id !== h.id)); if (h.link) onLink(h.link) }}>
            {h.resim && /^(\/uploads\/|https:\/\/)/.test(h.resim)
              ? <img src={h.resim.startsWith('/') ? (API_KOK || '') + h.resim : h.resim} alt="" className="kb-uib-img" data-testid="uib-resim" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }} />
              : <i className={`ti ${IKON[h.tur || ''] || 'ti-message-circle'}`} aria-hidden="true" />}
            <span><b>{bildirimCevir(h.baslik)}</b>{h.icerik && <small>{bildirimCevir(h.icerik)}</small>}</span>
          </button>
          <button className="kb-x kb-x-xs" aria-label={t('Kapat')} onClick={() => setListe((l) => l.filter((x) => x.id !== h.id))}><i className="ti ti-x" /></button>
        </div>
      ))}
    </div>
  )
}
