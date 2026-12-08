// ════════════════════════════════════════════════════════════════════════════
//  P10 (08.12.2026): Duyuru-Band oben auf der Startseite (Admin › İçerik › Duyurular).
//  - Zeigt die aktiven Duyurular für Web bzw. App in der aktiven Sprache (Rückfall TR).
//  - ✕ merkt sich id + Stand (v) in localStorage: eine geänderte Duyuru erscheint wieder.
//  - Musterdaten tragen das Etikett „Örnek“. Interne Links (#/…, /…) bleiben in der
//    SPA, https-Links öffnen in einem neuen Tab.
//  - Ohne Duyuru: nichts (kein Platzhalter).
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { t } from '../../lib/dil'
import { useIcerik, metin, type Duyuru } from '../../lib/icerik'

const SPEICHER = 'kb_duyuru_kapali'
const gelesen = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(SPEICHER) || '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
}
const schluessel = (d: Duyuru) => `${d.id}:${d.v}`

const STIL: Record<Duyuru['tur'], { kasten: string; ikon: string }> = {
  bilgi: { kasten: 'bg-sky-50 border-sky-200 text-sky-900', ikon: 'ti-info-circle text-sky-600' },
  uyari: { kasten: 'bg-amber-50 border-amber-200 text-amber-900', ikon: 'ti-alert-triangle text-amber-600' },
  kampanya: { kasten: 'bg-red-50 border-red-200 text-gray-900', ikon: 'ti-speakerphone text-primary' },
}

function linkZiel(l: string): { href: string; extern: boolean } {
  if (/^https:\/\//i.test(l)) return { href: l, extern: true }
  return { href: l.startsWith('#') ? l : `#${l}`, extern: false }
}

export default function DuyuruBandi() {
  const { duyurular } = useIcerik()
  const [zu, setZu] = useState<string[]>(gelesen)
  const sichtbar = duyurular.filter((d) => metin(d.metin) && !(d.kapatilabilir && zu.includes(schluessel(d))))
  if (!sichtbar.length) return null

  const schliessen = (d: Duyuru) => {
    // nur aktuelle Einträge behalten, damit die Liste nicht wächst
    const neu = [...zu.filter((k) => duyurular.some((x) => schluessel(x) === k)), schluessel(d)]
    setZu(neu)
    try { localStorage.setItem(SPEICHER, JSON.stringify(neu)) } catch { /* privat */ }
  }

  return (
    <div className="kb-wrap flex flex-col gap-2 pt-3" role="region" aria-label={t('Duyurular')}>
      {sichtbar.map((d) => {
        const s = STIL[d.tur] || STIL.bilgi
        const baslik = metin(d.baslik), lm = metin(d.link_metin)
        const ziel = d.link ? linkZiel(d.link) : null
        return (
          <div key={d.id} className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${s.kasten}`} role="status">
            <i className={`ti ${s.ikon} text-lg leading-5 shrink-0`} aria-hidden="true" />
            <p className="flex-1 min-w-0 leading-5">
              {d.ornek && <span className="inline-block me-2 rounded-md bg-amber-200 px-1.5 py-0.5 text-[11px] font-bold uppercase text-amber-900 align-middle">{t('Örnek')}</span>}
              {baslik && <strong className="font-bold me-1">{baslik}</strong>}
              <span>{metin(d.metin)}</span>
              {ziel && lm && (
                <a href={ziel.href} className="ms-2 font-bold underline underline-offset-2 whitespace-nowrap"
                  {...(ziel.extern ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{lm}</a>
              )}
            </p>
            {d.kapatilabilir && (
              <button type="button" onClick={() => schliessen(d)} aria-label={t('Duyuruyu kapat')}
                className="shrink-0 -m-1 p-1 rounded-lg opacity-70 hover:opacity-100 hover:bg-black/5">
                <i className="ti ti-x text-base" aria-hidden="true" />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
