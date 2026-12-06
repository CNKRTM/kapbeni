// Zuerst: registriert den popstate-Waechter fuer Fenster (Auftragssammlung K)
import { startNachOverlayBereinigung } from './lib/geriTusu'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
// Design-Grundlage Entwurf A (UI A Stufe 1) — nach Tailwind laden, damit Preflight die kb-Klassen nicht überschreibt
import './styles/kb.css'
import { AuthProvider } from './context/AuthContext'
import App from './App'
// Cookie-Banner liegt ausserhalb von App: erscheint auf jeder Ansicht, auch auf Rechtsseiten
import CerezBanner from './components/CerezBanner'
// Android-App (Capacitor): Adressen auf kapbeni.com, Header, html.kb-app, Tastatur – vor dem ersten Render
import { appBaslat } from './lib/app'
// Mehrsprachigkeit: Sprache wählen und Sprachdateien laden, bevor gerendert wird (lib/dil.ts)
import { dilYukle } from './lib/dil'

appBaslat()

// Scrollposition stellt App.tsx je History-Station selbst wieder her.
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'

dilYukle().catch(() => {}).finally(() => startNachOverlayBereinigung(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
      <CerezBanner />
    </AuthProvider>
  </StrictMode>,
)))
