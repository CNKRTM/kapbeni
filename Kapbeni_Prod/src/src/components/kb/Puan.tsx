// ════════════════════════════════════════════════════════════════════════════
//  Sterne und Bewertungs-Zusammenfassung (Stufe G1, 09, 02.12.2026).
//  Zahlen kommen nur aus der API (users.*_puan_*); ohne Bewertung wird nichts gezeigt.
// ════════════════════════════════════════════════════════════════════════════
import { t, yerel } from '../../lib/dil'

export const puanText = (n: number) => n.toLocaleString(yerel(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Fünf Sterne (gerundet). */
export function Yildizlar({ puan, boyut }: { puan: number; boyut?: number }) {
  return (
    <span className="kb-hs-stars" aria-label={t('5 üzerinden {puan}', { puan: puanText(puan) })} style={boyut ? { fontSize: boyut } : undefined}>
      {Array.from({ length: 5 }, (_, j) => <i key={j} className={`ti ti-star-filled${j < Math.round(puan) ? '' : ' off'}`} style={boyut ? { fontSize: boyut } : undefined} />)}
    </span>
  )
}

/** Kompakt: ★ 4,6 (12) — für Karten und Satıcı-Kasten. */
export function PuanKisa({ ort, say, etiket }: { ort?: number; say?: number; etiket?: string }) {
  if (!say || !ort) return null
  return (
    <span className="kb-puan" title={`${etiket ? t(etiket) + ': ' : ''}${t('{puan} / 5 · {say} değerlendirme', { puan: puanText(ort), say })}`}>
      <i className="ti ti-star-filled" />{puanText(ort)}<small>({say})</small>
    </span>
  )
}

/** Zeile „Satıcı olarak ★ 4,6 · 12 değerlendirme“ / „Alıcı olarak …“ (nur Rollen mit ≥ 1 Bewertung). */
export function PuanRoller({ puan }: { puan?: { satici?: { ort: number; say: number }; alici?: { ort: number; say: number } } }) {
  const r = [['satici', 'Satıcı olarak'], ['alici', 'Alıcı olarak']] as const
  const sicht = r.filter(([k]) => (puan?.[k]?.say || 0) > 0)
  if (!sicht.length) return <span className="kb-puan-rol bos">{t('Henüz değerlendirme yok')}</span>
  return (
    <>
      {sicht.map(([k, l]) => (
        <span key={k} className="kb-puan-rol">
          {t(l)} <Yildizlar puan={puan![k]!.ort} /> <b>{puanText(puan![k]!.ort)}</b> · {t('{say} değerlendirme', { say: puan![k]!.say })}
        </span>
      ))}
    </>
  )
}
