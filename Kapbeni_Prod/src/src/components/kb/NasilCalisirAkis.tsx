// „Nasıl çalışır?“ mit den 4 Schritten aus Entwurf A (Burak 02.12.2026):
// Kimlik → İlan → Mesaj/Teklif → kendi aranızda anlaşın. Kap Beni ist nicht
// Partei des Verkaufs; die einzige Prüfung ist die T.C. kimlik no des Verkäufers.
// Die Schritte leuchten nacheinander auf, sobald der Block sichtbar wird.
// P10 (08.12.2026): Schritte pflegbar in Admin › İçerik › Ana Sayfa Metinleri (GET /api/duyurular → nasil,
// alle Sprachen). Die feste Liste unten bleibt Rückfall (ohne API bzw. vor dem Laden).
import { useEffect, useRef, useState } from 'react'
import { t } from '../../lib/dil'
import { useIcerik, metin } from '../../lib/icerik'

const SCHRITTE: [string, string, string][] = [
  ['ti-user-plus', 'Ücretsiz üye olur', 'E-posta, Google veya Apple ile birkaç saniyede hesap açar.'],
  ['ti-tag', 'İlanını verir', 'Satıcı ilanını yayınlar, Türkiye genelinde alıcılar görür.'],
  ['ti-message-circle', 'Mesajlaşın, teklif verin', 'Alıcı satıcıya yazar veya teklif verir, fiyatta anlaşırsınız.'],
  ['ti-circle-check', 'Kendi aranızda anlaşın', 'Ödeme ve teslimatı alıcı ile satıcı belirler. Kap Beni satışa taraf değildir.'],
]

export default function NasilCalisirAkis() {
  const ref = useRef<HTMLDivElement>(null)
  const [i, setI] = useState(-1)
  const { nasil } = useIcerik()
  const schritte: [string, string, string][] = nasil
    ? nasil.map((x) => [x.ikon, metin(x.baslik), metin(x.metin)])
    : SCHRITTE.map(([ic, h, p]) => [ic, t(h), t(p)])
  const anzahl = schritte.length
  // Desktop-Spalten nach Schrittzahl (08.12.2026): 1–5 in einer Reihe, 6 → 3×2, sonst 4 bzw. 3,
  // damit keine halb leere letzte Reihe entsteht. Handy: 2 Spalten, ein einzelner letzter Schritt volle Breite (kb.css).
  const spalten = anzahl <= 5 ? Math.max(1, anzahl) : anzahl % 4 === 0 ? 4 : anzahl % 3 === 0 ? 3 : 4

  // Intervall liest die aktuelle Zahl der Schritte (kann sich nach dem Laden ändern)
  const anzRef = useRef(anzahl)
  anzRef.current = anzahl
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let iv: number | undefined
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        setI(0)
        iv = window.setInterval(() => setI((x) => (x + 1) % anzRef.current), 1800)
        io.disconnect()
      }
    }, { threshold: 0.3 })
    io.observe(el)
    return () => { io.disconnect(); if (iv) window.clearInterval(iv) }
  }, [])

  return (
    <div ref={ref}>
      <div className="kb-flow" style={{ ['--kb-flow-n' as string]: spalten }}>
        {schritte.map(([ic, h, p], k) => (
          <div key={k} className={k === i % anzahl ? 'act' : ''}>
            <div className="ico"><i className={`ti ${ic}`} /></div>
            <h4>{h}</h4>
            <p>{p}</p>
          </div>
        ))}
      </div>
      <div className="kb-flowbar"><i style={{ width: `${(((i % anzahl) + 1) / anzahl) * 100}%` }} /></div>
    </div>
  )
}
