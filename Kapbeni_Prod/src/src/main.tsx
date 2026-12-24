// Ganz zuerst: /kvkk → #/kvkk, unbekannte Pfade → 404-Ansicht (vor allen Modulen, die den Hash lesen)
import './lib/pfadAdresse'
// Zuerst: registriert den popstate-Waechter fuer Fenster (Auftragssammlung K)
import { startNachOverlayBereinigung } from './lib/geriTusu'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
// Design-Grundlage Entwurf A (UI A Stufe 1) — nach Tailwind laden, damit Preflight die kb-Klassen nicht überschreibt
import './styles/kb.css'
import { AuthProvider } from './context/AuthContext'
import App from './App'
// Cookie-Banner liegt ausserhalb von App: erscheint auf jeder Ansicht, auch auf Rechtsseiten
import CerezBanner from './components/CerezBanner'
import SiegelLasche from './components/SiegelLasche'
// Android-App (Capacitor): Adressen auf kapbeni.com, Header, html.kb-app, Tastatur – vor dem ersten Render
import { appBaslat } from './lib/app'
// Paket D1 (P20): App-Nutzung und Absturzmeldungen (nur in der App)
import { izlemeBaslat } from './lib/uygulamaIzleme'
// Fix 27 (Punkt 3): Tipp auf eine Push sofort beim Start abholen (Kaltstart), unabhängig von Login und Token
import { pushTipDinle } from './lib/push'
// Mehrsprachigkeit: Sprache wählen und Sprachdateien laden, bevor gerendert wird (lib/dil.ts)
import { dilYukle, DIL_DEGISTI } from './lib/dil'
import { paketHazirBildir } from './lib/appPaket'

appBaslat()
izlemeBaslat()
pushTipDinle().catch(() => {})

// Scrollposition stellt App.tsx je History-Station selbst wieder her.
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'

// Sammelliste 4 (P19): Sprachwechsel ohne Neuladen. Nach dilSec() wird die App mit neuem Schlüssel neu
// aufgebaut – so sind auch Texte, die Komponenten einmalig berechnet/zwischengespeichert haben, sofort übersetzt.
// Die Anmeldung (AuthProvider) bleibt erhalten, die Seite kommt aus der Adresse (#/…) zurück.
function DilKoku() {
  const [surum, setSurum] = useState(0)
  useEffect(() => {
    const f = () => setSurum((n) => n + 1)
    window.addEventListener(DIL_DEGISTI, f)
    return () => window.removeEventListener(DIL_DEGISTI, f)
  }, [])
  return (
    <div key={surum} style={{ display: 'contents' }}>
      <App />
      <SiegelLasche />
      <CerezBanner />
    </div>
  )
}

dilYukle().catch(() => {}).finally(() => startNachOverlayBereinigung(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <DilKoku />
    </AuthProvider>
  </StrictMode>,
)))
paketHazirBildir()
