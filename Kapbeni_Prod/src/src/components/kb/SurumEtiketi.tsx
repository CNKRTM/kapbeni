// Fix 3 (Punkt 5): Versionsanzeige. In der App stand nur „v1.107.0“ (Web-Version der Oberfläche).
// Jetzt in der App „App 0.11.0 (39) · Web 1.108.0“ (App-Version nativ aus App.getInfo(), sonst Build-Variable),
// im Browser weiter „v1.108.0“.
import { useEffect, useState } from 'react'
import { appSurum, type AppSurum } from '../../lib/cihaz'
import { IST_APP } from '../../lib/app'
import { t, rtl } from '../../lib/dil'
import { ltrIsole } from '../../lib/bidi'
import { umbruchSchutz, VERSION_RE } from './KeinUmbruch'

/** Text der Versionsanzeige (synchron nutzbar, sobald die App-Version geladen ist). */
export function surumMetni(s: AppSurum | null): string {
  if (!IST_APP || !s || s.kaynak === 'web') return `v${__APP_VERSION__}`
  const app = `${s.surum}${s.kod != null ? ` (${s.kod})` : ''}`
  // Nachtrag Handy-Test: nur die Versionen als LTR isolieren, der Satz selbst folgt der Oberflächenrichtung
  // (vorher stand alles in <bdi dir="ltr"> → in AR „الويب 1.108.0 · testhost (39)– التطبيق 0.11.0“)
  return t('Uygulama {app} · Web {web}', { app: ltrIsole(app, rtl()), web: ltrIsole(__APP_VERSION__, rtl()) })
}

export function useAppSurum(): AppSurum | null {
  const [s, setS] = useState<AppSurum | null>(null)
  useEffect(() => { if (IST_APP) appSurum().then(setS).catch(() => {}) }, [])
  return s
}

export default function SurumEtiketi({ className }: { className?: string }) {
  const s = useAppSurum()
  // Fix 5 (Punkt 4): Versionsangaben („0.12.1-testhost (41)“) nie am Bindestrich/Leerzeichen umbrechen
  return <bdi className={className} data-testid="surum-etiketi">{umbruchSchutz(surumMetni(s), VERSION_RE)}</bdi>
}
