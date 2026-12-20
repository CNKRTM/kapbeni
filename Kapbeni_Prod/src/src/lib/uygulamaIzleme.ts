// ════════════════════════════════════════════════════════════════════════════
//  App-Nutzung und Absturzmeldungen (Paket D1, Sammelliste 4 P20, Muster Cankartım, 07.12.2026).
//
//  Nur in der App (IST_APP):
//   - Ping beim Start und bei Rückkehr in den Vordergrund → POST /api/mobile/ping (installId, Version, Gerät)
//   - JS-Fehler (window.onerror, unhandledrejection) und Renderfehler (FehlerGrenze → hataBildir)
//     werden gesammelt (auch offline, localStorage, max. 50) und gebündelt an /api/mobile/crash geschickt.
//  Nicht gesendet: Konto, Name, Telefon, Inhalte. Der Server maskiert zusätzlich E-Mail und lange Ziffern.
//  Native Abstürze (Kotlin) meldet Paket D2 über dieselbe Schnittstelle (kind 'js_fatal'/'abbruch').
// ════════════════════════════════════════════════════════════════════════════
import { IST_APP, API_BASE } from './app'
import { appSurum, cihazBilgi, installId, platform } from './cihaz'
import { aktifDil } from './dil'

const KUYRUK = 'kb_hata_kuyrugu'
type Kind = 'render' | 'js' | 'js_fatal' | 'abbruch'
interface Rapor {
  id: string; kind: Kind; fatal: boolean; message: string; stack?: string; componentStack?: string; screen: string; ts: number
  appVersion?: string; versionCode?: number | null; build: 'staging' | 'prod'; platform: string; osVersion?: string
  brand?: string; manufacturer?: string; model?: string; lang: string; installId: string; count: number
}

const ekran = () => { try { return (window.location.hash || '#/').split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 120) } catch { return '' } }
const okuKuyruk = (): Rapor[] => { try { const v = JSON.parse(localStorage.getItem(KUYRUK) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const yazKuyruk = (l: Rapor[]) => { try { localStorage.setItem(KUYRUK, JSON.stringify(l.slice(-50))) } catch { /* voll */ } }

let gonderiliyor = false
async function kuyruguGonder() {
  if (gonderiliyor) return
  const l = okuKuyruk(); if (!l.length) return
  gonderiliyor = true
  try {
    const parti = l.slice(0, 30)
    const r = await fetch(API_BASE + '/mobile/crash', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raporlar: parti }) })
    if (r.ok) yazKuyruk(okuKuyruk().filter((x) => !parti.some((p) => p.id === x.id)))
  } catch { /* offline: später */ } finally { gonderiliyor = false }
}

let sonImza = '', sonZeit = 0
/** Fehler melden (auch aus der FehlerGrenze). Gleicher Fehler innerhalb 5 s wird zusammengezählt. */
export async function hataBildir(kind: Kind, hata: unknown, componentStack?: string): Promise<void> {
  if (!IST_APP) return
  try {
    const e = hata as { message?: string; stack?: string } | null
    const message = String(e?.message || hata || 'Bilinmeyen hata').slice(0, 1000)
    const imza = kind + '|' + message
    const l = okuKuyruk()
    if (imza === sonImza && Date.now() - sonZeit < 5000 && l.length) { l[l.length - 1].count++; yazKuyruk(l); return }
    sonImza = imza; sonZeit = Date.now()
    const [s, c] = await Promise.all([appSurum(), cihazBilgi()])
    l.push({ id: installId().slice(0, 12) + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, fatal: kind === 'js_fatal',
      message, stack: String(e?.stack || '').slice(0, 8000), componentStack: componentStack?.slice(0, 4000), screen: ekran(), ts: Date.now(),
      appVersion: s.surum, versionCode: s.kod, build: __KAPBENI_ORTAM__ === 'prod' ? 'prod' : 'staging', platform: platform(),
      osVersion: c.osSurum, brand: c.marka, manufacturer: c.uretici, model: c.model, lang: aktifDil(), installId: installId(), count: 1 })
    yazKuyruk(l)
    setTimeout(kuyruguGonder, 2000)
  } catch { /* Melden darf nie selbst stören */ }
}

async function ping(source: 'launch' | 'resume' | 'push' | 'app_link') {
  try {
    const [s, c] = await Promise.all([appSurum(), cihazBilgi()])
    let token: string | null = null
    try { token = localStorage.getItem('sg_token') } catch { /* privat */ }
    await fetch(API_BASE + '/mobile/ping', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ installId: installId(), platform: platform(), appVersion: s.surum, versionCode: s.kod, osVersion: c.osSurum,
        lang: aktifDil(), brand: c.marka || c.uretici, model: c.model, source }) })
  } catch { /* offline */ }
}

/** Fix 27 (Punkt 3): Tipp auf eine Push kam in der SPA an (Zähler source 'push', Admin › Uygulama). */
export function pushPing(): void { if (IST_APP) ping('push') }

let gestartet = false
/** main.tsx ruft das einmal auf (nur App). */
export function izlemeBaslat(): void {
  if (!IST_APP || gestartet) return
  gestartet = true
  window.addEventListener('error', (ev) => { if (ev.error || ev.message) hataBildir('js', ev.error || ev.message) })
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason as { name?: string } | null
    // Abgebrochene Abrufe sind keine Fehler
    if (r && (r.name === 'AbortError')) return
    hataBildir('js', ev.reason)
  })
  setTimeout(() => { ping('launch'); kuyruguGonder() }, 1500)
  import('@capacitor/app').then(({ App }) => App.addListener('resume', () => { ping('resume'); kuyruguGonder() })).catch(() => {})
}
