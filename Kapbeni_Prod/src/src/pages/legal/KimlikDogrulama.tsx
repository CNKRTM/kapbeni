// ════════════════════════════════════════════════════════════════════════════
//  Kimlik doğrulama nasıl çalışır? – eigene Seite (#/kimlik-dogrulama), Sammelliste 2, Punkt 20.
//  Vorlage: docs/ui_entwurf/entwurf-a-kimlik.html (11-Cankartim UI, 05.12.2026).
//  Slogan „Kimin sattığını bil, öyle kap.“ (Burak). Kap Beni prüft nur die Identität und ist
//  nicht Partei des Verkaufs: keine Wörter wie güven*, güvence, onaylı.
//  Die Handy-Bildschirme zeigen eine gezeichnete Person und Platzhalter (AD SOYAD, T.C. maskiert),
//  keine echten Daten. Die Animation läuft imperativ im Container (wie im Mockup).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef } from 'react'
import { IST_APP } from '../../lib/app'
import { t } from '../../lib/dil'
import '../../styles/kimlik-sayfa.css'
import AcKapat from '../../components/kb/AcKapat'

interface Props { onBack?: () => void }

const S = (p: string) => `<svg viewBox="0 0 24 24">${p}</svg>`
export const IKON = {
  idok: S('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.3 1.6-1.9 3-1.9s2.4.6 3 1.9M14 13.2l1.8 1.8 3.4-3.6"/>'),
  doc: S('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  scan: S('<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M7 12h10"/>'),
  nfc: S('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M3 9a5 5 0 0 1 0 6M20.5 7.5a7 7 0 0 1 0 9"/>'),
  face: S('<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><circle cx="12" cy="11" r="3.2"/><path d="M8 17c1-1.6 2.3-2.4 4-2.4s3 .8 4 2.4"/>'),
  phone: S('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18h3"/>'),
  undo: S('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  check: S('<path d="M4 12l5 5L20 6"/>'),
  back: S('<path d="M15 5l-7 7 7 7"/>'),
  arrow: S('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  spk: S('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>'),
}
const I = IKON
const KDB = (sm: boolean, txt = t('Kimliği Doğrulanmış Satıcı')) => `<span class="kdb${sm ? ' sm' : ''}">${I.idok}<span>${txt}</span></span>`
// Gezeichnete Person, keine echte Person
const PERSON = `<svg viewBox="0 0 120 150" aria-hidden="true"><path d="M8 152c4-34 26-46 52-46s48 12 52 46z" fill="#3D4A5C"/><rect x="52" y="86" width="16" height="24" rx="6" fill="#E3AE8A"/>
 <g class="hh"><ellipse cx="60" cy="62" rx="27" ry="32" fill="#F1C29E"/><path d="M32 60c-2-24 12-35 28-35s31 10 28 35c-4-12-15-19-28-18-13-1-24 6-28 18z" fill="#2B2F38"/></g>
 <g class="hf" fill="none" stroke="#2B2F38" stroke-width="2.4" stroke-linecap="round"><path d="M45 56h9M66 56h9"/><circle cx="50" cy="64" r="2.4" fill="#2B2F38" stroke="none"/><circle cx="70" cy="64" r="2.4" fill="#2B2F38" stroke="none"/><path d="M60 66v8h-3" stroke-width="2"/><path d="M52 81q8 5 16 0" stroke="#B5615A"/></g></svg>`

const ST = `<div class="st"><span>9:41</span><i>●●●</i></div>`
const HD = (tt: string) => `<div class="hd">${ST}<div class="tt">${I.back}${tt}</div></div>`
const PG = (n: number, stil = '') => {
  let h = ''
  for (let k = 1; k <= 4; k++) {
    const c = k < n ? 'd' : k === n ? 'c' : ''
    h += `<b class="${c}">${k < n ? I.check : k}</b>` + (k < 4 ? `<s class="${k < n ? 'd' : ''}"></s>` : '')
  }
  return `<div class="pg"${stil}>${h}</div>`
}
const MRZ = ['I&lt;TUR*********&lt;***********&lt;&lt;&lt;&lt;', '******&lt;*******&lt;TUR&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;*', 'SOYAD&lt;&lt;AD&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;']
const EKRANLAR = () => `
<div class="sc s0">${HD(t('Kimlik doğrulama'))}${PG(0)}<div class="bd">
 <div class="big">${I.doc}</div><h5>${t('Başlamadan önce')}</h5><p>${t('Kimliğini doğrulamak için iki metni oku ve kutuları işaretle.')}</p>
 <div class="cb cb1"><i>${I.check}</i><span>${t('{metin}’ni okudum.', { metin: `<u>${t('Aydınlatma Metni')}</u>` })}</span></div>
 <div class="cb cb2"><i>${I.check}</i><span>${t('{metin} ile kimlik ve yüz verilerimin bu telefonda işlenmesine rıza veriyorum.', { metin: `<u>${t('Açık Rıza Metni')}</u>` })}</span></div>
 <div class="pbtn">${t('Başla')}<span class="tap"></span></div></div></div>
<div class="sc s1 cam">${HD(t('Kartın arka yüzü'))}${PG(1, ' style="background:#0E1116"')}<div class="bd">
 <h5>${t('Kartının arka yüzünü çerçeveye yerleştir')}</h5><p>${t('Alttaki üç satır (MRZ) otomatik okunur.')}</p>
 <div class="vf"><u></u><u></u><u></u><u></u><div class="cdb"><span class="ln" style="top:14px;width:42%"></span><span class="ln" style="top:26px;width:30%"></span><span class="ln" style="top:38px;width:36%"></span><span class="holo"></span><div class="mrz">${MRZ.join('<br>')}</div></div><span class="sl"></span></div>
 <span class="okp">${I.check}${t('MRZ okundu')}</span></div></div>
<div class="sc s2">${HD(t('Çip okuma'))}${PG(2)}<div class="bd">
 <h5>${t('Kartı telefonun arkasına tut')}</h5><p>${t('Okuma bitene kadar kartı ve telefonu hareket ettirme.')}</p>
 <div class="nfc"><div class="cdf"><div class="bn">${t('TÜRKİYE CUMHURİYETİ · KİMLİK KARTI')}</div><div class="fp">${PERSON}</div>
  <div class="tx"><small>${t('T.C. KİMLİK NO')}</small>***********<small>${t('SOYADI / ADI')}</small>${t('SOYAD / AD')}</div><div class="chp"></div></div>
  <div class="po"></div><div class="wv"><i></i><i></i><i></i></div></div>
 <div class="nbar"><i data-nb></i></div><div class="nst" data-nst><span class="rd">${t('Çip okunuyor…')}</span><span class="ok">${I.check}${t('Çip okundu')}</span><span data-np>%0</span></div></div></div>
<div class="sc s3">${HD(t('Yüz doğrulama'))}${PG(3)}<div class="bd">
 <div class="fx c" data-fx>${I.arrow}<span>${t('Düz bak')}</span></div>
 <div class="fv"><div class="fov">${PERSON}</div><svg viewBox="0 0 172 212"><ellipse cx="86" cy="106" rx="82" ry="102" fill="none" stroke="#EEF0F3" stroke-width="5"/><ellipse class="ring" cx="86" cy="106" rx="82" ry="102" pathLength="100" transform="rotate(-90 86 106)"/></svg>
  <span class="vo" data-vo>${I.spk}“Tamamdır”<i><b></b><b></b><b></b></i></span></div>
 <p>${t('Yüzün, çipteki fotoğrafla bu telefonda karşılaştırılır.')}</p></div></div>
<div class="sc s4">${HD(t('Kimlik doğrulama'))}${PG(4)}<div class="bd">
 <div class="bdg">${I.idok}</div><h5>${t('Kimliğin doğrulandı')}</h5><p>${t('Rozetin profilinde ve ilanlarında görünür.')}</p>
 <div class="pcard"><div class="av">${PERSON}</div><div style="min-width:0"><b>${t('AD SOYAD')}</b>${KDB(true)}<small>T.C. ***********</small></div></div>
 <div class="pbtn">${t('Tamam')}</div></div></div>`

const CAP: [string, string, string, string][] = [
  ['Başlamadan önce', 'Metinleri oku, kutuları işaretle', 'Aydınlatma Metni’ni okur, Açık Rıza Metni’ni işaretlersin. İki metin de her zaman Hesabım’da açılabilir.', 'Rıza'],
  ['Adım 1', 'Kartın arka yüzü kamerayla okunur', 'Kimlik kartının arka yüzündeki üç MRZ satırı kamerayla okunur. Bu satırlar, çipi okumak için gereken anahtarı verir.', 'Kart'],
  ['Adım 2', 'Çip NFC ile okunur', 'Kartı telefonun arkasına tutarsın. Çipteki kimlik bilgileri ve vesikalık fotoğraf NFC ile okunur.', 'Çip'],
  ['Adım 3', 'Yüzünü doğrula', 'Sesli yönergeye göre düz bakar, başını sola, sağa ve yukarı çevirirsin. Her hareketten sonra “Tamamdır” duyarsın; olmayan hareket söylenir ve tekrarlanır. Yüzün çipteki fotoğrafla telefonunda karşılaştırılır.', 'Yüz'],
  ['Adım 4', 'Rozetin hazır', 'Bütün kontroller tamamsa profilinde ve ilanlarında “Kimliği Doğrulanmış Satıcı” rozeti görünür. Bir kontrol olmazsa rozet verilmez.', 'Rozet'],
]
const DUR = [4200, 4600, 4800, 6600, 4600]

const IPUCLARI: [string, string, string][] = [
  [I.phone, 'Biyometrik verilerin telefonunda kalır', 'Yüz taraması ve çipteki fotoğraf telefonunda karşılaştırılır, Kap Beni’ye gönderilmez.'],
  [I.idok, 'Yalnızca kimlik doğrulanır', 'Kontrol edilen tek şey T.C. kimliğindir. İlanların, ürünlerin veya satış geçmişin incelenmez.'],
  [I.undo, 'Onayını istediğin zaman geri al', 'Hesabım › Kimlik doğrulama › “Onayımı geri al”. Rozet profilinden ve ilanlarından kalkar.'],
]

const SSS: [string, string][] = [
  ['Kimliği Doğrulanmış Satıcı ne demek?', 'Bu satıcı kimlik kartının çipini Kap Beni uygulamasıyla okuttu ve yüzünü çipteki fotoğrafla eşleştirdi. Rozet yalnızca satıcının kim olduğunu gösterir; ürün, ilan veya satış hakkında bir şey söylemez.'],
  ['Yüzüm veya kimlik fotoğrafım Kap Beni’ye gönderiliyor mu?', 'Hayır. Yüz taraması ve çipteki fotoğraf telefonunda karşılaştırılır. Kap Beni yalnızca doğrulama sonucunu alır; ayrıca T.C. kimlik kartında T.C. kimlik numaranı, yabancı kimlik kartı veya pasaportta belge türünü, ülkeyi, belge numarasının şifreli özetini ve varsa YKN’ni.'],
  ['Hangi telefonlarla doğrulama yapılır?', 'NFC’si olan bir telefon ve çipli bir kimlik belgesi gerekir: çipli yeni T.C. kimlik kartı ya da başka bir ülkenin çipli kimlik kartı veya pasaportu. Doğrulama Kap Beni uygulamasında yapılır.'],
  ['Bir adım olmazsa ne olur?', 'Uygulama hangi adımın olmadığını sesli söyler ve tekrar etmeni ister. Bir hareket üç kez olmazsa doğrulama biter; istediğin zaman baştan başlayabilirsin.'],
  ['Onayımı nasıl geri alırım?', 'Hesabım › Kimlik doğrulama › “Onayımı geri al”. Rozet hemen profilinden ve ilanlarından kalkar, kontrol sonucu silinir. İstersen daha sonra doğrulamayı baştan yaparsın.'],
  ['Kap Beni satışa taraf mı?', 'Hayır. Kap Beni yalnızca kimliği doğrular. Fiyat, ödeme ve teslimatı alıcı ile satıcı kendi aralarında belirler.'],
]

export function kimlikBaslat() {
  // In der App startet der Knopf die native Prüfung (App.tsx hört auf das Ereignis), im Web die App-Seite
  if (IST_APP) window.dispatchEvent(new Event('kb-kimlik-baslat'))
  else window.location.hash = '#/uygulama'
}

export default function KimlikDogrulama({ onBack }: Props) {
  const kok = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = kok.current
    if (!root) return
    const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = root) => el.querySelector(s) as T
    const $$ = (s: string) => Array.from(root.querySelectorAll<HTMLElement>(s))
    const kyc = $('[data-kyc]')
    kyc.innerHTML = EKRANLAR()
    const scs = Array.from(kyc.querySelectorAll<HTMLElement>('.sc'))
    const stp = $('[data-steps]'), cap = $('[data-cap]'), pause = $<HTMLButtonElement>('[data-pause]')
    stp.innerHTML = CAP.map((c, k) => `<button type="button" data-k="${k}" aria-label="${t(c[1])}"><i><b></b></i><span>${t(c[3])}</span></button>`).join('')
    const tabs = $$('[data-steps] button')
    let cur = 0, tm = 0, jobs: number[] = [], raf = 0
    let auto = !matchMedia('(prefers-reduced-motion: reduce)').matches
    const at = (ms: number, f: () => void) => jobs.push(window.setTimeout(f, ms))
    const SEQ: Record<number, () => void> = {
      2() {
        const nb = $('[data-nb]'), np = $('[data-np]'), ns = $('[data-nst]')
        ns.classList.remove('dn'); nb.style.width = '0'; np.textContent = '%0'
        let t0: number | null = null
        const run = (ts: number) => {
          if (cur !== 2) return
          t0 ??= ts
          const p = Math.min(1, Math.max(0, (ts - t0 - 900) / 2700))
          nb.style.width = p * 100 + '%'; np.textContent = '%' + Math.round(p * 100)
          if (p < 1) raf = requestAnimationFrame(run); else ns.classList.add('dn')
        }
        raf = requestAnimationFrame(run)
      },
      3() {
        const fx = $('[data-fx]'), vo = $('[data-vo]'), sp = $('span', fx)
        vo.classList.remove('on')
        const set = (c: string, s: string) => { fx.className = 'fx ' + c; sp.textContent = s }
        set('c', t('Yüzünü çerçeveye yerleştir'))
        at(1100, () => set('l', t('Başını sola çevir'))); at(2100, () => set('r', t('Başını sağa çevir')))
        at(3500, () => set('u', t('Yukarı bak'))); at(4500, () => set('c', t('Düz bak')))
        at(5400, () => { set('c', ''); vo.classList.add('on') })
      },
    }
    const go = (i: number) => {
      clearTimeout(tm); jobs.forEach(clearTimeout); jobs = []; cancelAnimationFrame(raf); cur = i
      scs.forEach((s) => s.classList.remove('on')); void kyc.offsetWidth; scs[i].classList.add('on')
      tabs.forEach((tb, k) => {
        tb.classList.toggle('act', k === i); tb.classList.toggle('done', k < i)
        const b = $('b', tb); b.style.transition = 'none'; b.style.width = k < i ? '100%' : '0'
      })
      const b = $('b', tabs[i]); void b.offsetWidth
      if (auto) { b.style.transition = `width ${DUR[i]}ms linear`; b.style.width = '100%' } else b.style.width = '100%'
      const c = CAP[i]
      cap.innerHTML = `<span class="kb-eyebrow">${t(c[0])}</span><h3>${t(c[1])}</h3><p>${t(c[2])}</p>`
      cap.classList.remove('sw'); void cap.offsetWidth; cap.classList.add('sw')
      SEQ[i]?.()
      if (auto) tm = window.setTimeout(() => go((i + 1) % 5), DUR[i])
    }
    tabs.forEach((tb) => { tb.onclick = () => go(+(tb.dataset.k || 0)) })
    pause.onclick = () => { auto = !auto; pause.textContent = auto ? t('Duraklat') : t('Oynat'); go(cur) }
    go(0)
    if (!auto) pause.textContent = t('Oynat')
    return () => { clearTimeout(tm); jobs.forEach(clearTimeout); cancelAnimationFrame(raf) }
  }, [])

  const goBack = () => { if (onBack) onBack(); else window.location.hash = '' }

  return (
    <div className="kb-wrap kb-legal kb-kd" ref={kok}>
      <nav className="kb-crumb" style={{ marginBottom: 4 }}>
        <button onClick={goBack}><i className="ti ti-arrow-left" /> {t('Geri dön')}</button>
      </nav>
      <section className="hero" id="nasil">
        <div>
          <span className="kb-eyebrow">{t('Kimlik doğrulama nasıl çalışır?')}</span>
          <h1>{t('Kimin sattığını bil,')}<br /><em>{t('öyle kap.')}</em></h1>
          <p className="lead">{t('Kap Beni’de satıcının kimliği çipten okunur ve yüzüyle eşleştirilir. Profilinde ve ilanlarında “Kimliği Doğrulanmış Satıcı” rozeti görünür.')}</p>
          <ul className="hints">
            {IPUCLARI.map(([ic, b, s]) => (
              <li key={b}><i dangerouslySetInnerHTML={{ __html: ic }} /><div><b>{t(b)}</b><small>{t(s)}</small></div></li>
            ))}
          </ul>
          <div className="cta">
            <button type="button" className="kb-btn kb-btn-red" onClick={kimlikBaslat}>{t('Kimliğini doğrula')}</button>
            <a className="kb-btn kb-btn-ghost" href="#/kimlik-dogrulama" onClick={(e) => { e.preventDefault(); document.getElementById('sss')?.scrollIntoView({ behavior: 'smooth' }) }}>{t('Sık sorulanlar')}</a>
          </div>
          {!IST_APP && (
            <div className="soonrow">
              <span><img src="/badge/google-play-tr.png" alt={t('Google Play’den alın')} /><b className="yeni">{t('Yakında')}</b></span>
              <span><img src="/badge/app-store-tr.svg" alt={t('App Store’dan indirin')} /><b className="yeni">{t('Yakında')}</b></span>
            </div>
          )}
          <p className="fine">{t('Doğrulama Kap Beni uygulamasında yapılır, telefonda NFC gerekir. Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.')}</p>
        </div>
        <div className="stage">
          <div className="ph"><div className="isl" /><div className="scr" data-kyc /></div>
        </div>
      </section>
      <div className="steps" data-steps />
      <div className="cap" data-cap />
      <div className="ctl"><button type="button" data-pause>{t('Duraklat')}</button></div>

      <section style={{ marginTop: 34 }}>
        <h2 className="sec-t">{t('Rozet nerede görünür?')}</h2>
        <ul className="hints" style={{ maxWidth: 820 }}>
          <li><i dangerouslySetInnerHTML={{ __html: I.idok }} /><div><b>{t('İlan sayfasında')}</b><small>{t('Satıcı kutusunda, adının altında. “Nasıl doğrulanır?” bağlantısı bu sayfaya getirir.')}</small></div></li>
          <li><i dangerouslySetInnerHTML={{ __html: I.face }} /><div><b>{t('Satıcı profilinde')}</b><small>{t('Profil başlığında rozet ve doğrulama tarihi.')}</small></div></li>
          <li><i dangerouslySetInnerHTML={{ __html: I.doc }} /><div><b>{t('Hesabım’da')}</b><small>{t('Kimlik doğrulama durumun, rozetin ve “Onayımı geri al”.')}</small></div></li>
        </ul>
      </section>

      <section id="sss" style={{ marginTop: 34 }}>
        <h2 className="sec-t">{t('Sık sorulanlar')}</h2>
        <div className="faq">
          {SSS.map(([q, a], k) => <details key={q} open={k === 0}><summary>{t(q)}<AcKapat /></summary><p>{t(a)}</p></details>)}
        </div>
        <p className="fine">{t('Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.')}</p>
      </section>
    </div>
  )
}
