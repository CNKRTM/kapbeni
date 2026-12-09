// ════════════════════════════════════════════════════════════════════════════
//  App-Block (Entwurf A, .kb-sellb): Die Kap-Beni-App ist in Vorbereitung.
//  Links 4 Schritte, rechts ein Handy, das synchron die Schritte zeigt:
//  Foto → Kategorie (echte Kategorien aus /api/kategoriler) → Preis
//  (Sabit fiyat / Pazarlık payı var) → Yayınla. Der Ablauf ist ausdrücklich
//  als Beispiel gekennzeichnet („Örnek akış · uygulama yakında“).
//  Store-Badges: Original-Dateien von Google/Apple (public/badge/), ohne Link,
//  mit „Yakında“-Etikett, solange es die App nicht gibt (Markenregeln).
//  Sammelliste 3, Punkt 3: Schritt 2 nennt den YZ-Vorschlag (Punkt 1, İlan ver in der App).
//  Texte über t() (lib/dil.ts) erst beim Rendern – Konstanten bleiben türkisch (= Schlüssel).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { useKategoriAgac } from '../../data/kategoriAgac'
import KatIcon from './KatIcon'
import { t, yerel } from '../../lib/dil'

const SCHRITTE: [string, string, string][] = [
  ['ti-camera', 'Fotoğrafı direkt çek', 'Uygulama kamerayı açar, galeriden seçmek de mümkün'],
  ['ti-sparkles', 'Kategoriyi seç ya da telefonun önersin', 'Yapay zekâ desteğiyle kategori, başlık ve açıklama önerisi; son söz senin.'],
  ['ti-tag', 'Fiyatı yaz', 'Sabit fiyat veya pazarlık payı var'],
  ['ti-rocket', 'Yayınla', 'İlanın hemen yayında, mesajlar ve teklifler gelir'],
]
const FOTO = '/uygulama/sneaker.webp'
const PREIS = '1650'

