// Kategorie-Leiste unter dem Kopf (Entwurf A): „Tüm kategoriler“ öffnet den Gezgin,
// danach alle Hauptkategorien als wischbare Chips mit Linien-Icon, ohne Zähler.
// Ein Chip öffnet den Gezgin an dieser Kategorie (wie im Entwurf).
import { useKategoriAgac, hauptKategorie } from '../../data/kategoriAgac'
import KatIcon, { KatEtiket } from './KatIcon'
import KbSlider from './KbSlider'
import { t } from '../../lib/dil'

interface Props {
  aktiverSlug: string | null
  onGezgin: (id: string | null) => void
}

export default function KategoriLeiste({ aktiverSlug, onGezgin }: Props) {
  const { kategoriler } = useKategoriAgac()
  const aktivHaupt = hauptKategorie(kategoriler, aktiverSlug)?.id
  return (
    <div className="kb-cats">
      <div className="kb-wrap">
        <KbSlider chips gap={8}>
          <button type="button" className="kb-kchip all" onClick={() => onGezgin(null)}>
            <KatIcon icon="ti-layout-grid" />{t('Tüm kategoriler')}
          </button>
          {kategoriler.map((k) => (
            <button
              key={k.id}
              type="button"
              className={`kb-kchip${aktivHaupt === k.id ? ' on' : ''}`}
              onClick={() => onGezgin(k.id)}
            >
              <KatIcon icon={k.icon} />{k.label}<KatEtiket kat={k} />
            </button>
          ))}
        </KbSlider>
      </div>
    </div>
  )
}
