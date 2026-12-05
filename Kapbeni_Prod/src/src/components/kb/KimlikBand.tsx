// Startseiten-Band „Kimin sattığını bil, öyle kap.“ (Sammelliste 2, Punkt 20, Vorlage entwurf-a-kimlik.html).
// Vier Schritte leuchten nacheinander, sobald das Band sichtbar ist. Link zur Seite #/kimlik-dogrulama.
import { useEffect, useRef, useState } from 'react'
import { IKON } from '../../pages/legal/KimlikDogrulama'
import '../../styles/kimlik-sayfa.css'

const ADIMLAR: [string, string][] = [[IKON.doc, 'Rıza'], [IKON.scan, 'Kartın arka yüzü'], [IKON.nfc, 'Çip, NFC'], [IKON.face, 'Yüz']]

export default function KimlikBand() {
  const ref = useRef<HTMLDivElement>(null)
  const [aktif, setAktif] = useState(-1)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let iv = 0
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        setAktif(0); iv = window.setInterval(() => setAktif((k) => (k + 1) % ADIMLAR.length), 1500); io.disconnect()
      }
    }, { threshold: 0.3 })
    io.observe(el)
    return () => { io.disconnect(); clearInterval(iv) }
  }, [])
  return (
    <div className="kb-kd">
      <div className="band" ref={ref} data-testid="kimlik-band">
        <div><h2>Kimin sattığını bil, öyle kap.</h2><p>Kap Beni’de satıcının kimliği çipten okunur ve yüzüyle eşleştirilir.</p></div>
        <div className="bst">
          {ADIMLAR.map(([ic, t], k) => (
            <div key={t} className={k === aktif ? 'act' : ''}><span className="ic" dangerouslySetInnerHTML={{ __html: ic }} />{t}</div>
          ))}
        </div>
        <a className="kb-btn kb-btn-white" href="#/kimlik-dogrulama">Nasıl çalışır?</a>
        <p className="fine">Kap Beni yalnızca kimliği doğrular; alım-satımın tarafı değildir.</p>
      </div>
    </div>
  )
}
