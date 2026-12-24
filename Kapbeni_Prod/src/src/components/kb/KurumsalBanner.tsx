// Burak 24.12.2026: animierter Banner für gewerbliche Verkäufer, Startseite direkt unter „Trend Kategoriler“.
//  - sichtbar nur, solange die Aktion im Admin an ist (GET /super/fiyatlar → firma_aktion)
//  - Besucher: „Kurumsal hesap aç“; Firmen mit laufendem Zeitraum: „Toplu yükle“ und ihr Enddatum;
//    angemeldete Privatkonten und Firmen nach Ablauf sehen ihn nicht
//  - Bewegung einmal 4,8 s, sobald 35 % im Bild sind; „Bewegung reduzieren“ = Standbild (CSS .kbk in styles/kb.css)
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { aktifDil, t, yerel } from '../../lib/dil'
import { useGeriKapat } from '../../lib/geriTusu'
import { useSuperFiyatlar } from '../../lib/super'

// Ziffern 0–9 auch auf Arabisch (Zählwerk); Chrome kennt Aserbaidschanisch nicht → Schreibweise wie Türkisch
const zahl = (n: number) => n.toLocaleString(aktifDil() === 'az' ? 'tr-TR' : yerel() + '-u-nu-latn')
const KARTEN: [number, number, string, boolean?][] = [[3, 1, 'bike'], [2, 0, 'headphones'], [2, 2, 'book'], [1, 1, 'armchair'], [3, 0, 'camera', true], [0, 0, 'device-mobile'],
  [3, 2, 'music', true], [1, 2, 'ball-football', true], [2, 1, 'shirt', true], [0, 2, 'plant-2'], [1, 0, 'lamp', true], [0, 1, 'device-laptop', true]]
const ZEILEN: [number, number][] = [[42, 34], [51.2, 26], [60.4, 31], [69.6, 24], [78.8, 34], [88, 28]]

/** Spielt die Bühne einmal ab. Rückgabe: aufräumen (zeigt das fertige Standbild). */
function abspielen(kok: HTMLElement): () => void {
  const sahne = kok.querySelector<HTMLElement>('.sahne')!, sayi = kok.querySelector<HTMLElement>('.say .sayi')!
  const son = sayi.textContent || '', hedef = Number(son.replace(/\D/g, '')), ayrac = (son.match(/\D/) || [''])[0]
  let gozcu: IntersectionObserver | null = null, kare = 0
  const yaz = (n: number) => { const s = String(n); sayi.textContent = s.length > 3 ? s.slice(0, -3) + ayrac + s.slice(-3) : s }
  const bitir = () => {
    cancelAnimationFrame(kare); gozcu?.disconnect(); gozcu = null
    kok.classList.remove('oyna', 'dur'); sayi.textContent = son
  }
  // Die Zahl liest ihre Zeit aus der CSS-Animation, deshalb hält sie mit an
  const adim = () => {
    const uhr = sahne.getAnimations()[0]
    if (!uhr || uhr.playState === 'finished') return bitir()
    const p = Math.min(1, Math.max(0, (Number(uhr.currentTime) - 1200) / 2900))
    yaz(Math.round(hedef * (p * p * (3 - 2 * p))))
    kare = requestAnimationFrame(adim)
  }
  if (!hedef || !window.IntersectionObserver || !sahne.getAnimations || matchMedia('(prefers-reduced-motion:reduce)').matches) return bitir
  kok.classList.add('oyna', 'dur'); yaz(0)
  gozcu = new IntersectionObserver((e) => {
    const icinde = e[e.length - 1].intersectionRatio >= 0.35
    kok.classList.toggle('dur', !icinde)
    cancelAnimationFrame(kare)
    if (icinde) kare = requestAnimationFrame(adim)
  }, { threshold: [0, 0.35] })
  gozcu.observe(kok)
  return bitir
}

