// Kategorie-Leiste unter dem Kopf (Entwurf A): „Tüm kategoriler“ öffnet den Gezgin,
// danach alle Hauptkategorien als wischbare Chips mit Linien-Icon, ohne Zähler.
// Paket P3 (Audit 24): ein Chip springt direkt in die Kategorie (#/kategori/<slug>); nur „Tüm kategoriler“
// öffnet den Gezgin.
import { useKategoriAgac, hauptKategorie } from '../../data/kategoriAgac'
import KatIcon, { KatEtiket } from './KatIcon'
import KbSlider from './KbSlider'
import { t } from '../../lib/dil'

interface Props {
  aktiverSlug: string | null
  onGezgin: (id: string | null) => void
  /** Direkter Sprung in die Kategorie (Slug = id der Hauptkategorie) */
  onKategori: (slug: string) => void
}

export default function KategoriLeiste({ aktiverSlug, onGezgin, onKategori }: Props) {
  const { kategoriler } = useKategoriAgac()
  const aktivHaupt = hauptKategorie(kategoriler, aktiverSlug)?.id
  return (
    <div className="kb-cats kb-wahl-marke">
      <div className="kb-wrap">
        <KbSlider chips gap={8}>
          {/* Fix 17 Nachtrag 2: ohne gewählte Kategorie ist „Tüm kategoriler“ die aktive Wahl (grün) */}
          <button type="button" className={`kb-kchip all${!aktivHaupt ? ' on' : ''}`} aria-pressed={!aktivHaupt} onClick={() => onGezgin(null)}>
            <KatIcon icon="ti-layout-grid" />{t('Tüm kategoriler')}
          </button>
          {kategoriler.map((k) => (
            <button
              key={k.id}
              type="button"
              className={`kb-kchip${aktivHaupt === k.id ? ' on' : ''}`}
              aria-pressed={aktivHaupt === k.id}
              onClick={() => onKategori(k.id)}
            >
              <KatIcon icon={k.icon} />{k.label}<KatEtiket kat={k} />
            </button>
          ))}
        </KbSlider>
      </div>
    </div>
  )
}
