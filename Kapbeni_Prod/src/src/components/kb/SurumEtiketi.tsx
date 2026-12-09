// Fix 3 (Punkt 5): Versionsanzeige. In der App stand nur „v1.107.0“ (Web-Version der Oberfläche).
// Jetzt in der App „App 0.11.0 (39) · Web 1.108.0“ (App-Version nativ aus App.getInfo(), sonst Build-Variable),
// im Browser weiter „v1.108.0“.
import { useEffect, useState } from 'react'
import { appSurum, type AppSurum } from '../../lib/cihaz'
import { IST_APP } from '../../lib/app'
import { t } from '../../lib/dil'

/** Text der Versionsanzeige (synchron nutzbar, sobald die App-Version geladen ist). */
export function surumMetni(s: AppSurum | null): string {
  if (!IST_APP || !s || s.kaynak === 'web') return `v${__APP_VERSION__}`
  const app = `${s.surum}${s.kod != null ? ` (${s.kod})` : ''}`
  return t('Uygulama {app} · Web {web}', { app, web: __APP_VERSION__ })
}

export function useAppSurum(): AppSurum | null {
  const [s, setS] = useState<AppSurum | null>(null)
  useEffect(() => { if (IST_APP) appSurum().then(setS).catch(() => {}) }, [])
  return s
}

export default function SurumEtiketi({ className }: { className?: string }) {
  const s = useAppSurum()
  return <bdi dir="ltr" className={className} data-testid="surum-etiketi">{surumMetni(s)}</bdi>
}