export default function KurumsalBanner({ onHesapAc, onYukle }: { onHesapAc: () => void; onYukle: () => void }) {
  const { user, isLoggedIn, oturumYukleniyor } = useAuth()
  const aktion = useSuperFiyatlar().fiyat?.firma_aktion
  const firma = isLoggedIn && (user as any)?.hesap_tipi === 'kurumsal'
  const [benim, setBenim] = useState<{ ilan: number; bitis: string } | null>(null)
  const [nasil, setNasil] = useState(false)
  const zu = useGeriKapat(nasil, () => setNasil(false), { escape: true })
  const kok = useRef<HTMLDivElement>(null)
  // Nächstes Fenster erst öffnen, wenn der History-Eintrag der Erklärung weg ist (sonst schließt es das Zurück mit)
  const danach = useRef<(() => void) | null>(null)
  useEffect(() => { const f = danach.current; if (!nasil && f) { danach.current = null; setTimeout(f, 0) } }, [nasil])
  const dil = aktifDil()
  useEffect(() => {
    setBenim(null)
    if (!firma || !aktion) return
    let ok = true
    ve.get<any>('/firma/durum').then((d) => { if (ok) setBenim(d?.aktion || null) }).catch(() => {})
    return () => { ok = false }
  }, [firma, user?.id, !!aktion])
  const ilan = firma ? benim?.ilan : aktion?.ilan
  const sichtbar = !!aktion && !!ilan && !oturumYukleniyor && (firma || !isLoggedIn)
  useEffect(() => (sichtbar && kok.current ? abspielen(kok.current) : undefined), [sichtbar, dil, ilan])
  if (!sichtbar || !aktion || !ilan) return null

  const n = zahl(ilan)
  const dauer = firma && benim
    ? t('Ücretsiz dönemin {tarih} tarihine kadar sürer. Aynı anda en fazla {n} ilan yayında olabilir.', { n, tarih: new Date(benim.bitis).toLocaleDateString(yerel()) })
    : t('3 ay, kurumsal hesabını açtığın gün başlar. Aynı anda en fazla {n} ilan yayında olabilir.', { n })
  const los = firma ? onYukle : onHesapAc
  const losText = firma ? t('Toplu yükle') : t('Kurumsal hesap aç')
  const schritt = (icon: string, a: string, b: string) => <li><i className={`ti ti-${icon}`} aria-hidden="true" /><span><b>{a}</b><small>{b}</small></span></li>
  return (
    <section className="kb-wrap" style={{ paddingTop: 8, paddingBottom: 18 }} data-testid="kurumsal-banner">
      <div className="kbk" ref={kok} key={dil + ilan}>
        <div className="metin">
          <span className="ey"><i className="ti ti-building-store" aria-hidden="true" /><span>{t('Kurumsal satıcılara özel')}</span></span>
          <h2>{t('3 ay boyunca {n} ilana kadar ücretsiz', { n })}</h2>
          <p>{firma ? t('Ürünlerini tek dosyayla yükle; ilanların arka planda sırayla eklenir.') : t('Kurumsal hesabını aç, ürünlerini tek dosyayla toplu yükle.')}</p>
          <div className="kn">
            <button type="button" className="kb-btn kb-btn-white" onClick={los}>{losText}</button>
            <button type="button" className="kb-btn zw" onClick={() => setNasil(true)}>{t('Nasıl çalışır?')}</button>
          </div>
          <small>{dauer}</small>
        </div>
        <div className="sahne" aria-hidden="true">
          <div className="ebene">
            <div className="dosya">
              <svg viewBox="0 0 80 102" fill="none" strokeWidth="4.6" strokeLinecap="round">
                <path d="M9 0h46l25 25v68a9 9 0 0 1-9 9H9a9 9 0 0 1-9-9V9a9 9 0 0 1 9-9z" fill="var(--card)" /><path d="M55 0l25 25H62a7 7 0 0 1-7-7z" fill="var(--line)" />
                <path d="M12 14h24M12 26h32" stroke="var(--green)" />
                {ZEILEN.map(([y, w]) => <path key={y} d={`M12 ${y}h15M33 ${y}h${w}`} stroke="var(--line)" />)}
              </svg>
              <div className="tara" /><div className="tamam"><i className="ti ti-check" /></div>
            </div>
            <div className="raf">
              {KARTEN.map((_, i) => <div key={i} className="yer" style={{ '--s': Math.floor(i / 3), '--z': i % 3 } as any} />)}
              {KARTEN.map(([s, z, icon, rot], i) => <div key={icon} className={'kart' + (rot ? ' b' : '')} style={{ '--s': s, '--z': z, '--i': i } as any}><div className="ph"><i className={`ti ti-${icon}`} /></div></div>)}
            </div>
          </div>
          <div className="say"><b><span className="olcu">{n}</span><span className="sayi">{n}</span></b><span className="ad">{t('ilan')}</span></div>
        </div>
      </div>
      {nasil && createPortal(
        <div className="kb-ov" style={{ zIndex: 120 }} onClick={zu} data-testid="kurumsal-nasil">
          <div className="kb-sheet kb-firma kbk-nasil" role="dialog" aria-modal="true" aria-labelledby="kbk-nasil-b" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={zu}><i className="ti ti-x" /></button>
            <h3 id="kbk-nasil-b">{t('Kurumsal satıcılar için 3 ay ücretsiz ilan')}</h3>
            <ul className="vorteile">
              {!firma && schritt('building-store', t('Kurumsal hesabını aç'), t('İşletme bilgilerini gir ve kimliğini doğrula.'))}
              {schritt('upload', t('Ürünlerini yükle'), t('Mağazam › Toplu yükleme bölümünde Excel, CSV veya XML dosyanı seç. Günde en fazla {n} yeni ilan eklenir, kalanlar kendiliğinden devam eder.', { n: zahl(aktion.gun) }))}
              {schritt('calendar', t('3 ay ücretsiz yayınla'), dauer)}
              {schritt('bell', t('3 ay dolunca'), t('Ücretsiz sınır şu anki kurala göre aynı anda {n} ilan olur. Fazlası için paket seçebilirsin. Önceden haber veririz ve {gun} gün süre tanırız; hiçbir ilan silinmez.', { n: zahl(aktion.sonra), gun: aktion.sure }))}
            </ul>
            <button type="button" className="kb-btn kb-btn-red" style={{ width: '100%' }} onClick={() => { danach.current = los; zu() }}>{losText}</button>
          </div>
        </div>, document.body)}
    </section>
  )
}
