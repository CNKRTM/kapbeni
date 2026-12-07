// ════════════════════════════════════════════════════════════════════════════
//  Browser-History für die SPA.
//
//  Vorher hatte die App gar keine History-Anbindung: die Ansicht steckte
//  ausschließlich in React-State (activeTab, selectedListing, …), der Browser
//  kannte nur den initialen Seitenaufruf. Zurück verließ deshalb kapbeni.com.
//
//  Hier wird der sichtbare Zustand auf eine Hash-URL abgebildet und zurück.
//  Hash statt Pfad, weil die Legal-Seiten bereits Hash nutzen (#/kullanim-…)
//  und nginx alles auf index.html leitet — so bleiben beide Systeme verträglich.
// ════════════════════════════════════════════════════════════════════════════
import { HUKUK_SLUGS, HUKUK_ALIAS } from './pages/legal/hukukMetinleri'

export interface NavState {
  tab: string
  ilanId?: string | null      // UUID — Detailansicht
  kategori?: string | null    // Slug — Kategorie-Ansicht
  saticiId?: string | null    // Verkäuferprofil
  panelTab?: string | null    // Unterreiter im Panel
  sohbetId?: string | null    // geöffnete Konversation
  q?: string | null           // abgeschickter Suchbegriff
  // Vollbild-Overlays mit eigener Route (Auftragssammlung K, v1.30): liegen
  // ueber der aktuellen Ansicht; Zurueck schliesst sie und laesst die Ansicht darunter stehen.
  ek?: 'destek' | 'paketler' | null
  /** Reiter der Preisseite #/paketler?tip=bireysel|kurumsal (Sitzung 21); null = Standard */
  paketTip?: 'bireysel' | 'kurumsal' | null
  /** Paket P3: Originaladresse einer unbekannten Route (tab 'bulunamadi'), bleibt in der Adresszeile stehen */
  yol?: string | null
}

// Paket P3: Sonderadressen, die beim Laden von App.tsx/AuthContext/girisBaglantisi selbst ausgewertet
// und gesäubert werden. Für sie bleibt hashZuNav() bei null (nicht zuständig), sonst zeigte die
// 404-Seite kurz auf, bevor die Adresse ersetzt ist.
const SONDER_ADRESSEN = ['yeni-sifre', 'google-giris', 'odeme']

// Hash-Adressen der Legal-Seiten. Diese verwaltet App.tsx weiterhin selbst;
// hashZuNav() gibt für sie null zurück, damit sich beide nicht ins Gehege kommen.
// Seit Arbeitspaket D: 15 Rechtstexte (HUKUK_SLUGS) + Hakkımızda/Nasıl Çalışır,
// dazu Alias-Adressen (werden in App.tsx per location.replace umgeleitet).
// Eine Abschnittsangabe (#/kvkk?b=<id>) gehört zur selben Seite.
// Sammelliste 2: Kimlik-Vertrauensseite, App-Seite (Ziel des QR-Codes) und Açık kaynak lisansları
export const LEGAL_SLUGS = [...HUKUK_SLUGS, 'hakkimizda', 'nasil-calisir', 'kimlik-dogrulama', 'uygulama', 'acik-kaynak-lisanslari']

