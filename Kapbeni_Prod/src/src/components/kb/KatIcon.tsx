// Kategorie-Icon im Stil von Entwurf A: Tabler-Linie auf weißem Kreis mit Schatten (.kb-ki).
// Unbekannte Slugs liefern aus der DB ein Emoji statt einer ti-Klasse — dann steht das Emoji im Kreis.
import { t } from '../../lib/dil'

interface Props {
  icon: string
  gross?: boolean
  className?: string
}

export default function KatIcon({ icon, gross = false, className = '' }: Props) {
  const tabler = icon.startsWith('ti-')
  return (
    <i className={`kb-ki${gross ? ' lg' : ''} ${className}`} aria-hidden="true">
      {tabler ? <i className={`ti ${icon}`} /> : <span>{icon}</span>}
    </i>
  )
}

/** Etikett einer Hauptkategorie: „Yakında“ (dunkel, Feld `yakinda`) geht vor dem goldenen „Yeni“ (Feld `yeni`).
 *  Ohne beides kein Etikett. Gleiche Pille wie in Entwurf A (.kb-yeni, Variante .kb-yakinda). */
export function KatEtiket({ kat, className = '' }: { kat?: { yeni?: boolean; yakinda?: boolean } | null; className?: string }) {
  if (kat?.yakinda) return <span className={`kb-yeni kb-yakinda ${className}`}>{t('Yakında')}</span>
  if (kat?.yeni) return <span className={`kb-yeni ${className}`}>{t('Yeni')}</span>
  return null
}
