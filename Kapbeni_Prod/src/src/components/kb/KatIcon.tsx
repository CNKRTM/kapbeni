// Kategorie-Icon im Stil von Entwurf A: Tabler-Linie auf weißem Kreis mit Schatten (.kb-ki).
// Unbekannte Slugs liefern aus der DB ein Emoji statt einer ti-Klasse — dann steht das Emoji im Kreis.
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

/** Goldenes „Yeni“-Etikett für neue Hauptkategorien (Feld `yeni` der API). */
export function YeniEtiket({ className = '' }: { className?: string }) {
  return <span className={`kb-yeni ${className}`}>Yeni</span>
}
