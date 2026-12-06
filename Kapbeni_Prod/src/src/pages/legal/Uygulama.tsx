// Kap Beni uygulaması – Seite #/uygulama (Ziel des QR-Codes im Footer, Sammelliste 2, Punkt 15).
// Bis zur Veröffentlichung „Yakında“; danach ersetzen wir Badges und QR durch die Store-Links (Burak).
// Store-Badges nur original nach Markenregeln (public/badge/), ohne Link, solange es die App nicht gibt.
import { t } from '../../lib/dil'

interface Props { onBack?: () => void }

const OZELLIKLER: [string, string, string][] = [
  ['ti-camera', 'Fotoğrafla ilan ver', 'Kamerayı aç, fotoğrafı çek, kategoriyi ve fiyatı seç, yayınla.'],
  ['ti-id', 'Kimliğini doğrula', 'Kimlik kartının çipi NFC ile okunur, yüzün çipteki fotoğrafla telefonunda eşleştirilir.'],
  ['ti-message-circle', 'Mesajlar ve teklifler', 'Yeni mesaj gelince bildirim alırsın, alıcıya hemen cevap verirsin.'],
]

export default function Uygulama({ onBack }: Props) {
  const goBack = () => { if (onBack) onBack(); else window.location.hash = '' }
  return (
    <div className="kb-wrap kb-legal">
      <nav className="kb-crumb" style={{ marginBottom: 12 }}>
        <button onClick={goBack}><i className="ti ti-arrow-left" /> {t('Geri dön')}</button>
      </nav>
      <div className="kb-hs-h">
        <div>
          <span className="kb-eyebrow">{t('Kap Beni uygulaması')}</span>
          <h1>{t('Yakında Google Play ve App Store’da')}</h1>
          <p>{t('Uygulama hazırlanıyor. Yayınlandığında bu sayfadan ve mağazalardan indirebileceksin.')}</p>
        </div>
      </div>
      <div className="kb-uyg-badge">
        <span><img src="/badge/google-play-tr.png" alt={t('Google Play’den alın')} /><b>{t('Yakında')}</b></span>
        <span><img src="/badge/app-store-tr.svg" alt={t('App Store’dan indirin')} /><b>{t('Yakında')}</b></span>
      </div>
      <div className="kb-adim" style={{ marginTop: 18 }}>
        {OZELLIKLER.map(([ic, h, p]) => (
          <div key={h}><span className="no"><i className={`ti ${ic}`} /></span><h3>{t(h)}</h3><p>{t(p)}</p></div>
        ))}
      </div>
      <p style={{ fontSize: 13, color: 'var(--mute)', marginTop: 16 }}>
        {t('Kimlik doğrulama yalnızca uygulamada yapılır; telefonda NFC gerekir.')}{' '}
        <a href="/#/kimlik-dogrulama" style={{ color: 'var(--red)', fontWeight: 700 }}>{t('Nasıl çalışır? →')}</a>
      </p>
    </div>
  )
}
