// Burak 24.12.2026: Werbeslider von Compendus Security, Startseite unter „Taze ilanlar“. Entwurf: docs/ui_entwurf/banner-security.
//  - „Reklam“, „Örnek görünüm“ und der Aufdruck „ÖRNEK“ bleiben stehen: Shop, Noten und Sterne sind Beispiele
//  - sechs Themen je 6,5 s, Steuerung wie beim Cankartım-Slider (lib/werbeSlider.ts); Siegel und Muster bleiben türkisch
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { aktifDil, t } from '../../lib/dil'
import { werbeSliderBaslat } from '../../lib/werbeSlider'
import secA from '../../assets/siegel-ornek/secA.svg?raw'
import revA from '../../assets/siegel-ornek/revA.svg?raw'
import secD from '../../assets/siegel-ornek/secD.svg?raw'
import revE from '../../assets/siegel-ornek/revE.svg?raw'
import secG from '../../assets/siegel-ornek/secG.svg?raw'
import '../../styles/security.css'

const BILD = '/security/'
// security.compendus.com gibt es auf Türkisch, Deutsch und Englisch
const adres = (yol = '') => `https://security.compendus.com/${yol}?lang=${{ tr: 'tr', az: 'tr', de: 'de' }[aktifDil() as string] ?? 'en'}`
/** Lage in der Zeichenfläche (Einheiten der Vorlage), i = Reihenfolge beim Einlaufen, d = Drehung */
const yer = (x: number, y: number, w: number, i: number, d?: string) => ({ '--x': x, '--y': y, '--w': w, '--i': i, ...(d ? { '--d': d } : {}) }) as CSSProperties
const Siegel = ({ svg, yeri }: { svg: string; yeri: CSSProperties }) => <div className="cg-si" style={yeri} dangerouslySetInnerHTML={{ __html: svg }} />
const Chip = ({ x, y, i, icon, children }: { x: number; y: number; i: number; icon: string; children: ReactNode }) => <div className="cg-chip" style={yer(x, y, 0, i)}><i className={`ti ti-${icon}`} />{children}</div>

type Tema = { id: string; ak: string; fl: string; icon: string; reiter: string; ey: string; h: string; p: string; b: string; yol?: string; ornek?: boolean; bild: ReactNode }
const temalar = (): Tema[] => [
  { id: 'guven', ak: '#023652', fl: '#E8F0F6', icon: 'shield-check', reiter: t('Güven mührü'), ey: t('Güven mührü'), h: t('Güven veren site, müşteri kazanır.'), p: t('Sitenizi test ederiz. Testi geçtiğinizde mührü eklersiniz, müşteriniz tıklayıp sonucu kendisi görür.'), b: t('Sitemi test ettir'), ornek: true,
    bild: <><img className="cg-tel" data-src={`${BILD}h_magaza.webp`} alt="" style={yer(70, 22, 196, 0)} /><Siegel svg={secA} yeri={yer(300, 42, 154, 2)} /><Siegel svg={revA} yeri={yer(466, 56, 132, 3)} /></> },
  { id: 'test', ak: '#B4131A', fl: '#FCECEC', icon: 'bug', reiter: t('Güvenlik testi'), ey: t('Güvenlik testi'), h: t('Açıkları saldırganlardan önce siz görün.'), p: t('TLS sertifikasından ödeme sayfasına kadar 20 test modülü. Test yalnızca sizin onayınızla başlar.'), b: t('Sitemi test ettir'), ornek: true,
    bild: <><div className="cg-ka" style={yer(84, 30, 296, 0)}><div className="cg-kopf"><i className="ti ti-lock" />ornek-magaza.com</div>
      {[t('TLS şifreleme'), t('Güvenlik başlıkları'), t('Açık portlar'), t('CMS ve eklentiler'), t('Ödeme sayfası')].map((z, n) => <div key={n} className="cg-zeile"><i className={'ti ' + (n === 1 ? 'ti-alert-triangle cg-warn' : 'ti-circle-check')} style={{ '--n': n } as CSSProperties} />{z}</div>)}
      <div className="cg-scan" /></div><Siegel svg={secD} yeri={yer(420, 44, 164, 2)} /></> },
  { id: 'rapor', ak: '#1E40AF', fl: '#E8EEFB', icon: 'file-certificate', reiter: t('Rapor'), ey: t('Rapor ve sertifika'), h: t('48 saatte anlaşılır bir rapor.'), p: t('Genel not, öncelikler ve hazır çözüm adımları, Türkçe. Testi geçtiğinizde PDF sertifikanızı da alırsınız.'), b: t('Sitemi test ettir'),
    bild: <><img className="cg-pap" data-src={`${BILD}bericht.webp`} alt="" style={yer(112, 36, 224, 0, '-4deg')} /><img className="cg-pap" data-src={`${BILD}zertifikat.webp`} alt="" style={yer(350, 50, 224, 1, '4deg')} /></> },
  { id: 'yorum', ak: '#047857', fl: '#E6F8F1', icon: 'star', reiter: t('Değerlendirme'), ey: t('Müşteri değerlendirmeleri'), h: t('Memnun müşterileriniz sizi anlatsın.'), p: t('Yalnızca gerçek alıcılar değerlendirir. Yıldızlar mührünüzde ve doğrulama sayfanızda görünür.'), b: t('Değerlendirme toplayın'), ornek: true,
    bild: <>{[38, 124, 210].map((y, i) => <div key={y} className="cg-ka cg-yo" style={yer(78, y, 306, i)}><i className="ti ti-user" /><span><b>★★★★★</b><em /><em /></span></div>)}<Siegel svg={revE} yeri={yer(426, 44, 160, 2)} /></> },
  { id: 'sayfa', ak: '#0F5C7A', fl: '#E3F3F8', icon: 'world-check', reiter: t('Doğrulama'), ey: t('Doğrulama sayfası ve dizin'), h: t('Mühre tıklayan, sonucu görür.'), p: t('Her mühür, logonuz ve test tarihinizle herkese açık bir sayfaya bağlıdır. Mührünüz geçerli oldukça dizinimizde de yer alırsınız.'), b: t('Doğrulanmış siteleri görün'), yol: 'gepruefte-webseiten.html', ornek: true,
    bild: <><img className="cg-tel" data-src={`${BILD}h_sayfa.webp`} alt="" style={yer(92, 22, 196, 0)} /><Siegel svg={secG} yeri={yer(340, 46, 166, 2)} /></> },
  { id: 'posta', ak: '#9A4A00', fl: '#FFF3E2', icon: 'mail-check', reiter: t('E-posta testi'), ey: t('Bedava e-posta testi'), h: t('E-postalarınız spam’e mi düşüyor?'), p: t('Ücretsiz ve üyeliksiz test edin: Bir e-posta gönderin, notunuzu saniyeler içinde görün.'), b: t('Bedava test edin'), yol: 'schnelltest.html', ornek: true,
    bild: <><div className="cg-kreis" style={yer(262, 84, 138, 0)}><span>A+</span><small>{t('notunuz')}</small></div>
      <Chip x={150} y={62} i={2} icon="check">SPF</Chip><Chip x={446} y={56} i={3} icon="key">DKIM</Chip><Chip x={452} y={150} i={4} icon="shield-check">DMARC</Chip>
      <Chip x={86} y={150} i={5} icon="mail">{t('Spam sinyalleri')}</Chip><Chip x={300} y={250} i={6} icon="ban">{t('Kara listeler')}</Chip></> },
]

