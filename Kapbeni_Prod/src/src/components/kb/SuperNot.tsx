// Fix 29 (Punkt 17, Burak 20.12.2026): Erklärhinweis über den Süper-Reihen (Startseite, Keşfet, Kategorie).
// Der Örnek-Teil erscheint nur, solange mindestens eine Örnek-Karte in der Reihe steht.
import type { CSSProperties } from 'react'
import type { Listing } from '../../api'
import { t } from '../../lib/dil'

export default function SuperNot({ ilanlar, style }: { ilanlar: Listing[]; style?: CSSProperties }) {
  const ornek = ilanlar.some((l) => l.ornek)
  return (
    <p className="kb-super-not" style={style} data-testid="super-not">
      <i className="ti ti-star-filled" aria-hidden="true" />
      <span>
        {t('Süper İlanlar öne çıkarılan ilanlardır.')}
        {ornek && <> {t('Buradaki ilanlar örnektir – sen de ilanını Süper yap.')}</>}
        {' '}<a href="#/paketler">{t('Süper İlan nedir? →')}</a>
      </span>
    </p>
  )
}
