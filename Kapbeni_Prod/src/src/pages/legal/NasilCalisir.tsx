// ════════════════════════════════════════════════════════════════════════════
//  Nasıl çalışır? – UI A Stufe 4. Dieselben 4 Schritte wie auf der Startseite
//  (Kimlik → İlan → Mesaj/Teklif → kendi aranızda anlaşın). Kap Beni ist nur
//  Plattform; die einzige Prüfung ist die T.C. kimlik no des Verkäufers.
//  Entfernt: „Anlaşma Notu“ (gab es nie), Güvenilir-satıcı-Rozet, „Ekibimiz
//  24 saat içinde inceler“, Güvenli-Alışveriş-Hinweis.
// ════════════════════════════════════════════════════════════════════════════
import NasilCalisirAkis from '../../components/kb/NasilCalisirAkis'
import { t } from '../../lib/dil'

interface Props {
  onBack?: () => void
}

const ADIMLAR: [string, string, string][] = [
  ['01', 'Kimlik', 'İlan vermeden önce kimliğinizi bir kez doğrularsınız: T.C. kimlik kartı, yabancı kimlik kartı veya pasaport ile. Kap Beni’deki tek kontrol budur; belge numarası açık olarak saklanmaz.'],
  ['02', 'İlan', 'Kategoriyi seçin, fotoğrafları ekleyin, fiyatı yazın. İlanınız Türkiye genelinde görünür.'],
  ['03', 'Mesaj / Teklif', 'Alıcı size Kap Beni üzerinden yazar veya teklif verir. Teklifi kabul edebilir ya da reddedebilirsiniz.'],
  ['04', 'Kendi aranızda anlaşın', 'Ödeme, buluşma ve teslimatı alıcı ile satıcı belirler. Kap Beni satışa taraf değildir ve ödeme ya da kargo hizmeti sunmaz.'],
]

export default function NasilCalisir({ onBack }: Props) {
  const goBack = () => { if (onBack) onBack(); else window.location.hash = '' }

  return (
    <div className="kb-wrap kb-legal">
      <nav className="kb-crumb" style={{ marginBottom: 12 }}>
        <button onClick={goBack}><i className="ti ti-arrow-left" /> {t('Geri dön')}</button>
      </nav>
      <div className="kb-hs-h">
        <div>
          <span className="kb-eyebrow">{t('Nasıl çalışır?')}</span>
          <h1>{t('4 adımda Kap Beni')}</h1>
          <p>{t('Kap Beni alıcı ve satıcıyı buluşturan bir ilan platformudur.')}</p>
        </div>
      </div>

      <div className="kb-hs-kart" style={{ marginBottom: 16 }}>
        <NasilCalisirAkis />
      </div>

      <div className="kb-adim">
        {ADIMLAR.map(([no, h, p]) => (
          <div key={no}>
            <span className="no">{no}</span>
            <h3>{t(h)}</h3>
            <p>{t(p)}</p>
          </div>
        ))}
      </div>

      <div className="kb-hs-kart" style={{ marginTop: 16 }}>
        <h2><i className="ti ti-bulb" style={{ color: 'var(--red)' }} /> {t('Alışverişte dikkat')}</h2>
        <p style={{ fontSize: 14, color: 'var(--ink2)', margin: 0, lineHeight: 1.55 }}>
          {t('Ürünü görmeden kapora veya ön ödeme göndermeyin, mesajlaşmayı mümkünse Kap Beni üzerinde tutun ve şüpheli bir ilanı ya da kullanıcıyı ilan sayfasındaki “Şikayet et” ile bildirin.')}{' '}
          <a href="/#/alisveris-ipuclari" style={{ color: 'var(--red)', fontWeight: 700 }}>{t('Alışveriş ipuçları →')}</a>
        </p>
      </div>
    </div>
  )
}
