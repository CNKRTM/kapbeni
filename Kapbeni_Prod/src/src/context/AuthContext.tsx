import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { pushCikis } from '../lib/push'
import { authApi, User } from '../api'
import { GB_TOKEN, girisBaglantisiKullan, gbHinweisSil } from '../lib/girisBaglantisi'

interface AuthContextType {
  user: User | null
  token: string | null
  isLoggedIn: boolean
  /** E2E-1 F14: Token vorhanden, /auth/ben läuft noch → Seiten zeigen „Yükleniyor…“ statt „giriş yapın“. */
  oturumYukleniyor: boolean
  /** Liefert einen Hinweistext, z. B. wenn die Anmeldung einen Loeschantrag widerrufen hat. */
  login: (email: string, password: string, turnstile?: string | null) => Promise<string | null>
  register: (ad: string, email: string, phone: string, password: string, turnstile?: string | null) => Promise<void>
  loginWithToken: (token: string, user: User) => void
  logout: () => void
  setUser: (user: User | null) => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(() => {
    // Rueckkehr vom Google-Login (v1.21, Geruest): #/google-giris?token=… -> Token uebernehmen, Adresse saeubern
    const m = window.location.hash.match(/^#\/google-giris\?token=([^&]+)/)
    if (m) { try { localStorage.setItem('sg_token', decodeURIComponent(m[1])) } catch { /* privat */ } window.history.replaceState(null, '', '#/') }
    return localStorage.getItem('sg_token')
  })

  const [meBitti, setMeBitti] = useState(false)
  // Normale Anmeldung da → Hinweis „Link abgelaufen“ aus der Mail entfernen
  useEffect(() => { if (user && (user as any).oturum_kapsam !== 'super_kasse') gbHinweisSil() }, [user])
  useEffect(() => {
    let abgebrochen = false
    // Sitzung 24: Login-Link aus der Mail (#/panel/ilanlarim?…&gb=) – nur ohne bestehende Anmeldung einlösen.
    // Ergebnis ist eine Link-Sitzung (nur İlanlarım + Kasse, Server prüft). meBitti bleibt bis dahin false,
    // damit das Anmeldefenster nicht vorschnell aufgeht.
    if (GB_TOKEN && !localStorage.getItem('sg_token')) {
      girisBaglantisiKullan(GB_TOKEN).then((t) => {
        if (abgebrochen) return
        if (!t) { setMeBitti(true); return }
        try { localStorage.setItem('sg_token', t) } catch { /* privat */ }
        setToken(t)
        holen(1)
      })
      return () => { abgebrochen = true }
    }
    if (!localStorage.getItem('sg_token')) { setMeBitti(true); return }

    // Nur eine ECHTE Ablehnung beendet die Sitzung. Vorher loeschte jeder
    // Fehlschlag den Token — ein 429 aus dem Rate-Limit, ein 500 oder ein
    // Netzaussetzer genuegte, und der Nutzer war mitten im Arbeiten abgemeldet.
    // Sichtbar wurde das als "ich bin ploetzlich wieder auf der Startseite".
    function holen(versuch: number) {
      authApi.me()
        .then((u) => { if (u && !abgebrochen) setUser(u); if (!abgebrochen) setMeBitti(true) })
        .catch((err: any) => {
          if (abgebrochen) return
          if (err?.message === 'Unauthorized') {
            localStorage.removeItem('sg_token')
            setToken(null)
            setMeBitti(true)
            return
          }
          // Voruebergehender Fehler: Sitzung behalten und einmal nachfassen.
          if (versuch < 2) setTimeout(() => holen(versuch + 1), 2500)
          else setMeBitti(true)
        })
    }
    holen(1)
    return () => { abgebrochen = true }
  }, [])

  const login = async (email: string, password: string, turnstile?: string | null) => {
    const data = await authApi.login(email, password, turnstile)
    localStorage.setItem('sg_token', data.token)
    setToken(data.token)
    let id: string | undefined
    try {
      const payload = JSON.parse(atob(data.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      id = payload.id ?? payload.kullanici_id ?? payload.sub
    } catch {}
    setUser({ ...(data.user || {}), id: id ?? data.user?.id })
    try {
      const fresh = await authApi.me()
      if (fresh) setUser(fresh)
    } catch {}
    return (data as any).bilgi || null
  }

  const register = async (ad: string, email: string, phone: string, password: string, turnstile?: string | null) => {
    const data = await authApi.register(ad, email, phone, password, turnstile)
    localStorage.setItem('sg_token', data.token)
    setToken(data.token)
    let id: string | undefined
    try {
      const payload = JSON.parse(atob(data.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      id = payload.id ?? payload.kullanici_id ?? payload.sub
    } catch {}
    setUser({ ...(data.user || {}), id: id ?? data.user?.id })
    try {
      const fresh = await authApi.me()
      if (fresh) setUser(fresh)
    } catch {}
  }

  const loginWithToken = (t: string, u: User) => {
    localStorage.setItem('sg_token', t)
    setToken(t)
    setUser(u)
  }

  const logout = () => {
    // Paket D1: Gerät für Push abmelden – VOR dem Entfernen des Tokens (ve liest ihn sofort)
    pushCikis()
    localStorage.removeItem('sg_token')
    // E2E 26 F1 (Datenschutz): kontobezogene Reste im Browser entfernen, damit das nächste Konto
    // auf demselben Gerät nichts davon sieht (letzte Suchen, Sprungziele aus Login-Link/Kurulum).
    try {
      localStorage.removeItem('kapbeni_son_aramalar')
      for (const k of ['kb_ilanlarim_super', 'kb_ilanlarim_ilan', 'kb_kurulum_ac']) sessionStorage.removeItem(k)
    } catch { /* Speicher gesperrt */ }
    setToken(null)
    setUser(null)
  }

  const refreshUser = async () => {
    try {
      const u = await authApi.me()
      if (u) setUser(u)
    } catch {}
  }

  return (
    <AuthContext.Provider value={{ user, token, isLoggedIn: !!user, oturumYukleniyor: !user && !meBitti && (!!token || !!GB_TOKEN), login, register, loginWithToken, logout, setUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
