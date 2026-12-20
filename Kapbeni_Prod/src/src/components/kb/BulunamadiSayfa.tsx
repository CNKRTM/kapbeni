// ════════════════════════════════════════════════════════════════════════════
//  „Bulunamadı“-Ansicht (Paket P3, Audit 24, 07.12.2026).
//
//  Zwei Fälle mit derselben Ansicht:
//   - tur 'ilan':  #/ilan/<id> mit ungültiger oder gelöschter İlan-ID (vorher still zur Startseite)
//   - tur 'sayfa': unbekannte Route wie #/gibtsnicht (vorher blieb die vorige Seite stehen)
//  Die Adresse bleibt stehen, damit Teilen/Neuladen dasselbe zeigt und Zurück normal funktioniert.
//   - tur 'cok_istek' (Fix 31, Punkt 1): die API hat wegen des Anfragelimits (429) abgelehnt – das İlan gibt es
//     sehr wohl. Meldung „Çok fazla istek, birazdan tekrar dene.“ mit Knopf „Tekrar dene“ (onTekrar).
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../../lib/dil'
import { COK_FAZLA_ISTEK } from '../../api'

interface Props {
  tur: 'ilan' | 'sayfa' | 'cok_istek'
  onAnasayfa: () => void
  onKesfet: () => void
  /** Fix 31: nur für tur 'cok_istek' */
  onTekrar?: () => void
}

export default function BulunamadiSayfa({ tur, onAnasayfa, onKesfet, onTekrar }: Props) {
  const ilan = tur === 'ilan'
  if (tur === 'cok_istek') return (
    <div className="kb-bos" style={{ marginBlock: 24, padding: '40px 20px' }} role="alert" data-testid="cok-istek">
      <i className="ti ti-hourglass" style={{ fontSize: 44, display: 'block', marginBottom: 8, color: 'var(--red)' }} />
      <h1 style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink)', margin: '0 0 6px' }}>{t(COK_FAZLA_ISTEK)}</h1>
      <p style={{ margin: '0 auto 16px', maxWidth: 420 }}>{t('Kısa sürede çok sayıda istek geldi. Birkaç saniye bekleyip tekrar dene.')}</p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="kb-btn kb-btn-red kb-btn-sm" onClick={onTekrar || (() => window.location.reload())}>
          <i className="ti ti-refresh" /> {t('Tekrar dene')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onAnasayfa}>
          <i className="ti ti-home" /> {t('Ana sayfaya dön')}
        </button>
      </div>
    </div>
  )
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
