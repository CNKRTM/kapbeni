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

/** Anlass, der gerade gilt (offene Seiten wechseln um Mitternacht türkischer Zeit von selbst) */
function useAnlass(): Aktiv | null {
  const [heute, setHeute] = useState(() => heuteTR())
  useEffect(() => {
    const pruefe = () => setHeute(heuteTR())
    const uhr = window.setInterval(pruefe, 60_000)
    document.addEventListener('visibilitychange', pruefe)
    return () => { window.clearInterval(uhr); document.removeEventListener('visibilitychange', pruefe) }
  }, [])
  const probe = vorschau()
  return probe === undefined ? anlassAm(heute) : probe
}

// Schneekristalle: sechs gleiche Arme (je 60° gedreht), drei Formen. Feste Pseudozufallsfolge, damit nichts springt.
const ARM = [
  'M0 0V-46M0-18l-9-8M0-18l9-8M0-31l-9-8M0-31l9-8',
  'M0 0V-46M0-14l-7-6M0-14l7-6M0-26l-13-11M0-26l13-11M0-39l-5-5M0-39l5-5',
  'M0 0V-44M0-22l-12-7M0-22l12-7M-5-39L0-46L5-39M-6-10L0-14L6-10',
]
const KRISTALLE: CSSProperties[] = (() => {
  const n = 36
  let z = 11
  const q = () => (z = (z * 16807) % 2147483647) / 2147483647
  q()
  return Array.from({ length: n }, (_, i) => {
    const g = Math.round(10 + q() * 14), dauer = 19 - g * 0.4 + q() * 4
    return {
      left: `${(((i + q()) / n) * 100).toFixed(1)}%`, width: g, height: g, '--t': `${dauer.toFixed(1)}s`, '--dx': `${(q() * 80 - 40).toFixed(0)}px`,
      '--r': `${Math.round((q() < 0.5 ? -1 : 1) * (120 + q() * 240))}deg`, '--o': (0.5 + q() * 0.45).toFixed(2), animationDelay: `-${(q() * dauer).toFixed(1)}s`,
    } as CSSProperties
  })
})()

/** Schneekristalle an Kış und Yeni Yıl (1. Dezember bis 1. Januar) über die ganze Startseite bis zum Seitenende.
 *  Nicht klickbar; bei „Bewegung reduzieren“ aus (kb.css .kb-kar). */
export function KarYagisi() {
  const e = useAnlass()
  if (!e?.k.kar) return null
  return (
    <div className="kb-kar" aria-hidden="true">
      {KRISTALLE.map((s, i) => (
        <i key={i} style={s}>
          <svg viewBox="-50 -50 100 100" fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
            {[0, 60, 120, 180, 240, 300].map((w) => <path key={w} d={ARM[i % 3]} transform={`rotate(${w})`} />)}
          </svg>
        </i>
      ))}
    </div>
  )
}

export default function AnlassStreifen({ onKesfet, onKategori, onIlanVer }: { onKesfet: () => void; onKategori: (slug: string) => void; onIlanVer: () => void }) {
  const e = useAnlass()
  const [zu, setZu] = useState(() => { try { return localStorage.getItem(SPEICHER) } catch { return null } })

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
