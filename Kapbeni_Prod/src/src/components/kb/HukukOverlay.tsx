// ════════════════════════════════════════════════════════════════════════════
//  Fix 31 (Punkt 8, Burak 20.12.2026): Rechtstext als Overlay über dem İlan-ver-Assistenten.
//
//  Vorher öffneten die Links im Zustimmungstext (Schritt 5) die Seite #/<slug>; in der App verließ das den
//  Assistenten, „Geri dön“ führte zur Startseite. Jetzt liegt der Text über dem Assistenten, × oder
//  Zurück (Browser/Android, lib/geriTusu) schließen nur das Overlay, der Assistent bleibt offen.
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { createPortal } from 'react-dom'
import HukukSayfasi from '../../pages/legal/HukukSayfasi'
import { HUKUK_METINLERI, HUKUK_SLUGS, HUKUK_ALIAS } from '../../pages/legal/hukukMetinleri'
import { useGeriKapat } from '../../lib/geriTusu'
import { t } from '../../lib/dil'

export default function HukukOverlay({ slug: basSlug, onClose }: { slug: string; onClose: () => void }) {
  // Links im Text auf einen anderen Rechtstext wechseln innerhalb des Overlays
  const [slug, setSlug] = useState(basSlug)
  const kapat = useGeriKapat(true, onClose, { escape: true })
  const metin = HUKUK_METINLERI.find((m) => m.slug === slug)
  return createPortal(
    <div className="kb-hukuk-ov" role="dialog" aria-modal="true" aria-label={metin?.baslik || ''} data-testid="hukuk-overlay">
      <div className="kb-hukuk-ov-kopf">
        <b>{metin?.baslik || ''}</b>
        <button type="button" className="kb-iconbtn" onClick={kapat} aria-label={t('Kapat')} data-testid="hukuk-overlay-kapat">
          <i className="ti ti-x" aria-hidden="true" />
        </button>
      </div>
      <div className="kb-hukuk-ov-icerik">
        <HukukSayfasi slug={slug} gomulu onRoute={(s) => { const k = HUKUK_ALIAS[s] || s; if (HUKUK_SLUGS.includes(k)) setSlug(k) }} />
      </div>
    </div>,
    document.body,
  )
}
