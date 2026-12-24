// Burak 24.12.2026: Werbeslider von Cankartım, Startseite zwischen Kimlik-Band und „Taze ilanlar“. Entwurf: docs/ui_entwurf/banner-cankartim.
//  - Schild „Reklam · cankartim.com“ bleibt sichtbar, Links öffnen in neuem Tab (rel="sponsored")
//  - zwölf Themen je 6,5 s; Pause bei Mauszeiger, Tastaturfokus, Pause-Knopf und außerhalb des Bildes; am Handy wischen
//  - Bilder laden erst, wenn der Slider in die Nähe kommt, und dann nur Thema für Thema
import { useEffect, useRef } from 'react'
import { aktifDil, t } from '../../lib/dil'
import '../../styles/cankartim.css'

const ADRES = 'https://cankartim.com/', BILD = '/cankartim/'
type Tema = { id: string; ak: string; fl: string; icon: string; reiter: string; ey: string; h: string; p: string; handy: string; n?: [string, string] }
// Texte je Aufruf, damit t() die aktive Sprache nimmt; Namen und Kennzeichen sind Beispiele
const temalar = (): Tema[] => [
  { id: 'demans', ak: '#B4131A', fl: '#FCECEC', icon: 'heart-handshake', handy: 'h_demans', reiter: t('Demans'), ey: t('Alzheimer ve demans'), h: t('Yolunu kaybederse, bulan kişi size ulaşır.'), p: t('Bilekliği veya kartı okutan kişi, sizin hazırladığınız acil profili görür. Size anında bildirim gelir.'), n: [t('Bileklik okutuldu'), 'Ahmet Demir'] },
  { id: 'cocuk', ak: '#1D4ED8', fl: '#EAF1FF', icon: 'mood-kid', handy: 'h_cocuk', reiter: t('Çocuklar'), ey: t('Çocuklar'), h: t('Kalabalıkta kaybolursa, tek okutma yeter.'), p: t('Bileklik okutulunca acil profil açılır. Sadece sizin paylaştığınız bilgiler görünür.'), n: [t('Bileklik okutuldu'), 'Aylin Korkmaz'] },
  { id: 'hayvan', ak: '#B45309', fl: '#FFF3E2', icon: 'paw', handy: 'h_hayvan', reiter: t('Can dostu'), ey: t('Köpekler ve kediler'), h: t('Can dostunuz kaybolursa, künyesi konuşur.'), p: t('Künyeyi okutan kişi profili görür ve sizi arayabilir. Okutulduğu an haberiniz olur.'), n: [t('Künye okutuldu'), 'Pedro'] },
  { id: 'okul', ak: '#8A5A00', fl: '#FFF6D6', icon: 'school', handy: 'h_veli_ekran3-3', reiter: t('Okul'), ey: t('Okul günü'), h: t('Çocuğunuzun okul günü, cebinizde.'), p: t('Servise bindi, okula geldi, servisten indi: Kart her okutulduğunda veliye bildirim gelir.'), n: [t('Elif okula geldi'), '3-A · 08:31'] },
  { id: 'servis', ak: '#15803D', fl: '#E8F7ED', icon: 'bus', handy: 'h_veli_ekran3-4', reiter: t('Servis'), ey: t('Okul servisi'), h: t('Servis nerede? Haritada, canlı.'), p: t('Sefer sırasında servisin konumunu görürsünüz. Sefer bitince konum kapanır.'), n: [t('Elif servise bindi'), '07:42'] },
  { id: 'sinif', ak: '#0F766E', fl: '#E3F6F3', icon: 'messages', handy: 'h_ogretmen_ekran2-2', reiter: t('Sınıf'), ey: t('Öğretmen ve veli'), h: t('Ödev ve duyurular tek yerde.'), p: t('Öğretmen yoklamayı kartla alır, ödevi sınıf grubunda paylaşır. Veli hepsini uygulamada görür.'), n: [t('3-A sınıf grubu'), t('Ödev paylaşıldı') + ' · 12:40'] },
  { id: 'ozel', ak: '#B4131A', fl: '#FCECEC', icon: 'heart', handy: 'h_ozel', reiter: t('Özel'), ey: t('Özel gereksinim'), h: t('Kendini anlatamadığında, kartı anlatır.'), p: t('Otizm, Down sendromu veya tekerlekli sandalye: Yardım eden kişi ne yapacağını profilde okur.'), n: [t('Kart okutuldu'), 'Emir Kara'] },
  { id: 'esya', ak: '#6D28D9', fl: '#F1EBFE', icon: 'luggage', handy: 'h_esya', reiter: t('Bavul'), ey: t('Bavul ve değerli eşya'), h: t('Bavulunuz kaybolursa, bulan size ulaşır.'), p: t('Etiketi okutan görevli iletişim bilgilerinizi görür. Siz de okutulduğunu hemen öğrenirsiniz.'), n: [t('Etiket okutuldu'), t('Bavul') + ' · Emre Şahin'] },
  { id: 'arac', ak: '#1E40AF', fl: '#E8EEFB', icon: 'car', handy: 'h_arac', reiter: t('Araç'), ey: t('Otomobil ve motosiklet'), h: t('Aracınızla ilgili bir durum mu var?'), p: t('Camdaki sticker’ı okutan kişi size ulaşabilir. Okutulduğu an bildirim alırsınız.'), n: [t('Sticker okutuldu'), '34 ABC 123'] },
  { id: 'kurye', ak: '#B4131A', fl: '#FCECEC', icon: 'motorbike', handy: 'h_kurye', reiter: t('Kurye'), ey: t('Motokuryeler'), h: t('Yolda bir şey olursa, ailenin haberi olur.'), p: t('Kaza anında yardım eden kişi kartı okutur ve acil bilgilere ulaşır.'), n: [t('Kart okutuldu'), 'Kerem Aksoy'] },
  { id: 'kayip', ak: '#B4131A', fl: '#FCECEC', icon: 'radar-2', handy: 'h_veli_ekran5-6', reiter: t('Kayıp alarmı'), ey: t('Kayıp alarmı'), h: t('Ararken yalnız değilsiniz.'), p: t('Kayıp alarmı verin, yakındaki Cankartım kullanıcıları aramaya katılsın. Önce resmî bildirim yapılır.'), n: [t('Kayıp alarmı açıldı'), 'Zeynep Kaya'] },
  { id: 'urunler', ak: '#B4131A', fl: '#F4F5F8', icon: 'nfc', handy: 'h_veli_ekran4-1', reiter: t('Ürünler'), ey: t('Cankartım ürünleri'), h: t('Bileklik, kart, künye, kolye, sticker.'), p: t('Size uygun ürünü seçin, uygulamada etkinleştirin ve profilinizi hazırlayın.') },
]