export default function UygulamaBlok({ onIlanVer }: { onIlanVer: () => void }) {
  const { kategoriler } = useKategoriAgac()
  const [schritt, setSchritt] = useState(-1)
  const [treffer, setTreffer] = useState(-1)
  const [subAn, setSubAn] = useState(false)
  const [preis, setPreis] = useState('0')
  const [pazarlik, setPazarlik] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Erst starten, wenn der Block sichtbar ist
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) { setSchritt(0); io.disconnect() }
    }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // Ablauf je Schritt (3 s), danach der nächste
  useEffect(() => {
    if (schritt < 0) return
    const t: number[] = []
    if (schritt === 1) {
      setTreffer(-1); setSubAn(false)
      for (let k = 0; k < 6; k++) t.push(window.setTimeout(() => setTreffer(k), 250 + k * 250))
      t.push(window.setTimeout(() => setSubAn(true), 1800))
    }
    if (schritt === 2) {
      setPazarlik(false); setPreis('0')
      PREIS.split('').forEach((_, k) => t.push(window.setTimeout(() => setPreis(PREIS.slice(0, k + 1)), 300 + k * 220)))
      t.push(window.setTimeout(() => setPazarlik(true), 1700))
    }
    t.push(window.setTimeout(() => setSchritt((s) => (s + 1) % 4), 3000))
    return () => t.forEach(window.clearTimeout)
  }, [schritt])

  // Sechs echte Hauptkategorien für Schritt 2; zuletzt wird Giyim & Aksesuar „gewählt“ (Sneaker)
  const giyim = kategoriler.find((k) => k.id === 'giyim-aksesuar')
  const kats = [...kategoriler.filter((k) => k !== giyim).slice(0, giyim ? 5 : 6), ...(giyim ? [giyim] : [])]
  const gewaehlt = kats[kats.length - 1]
  const unter = (gewaehlt?.gruppen || []).slice(0, 3)

  return (
    <div className="kb-sellb" ref={ref}>
      <div>
        <span className="kb-eyebrow">{t('Kap Beni uygulaması · Yakında')}</span>
        <h2>{t('Cebinden ilan ver, birkaç dokunuşta yayında.')}</h2>
        <p style={{ color: 'var(--ink2)', fontSize: 16, margin: '12px 0 0' }}>
          {t('Kap Beni uygulaması Google Play ve App Store için hazırlanıyor ve çok yakında indirilebilecek. Uygulamada ilan vermek şöyle olacak:')}
        </p>
        <ol>
          {SCHRITTE.map(([ic, h, s], k) => (
            <li key={h} className={k === schritt ? 'on' : ''} onClick={() => setSchritt(k)}>
              <i><i className={`ti ${ic}`} /></i>
              <span>{t(h)}<small>{t(s)}</small></span>
            </li>
          ))}
        </ol>
        <div className="kb-soonrow" aria-label={t('Uygulama mağazaları (yakında)')}>
          <span className="kb-soon">
            <img className="gp" src="/badge/google-play-tr.png" alt={t("Google Play'den alın")} width={150} height={58} />
            <span className="kb-yeni">{t('Yakında')}</span>
          </span>
          <span className="kb-soon">
            <img src="/badge/app-store-tr.svg" alt={t("App Store'dan İndirin")} width={120} height={40} />
            <span className="kb-yeni">{t('Yakında')}</span>
          </span>
        </div>
        <p className="kb-soonnote">
          {t("Uygulama henüz mağazalarda yok; rozetler bu yüzden bağlantısızdır. Google Play ve Google Play logosu Google LLC'nin ticari markalarıdır. Apple, Apple logosu ve App Store, Apple Inc.'in ticari markalarıdır.")}
        </p>
        <p className="kb-webcta">{t('Beklemek istemiyor musun?')} <button type="button" onClick={onIlanVer}>{t("Şimdi web'den ilan ver")}</button></p>
      </div>

      <div className="kb-phone" aria-label={t('Uygulamada ilan verme adımları (örnek)')}>
        <div className="notch" />
        <div className="scr">
          <div className={`kb-ps${schritt === 0 ? ' on' : ''}`}>
            <div className="cam">
              <img src={FOTO} alt="" loading="lazy" />
              <div className="hint">{t('Ürünü çerçeveye al')}</div>
              <div className="fr"><i /><i /><i /><i /></div>
              <div className="flash" />
              <div className="thumb"><img src={FOTO} alt="" loading="lazy" /></div>
              <div className="shut" />
            </div>
          </div>
          <div className={`kb-ps${schritt === 1 ? ' on' : ''}`}>
            <div className="lbl">{t('Adım {n} / {m}', { n: 2, m: 4 })}</div>
            <h6>{t('Kategori seç')}</h6>
            <div>
              {kats.map((k, n) => (
                <div key={k.id} className={`krow${n === treffer ? ' hit' : ''}`}><KatIcon icon={k.icon} />{k.label}</div>
              ))}
            </div>
            <div className={`sub${subAn ? ' on' : ''}`}>
              {unter.map((g, n) => <span key={g.id} className={n === 1 ? 'sel' : ''}>{g.label}</span>)}
            </div>
          </div>
          <div className={`kb-ps${schritt === 2 ? ' on' : ''}`}>
            <div className="lbl">{t('Adım {n} / {m}', { n: 3, m: 4 })}</div>
            <h6>{t('Fiyat')}</h6>
            {/* Fix 4: Betrag und ₺ nie getrennt, in AR als LTR-Einheit */}
            <div className="pin" dir="ltr"><span>{Number(preis).toLocaleString(yerel())}</span>{'\u00a0'}₺<span className="cur" /></div>
            <div className={`seg${pazarlik ? ' r' : ''}`}><b>{t('Sabit fiyat')}</b><b>{t('Pazarlık payı var')}</b></div>
            <div className="pnote">{pazarlik ? t('Alıcılar teklif verebilir, fiyatta anlaşırsınız.') : t('Alıcılar ilan fiyatını görür.')}</div>
          </div>
          <div className={`kb-ps${schritt === 3 ? ' on' : ''}`}>
            <div className="lbl">{t('Adım {n} / {m}', { n: 4, m: 4 })}</div>
            <h6>{t('Önizleme')}</h6>
            <div className="prev">
              <img src={FOTO} alt="" loading="lazy" />
              <span>
                <b>{t('Süet sneaker, 42 numara')}</b>
                <small>{gewaehlt ? `${gewaehlt.label}${unter[1] ? ' › ' + unter[1].label : ''}` : t('Kategori')}<br /><bdi dir="ltr">1.650{'\u00a0'}₺</bdi> · {t('Pazarlık payı var')}</small>
              </span>
            </div>
            <div className="pub">{t('Yayınla')}</div>
            <div className="done">
              <div className="ok"><i className="ti ti-check" /></div>
              <b style={{ fontSize: 14 }}>{t('İlanın yayında!')}</b>
              <p style={{ fontSize: 11, color: 'var(--ink2)', margin: '4px 0 0' }}>{t('Örnek akış · uygulama yakında')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
