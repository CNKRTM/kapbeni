// ════════════════════════════════════════════════════════════════════════════
//  Kundennummer und Abzeichen "Eylül 2026'dan beri üye" (Auftragssammlung L).
//  Chip in der Form der bestehenden Abzeichen (rounded-full, text-xs, bold),
//  neutral grau, damit es neben "Onaylı Satıcı" (gruen) nicht konkurriert.
// ════════════════════════════════════════════════════════════════════════════
import { uyelikMetni } from '../lib/dogrula'
import { t, aktifDil, yerel } from '../lib/dil'

// Türkisch mit Vokalharmonie aus lib/dogrula, andere Sprachen über t() mit lokalem Monatsnamen
function uyelikYazi(tarih?: string | null): string | null {
  if (aktifDil() === 'tr') return uyelikMetni(tarih)
  if (!tarih) return null
  const d = new Date(tarih)
  if (isNaN(d.getTime())) return null
  return t('{ay} {yil} tarihinden beri üye', { ay: d.toLocaleDateString(yerel(), { month: 'long' }), yil: d.getFullYear() })
}

export function UyelikChip({ tarih, className = '' }: { tarih?: string | null; className?: string }) {
  const metin = uyelikYazi(tarih)
  if (!metin) return null
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-200 ${className}`}>
      <i className="ti ti-calendar-check" style={{ fontSize: 13 }} />
      {metin}
    </span>
  )
}

export function MusteriNo({ no, className = '' }: { no?: string | null; className?: string }) {
  if (!no) return null
  return (
    <span className={`text-xs text-gray-500 ${className}`}>
      {t('Müşteri No:')} <bdi dir="ltr" className="font-mono font-semibold text-gray-700">{no}</bdi>
    </span>
  )
}
