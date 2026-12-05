// ════════════════════════════════════════════════════════════════════════════
//  Push in der App (Sammelliste 2, Punkt 19). Nutzt das native Capacitor-Plugin
//  „PushNotifications“ (@capacitor/push-notifications), sobald es in der App steckt.
//  Ohne Plugin (heute) lehnt registerPlugin jeden Aufruf ab: dann passiert nichts.
//  Zusätzlich nur, wenn der Server Push freigibt (/auth/yapilandirma → push.aktif,
//  d.h. FCM ist im Admin live und Burak hat das Firebase-Projekt eingetragen).
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'
import { ve } from '../api'
import { IST_APP } from './app'

type Abo = { remove: () => Promise<void> }
interface PushPlugin {
  requestPermissions(): Promise<{ receive: string }>
  register(): Promise<void>
  addListener(ev: 'registration', f: (t: { value: string }) => void): Promise<Abo>
  addListener(ev: 'pushNotificationActionPerformed', f: (a: { notification: { data?: Record<string, string> } }) => void): Promise<Abo>
  createChannel?(c: { id: string; name: string; importance: number }): Promise<void>
}
const PushNotifications = registerPlugin<PushPlugin>('PushNotifications')
let gestartet = false

/** Nach dem Login in der App einmal aufrufen. onLink öffnet die Konversation beim Tippen auf die Meldung. */
export async function pushBaslat(onLink: (link: string) => void) {
  if (!IST_APP || gestartet) return
  gestartet = true
  try {
    const cfg = await ve.get<{ push?: { aktif?: boolean } }>('/auth/yapilandirma')
    if (!cfg?.push?.aktif) { gestartet = false; return }
    const izin = await PushNotifications.requestPermissions()
    if (izin.receive !== 'granted') return
    await PushNotifications.createChannel?.({ id: 'mesajlar', name: 'Mesajlar', importance: 4 }).catch(() => {})
    await PushNotifications.addListener('registration', (t) => {
      ve.post('/bildirimler/push-cihaz', { token: t.value, platform: 'android' }).catch(() => {})
    })
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const l = a?.notification?.data?.link
      if (l) onLink(l)
    })
    await PushNotifications.register()
  } catch {
    // Plugin fehlt oder Firebase nicht eingerichtet: still bleiben
  }
}
