// ════════════════════════════════════════════════════════════════════════════
//  Pfad-Adressen auf die Hash-Adressen der SPA abbilden (23.12.2026).
//
//  Die SPA kennt nur Hash-Adressen (#/kvkk). Wer /kvkk oder /ilanim (alte Mail-Links) aufruft, landete
//  bisher auf der Startseite. nginx liefert unbekannte Pfade jetzt mit Status 404 und dieser index.html;
//  hier wird daraus #/<pfad>, sodass die vorhandene „Sayfa bulunamadı“-Ansicht erscheint.
//  Muss vor App/AuthContext/girisBaglantisi geladen werden, weil diese den Hash schon beim Import lesen.
//  Erlaubte Pfade: ops/nginx/spa-adressen.conf – neue Routen dort mit eintragen.
// ════════════════════════════════════════════════════════════════════════════
import { APP_BAU, IST_APP } from './app'

// Alte Pfade, die anders heißen als die Route
const UMBENANNT: Record<string, string> = { '/ilanim': '/panel/ilanlarim', '/ilanlar': '/kesfet' }
// Pfade ohne eigene Ansicht: wie bisher Startseite
const STARTSEITE = /^\/(index\.html|dogrula|app(\/.*)?)$/

if (!APP_BAU && !IST_APP) {
  const { pathname, search, hash } = window.location
  const pfad = pathname.replace(/\/+$/, '')
  if (pfad && !hash && !STARTSEITE.test(pfad)) {
    // search bleibt vorne (?dil=) und geht zusätzlich in den Hash (?q=, ?tip=)
    try { window.history.replaceState(null, '', `/${search}#${UMBENANNT[pfad] || pfad}${search}`) } catch { /* bleibt Startseite */ }
  }
}