/** Steuert den Slider direkt am DOM (React schreibt diese Klassen/Attribute danach nicht mehr). Der Zeitbalken des aktiven Reiters ist die Uhr. */
function baslat(kok: HTMLElement, durdur: string, oynat: string): () => void {
  const ac = new AbortController(), o = { signal: ac.signal }
  const s = [...kok.querySelectorAll<HTMLElement>('.ck-s')], r = [...kok.querySelectorAll<HTMLElement>('.ck-tabs button')], p = kok.querySelector<HTMLButtonElement>('.ck-p')!
  const maus = matchMedia('(hover:hover)')
  let nr = 0, elle = false, x0 = 0, gewischt = false
  const lade = (i: number) => s[(i + s.length) % s.length].querySelectorAll<HTMLImageElement>('[data-src]').forEach((b) => { b.src = b.dataset.src!; b.removeAttribute('data-src') })
  const git = (i: number) => {
    nr = (i + s.length) % s.length; lade(nr); lade(nr + 1)
    s.forEach((e, k) => { e.classList.toggle('an', k === nr); if (k === nr) e.removeAttribute('aria-hidden'); else e.setAttribute('aria-hidden', 'true') })
    r.forEach((e, k) => { if (k === nr) e.setAttribute('aria-current', 'true'); else e.removeAttribute('aria-current') })
  }
  const halt = () => { kok.classList.toggle('halt', elle || (maus.matches && kok.matches(':hover')) || !!kok.querySelector(':focus-visible')) }
  kok.addEventListener('animationend', (e) => { if (e.animationName === 'ck-zeit') git(nr + 1) }, o)
  r.forEach((e, k) => e.addEventListener('click', () => git(k), o))
  p.addEventListener('click', () => { elle = !elle; p.setAttribute('aria-label', elle ? oynat : durdur); p.firstElementChild!.className = 'ti ti-player-' + (elle ? 'play' : 'pause'); halt() }, o)
  for (const typ of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) kok.addEventListener(typ, () => setTimeout(halt), o)
  kok.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; gewischt = false }, { signal: ac.signal, passive: true })
  kok.addEventListener('touchend', (e) => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 45) { gewischt = true; git(nr + (d < 0 ? 1 : -1)) } }, o)
  kok.addEventListener('click', (e) => { if (gewischt) { e.preventDefault(); gewischt = false } }, { signal: ac.signal, capture: true })
  p.hidden = matchMedia('(prefers-reduced-motion:reduce)').matches
  const bild = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { lade(nr); lade(nr + 1); bild.disconnect() } }, { rootMargin: '500px' })
  const sicht = new IntersectionObserver((e) => { kok.classList.toggle('weg', e[e.length - 1].intersectionRatio < 0.35) }, { threshold: [0, 0.35] })
  bild.observe(kok); sicht.observe(kok); kok.classList.add('laeuft', 'weg')
  return () => { ac.abort(); bild.disconnect(); sicht.disconnect(); kok.classList.remove('laeuft', 'weg', 'halt') }
}

