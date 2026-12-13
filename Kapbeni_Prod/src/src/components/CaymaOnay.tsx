// ════════════════════════════════════════════════════════════════════════════
//  Pflicht-Haken vor jedem kostenpflichtigen Kauf (Fix 24, 13.12.2026, GO Burak).
//  Mesafeli Sözleşmeler Yönetmeliği m.15: Sofort beginnende elektronische Dienste sind nur mit vorheriger
//  ausdrücklicher Zustimmung vom Widerrufsrecht ausgenommen. Der Server verlangt onaylar.cayma_feragat=true und
//  speichert Zeit, Nutzer, Textfassung (Wortlaut + sha256) und Sprache (api/src/lib/caymaHakki.js).
//  Der türkische Wortlaut unten muss mit caymaHakki.ONAY_METNI übereinstimmen (Test fix24).
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../lib/dil'

export const CAYMA_ONAY_METNI = 'Hizmetin hemen başlamasını onaylıyorum; başladıktan sonra cayma hakkımın olmadığını biliyorum.'

export default function CaymaOnay({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="kb-chk" data-testid="cayma-onay">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {t(CAYMA_ONAY_METNI)}<span className="req">*</span>{' '}
        <a href="#/iade-ve-cayma" target="_blank" rel="noopener">{t('İade ve Cayma Koşulları')}</a>
      </span>
    </label>
  )
}
