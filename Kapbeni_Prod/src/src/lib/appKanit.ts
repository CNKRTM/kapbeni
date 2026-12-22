// ════════════════════════════════════════════════════════════════════════════
//  Fix 35 (Burak 22.12.2026): App-Beweis über Google Play Integrity. Läuft nur in der nativen App und nur,
//  wenn der Server ihn verlangt (Admin › Sistem Ayarları). Server: api/src/lib/appKanit.js.
//  `ham` ist das ursprüngliche fetch (ohne Umlenkung), damit der Beweis nicht auf sich selbst wartet.
// ════════════════════════════════════════════════════════════════════════════
import { registerPlugin } from '@capacitor/core'

const KapBeniKanit = registerPlugin<{ token(o: { nonce: string }): Promise<{ token: string }> }>('KapBeniKanit')
const GUELTIG_MS = 11 * 3600 * 1000
const WARTEN_MS = 15000
/** Diese Aufrufe prüft der Server auf den Beweis – sie warten auf ihn */
const NOETIG = /\/api\/(auth\/(giris|kayit|kurumsal-kayit|sifre-unuttum)|ilanlar)\/?$/

let kanit = ''
let bis = 0
let laeuft: Promise<void> | null = null

async function hole(ham: typeof fetch, api: string, kopf: HeadersInit): Promise<void> {
  const n = await ham(`${api}/app-kanit/nonce`, { headers: kopf }).then((r) => r.json())
  if (!n?.aktif) { kanit = ''; bis = Date.now() + 10 * 60 * 1000; return }
  const { token } = await KapBeniKanit.token({ nonce: n.nonce })
  const d = await ham(`${api}/app-kanit`, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).then((r) => r.json())
  if (d?.kanit) { kanit = d.kanit; bis = Date.now() + GUELTIG_MS }
}

/** Beweis für diesen Aufruf ('' = keiner). Scheitert er, entscheidet der Server. */
export async function appKanit(ham: typeof fetch, api: string, url: string, methode: string, kopf: HeadersInit): Promise<string> {
  if (methode.toUpperCase() !== 'POST' || !NOETIG.test(url.split('?')[0])) return kanit
  if (Date.now() >= bis) {
    laeuft = laeuft || hole(ham, api, kopf).catch(() => { /* ohne Beweis weiter */ }).finally(() => { laeuft = null })
    await Promise.race([laeuft, new Promise((r) => setTimeout(r, WARTEN_MS))])
  }
  return kanit
}
