// GO Burak 24.12.2026: Bewertungen über Kap Beni (Compendus Security) auf der Startseite zwischen App-Block und Fußbereich.
// Inhalt, Aussehen und Mindestzahl (4) steuert security.compendus.com; bis dahin bleibt die Stelle leer und ohne Lücke.
import { useEffect } from 'react'

const QUELLE = 'https://security.compendus.com/reviews/CS-E6FECABF/block.js'

export default function BewertungsBlock() {
  useEffect(() => {
    if (document.querySelector(`script[src="${QUELLE}"]`)) return
    const s = document.createElement('script')
    s.src = QUELLE; s.async = true
    document.body.appendChild(s)
  }, [])
  // Der Block hat innen 16 px Abstand; der äußere Rand gleicht das aus, damit die Karten bündig sind
  return <div style={{ margin: '0 -16px' }}><div data-compendus="reviews" /></div>
}