export default function CankartimSlider() {
  const kok = useRef<HTMLDivElement>(null), dil = aktifDil()
  useEffect(() => (kok.current ? baslat(kok.current, t('Durdur'), t('Oynat')) : undefined), [dil])
  const T = temalar()
  return (
    <section className="kb-sec kb-wrap" data-testid="cankartim-slider">
      <div className="ck" ref={kok} key={dil} dir="ltr" role="region" aria-label={`${t('Reklam')}: Cankartım`}>
        <img className="ck-logo" src={BILD + 'logo.webp'} alt="Cankartım" width={300} height={196} loading="lazy" />
        <span className="ck-r">{t('Reklam')} · cankartim.com</span>
        <div className="ck-buhne">
          {T.map((x, i) => (
            <article key={x.id} className={'ck-s' + (i ? '' : ' an')} style={{ '--ak': x.ak, '--fl': x.fl } as any} aria-hidden={i ? true : undefined}>
              <div className="ck-t">
                <span className="ck-e"><i className={`ti ti-${x.icon}`} aria-hidden="true" />{x.ey}</span>
                <h3>{x.h}</h3>
                <p>{x.p}</p>
                <a className="ck-b" href={ADRES} target="_blank" rel="sponsored noopener">{t('Cankartım’a git')}<i className="ti ti-external-link" aria-hidden="true" /></a>
              </div>
              <div className="ck-m" aria-hidden="true">
                <div className="ck-f"><img data-src={`${BILD}${x.id}.webp`} alt="" /></div>
                <img className="ck-h" data-src={`${BILD}${x.handy}.webp`} alt="" />
                {x.n && <div className="ck-n"><i className="ti ti-bell-ringing" /><span><b>{x.n[0]}</b><small>{x.n[1]}</small></span></div>}
              </div>
            </article>
          ))}
        </div>
        <div className="ck-l">
          <button type="button" className="ck-p" aria-label={t('Durdur')}><i className="ti ti-player-pause" aria-hidden="true" /></button>
          <div className="ck-tabs">
            {T.map((x, i) => <button key={x.id} type="button" aria-label={x.reiter} style={{ '--ak': x.ak } as any} aria-current={i ? undefined : 'true'}><i className={`ti ti-${x.icon}`} aria-hidden="true" /><span>{x.reiter}</span></button>)}
          </div>
        </div>
      </div>
    </section>
  )
}
