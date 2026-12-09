// ════════════════════════════════════════════════════════════════════════════
//  Bestätigungsdialog im Seitendesign.
//
//  Ersetzt das native window.confirm(): das zeigt auf jedem Gerät eine andere
//  Leiste, schreibt "kapbeni.com says…" darüber und hat mit dem Rest der
//  Oberfläche nichts gemein. Auf iOS lässt es sich zudem unterdrücken.
//
//  Optik „Entwurf A Pazar“ (UI A Stufe 4): wie Teklif-/Şikayet-Fenster in
//  pages/Details.tsx — kb-ov + kb-sheet (am Handy Bottom-Sheet, ab 700 px
//  zentriert), zwei runde kb-btn (ghost abbrechen, rot bestätigen).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef } from 'react'
import { useGeriKapat } from '../lib/geriTusu'
import { t } from '../lib/dil'

interface Props {
  offen: boolean
  titel: string
  text: string
  /** Beschriftung der bestätigenden Aktion. */
  bestaetigen: string
  abbrechen?: string
  /** true = rote Schaltfläche für zerstörende Aktionen. */
  gefaehrlich?: boolean
  /** Tabler-Icon-Klasse ohne "ti-"-Präfix, z. B. "trash". */
  icon?: string
  laeuft?: boolean
  onBestaetigen: () => void
  onAbbrechen: () => void
  /** G1: optionaler Zusatzinhalt unter dem Text (z. B. Käuferauswahl bei „Satıldı“) */
  children?: React.ReactNode
}

export default function OnayModal({
  offen, titel, text, bestaetigen, abbrechen = t('Vazgeç'),
  gefaehrlich = false, icon, laeuft = false, onBestaetigen, onAbbrechen, children,
}: Props) {
  const bestaetigenRef = useRef<HTMLButtonElement>(null)
  // Eigener History-Eintrag (K, v1.30): Zurück/Escape/Vazgeç = Abbrechen per history.back()
  const abbrechenGeri = useGeriKapat(offen, onAbbrechen, { escape: true })

  useEffect(() => {
    if (!offen) return
    // Fokus auf die bestätigende Aktion, damit der Dialog auch mit der
    // Tastatur bedienbar bleibt.
    bestaetigenRef.current?.focus()
  }, [offen])

  if (!offen) return null

  return (
    // z-index 90 wie bisher: liegt auch über der Verkaufsmaske und anderen Fenstern (kb-ov = 80)
    <div className="kb-ov" style={{ zIndex: 90 }} onClick={abbrechenGeri} role="dialog" aria-modal="true" aria-label={titel}>
      <div className="kb-sheet" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <div className="flex items-start gap-3">
          {icon && (
            <div
              className="w-11 h-11 rounded-[14px] grid place-items-center flex-none"
              style={{ background: 'var(--redsoft)', color: gefaehrlich ? 'var(--red2)' : 'var(--red)' }}
            >
              <i className={`ti ti-${icon}`} style={{ fontSize: 22 }} />
            </div>
          )}
          <div className="min-w-0">
            <h3>{titel}</h3>
            <p className="text-sm leading-relaxed mt-1 mb-0 text-[var(--ink2)]">{text}</p>
          </div>
        </div>
        {children}

        {/* Fix 4: Knopfzeile bricht um (kb-knopf-paar) – lange Texte wie „Taslağı kaydet ve çık“ ragen in keiner
            Sprache und bei keiner Breite mehr über das Fenster; passt beides nicht nebeneinander, stehen sie untereinander */}
        <div className="kb-knopf-paar mt-5">
          <button
            type="button"
            onClick={abbrechenGeri}
            disabled={laeuft}
            className="kb-btn kb-btn-ghost disabled:opacity-50"
          >
            {abbrechen}
          </button>
          <button
            ref={bestaetigenRef}
            type="button"
            onClick={onBestaetigen}
            disabled={laeuft}
            className="kb-btn kb-btn-red disabled:opacity-50"
            style={gefaehrlich ? { background: 'var(--red2)' } : undefined}
          >
            {laeuft ? (gefaehrlich ? t('Siliniyor…') : t('İşleniyor…')) : bestaetigen}
          </button>
        </div>
      </div>
    </div>
  )
}
