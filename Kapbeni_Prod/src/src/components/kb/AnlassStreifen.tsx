// ════════════════════════════════════════════════════════════════════════════
//  Fix 36 (Burak 22.12.2026): Anlass-Streifen auf der Startseite (Web ganz oben, App unter dem Kopf).
//  Kalender, Texte und Regeln: data/anlass.ts. ✕ blendet nur diesen einen Anlass aus.
//  Vorschau auf dem Teststand: ?anlass=ekim29 oder ?anlass=2027-10-29 (im Prod-Bau wirkungslos).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState, type CSSProperties } from 'react'
import { t, rtl } from '../../lib/dil'
import { ANLAESSE, KANDIL_AD, anlassAm, heuteTR, tagZahl, type Aktiv } from '../../data/anlass'

const SPEICHER = 'kb_anlass_kapali'

function vorschau(): Aktiv | null | undefined {
  if (__KAPBENI_ORTAM__ === 'prod') return undefined
  const v = new URLSearchParams(window.location.search).get('anlass')
  if (!v) return undefined
  const d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v)
  if (d) return anlassAm(tagZahl(+d[1], +d[2], +d[3]))
  const k = ANLAESSE.find((a) => a.id === v)
  return k ? { k, beginn: 0, vortag: false, ad: k.id === 'kandil' ? 'mirac' : undefined } : undefined
}

export default function AnlassStreifen({ onKesfet, onKategori, onIlanVer }: { onKesfet: () => void; onKategori: (slug: string) => void; onIlanVer: () => void }) {
  const [heute, setHeute] = useState(() => heuteTR())
  const [zu, setZu] = useState(() => { try { return localStorage.getItem(SPEICHER) } catch { return null } })

  // Offene Seiten wechseln um Mitternacht (Türkei) von selbst
  useEffect(() => {
    const pruefe = () => setHeute(heuteTR())
    const uhr = window.setInterval(pruefe, 60_000)
    document.addEventListener('visibilitychange', pruefe)
    return () => { window.clearInterval(uhr); document.removeEventListener('visibilitychange', pruefe) }
  }, [])

  const probe = vorschau()
  const e = probe === undefined ? anlassAm(heute) : probe
  if (!e) return null
  const { k, vortag } = e
  const kennung = `${k.id}:${e.beginn}`
  if (zu === kennung) return null

  const baslik = vortag && k.t ? t(k.t) : k.id === 'kandil' ? t(KANDIL_AD[e.ad || ''] || KANDIL_AD.genel) : t(k.t2)
  const satir = vortag && k.u ? t(k.u) : t(k.u2)
  const kapat = () => { try { localStorage.setItem(SPEICHER, kennung) } catch { /* privat */ } setZu(kennung) }
  const git = () => { if (k.ziel === '+') onIlanVer(); else if (!k.ziel || k.ziel === '*') onKesfet(); else onKategori(k.ziel) }
  const foto = (n: string) => `/anlass/${n}.webp`

  return (
    <div className={`kb-an${k.hell ? ' hell' : ''}${k.ernst ? ' ernst' : ''}${k.ata ? ' ata' : ''}${rtl() ? ' rtl' : ''}`} data-anlass={k.id}
      role="region" aria-label={t('Özel gün')} style={{ background: k.bg, '--ak': k.ak, '--fg': k.fg || '#fff' } as CSSProperties}>
      {/* links lazy: auf dem Handy ausgeblendet und dann gar nicht geladen */}
      <img className="ph l" src={foto(`${k.id}-l`)} alt="" loading="lazy" />
      <img className="ph r" src={foto(`${k.id}-r`)} alt="" />
      <div className="mi" dir={rtl() ? 'rtl' : 'ltr'}>
        {k.ata && <img className="at" src={foto(`ataturk-${k.id}`)} alt="Mustafa Kemal Atatürk" />}
        <div className="tx"><b>{baslik}</b><span>{satir}</span></div>
        {vortag && <span className="cd">{t('Yarın')}</span>}
        {k.cta && <button type="button" className="ct" onClick={git}>{t(k.cta)} {rtl() ? '←' : '→'}</button>}
      </div>
      <button type="button" className="x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" aria-hidden="true" /></button>
    </div>
  )
}
