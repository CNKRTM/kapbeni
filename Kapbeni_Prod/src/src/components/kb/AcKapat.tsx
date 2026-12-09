// ════════════════════════════════════════════════════════════════════════════
//  Aç/Kapat-Knopf (Sammelliste 27, Punkt 12, Burak 09.12.2026)
//  Ersetzt alle Auf-/Zuklapp-Pfeile (Chevron) in Web und App: rote Pille mit weißer,
//  fetter Schrift – zugeklappt „Aç“, aufgeklappt „Kapat“ (7 Sprachen, i18n/<dil>/fix27.ts).
//
//  Einsatz:
//   • in einem <button aria-expanded={acik}>: <AcKapat acik={acik} />
//   • in einem <summary> eines <details>: <AcKapat /> ohne acik – der Zustand kommt
//     dann rein per CSS aus details[open] (kein State nötig, Browser meldet „erweitert“).
//  Die Pille selbst ist aria-hidden: den Zustand meldet aria-expanded bzw. <details>.
//  Tippfläche: die Pille ist min. 44 px hoch, die ganze Kopfzeile bleibt klickbar (CSS .kb-ackapat in kb.css).
//  Dropdowns/Auswahllisten (Sprachwahl, Sortierung, Combobox) und Navigationspfeile sind KEIN Aufklappen
//  und behalten ihr Symbol.
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'

// Fix-Paket 2 (Sammelliste Nr. 13): Variante `rund` für die Footer-Akkordeons – kleiner roter Kreis mit
// weißem, dickem Pfeil ▼ (offen ▲, Drehung animiert, bei reduzierter Bewegung ohne Animation).
// Tippfläche ≥ 44 px (über ::after), Bezeichnung „Aç/Kapat“ für Screenreader in 7 Sprachen.
export default function AcKapat({ acik, className, rund }: { acik?: boolean; className?: string; rund?: boolean }) {
  const zustand = acik === undefined ? undefined : acik ? '1' : '0'
  if (rund) {
    return (
      <span className={`kb-ackapat-rund${className ? ' ' + className : ''}`} data-acik={zustand} role="img" aria-label={t('Aç/Kapat')}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
          <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }
  return (
    <span className={`kb-ackapat${className ? ' ' + className : ''}`} data-acik={zustand} aria-hidden="true">
      <span className="ac">{t('Aç')}</span>
      <span className="kp">{t('Kapat')}</span>
    </span>
  )
}
