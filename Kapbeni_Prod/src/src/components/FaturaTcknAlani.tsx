// ════════════════════════════════════════════════════════════════════════════
//  Paket 26-G / K4 (08.12.2026): Feld „T.C. kimlik no / YKN“ für die e-Arşiv-Rechnung.
//  Erscheint nur bei Bireysel-Käufern, wenn der Betrag nach Kupon (KDV dahil) die Grenze aus
//  GET /odeme/config (tckn_grenze, Admin → Sistem Ayarları → Fatura) erreicht.
//  Die Nummer wird nicht gespeichert; der Server prüft Prüfziffer und Abgleich mit der Kimlik
//  (HMAC) und reicht sie nur an das Gateway weiter. Vorbelegen geht nicht (nur Maske bekannt).
// ════════════════════════════════════════════════════════════════════════════
import { t } from '../lib/dil'
import { tcknGecerli } from '../lib/dogrula'

interface Props {
  wert: string
  onChange: (v: string) => void
  grenze: number | null | undefined
  maske?: string | null
  fehler?: boolean
  para: (n: number) => string
  id?: string
}

/** Ist das Feld nötig? (Bireysel, Grenze bekannt, Betrag ≥ Grenze) */
export function tcknNoetig(kurumsal: boolean, betrag: number, grenze: number | null | undefined): boolean {
  return !kurumsal && !!grenze && grenze > 0 && Number(betrag) >= grenze
}

export default function FaturaTcknAlani({ wert, onChange, grenze, maske, fehler, para, id = 'ft-tckn' }: Props) {
  const v = String(wert || '')
  const formatFalsch = v.length === 11 && !tcknGecerli(v)
  const rot = fehler || formatFalsch
  return (
    <div className={`kb-f${rot ? ' bad' : ''}`}>
      <label htmlFor={id}>{t('T.C. kimlik no / YKN (fatura için)')}<span className="req">*</span></label>
      <input id={id} className="kb-inp" inputMode="numeric" autoComplete="off" dir="ltr" maxLength={11}
        style={rot ? { borderColor: 'var(--red)' } : undefined}
        value={v} placeholder="•••••••••••"
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 11))} />
      <p className="kb-f-hint">
        {t('{tutar} ve üzeri faturalarda T.C. kimlik no / YKN zorunludur. Numara saklanmaz, yalnızca fatura için kullanılır.', { tutar: para(Number(grenze || 0)) })}
        {maske ? <> {t('Kimlik doğrulamandaki numara: {maske}', { maske })}</> : null}
      </p>
      {formatFalsch && <p className="kb-f-err" role="alert">{t('T.C. kimlik no / YKN geçerli değil.')}</p>}
    </div>
  )
}
