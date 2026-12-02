// Gemeinsame Rechtsseite für alle 15 Texte (Arbeitspaket D).
//  - Inhalt: HTML-Fragment aus ./metinler, Firmendaten aus SIRKET (hukukMetinleri.ts)
//  - Inhaltsverzeichnis: Anker-Klicks werden abgefangen und per scrollIntoView gelöst,
//    weil href="#abschnitt" sonst mit den Hash-Routen (#/kvkk) kollidiert. Die Adresse
//    wird dabei per replaceState auf #/<slug>?b=<id> gesetzt (Direktlink, kein neuer
//    History-Eintrag — Zurück verlässt die Seite weiterhin in einem Schritt).
//  - Solange nicht prod gebaut wird: Hinweis „Taslak – hukuki inceleme bekleniyor“.
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { HUKUK_METINLERI, metniYukle } from './hukukMetinleri'

const abschnittAusHash = (): string | null => {
  const q = window.location.hash.split('?')[1]
  if (!q) return null
  try { return new URLSearchParams(q).get('b') } catch { return null }
}

export default function HukukSayfasi({ slug, onBack }: { slug: string; onBack?: () => void }) {
  const [html, setHtml] = useState<string | null>(null)
  const [hata, setHata] = useState(false)
  const kutu = useRef<HTMLDivElement>(null)
  const metin = HUKUK_METINLERI.find((m) => m.slug === slug)

  useEffect(() => {
    let aktiv = true
    setHtml(null)
    setHata(false)
    metniYukle(slug)
      .then((h) => { if (aktiv) setHtml(h) })
      .catch(() => { if (aktiv) setHata(true) })
    if (!abschnittAusHash()) window.scrollTo(0, 0)
    const alterTitel = document.title
    if (metin) document.title = `${metin.baslik} | Kap Beni`
    return () => { aktiv = false; document.title = alterTitel }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // Direktlink #/<slug>?b=<id>: nach dem Laden zum Abschnitt springen
  useEffect(() => {
    if (!html) return
    const b = abschnittAusHash()
    if (!b) return
    const el = kutu.current?.querySelector<HTMLElement>(`[id="${CSS.escape(b)}"]`)
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }))
  }, [html])

  const klick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    const href = a.getAttribute('href') || ''
    // nur Abschnittsanker (#id), keine Routen (#/…, /#/…) und keine Mail-/Weblinks
    if (!href.startsWith('#') || href.startsWith('#/')) return
    e.preventDefault()
    const id = decodeURIComponent(href.slice(1))
    const el = kutu.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const basis = window.location.hash.split('?')[0] || `#/${slug}`
    window.history.replaceState(window.history.state, '', `${basis}?b=${encodeURIComponent(id)}`)
  }

  return (
    <div className="kb-wrap kb-legal" style={{ maxWidth: 920 }}>
      {onBack && (
        <nav className="kb-crumb" style={{ marginBottom: 12 }}>
          <button onClick={onBack}><ArrowLeft className="h-4 w-4" /> Geri dön</button>
        </nav>
      )}
      {__KAPBENI_ORTAM__ !== 'prod' && (
        <div className="mb-4 rounded-2xl px-4 py-3 text-sm flex items-start gap-2" style={{ background: '#FFF4D6', color: '#7A5600' }}>
          <i className="ti ti-alert-triangle text-base leading-5" />
          <span><strong>Taslak – hukuki inceleme bekleniyor.</strong> Bu metin henüz hukuki incelemeden geçmemiştir.</span>
        </div>
      )}
      <div className="kb-legal-kart">
        {hata && (
          <div className="text-sm text-gray-600">
            Metin yüklenemedi. Lütfen sayfayı yenileyin.
          </div>
        )}
        {!hata && !html && (
          <div className="space-y-3 animate-pulse" aria-label="Yükleniyor">
            <div className="h-7 w-2/3 bg-gray-100 rounded-xl" />
            <div className="h-4 w-1/3 bg-gray-100 rounded-xl" />
            <div className="h-4 w-full bg-gray-100 rounded-xl" />
            <div className="h-4 w-5/6 bg-gray-100 rounded-xl" />
          </div>
        )}
        {html && (
          <div
            ref={kutu}
            className="hukuk-metin"
            onClick={klick}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    </div>
  )
}
