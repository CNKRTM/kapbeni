// Gemeinsame Rechtsseite für alle 15 Texte (Arbeitspaket D).
//  - Inhalt: HTML-Fragment aus ./metinler, Firmendaten aus SIRKET (hukukMetinleri.ts)
//  - Inhaltsverzeichnis: Anker-Klicks werden abgefangen und per scrollIntoView gelöst,
//    weil href="#abschnitt" sonst mit den Hash-Routen (#/kvkk) kollidiert. Die Adresse
//    wird dabei per replaceState auf #/<slug>?b=<id> gesetzt (Direktlink, kein neuer
//    History-Eintrag — Zurück verlässt die Seite weiterhin in einem Schritt).
//  - (bis 09.12.2026 Hinweis „Taslak“; seit Fix-Paket 2 endgültig, siehe surumler.json)
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import { HUKUK_METINLERI, metniYukle } from './hukukMetinleri'
import { t, aktifDil } from '../../lib/dil'

const abschnittAusHash = (): string | null => {
  const q = window.location.hash.split('?')[1]
  if (!q) return null
  try { return new URLSearchParams(q).get('b') } catch { return null }
}

// Fix 31 (Punkt 8): gomulu = im Overlay (components/kb/HukukOverlay) – kein Scrollen der Seite, kein Titel, keine Adresse
export default function HukukSayfasi({ slug, onBack, gomulu = false, onRoute }: { slug: string; onBack?: () => void; gomulu?: boolean; onRoute?: (slug: string) => void }) {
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
    if (gomulu) return () => { aktiv = false }
    if (!abschnittAusHash()) window.scrollTo(0, 0)
    const alterTitel = document.title
    if (metin) document.title = `${metin.baslik} | Kap Beni`
    return () => { aktiv = false; document.title = alterTitel }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // Direktlink #/<slug>?b=<id>: nach dem Laden zum Abschnitt springen
  useEffect(() => {
    if (!html || gomulu) return
    const b = abschnittAusHash()
    if (!b) return
    const el = kutu.current?.querySelector<HTMLElement>(`[id="${CSS.escape(b)}"]`)
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }))
  }, [html])

  const klick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    const href = a.getAttribute('href') || ''
    // Fix 31: im Overlay führen Links auf andere Texte (#/kvkk …) nicht aus dem Assistenten heraus
    if (gomulu) {
      const r = /^\/?#\/([a-z0-9-]+)/.exec(href)
      if (r) { e.preventDefault(); onRoute?.(r[1]); return }
    }
    // nur Abschnittsanker (#id), keine Routen (#/…, /#/…) und keine Mail-/Weblinks
    if (!href.startsWith('#') || href.startsWith('#/')) return
    e.preventDefault()
    const id = decodeURIComponent(href.slice(1))
    const el = kutu.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (gomulu) return
    const basis = window.location.hash.split('?')[0] || `#/${slug}`
    window.history.replaceState(window.history.state, '', `${basis}?b=${encodeURIComponent(id)}`)
  }

  return (
    <div className="kb-wrap kb-legal" style={{ maxWidth: 920 }}>
      {onBack && (
        <nav className="kb-crumb" style={{ marginBottom: 12 }}>
          <button onClick={onBack}><ArrowLeft className="h-4 w-4" /> {t('Geri dön')}</button>
        </nav>
      )}
      {/* Fix-Paket 2 (Punkt 18, Burak 09.12.2026): Texte sind endgültig veröffentlicht – kein „Taslak“-Hinweis mehr.
          Fassungen + sha256 in pages/legal/surumler.json, alte Fassungen unverändert unter pages/legal/arsiv/. */}
      {/* Rechtstexte bleiben Türkisch: Hinweis für alle anderen Sprachen */}
      {aktifDil() !== 'tr' && (
        <div className="kb-hukuk-not" role="note">{t('Bu metin yalnızca Türkçe olarak yayımlanmaktadır.')}</div>
      )}
      <div className="kb-legal-kart">
        {hata && (
          <div className="text-sm text-gray-600">
            {t('Metin yüklenemedi. Lütfen sayfayı yenileyin.')}
          </div>
        )}
        {!hata && !html && (
          <div className="space-y-3 animate-pulse" aria-label={t('Yükleniyor')}>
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
