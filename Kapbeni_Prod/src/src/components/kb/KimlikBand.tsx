// Startseiten-Band „Kimin sattığını bil, öyle kap.“ (Sammelliste 2, Punkt 20, Vorlage entwurf-a-kimlik.html).
// Vier Schritte leuchten nacheinander, sobald das Band sichtbar ist. Link zur Seite #/kimlik-dogrulama.
import { useEffect, useRef, useState } from 'react'
import { IKON } from '../../pages/legal/KimlikDogrulama'
import '../../styles/kimlik-sayfa.css'
import { t } from '../../lib/dil'
import { puanText } from './Puan'

// Früheres gezeichnetes Profilbild (Rückfall); seit 06.12.2026 Foto von Burak geliefert: public/kimlik/ornek-satici.webp
const AVATAR = '<svg viewBox="0 0 60 60" aria-hidden="true"><rect width="60" height="60" fill="#DCE6F2"/><path d="M6 62c2-14 12-20 24-20s22 6 24 20z" fill="#C0392B"/><rect x="25" y="34" width="10" height="10" rx="4" fill="#D9A27E"/><ellipse cx="30" cy="27" rx="12" ry="14" fill="#E8B48F"/><path d="M17 27c-1-11 5-16 13-16s14 5 13 16c-2-6-7-9-13-9s-11 3-13 9z" fill="#3B2A22"/><circle cx="25.5" cy="28" r="1.4" fill="#2B2F38"/><circle cx="34.5" cy="28" r="1.4" fill="#2B2F38"/><path d="M26.5 34q3.5 2.4 7 0" fill="none" stroke="#A4504A" stroke-width="1.5" stroke-linecap="round"/></svg>'

const ADIMLAR: [string, string][] = [[IKON.doc, 'Rıza'], [IKON.scan, 'Kartın arka yüzü'], [IKON.nfc, 'Çip, NFC'], [IKON.face, 'Yüz']]

export default function KimlikBand() {
  const ref = useRef<HTMLDivElement>(null)
  const [aktif, setAktif] = useState(-1)
  // Bei reduzierter Bewegung bleibt das Rozet dauerhaft sichtbar
  const ruhig = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let iv = 0
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        setAktif(0); iv = window.setInterval(() => setAktif((k) => (k + 1) % ADIMLAR.length), 1500); io.disconnect()
      }
    }, { threshold: 0.3 })
    io.observe(el)
    return () => { io.disconnect(); clearInterval(iv) }
  }, [])
  return (
    <div className="kb-kd">
      <div className="band" ref={ref} data-testid="kimlik-band">
        <div><h2>{t('Kimin sattığını bil, öyle kap.')}</h2><p>{t('Kap Beni’de satıcının kimliği çipten okunur ve yüzüyle eşleştirilir.')}</p></div>
        <div className="mid">
          <div className="bst">
            {ADIMLAR.map(([ic, ad], k) => (
              <div key={ad} className={k === aktif ? 'act' : ''}><span className="ic" dangerouslySetInnerHTML={{ __html: ic }} />{t(ad)}</div>
            ))}
          </div>
          {/* Musterverkäufer (statisch, als „Örnek“ gekennzeichnet): Rozet erscheint, wenn „Yüz“ aufleuchtet */}
          <div className={'pk' + (aktif === 3 || ruhig ? ' ok' : '')} aria-label={t('Örnek satıcı kartı')} data-testid="kimlik-band-ornek">
            <span className="ornek">{t('Örnek')}</span>
            <span className="av"><img src="/kimlik/ornek-satici.webp" alt={t('Örnek satıcı profil fotoğrafı')} width={52} height={52} loading="lazy" /></span>
            <div className="tx">
              {/* Paket B (P4): Sterne neben dem Namen – Musterwerte, die Karte trägt das Etikett „Örnek“ */}
              <b>Deniz K. <span className="kb-puan" title={t('Örnek değerlendirme')}><i className="ti ti-star-filled" />{puanText(4.9)}<small>(27)</small></span></b>
              <div className="meta"><span><i className="ti ti-map-pin" />Eskişehir</span><span><i className="ti ti-calendar" />{t('Üye: Mart 2025')}</span></div>
              <span className="rz"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M8 12.3l2.7 2.7L16.2 9.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>{t('Kimliği Doğrulanmış Satıcı')}</span>
            </div>
          </div>
        </div>
        <a className="kb-btn kb-btn-white" href="#/kimlik-dogrulama">{t('Nasıl çalışır?')}</a>
        <p className="fine">{t('Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.')}</p>
      </div>
    </div>
  )
}