export default function SecuritySlider() {
  const kok = useRef<HTMLDivElement>(null), dil = aktifDil()
  useEffect(() => (kok.current ? werbeSliderBaslat(kok.current, 'cg', t('Durdur'), t('Oynat')) : undefined), [dil])
  const T = temalar()
  return (
    <section className="kb-sec kb-wrap" data-testid="security-slider">
      <div className="cg" ref={kok} key={dil} dir="ltr" role="region" aria-label={`${t('Reklam')}: Compendus Security`}>
        <img className="cg-logo" src={`${BILD}logo.webp`} alt="Compendus Security" width={480} height={101} loading="lazy" />
        <span className="cg-r">{t('Reklam')} · security.compendus.com</span>
        <div className="cg-buhne">
          {T.map((x, i) => (
            <article key={x.id} id={`cg-${x.id}`} className={'cg-s' + (i ? '' : ' an')} style={{ '--ak': x.ak, '--fl': x.fl } as CSSProperties} aria-hidden={i ? true : undefined}>
              <div className="cg-t">
                <span className="cg-e"><i className={`ti ti-${x.icon}`} aria-hidden="true" />{x.ey}</span>
                <h3>{x.h}</h3>
                <p>{x.p}</p>
                <a className="cg-b" href={adres(x.yol)} target="_blank" rel="sponsored noopener">{x.b}<i className="ti ti-external-link" aria-hidden="true" /></a>
              </div>
              <div className="cg-m" aria-hidden="true"><div className="cg-f"><div className="cg-z">{x.bild}</div>{x.ornek && <span className="cg-orn">{t('Örnek görünüm')}</span>}</div></div>
            </article>
          ))}
        </div>
        <div className="cg-l">
          <button type="button" className="cg-p" aria-label={t('Durdur')}><i className="ti ti-player-pause" aria-hidden="true" /></button>
          <div className="cg-tabs">
            {T.map((x, i) => <button key={x.id} type="button" aria-label={x.reiter} style={{ '--ak': x.ak } as CSSProperties} aria-current={i ? undefined : 'true'}><i className={`ti ti-${x.icon}`} aria-hidden="true" /><span>{x.reiter}</span></button>)}
          </div>
        </div>
      </div>
    </section>
  )
}
