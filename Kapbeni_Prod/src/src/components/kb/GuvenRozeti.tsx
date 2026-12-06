// ════════════════════════════════════════════════════════════════════════════
//  Güven rozeti (Stufe G2/G3, 09, 02.12.2026): grünes Häkchen neben dem Satıcı-Namen.
//  Ehrliche Stufen – „doğrulandı“ nur bei echter Prüfung (tc_dogrulama_durumu='dogrulandi'):
//   1. Kayıtlı satıcı   – Kurumsal mit vollständigen Pflichtangaben (Format geprüft, keine Behördenabfrage)
//   2. Kimliği Doğrulanmış Satıcı – Chip + Lebendprüfung + Gesicht in der App bestanden, T.C. passt (Sammelliste 2)
//   3. T.C. kimlik girildi    – nur Prüfziffer, neutral grau statt grün
//  Tooltip „Üyelik tarihi: …“ bei Hover, Tastaturfokus und Tippen (Tap schaltet .auf).
//  Dazu „Yeni üye“ in den ersten 30 Tagen.
//  Der Tooltip wird vor dem Zeigen in den sichtbaren Bereich geschoben (375 px: kein Überlauf).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t, aktifDil, yerel } from '../../lib/dil'

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
export const uyelikTarihi = (ts?: string | null) => {
  if (!ts) return null
  const d = new Date(ts)
  if (isNaN(d.getTime())) return null
  // Andere Sprachen: Datum im Format der Sprache
  if (aktifDil() !== 'tr') return d.toLocaleDateString(yerel(), { day: 'numeric', month: 'long', year: 'numeric' })
  return `${d.getDate()} ${AYLAR[d.getMonth()]} ${d.getFullYear()}`
}
export const yeniUyeMi = (ts?: string | null) => !!ts && Date.now() - new Date(ts).getTime() < 30 * 86400000

type Props = { kayitliSatici?: boolean; tcDurumu?: string | null; kayitTarihi?: string | null }

export default function GuvenRozeti({ kayitliSatici, tcDurumu, kayitTarihi }: Props) {
  const [auf, setAuf] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const [tipX, setTipX] = useState(0)
  // Tooltip waagerecht im Fenster halten (8 px Rand)
  const ausrichten = () => {
    const b = ref.current, tip = b?.querySelector('.tip') as HTMLElement | null
    if (!b || !tip) return
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, vw = document.documentElement.clientWidth
    setTipX(Math.max(8 - r.left, Math.min(0, vw - 8 - w - r.left)))
  }
  // E-Fix: auch der unsichtbare Tooltip (visibility:hidden) belegt Layout-Breite – stand er rechts über
  // den Rand, wurde das Handy-Layout 414 statt 375 px breit (Seite herausgezoomt, Footer-Leiste verschoben).
  // Deshalb schon beim Einhängen und bei Größenänderung ausrichten, nicht erst beim Zeigen.
  useEffect(() => {
    ausrichten()
    addEventListener('resize', ausrichten)
    return () => removeEventListener('resize', ausrichten)
  }, [kayitliSatici, tcDurumu, kayitTarihi])
  // Tippen außerhalb schließt den Tooltip wieder
  useEffect(() => {
    if (!auf) return
    const zu = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setAuf(false) }
    document.addEventListener('pointerdown', zu)
    return () => document.removeEventListener('pointerdown', zu)
  }, [auf])

  const stufe = kayitliSatici ? 'kayitli' : tcDurumu === 'dogrulandi' ? 'tc' : tcDurumu === 'bekliyor' ? 'girildi' : null
  const tarih = uyelikTarihi(kayitTarihi)
  const yeni = yeniUyeMi(kayitTarihi)
  if (!stufe && !yeni) return null
  const text = stufe === 'kayitli' ? 'Kayıtlı satıcı' : stufe === 'tc' ? 'Kimliği Doğrulanmış Satıcı' : 'T.C. kimlik girildi'
  const erklaerung = stufe === 'kayitli'
    ? 'Zorunlu ticari bilgilerini (unvan, vergi no, sicil, adres, iletişim, yetkili) eksiksiz girdi. Bilgiler biçim olarak kontrol edilir; resmî kayıtlarla eşleştirme yapılmaz.'
    : stufe === 'tc' ? 'Kimlik kartının çipi Kap Beni uygulamasıyla okundu ve yüzü çipteki fotoğrafla eşleşti. Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.'
    : 'T.C. kimlik numarasını girdi; kontrol haneleri geçerli. Resmî kayıtla eşleştirme henüz yapılmadı.'
  return (
    <>
      {stufe && (
        <button ref={ref} type="button" className={`kb-rozet${stufe === 'girildi' ? ' neutral' : ''}${auf ? ' auf' : ''}`}
          aria-expanded={auf} onPointerEnter={ausrichten} onFocus={ausrichten}
          onClick={(e) => { e.stopPropagation(); ausrichten(); setAuf(!auf) }}>
          <i className={`ti ${stufe === 'girildi' ? 'ti-id' : 'ti-circle-check-filled'}`} aria-hidden="true" />{t(text)}
          <span className="tip" role="tooltip" style={{ left: tipX }}>
            {tarih ? t('Üyelik tarihi: {tarih}', { tarih }) : t('Üyelik tarihi bilinmiyor')}
            <small>{t(erklaerung)}</small>
          </span>
        </button>
      )}
      {yeni && <span className="kb-yeniuye" title={tarih ? t('Üyelik tarihi: {tarih}', { tarih }) : undefined}><i className="ti ti-sparkles" aria-hidden="true" />{t('Yeni üye')}</span>}
    </>
  )
}
