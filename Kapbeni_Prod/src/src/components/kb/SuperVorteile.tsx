// ════════════════════════════════════════════════════════════════════════════
//  Fix 8a (K9, 10.12.2026): Vorteile von Süper İlan als kurze Liste mit Icons – gemeinsam für
//  Paketauswahl (SuperSecim) und Kasse (SuperKasse). Nur Text, keine Technik dahinter.
//  Keine Garantien, keine Zahlen. Der Fix-6-Hinweis (Bildirim an Interessenten) steckt als
//  Erklärzeile in Punkt 3 und wird nicht mehr zusätzlich als eigener Absatz gezeigt.
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'

/** TR-Schlüssel der Liste (auch für den Quelltext-Test). */
export const SUPER_VORTEILE: { icon: string; metin: string; aciklama?: string; yakinda?: boolean }[] = [
  { icon: 'ti-video', metin: 'Süper İlan’a 1 video ekleyebilirsin', aciklama: 'Video yalnızca Süper İlanlarda eklenebilir.' },
  // Fix 8b K8: funktioniert jetzt (İlanı düzenle › Fotoğraflar › „Arka planı kaldır“), daher ohne „Yakında“
  { icon: 'ti-wand', metin: 'Fotoğrafın arka planını kaldır', aciklama: 'Fotoğrafa dokunup kalacak ürünleri seçersin; arka plan beyaz olur, orijinal saklanır.' },
  {
    icon: 'ti-bell', metin: 'İlgilenenlere ürün önizlemeli bildirim',
    // Fix-6-Text, seit Fix 8b (K9.3) mit „veya yakın zamanda arayan“ (Übersetzungen in i18n/*/fix8b_p1.ts)
    aciklama: 'Süper İlanın, benzer ilanları favorilerine ekleyen veya yakın zamanda arayan ve bu bildirimlere izin veren kullanıcılara bildirimle önerilebilir.',
  },
  { icon: 'ti-brand-google', metin: 'Süper İlanın Google için öne çıkarılır' },
]

export default function SuperVorteile({ baslik = true }: { baslik?: boolean }) {
  return (
    <div className="kb-spr-vorteile">
      {baslik && <b className="kb-spr-vorteile-h">{t('Süper İlan ile')}</b>}
      <ul>
        {SUPER_VORTEILE.map((v) => (
          <li key={v.metin}>
            <i className={`ti ${v.icon}`} aria-hidden="true" />
            <span>
              {t(v.metin)}
              {v.yakinda && <> <span className="kb-yakinda">{t('Yakında')}</span></>}
              {v.aciklama && <small>{t(v.aciklama)}</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
