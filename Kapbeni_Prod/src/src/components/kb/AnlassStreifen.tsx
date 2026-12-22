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

// Feste Pseudozufallsfolge: die Flocken springen beim Neuzeichnen nicht
function flocken(n: number, hoehe: number, deckung: number): CSSProperties[] {
  let z = 7
  const q = () => (z = (z * 16807) % 2147483647) / 2147483647
  return Array.from({ length: n }, () => {
    const g = 3 + q() * 5
    return {
      left: `${(q() * 100).toFixed(1)}%`, top: `${(q() * 90 - 25).toFixed(1)}%`, width: g, height: g, animationDelay: `-${(q() * 8).toFixed(2)}s`,
      '--o': (deckung * (0.55 + q() * 0.45)).toFixed(2), '--dx': `${(q() * 60 - 30).toFixed(0)}px`, '--dy': `${(hoehe * (0.35 + g / 14)).toFixed(0)}px`,
    } as CSSProperties
  })
}
const FLOCKEN = { vorn: flocken(44, 300, 0.95), hinten: flocken(46, 520, 0.6) }

/** Schneeflocken an Kış und Yeni Yıl (1. Dezember bis 1. Januar): weiß über dem Slider („vorn“), hellblau hinter dem
 *  Inhalt („hinten“). Nicht klickbar; bei „Bewegung reduzieren“ aus (kb.css). */
export function KarYagisi({ ebene }: { ebene: 'vorn' | 'hinten' }) {
  const e = useAnlass()
  if (!e?.k.kar) return null
  return <div className={`kb-kar ${ebene}`} aria-hidden="true">{FLOCKEN[ebene].map((s, i) => <i key={i} style={s} />)}</div>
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
