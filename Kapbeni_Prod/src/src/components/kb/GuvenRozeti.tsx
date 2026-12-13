// ════════════════════════════════════════════════════════════════════════════
//  Güven rozeti (Stufe G2/G3, 09, 02.12.2026): grünes Häkchen neben dem Satıcı-Namen.
//  Ehrliche Stufen – „doğrulandı“ nur bei echter Prüfung (tc_dogrulama_durumu='dogrulandi'):
//   1. Kayıtlı satıcı   – Kurumsal mit vollständigen Pflichtangaben (Format geprüft, keine Behördenabfrage)
//   2. Kimliği Doğrulanmış Satıcı – Chip + Lebendprüfung + Gesicht in der App bestanden, T.C. passt (Sammelliste 2)
//   (3. „T.C. kimlik girildi“ seit Paket A entfallen)
//  Tooltip „Üyelik tarihi: …“ bei Hover, Tastaturfokus und Tippen (Tap schaltet .auf).
//  Fix 16 (Burak 11.12.2026): Kurumsal + Kayıtlı + Kimlik 'dogrulandi' → EIN Block „Kimliği ve kayıtları (…)
//  kurumsal satıcı“ (statt der Chips „Kurumsal satıcı“ + „Kayıtlı satıcı“). Einzelverkäufer unverändert.
//  Fix 23 (13.12.2026): Text ehrlich „Kimliği doğrulanmış kurumsal satıcı“ – geprüft wird nur die Kimlik (Chip + Gesicht),
//  die VKN nur per Prüfziffer, kein Abgleich mit GİB/Handelsregister. Daher kein Hinweis auf geprüfte Register mehr.
//  Dazu „Yeni üye“ in den ersten 30 Tagen.
//  Der Tooltip wird vor dem Zeigen in den sichtbaren Bereich geschoben (375 px: kein Überlauf).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { t, yerel } from '../../lib/dil'

export const uyelikTarihi = (ts?: string | null) => {
  if (!ts) return null
  const d = new Date(ts)
  if (isNaN(d.getTime())) return null
  // P6: Monatsnamen in allen Sprachen über Intl (tr-TR ergibt „7 Aralık 2026“ wie vorher)
  return d.toLocaleDateString(yerel(), { day: 'numeric', month: 'long', year: 'numeric' })
}
export const yeniUyeMi = (ts?: string | null) => !!ts && Date.now() - new Date(ts).getTime() < 30 * 86400000

type Props = { kayitliSatici?: boolean; tcDurumu?: string | null; kayitTarihi?: string | null; kurumsal?: boolean }

/** Fix 16: ein gemeinsamer Block für geprüfte Geschäftskunden (Kimlik geprüft + Pflichtangaben vollständig).
 *  Der Trigger kayitli_satici setzt „Kayıtlı“ ohnehin nur mit geprüfter Kimlik; hier werden beide Bedingungen geprüft. */
export const kurumsalDogrulandi = (kurumsal?: boolean, kayitliSatici?: boolean, tcDurumu?: string | null) =>
  !!kurumsal && !!kayitliSatici && tcDurumu === 'dogrulandi'

export default function GuvenRozeti({ kayitliSatici, tcDurumu, kayitTarihi, kurumsal }: Props) {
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

  // Paket A (P14, 06.12.2026): Stufe „T.C. kimlik girildi“ entfällt – die T.C. wird nicht mehr eingegeben,
  // nur die Chip-Prüfung in der App zählt.
  const stufe: 'kurumsal' | 'kayitli' | 'tc' | null = kurumsalDogrulandi(kurumsal, kayitliSatici, tcDurumu) ? 'kurumsal'
    : kayitliSatici ? 'kayitli' : tcDurumu === 'dogrulandi' ? 'tc' : null
  const tarih = uyelikTarihi(kayitTarihi)
  const yeni = yeniUyeMi(kayitTarihi)
  if (!stufe && !yeni) return null
  const text = stufe === 'kurumsal' ? t('Kimliği doğrulanmış kurumsal satıcı') : stufe === 'kayitli' ? t('Kayıtlı satıcı') : t('Kimliği Doğrulanmış Satıcı')
  const erklaerung = stufe === 'kurumsal'
    ? t('Yetkili kişinin kimlik kartı çipi Kap Beni uygulamasıyla okundu ve yüzü eşleşti. Zorunlu ticari bilgiler eksiksiz girildi; vergi numarası yalnızca kontrol hanesiyle denetlenir, resmî kayıtlarla eşleştirilmez. Kap Beni alım-satımın tarafı değildir.')
    : stufe === 'kayitli'
    ? t('Zorunlu ticari bilgilerini (unvan, vergi no, sicil, adres, iletişim, yetkili) eksiksiz girdi. Bilgiler biçim olarak kontrol edilir; resmî kayıtlarla eşleştirme yapılmaz.')
    : t('Kimlik kartının çipi Kap Beni uygulamasıyla okundu ve yüzü çipteki fotoğrafla eşleşti. Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.')
  return (
    <>
      {stufe && (
        <button ref={ref} type="button" className={`kb-rozet${stufe === 'kurumsal' ? ' kur' : ''}${auf ? ' auf' : ''}`} data-testid={stufe === 'kurumsal' ? 'rozet-kurumsal-dogrulandi' : undefined}
          aria-expanded={auf} onPointerEnter={ausrichten} onFocus={ausrichten}
          onClick={(e) => { e.stopPropagation(); ausrichten(); setAuf(!auf) }}>
          <i className="ti ti-circle-check-filled" aria-hidden="true" />{text}
          <span className="tip" role="tooltip" style={{ left: tipX }}>
            {tarih ? t('Üyelik tarihi: {tarih}', { tarih }) : t('Üyelik tarihi bilinmiyor')}
            <small>{erklaerung}</small>
          </span>
        </button>
      )}
      {yeni && <span className="kb-yeniuye" title={tarih ? t('Üyelik tarihi: {tarih}', { tarih }) : undefined}><i className="ti ti-sparkles" aria-hidden="true" />{t('Yeni üye')}</span>}
    </>
  )
}
