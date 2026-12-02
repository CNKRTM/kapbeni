// „Nasıl çalışır?“ mit den 4 Schritten aus Entwurf A (Burak 02.12.2026):
// Kimlik → İlan → Mesaj/Teklif → kendi aranızda anlaşın. Kap Beni ist nicht
// Partei des Verkaufs; die einzige Prüfung ist die T.C. kimlik no des Verkäufers.
// Die Schritte leuchten nacheinander auf, sobald der Block sichtbar wird.
import { useEffect, useRef, useState } from 'react'

const SCHRITTE: [string, string, string][] = [
  ['ti-id', 'Satıcı kimliğini doğrular', 'Satıcı ilan vermeden önce T.C. kimlik numarasını girer, numara kontrol edilir.'],
  ['ti-tag', 'İlanını verir', 'Doğrulanan satıcı ilanını yayınlar, Türkiye genelinde alıcılar görür.'],
  ['ti-message-circle', 'Mesajlaşın, teklif verin', 'Alıcı satıcıya yazar veya teklif verir, fiyatta anlaşırsınız.'],
  ['ti-circle-check', 'Kendi aranızda anlaşın', 'Ödeme ve teslimatı alıcı ile satıcı belirler. Kap Beni satışa taraf değildir.'],
]

export default function NasilCalisirAkis() {
  const ref = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(-1)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let t: number | undefined
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        setI(0)
        t = window.setInterval(() => setI((x) => (x + 1) % SCHRITTE.length), 1800)
        io.disconnect()
      }
    }, { threshold: 0.3 })
    io.observe(el)
    return () => { io.disconnect(); if (t) window.clearInterval(t) }
  }, [])

  return (
    <div ref={ref}>
      <div className="kb-flow">
        {SCHRITTE.map(([ic, h, p], k) => (
          <div key={h} className={k === i ? 'act' : ''}>
            <div className="ico"><i className={`ti ${ic}`} /></div>
            <h4>{h}</h4>
            <p>{p}</p>
          </div>
        ))}
      </div>
      <div className="kb-flowbar"><i style={{ width: `${((i + 1) / SCHRITTE.length) * 100}%` }} /></div>
    </div>
  )
}
