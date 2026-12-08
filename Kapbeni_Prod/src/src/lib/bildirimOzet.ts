// Zaehler fuer Glocke (Benachrichtigungen) und Mesajlar-Abzeichen (ungelesene
// Chat-Nachrichten), v1.35. Vorher kam das Mesajlar-Abzeichen aus Mock-Daten.
//
// Sammelliste 4, Punkt 7 (07.12.2026): EIN gemeinsamer Zähler-Zustand für die ganze App.
//  - Server: lib/canli.js. Glocke = ungelesene Bildirimler OHNE Chat-Meldungen (die stecken im
//    Mesajlar-Zähler), Mesajlar = ungelesene Nachrichten. Oben (Glocke/Navbar) und unten (BottomNav)
//    lesen dieselbe Quelle → nie mehr auseinander.
//  - Live über Socket.IO (Ereignis 'sayac', Anmeldung mit dem JWT im Handshake).
//  - Nachladen beim Start, bei Rückkehr in den Vordergrund (Tab sichtbar, App-Resume über
//    @capacitor/app), auf 'kapbeni:bildirim-yenile' und alle 30 s als Sicherheitsnetz.
import { useCallback, useEffect, useRef, useState } from 'react'
import { bildirimlerApi, type BildirimOzet } from '../api'
import { API_KOK, IST_APP } from './app'

export const BILDIRIM_YENILE = 'kapbeni:bildirim-yenile'
/** Wird bei jedem neuen Zählerstand ausgelöst (z. B. damit Mesajlar die Liste nachlädt). */
export const SAYAC_DEGISTI = 'kapbeni:sayac'
export const bildirimYenile = () => { try { window.dispatchEvent(new Event(BILDIRIM_YENILE)) } catch { /* SSR/Test */ } }

const LEER: BildirimOzet = { bildirim: 0, mesaj: 0 }
const TOKEN = 'sg_token'

/** kontoId (E2E 26 F1): beim Kontowechsel Zähler leeren und Socket mit dem neuen Token neu verbinden. */
export function useBildirimOzet(angemeldet: boolean, kontoId: string = '') {
  const [ozet, setOzet] = useState<BildirimOzet>(LEER)
  const sonRef = useRef<BildirimOzet>(LEER)
  const uebernehmen = useCallback((d: Partial<BildirimOzet> | null | undefined) => {
    if (!d || typeof d.bildirim !== 'number') return
    const neu = { bildirim: d.bildirim, mesaj: Number(d.mesaj) || 0 }
    const alt = sonRef.current
    sonRef.current = neu
    setOzet(neu)
    if (alt.bildirim !== neu.bildirim || alt.mesaj !== neu.mesaj) {
      try { window.dispatchEvent(new CustomEvent(SAYAC_DEGISTI, { detail: neu })) } catch { /* alt */ }
    }
  }, [])
  const yenile = useCallback(async () => {
    if (!angemeldet) { sonRef.current = LEER; setOzet(LEER); return }
    try { uebernehmen(await bildirimlerApi.ozet()) } catch { /* offline/abgemeldet: alten Stand behalten */ }
  }, [angemeldet, kontoId, uebernehmen])

  useEffect(() => {
    // F1: Stand des vorherigen Kontos nie stehen lassen
    sonRef.current = LEER
    setOzet(LEER)
    yenile()
    if (!angemeldet) return
    let aktiv = true
    let sock: { disconnect: () => void; connected: boolean; connect: () => void; emit: (e: string) => void } | null = null
    const takt = setInterval(() => { if (document.visibilityState === 'visible') yenile() }, 30000)
    const vordergrund = () => {
      if (document.visibilityState !== 'visible') return
      yenile()
      if (sock && !sock.connected) sock.connect()
    }
    document.addEventListener('visibilitychange', vordergrund)
    window.addEventListener(BILDIRIM_YENILE, yenile)
    // App: Rückkehr aus dem Hintergrund (visibilitychange kommt in der WebView nicht immer)
    let resumeAbo: { remove: () => void } | null = null
    if (IST_APP) {
      import('@capacitor/app').then(({ App }) => App.addListener('resume', vordergrund))
        .then((h) => { if (aktiv) resumeAbo = h; else h.remove() }).catch(() => {})
    }
    // Socket erst nach dem ersten Render laden (eigener Chunk, blockiert den Start nicht)
    import('socket.io-client').then(({ io }) => {
      if (!aktiv) return
      const token = (() => { try { return localStorage.getItem(TOKEN) } catch { return null } })()
      if (!token) return
      const s = io(API_KOK || undefined, { path: '/socket.io', transports: ['websocket', 'polling'], auth: { token },
        reconnectionDelay: 2000, reconnectionDelayMax: 30000 })
      s.on('sayac', (d: BildirimOzet) => uebernehmen(d))
      // Paket D1 (P26): Sofort-Ereignis (neue Nachricht) → Hinweis/Ton und Nachladen der offenen Unterhaltung
      s.on('olay', (d: unknown) => { try { window.dispatchEvent(new CustomEvent('kapbeni:olay', { detail: d })) } catch { /* alt */ } })
      sock = s
    }).catch(() => { /* ohne Socket bleibt das Nachladen */ })
    return () => {
      aktiv = false
      clearInterval(takt)
      document.removeEventListener('visibilitychange', vordergrund)
      window.removeEventListener(BILDIRIM_YENILE, yenile)
      resumeAbo?.remove()
      sock?.disconnect()
    }
  }, [angemeldet, kontoId, yenile, uebernehmen])

  return { ...ozet, yenile }
}
