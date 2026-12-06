// Açık kaynak lisansları der Kap-Beni-App (Sammelliste 2, Punkt 7: nicht mehr auf dem KYC-Startbildschirm).
// Gleiche Einträge wie LicensesActivity.kt in der App (dort mit vollen Lizenztexten, Pflicht für LGPL).
import { t } from '../../lib/dil'

interface Props { onBack?: () => void }

const LGPL_NOT = 'Bu kütüphane GNU LGPL lisanslıdır. Uygulamaya değiştirilmeden, ayrı bir Java kütüphanesi olarak eklenmiştir; küçültülmez ve kodu karartılmaz. Kendi derlediğin veya değiştirdiğin bir sürümle değiştirebilirsin. Kaynak kodu aşağıdaki bağlantılardan alınabilir; istersen Kap Beni’den de isteyebilirsin.'

type Eintrag = { ad: string; surum: string; lisans: string; not?: string; linkler: [string, string][] }
const LISTE: Eintrag[] = [
  { ad: 'JMRTD (org.jmrtd:jmrtd)', surum: '0.8.11', lisans: 'GNU LGPL 3.0 veya sonrası', not: LGPL_NOT,
    linkler: [['Kaynak kodu (Maven Central)', 'https://repo1.maven.org/maven2/org/jmrtd/jmrtd/0.8.11/'], ['Proje sayfası', 'https://jmrtd.org'], ['LGPL 3.0', 'https://www.gnu.org/licenses/lgpl-3.0.html']] },
  { ad: 'SCUBA (scuba-smartcards, scuba-sc-android)', surum: '0.1.2', lisans: 'GNU LGPL 3.0 veya sonrası', not: LGPL_NOT,
    linkler: [['Kaynak kodu (Maven Central)', 'https://repo1.maven.org/maven2/net/sf/scuba/'], ['Proje sayfası', 'https://sourceforge.net/projects/scuba/']] },
  { ad: 'EJBCA cert-cvc (org.ejbca.cvc:cert-cvc)', surum: '1.4.13', lisans: 'GNU LGPL 2.1', not: LGPL_NOT,
    linkler: [['Kaynak kodu (Maven Central)', 'https://repo1.maven.org/maven2/org/ejbca/cvc/cert-cvc/1.4.13/'], ['LGPL 2.1', 'https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html']] },
  { ad: 'Bouncy Castle (bcprov, bcpkix, bcutil jdk18on)', surum: '1.87', lisans: 'MIT (Bouncy Castle Licence)', linkler: [['Proje sayfası', 'https://www.bouncycastle.org']] },
  { ad: 'OpenCV (org.opencv:opencv)', surum: '4.12.0', lisans: 'Apache 2.0', not: 'OpenCV içindeki üçüncü taraf bileşenler kendi lisanslarıyla gelir (ör. JPEG 2000 için OpenJPEG, BSD-2).',
    linkler: [['Üçüncü taraf bileşenler', 'https://github.com/opencv/opencv/tree/4.12.0/3rdparty']] },
  { ad: 'YuNet yüz bulma modeli (opencv_zoo)', surum: '2023mar', lisans: 'MIT', linkler: [['Kaynak', 'https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet']] },
  { ad: 'SFace yüz tanıma modeli (opencv_zoo)', surum: '2021dec', lisans: 'Apache 2.0', linkler: [['Kaynak', 'https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface']] },
  { ad: 'Capacitor ve eklentileri (core, android, App, Keyboard, Status Bar, Splash Screen)', surum: '9.0.x', lisans: 'MIT', linkler: [['Proje sayfası', 'https://capacitorjs.com']] },
  { ad: 'AndroidX (Core, AppCompat, Activity, WebKit, Browser, SplashScreen, CameraX), Material Components, Kotlin', surum: '', lisans: 'Apache 2.0', linkler: [['Apache 2.0', 'https://www.apache.org/licenses/LICENSE-2.0']] },
  { ad: 'desugar_jdk_libs', surum: '2.1.5', lisans: 'GPL 2.0, Classpath istisnasıyla', not: 'OpenJDK’dan türetilmiştir. Classpath istisnası, uygulamanın bu kütüphaneyle birlikte kendi lisansıyla dağıtılmasına izin verir.',
    linkler: [['Lisans ve kaynak', 'https://github.com/google/desugar_jdk_libs']] },
  { ad: 'Google ML Kit (Metin tanıma, Yüz algılama)', surum: '', lisans: 'Google ML Kit Hizmet Şartları', not: 'Açık kaynak değildir; Google’ın şartlarıyla kullanılır. Modeller uygulamanın içindedir, görüntüler telefonda işlenir.',
    linkler: [['ML Kit Hizmet Şartları', 'https://developers.google.com/ml-kit/terms']] },
]

export default function AcikKaynakLisanslari({ onBack }: Props) {
  const goBack = () => { if (onBack) onBack(); else window.location.hash = '' }
  return (
    <div className="kb-wrap kb-legal">
      <nav className="kb-crumb" style={{ marginBottom: 12 }}>
        <button onClick={goBack}><i className="ti ti-arrow-left" /> {t('Geri dön')}</button>
      </nav>
      <div className="kb-hs-h">
        <div>
          <span className="kb-eyebrow">{t('Yasal')}</span>
          <h1>{t('Açık kaynak lisansları')}</h1>
          <p>{t('Kap Beni uygulamasında kimlik doğrulama için kullanılan kütüphaneler ve modeller. Tam lisans metinleri uygulamada da yer alır.')}</p>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 12 }}>
        {LISTE.map((e) => (
          <div key={e.ad} className="kb-hs-kart">
            <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>{t(e.ad)}</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink2)' }}>{e.surum ? t('Sürüm {v}', { v: e.surum }) + ' · ' : ''}{t(e.lisans)}</p>
            {e.not && <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink2)', lineHeight: 1.5 }}>{t(e.not)}</p>}
            <p style={{ margin: '8px 0 0', fontSize: 13, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {e.linkler.map(([ad, u]) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--red)', fontWeight: 700 }}>{t(ad)} ↗</a>)}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
