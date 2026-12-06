// „Nasıl çalışır?“ mit den 4 Schritten aus Entwurf A (Burak 02.12.2026):
// Kimlik → İlan → Mesaj/Teklif → kendi aranızda anlaşın. Kap Beni ist nicht
// Partei des Verkaufs; die einzige Prüfung ist die T.C. kimlik no des Verkäufers.
// Die Schritte leuchten nacheinander auf, sobald der Block sichtbar wird.
import { useEffect, useRef, useState } from 'react'
import { t } from '../../lib/dil'

const SCHRITTE: [string, string, string][] = [
  ['ti-user-plus', 'Ücretsiz üye olur', 'E-posta, Google veya Apple ile birkaç saniyede hesap açar.'],
  ['ti-tag', 'İlanını verir', 'Satıcı ilanını yayınlar, Türkiye genelinde alıcılar görür.'],
  ['ti-message-circle', 'Mesajlaşın, teklif verin', 'Alıcı satıcıya yazar veya teklif verir, fiyatta anlaşırsınız.'],
  ['ti-circle-check', 'Kendi aranızda anlaşın', 'Ödeme ve teslimatı alıcı ile satıcı belirler. Kap Beni satışa taraf değildir.'],
]

export default function NasilCalisirAkis() {
  const ref = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(-1)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let iv: number | undefined
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        setI(0)
        iv = window.setInterval(() => setI((x) => (x + 1) % SCHRITTE.length), 1800)
        io.disconnect()
      }
    }, { threshold: 0.3 })
    io.observe(el)
    return () => { io.disconnect(); if (iv) window.clearInterval(iv) }
  }, [])

  return (
    <div ref={ref}>
      <div className="kb-flow">
        {SCHRITTE.map(([ic, h, p], k) => (
          <div key={h} className={k === i ? 'act' : ''}>
            <div className="ico"><i className={`ti ${ic}`} /></div>
            <h4>{t(h)}</h4>
            <p>{t(p)}</p>
          </div>
        ))}
      </div>
      <div className="kb-flowbar"><i style={{ width: `${((i + 1) / SCHRITTE.length) * 100}%` }} /></div>
    </div>
  )
}
