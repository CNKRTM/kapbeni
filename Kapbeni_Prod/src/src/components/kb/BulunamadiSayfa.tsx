// ════════════════════════════════════════════════════════════════════════════
//  „Bulunamadı“-Ansicht (Paket P3, Audit 24, 07.12.2026).
//
//  Zwei Fälle mit derselben Ansicht:
//   - tur 'ilan':  #/ilan/<id> mit ungültiger oder gelöschter İlan-ID (vorher still zur Startseite)
//   - tur 'sayfa': unbekannte Route wie #/gibtsnicht (vorher blieb die vorige Seite stehen)
//  Die Adresse bleibt stehen, damit Teilen/Neuladen dasselbe zeigt und Zurück normal funktioniert.
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'

interface Props {
  tur: 'ilan' | 'sayfa'
  onAnasayfa: () => void
  onKesfet: () => void
}

export default function BulunamadiSayfa({ tur, onAnasayfa, onKesfet }: Props) {
  const ilan = tur === 'ilan'
  return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: '40px 20px' }} role="alert">
      <i className={`ti ${ilan ? 'ti-file-search' : 'ti-map-off'}`} style={{ fontSize: 44, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      {!ilan && <p style={{ fontSize: 32, fontWeight: 800, color: 'var(--ink)', margin: '0 0 2px', letterSpacing: 1 }}>404</p>}
      <h1 style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink)', margin: '0 0 6px' }}>
        {ilan ? t('İlan bulunamadı') : t('Sayfa bulunamadı')}
      </h1>
      <p style={{ margin: '0 auto 16px', maxWidth: 420 }}>
        {ilan
          ? t('Bu ilan kaldırılmış, yayından alınmış veya hiç var olmamış olabilir.')
          : t('Aradığınız sayfa mevcut değil veya taşınmış olabilir.')}
      </p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={onAnasayfa}>
          <i className="ti ti-home" /> {t('Ana sayfaya dön')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onKesfet}>
          <i className="ti ti-search" /> {t('İlanları keşfet')}
        </button>
      </div>
    </div>
  )
}
