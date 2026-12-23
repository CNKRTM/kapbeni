// Bewertungslasche von security.compendus.com: rechts in der Mitte auf jeder Seite der Website (Burak 23.12.2026).
// Zu: 54 px sichtbar. Auf geht sie mit Maus, Tastatur oder erstem Antippen; Klick bzw. zweites Antippen öffnet die Bewertungen.
// Der iframe bekommt nie Zeigerereignisse: Chrome gibt sie sonst an den fremden Rahmen, :hover käme hier nicht an. Darüber liegt ein eigener Link.
// Nur mit gesetzter siegel_public_id, nicht in der App. Der Inhalt (Sterne oder „noch keine Bewertung“) kommt vom Dienst.
import { useEffect, useRef, useState } from 'react'
import { ve } from '../api'
import { IST_APP } from '../lib/app'
import { aktifDil, t } from '../lib/dil'

export default function SiegelLasche() {
  const [id, setId] = useState('')
  const [acik, setAcik] = useState(false)
  const kutu = useRef<HTMLDivElement>(null)
  const nurOeffnen = useRef(false)   // erstes Antippen: nur aufklappen, dem Link noch nicht folgen
  useEffect(() => {
    if (IST_APP) return
    ve.get<{ siegel?: { publicId?: string } }>('/auth/yapilandirma').then((d) => setId(d?.siegel?.publicId || '')).catch(() => {})
  }, [])
  useEffect(() => {
    if (!acik) return
    const zu = (e: PointerEvent) => { if (!kutu.current?.contains(e.target as Node)) setAcik(false) }
    document.addEventListener('pointerdown', zu)
    return () => document.removeEventListener('pointerdown', zu)
  }, [acik])
  if (!id) return null
  const dil = ['de', 'en'].includes(aktifDil()) ? aktifDil() : 'tr'
  const adres = `https://security.compendus.com/trusted-security/${encodeURIComponent(id)}`
  return (
    <div ref={kutu} className={`kb-lasche${acik ? ' acik' : ''}`} data-testid="siegel-lasche" dir="ltr" onMouseLeave={() => setAcik(false)}>
      <iframe title="Compendus Trusted" referrerPolicy="strict-origin-when-cross-origin" scrolling="no" tabIndex={-1} aria-hidden="true"
        src={`${adres}/lasche?lang=${dil}`} />
      <a href={`https://security.compendus.com/${dil}/trusted-security/${encodeURIComponent(id)}#bewertungen`} target="_blank" rel="noopener"
        aria-label={`${t('Müşteri değerlendirmeleri')} (Compendus)`}
        onPointerDown={(e) => { nurOeffnen.current = e.pointerType !== 'mouse' && !acik }}
        onClick={(e) => { if (nurOeffnen.current) { e.preventDefault(); setAcik(true) } nurOeffnen.current = false }} />
    </div>
  )
}
