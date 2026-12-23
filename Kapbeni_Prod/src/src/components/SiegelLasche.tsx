// Bewertungslasche von security.compendus.com: rechts in der Mitte auf jeder Seite der Website (Burak 23.12.2026).
// Zu: 54 px sichtbar. Auf geht sie mit Maus, Tastatur oder Antippen; ein Klick im offenen Zustand öffnet die Bewertungen.
// Nur mit gesetzter siegel_public_id, nicht in der App. Der Inhalt (Sterne oder „noch keine Bewertung“) kommt vom Dienst.
import { useEffect, useRef, useState } from 'react'
import { ve } from '../api'
import { IST_APP } from '../lib/app'
import { aktifDil } from '../lib/dil'

export default function SiegelLasche() {
  const [id, setId] = useState('')
  const [acik, setAcik] = useState(false)
  const kutu = useRef<HTMLDivElement>(null)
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
  return (
    <div ref={kutu} className={`kb-lasche${acik ? ' acik' : ''}`} data-testid="siegel-lasche" dir="ltr"
      onClick={() => setAcik(true)} onMouseLeave={() => setAcik(false)}>
      <iframe title="Compendus Trusted" referrerPolicy="strict-origin-when-cross-origin" scrolling="no"
        src={`https://security.compendus.com/trusted-security/${encodeURIComponent(id)}/lasche?lang=${dil}`} />
    </div>
  )
}
