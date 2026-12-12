// ════════════════════════════════════════════════════════════════════════════
//  Kategori gezgini (Entwurf A, UI A Stufe 1).
//  Handy: Vollbild mit Icon-Leiste links und Gruppen-Karten mit Unterpunkt-Chips.
//  Desktop (≥ 900 px): Panel mit 260-px-Leiste + Kartenraster, Klick statt Hover.
//  Daten: GET /api/kategoriler über data/kategoriAgac.ts. Ein Klick auf Gruppe,
//  Unterpunkt oder „Tüm … ilanları“ ruft onSec(slug) → #/kategori/<slug>.
//  Eigener History-Eintrag (useGeriKapat): Zurück, ×, Esc und Klick daneben schließen.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { useKategoriAgac, KATEGORI_FOTO } from '../../data/kategoriAgac'
import { useGeriKapat } from '../../lib/geriTusu'
import KatIcon, { KatEtiket } from './KatIcon'
import KbScrollHint from './KbScrollHint'
import { t } from '../../lib/dil'

interface Props {
  /** Slug der Hauptkategorie, die beim Öffnen gezeigt wird (null = erste) */
  startId: string | null
  onKapat: () => void
  onSec: (slug: string) => void
}

export default function KategoriGezgini({ startId, onKapat, onSec }: Props) {
  const { kategoriler, loading } = useKategoriAgac()
  const [aktiv, setAktiv] = useState<string | null>(startId)
  const kapat = useGeriKapat(true, onKapat, { escape: true })
  const mainRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)

  // Seite dahinter nicht mitscrollen
  useEffect(() => {
    const alt = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = alt }
  }, [])

  const kat = kategoriler.find((k) => k.id === aktiv) || kategoriler[0]

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
    const b = railRef.current?.querySelector<HTMLElement>(`[data-kc="${kat?.id}"]`)
    b?.scrollIntoView({ block: 'nearest' })
  }, [kat?.id])

  // Erst schließen (history.back), dann navigieren — sonst entfernte das Zurück
  // des Fensters den neuen Eintrag wieder (lib/geriTusu.ts, nachZurueck).
  const sec = (slug: string) => {
    kapat()
    window.setTimeout(() => onSec(slug), 0)
  }

  return (
    <div
      className="kb-kgz"
      role="dialog"
      aria-modal="true"
      aria-label={t('Kategori gezgini')}
      onClick={(e) => { if (e.target === e.currentTarget) kapat() }}
    >
      <div className="kb-kgz-p">
        <div className="kb-kgz-h">
          <h3>{t('Kategori gezgini')}<small>{t('Ana kategori seç, alt kategoriye dokun')}</small></h3>
          <button type="button" className="kb-x" onClick={kapat} aria-label={t('Kapat')}><i className="ti ti-x" /></button>
        </div>
        <div className="kb-kgz-b">
          {/* Stufe E: Scroll-Hinweis (Fade + „Daha fazla“), damit man sieht, dass die Liste weitergeht */}
          <KbScrollHint innerRef={railRef} className="kb-kgz-rail" huelle="kb-kgz-railw" role="navigation" ariaLabel={t('Ana kategoriler')}>
            {kategoriler.map((k) => (
              <button
                key={k.id}
                type="button"
                data-kc={k.id}
                className={k.id === kat?.id ? 'on' : ''}
                onClick={() => setAktiv(k.id)}
              >
                <KatIcon icon={k.icon} />
                <span>{k.label}</span>
                <KatEtiket kat={k} />
              </button>
            ))}
          </KbScrollHint>
          <KbScrollHint innerRef={mainRef} className="kb-kgz-main" huelle="kb-kgz-mainw">
            {!kat ? (
              <p className="kb-kgz-note">{loading ? t('Kategoriler yükleniyor…') : t('Kategoriler şu anda yüklenemedi.')}</p>
            ) : (
              <>
                <div className="kb-kgz-top">
                  <div className={`ph${KATEGORI_FOTO[kat.id] ? '' : ' ic'}`}>
                    {KATEGORI_FOTO[kat.id]
                      ? <img src={KATEGORI_FOTO[kat.id]} alt="" />
                      : <i className={`ti ${kat.icon.startsWith('ti-') ? kat.icon : 'ti-category'}`} />}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h4>{kat.label}<KatEtiket kat={kat} /></h4>
                    <button type="button" onClick={() => sec(kat.id)}>{t('Tüm {kat} ilanları →', { kat: kat.label })}</button>
                  </div>
                </div>
                <div className="kb-kgz-grid" key={kat.id}>
                  {kat.gruppen.map((g, n) =>
                    g.sub.length ? (
                      <div className="kb-kg" key={g.id} style={{ animationDelay: `${n * 35}ms` }}>
                        <button type="button" className="kb-kg-h" onClick={() => sec(g.id)}>
                          {g.label}<span>{t('Tümü →')}</span>
                        </button>
                        <div className="subs">
                          {/* Fix 18: lange Listen (Google-Taxonomie) gekürzt; der Rest über die Gruppe */}
                          {g.sub.slice(0, 12).map((s) => (
                            <button type="button" key={s.id} onClick={() => sec(s.id)}>{s.label}</button>
                          ))}
                          {g.sub.length > 12 && <button type="button" onClick={() => sec(g.id)}>{t('+{n} daha', { n: g.sub.length - 12 })}</button>}
                        </div>
                      </div>
                    ) : (
                      <div className="kb-kg solo" key={g.id} style={{ animationDelay: `${n * 35}ms` }}>
                        <button type="button" className="kb-kg-h" onClick={() => sec(g.id)}>{g.label}<span>→</span></button>
                      </div>
                    ),
                  )}
                </div>
                <p className="kb-kgz-note">{t('Kategoriler kapbeni.com’daki güncel kategori ağacından alınır.')}</p>
              </>
            )}
          </KbScrollHint>
        </div>
      </div>
    </div>
  )
}
