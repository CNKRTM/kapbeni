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

export default function AcKapat({ acik, className }: { acik?: boolean; className?: string }) {
  const zustand = acik === undefined ? undefined : acik ? '1' : '0'
  return (
    <span className={`kb-ackapat${className ? ' ' + className : ''}`} data-acik={zustand} aria-hidden="true">
      <span className="ac">{t('Aç')}</span>
      <span className="kp">{t('Kapat')}</span>
    </span>
  )
}