/** Slug der Rechtsseite (auch Alias) oder null, wenn der Hash keine ist. */
export function legalSlug(hash: string): string | null {
  const m = (hash || '').match(/^#\/([a-z0-9-]+)(?:\?.*)?$/)
  if (!m) return null
  const s = m[1]
  if (LEGAL_SLUGS.includes(s) || s in HUKUK_ALIAS) return s
  return null
}

const TAB_ZU_PFAD: Record<string, string> = {
  home: '/', discover: '/kesfet', messages: '/mesajlar', favorites: '/favoriler',
  // Paket P3: '/admin' entfällt mit dem alten SPA-AdminPanel (Admin nur noch unter /kapbeniadmin/admin)
  dashboard: '/panel', profile: '/profil', ayarlar: '/ayarlar',
}
const PFAD_ZU_TAB: Record<string, string> = Object.fromEntries(
  Object.entries(TAB_ZU_PFAD).map(([t, p]) => [p, t])
)

/** Sichtbarer Zustand → Hash. Reihenfolge = Spezifität: das Konkreteste gewinnt. */
export function navZuHash(s: NavState): string {
  // Paket P3: 404 behält die aufgerufene Adresse
  if (s.tab === 'bulunamadi') return s.yol || '#/'
  if (s.ek === 'destek') return '#/destek'
  if (s.ek === 'paketler') return s.paketTip ? `#/paketler?tip=${s.paketTip}` : '#/paketler'
  if (s.tab === 'details' && s.ilanId) return `#/ilan/${encodeURIComponent(s.ilanId)}`
  if (s.tab === 'satici' && s.saticiId) return `#/satici/${encodeURIComponent(s.saticiId)}`
  if (s.tab === 'messages' && s.sohbetId) return `#/mesajlar/${encodeURIComponent(s.sohbetId)}`
  if (s.tab === 'dashboard' && s.panelTab) return `#/panel/${encodeURIComponent(s.panelTab)}`
  if (s.tab === 'discover') {
    // Stufe B: Suche innerhalb einer Kategorie → #/kategori/<slug>?q=
    if (s.kategori) return `#/kategori/${encodeURIComponent(s.kategori)}${s.q ? `?q=${encodeURIComponent(s.q)}` : ''}`
    if (s.q) return `#/arama?q=${encodeURIComponent(s.q)}`
  }
  return '#' + (TAB_ZU_PFAD[s.tab] || '/')
}

/**
 * Hash → sichtbarer Zustand.
 * null bedeutet: nicht zuständig (Legal-Seite oder unbekannt) — App.tsx
 * entscheidet dann selbst, damit wir keine fremden Hashes überschreiben.
 */
/** decodeURIComponent wirft bei kaputtem Percent-Encoding ("100%", "%E0%A4%A").
 *  Ein einziges verstuemmeltes Zeichen in einem geteilten Link wuerde sonst die
 *  gesamte App beim Start abbrechen — weisse Seite ohne Navbar und Footer. */
const sicherDecode = (v: string): string => {
  try { return decodeURIComponent(v) } catch { return v }
}

export function hashZuNav(hash: string): NavState | null {
  const h = (hash || '').trim()
  if (!h || h === '#' || h === '#/') return { tab: 'home' }
  if (legalSlug(h)) return null

  const [pfadTeil, queryTeil] = h.replace(/^#/, '').split('?')
  let params: URLSearchParams
  try { params = new URLSearchParams(queryTeil || '') } catch { params = new URLSearchParams() }
  const teile = pfadTeil.split('/').filter(Boolean)
  if (!teile.length) return { tab: 'home' }

  const [kopf, rest] = [teile[0], teile[1] ? sicherDecode(teile[1]) : null]
  switch (kopf) {
    case 'ilan':     return rest ? { tab: 'details', ilanId: rest } : { tab: 'home' }
    case 'satici':   return rest ? { tab: 'satici', saticiId: rest } : { tab: 'home' }
    case 'kategori': return rest ? { tab: 'discover', kategori: rest, q: params.get('q') ? sicherDecode(params.get('q') || '') : null } : { tab: 'discover' }
    case 'arama':    return { tab: 'discover', q: sicherDecode(params.get('q') || '') }
    case 'mesajlar': return { tab: 'messages', sohbetId: rest }
    case 'panel':    return { tab: 'dashboard', panelTab: rest }
    // Direkteinstieg/Reload: die Startseite liegt darunter
    case 'destek':   return { tab: 'home', ek: 'destek' }
    // Preisseite: Reiter aus ?tip= (auch #/paketler/kurumsal aus der Gestaltungsvorlage)
    case 'paketler': {
      const tip = params.get('tip') || rest
      return { tab: 'home', ek: 'paketler', paketTip: tip === 'kurumsal' || tip === 'bireysel' ? tip : null }
    }
    default: {
      const tab = PFAD_ZU_TAB['/' + kopf]
      if (tab) return { tab }
      if (SONDER_ADRESSEN.includes(kopf)) return null
      // Paket P3: unbekannte Route → 404-Seite (vorher blieb still die vorige Ansicht stehen)
      return { tab: 'bulunamadi', yol: h }
    }
  }
}

/** Vergleichsschlüssel — verhindert doppelte History-Einträge für denselben Zustand. */
export const navSchluessel = (s: NavState) =>
  [s.tab, s.ilanId || '', s.kategori || '', s.saticiId || '', s.panelTab || '', s.sohbetId || '', s.q || '', s.ek || '', s.paketTip || '', s.yol || ''].join('|')
