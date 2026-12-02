// ════════════════════════════════════════════════════════════════════════════
//  Sterne und Bewertungs-Zusammenfassung (Stufe G1, 09, 02.12.2026).
//  Zahlen kommen nur aus der API (users.*_puan_*); ohne Bewertung wird nichts gezeigt.
// ════════════════════════════════════════════════════════════════════════════
export const puanText = (n: number) => n.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Fünf Sterne (gerundet). */
export function Yildizlar({ puan, boyut }: { puan: number; boyut?: number }) {
  return (
    <span className="kb-hs-stars" aria-label={`5 üzerinden ${puanText(puan)}`} style={boyut ? { fontSize: boyut } : undefined}>
      {Array.from({ length: 5 }, (_, j) => <i key={j} className={`ti ti-star-filled${j < Math.round(puan) ? '' : ' off'}`} style={boyut ? { fontSize: boyut } : undefined} />)}
    </span>
  )
}

/** Kompakt: ★ 4,6 (12) — für Karten und Satıcı-Kasten. */
export function PuanKisa({ ort, say, etiket }: { ort?: number; say?: number; etiket?: string }) {
  if (!say || !ort) return null
  return (
    <span className="kb-puan" title={`${etiket ? etiket + ': ' : ''}${puanText(ort)} / 5 · ${say} değerlendirme`}>
      <i className="ti ti-star-filled" />{puanText(ort)}<small>({say})</small>
    </span>
  )
}

/** Zeile „Satıcı olarak ★ 4,6 · 12 değerlendirme“ / „Alıcı olarak …“ (nur Rollen mit ≥ 1 Bewertung). */
export function PuanRoller({ puan }: { puan?: { satici?: { ort: number; say: number }; alici?: { ort: number; say: number } } }) {
  const r = [['satici', 'Satıcı olarak'], ['alici', 'Alıcı olarak']] as const
  const sicht = r.filter(([k]) => (puan?.[k]?.say || 0) > 0)
  if (!sicht.length) return <span className="kb-puan-rol bos">Henüz değerlendirme yok</span>
  return (
    <>
      {sicht.map(([k, l]) => (
        <span key={k} className="kb-puan-rol">
          {l} <Yildizlar puan={puan![k]!.ort} /> <b>{puanText(puan![k]!.ort)}</b> · {puan![k]!.say} değerlendirme
        </span>
      ))}
    </>
  )
}
