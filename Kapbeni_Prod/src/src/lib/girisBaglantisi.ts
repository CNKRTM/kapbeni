// ════════════════════════════════════════════════════════════════════════════
//  Login-Link aus der Mail (Süper-Sammelkasse, Sitzung 24, 07.12.2026).
//
//  Die Mail führt auf #/panel/ilanlarim?super=1[&ilan=<uuid>]&gb=<token>. Beim Laden des Moduls
//  (vor dem ersten Render) wird gb aus der Adresse genommen (replaceState, damit der Token nicht in
//  der History/Teilen-Links bleibt). AuthContext löst ihn über POST /api/auth/giris-baglantisi ein,
//  sofern noch keine normale Anmeldung besteht. Ergebnis ist eine Link-Sitzung (kapsam 'super_kasse'):
//  nur İlanlarım und Kasse; alles andere verlangt die normale Anmeldung (Server prüft das).
// ════════════════════════════════════════════════════════════════════════════
import { API_BASE } from './app'

export const GB_TOKEN: string | null = (() => {
  if (typeof window === 'undefined') return null
  const h = window.location.hash
  const m = h.match(/^#\/panel\/ilanlarim\?(.*)$/)
  if (!m) return null
  try {
    const q = new URLSearchParams(m[1])
    const t = q.get('gb')
    if (!t) return null
    q.delete('gb')
    const rest = q.toString()
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + '#/panel/ilanlarim' + (rest ? `?${rest}` : ''))
    return /^[A-Za-z0-9_-]{40,60}$/.test(t) ? t : null
  } catch { return null }
})()

/** Hinweis nach fehlgeschlagener Einlösung (abgelaufen, schon benutzt …) für die Anmeldeansicht. */
export const GB_HATA_KEY = 'kb_gb_hata'

// Nacharbeit 07.12.2026: abgelaufener oder schon benutzter Link führt freundlich zur normalen Anmeldung.
// Die Route #/panel/ilanlarim?super=1[&ilan=…] bleibt stehen (App.tsx merkt die Auswahl in sessionStorage),
// App.tsx öffnet das Anmeldefenster, nach der Anmeldung zeigt İlanlarım direkt die Süper-Auswahl.
// Texte sind i18n-Schlüssel (TR), Übersetzungen in i18n/<dil>/super.ts.
const GB_HINWEIS: Record<string, string> = {
  suresi_doldu: 'Bağlantının süresi doldu (30 dakika geçerlidir). Giriş yaptıktan sonra doğrudan İlanlarım’a ve Süper İlan seçimine dönersiniz.',
  kullanildi: 'Bu bağlantı daha önce kullanıldı. Giriş yaptıktan sonra doğrudan İlanlarım’a ve Süper İlan seçimine dönersiniz.',
  hesap: 'Hesap kullanılamıyor.',
  gecersiz: 'Bağlantı geçersiz. Giriş yaptıktan sonra doğrudan İlanlarım’a ve Süper İlan seçimine dönersiniz.',
}
const hinweisSetzen = (durum: string | undefined) => {
  try { sessionStorage.setItem(GB_HATA_KEY, GB_HINWEIS[String(durum || '')] || GB_HINWEIS.gecersiz) } catch { /* privat */ }
}
/** Gespeicherten Hinweis lesen (TR-Schlüssel) oder null. */
export function gbHinweis(): string | null {
  try { return sessionStorage.getItem(GB_HATA_KEY) } catch { return null }
}
/** Hinweis entfernen (nach normaler Anmeldung). */
export function gbHinweisSil() {
  try { sessionStorage.removeItem(GB_HATA_KEY) } catch { /* privat */ }
}

/** Token einlösen → Sitzungs-Token oder null (Hinweis in sessionStorage GB_HATA_KEY, türkischer Schlüssel). */
export async function girisBaglantisiKullan(token: string): Promise<string | null> {
  try {
    const r = await fetch(`${API_BASE}/auth/giris-baglantisi`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    })
    const d = await r.json().catch(() => ({}))
    if (r.ok && typeof d.token === 'string') { gbHinweisSil(); return d.token }
    hinweisSetzen(d.durum)
  } catch { hinweisSetzen('gecersiz') }
  return null
}
