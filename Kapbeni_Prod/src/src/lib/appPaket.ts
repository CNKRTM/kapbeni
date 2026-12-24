// Selbst-Aktualisierung der App-Oberfläche (24.12.2026). Die native Seite (PaketDeposu) lädt signierte Pakete und startet sie
// beim nächsten Öffnen. Meldet die neue Oberfläche nicht „hazir“, springt die App von selbst auf die vorige Fassung zurück.
import { registerPlugin } from '@capacitor/core'
import { IST_APP } from './app'

const KapBeniPaket = registerPlugin<{ hazir(): Promise<void> }>('KapBeniPaket')

/** Nach dem ersten Render: steht wirklich etwas auf dem Bildschirm, gilt die Fassung als gut. */
export function paketHazirBildir(): void {
  if (!IST_APP || !window.Capacitor?.isPluginAvailable?.('KapBeniPaket')) return
  let n = 0
  const pruefen = () => {
    const kok = document.getElementById('root')
    if (kok && kok.querySelector('button,a') && (kok.textContent || '').trim().length > 40) KapBeniPaket.hazir().catch(() => {})
    else if (++n < 20) setTimeout(pruefen, 1000)
  }
  setTimeout(pruefen, 2500)
}
