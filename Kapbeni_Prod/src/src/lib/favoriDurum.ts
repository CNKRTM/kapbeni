// ════════════════════════════════════════════════════════════════════════════
//  Fix 5 (Punkt 2): Ein gemeinsamer Favoritenstatus für alle Kartenlisten.
//
//  Vorher bekam jede Liste den Herz-Zustand über `listing.isFavorite` – gesetzt
//  von der jeweiligen Seite (Startseite, Keşfet, Profil …). Reihen, die ihre
//  İlanlar selbst laden (Benzer ilanlar, Diğer ilanlar, Satıcının diğer
//  ilanları), bekamen ihn nie und zeigten ein leeres Herz, obwohl die Anzeige
//  Favorit ist.
//
//  Jetzt meldet App.tsx die Favoriten-IDs (aus GET /api/favoriler) hierher, und
//  ProductCard liest sie direkt. Damit nutzen alle Karten in Web und App
//  dieselbe Quelle. Solange App.tsx noch nichts gemeldet hat (null), gilt
//  weiter `listing.isFavorite` als Rückfall.
// ════════════════════════════════════════════════════════════════════════════
import { useSyncExternalStore } from 'react'

let aktuell: ReadonlySet<string> | null = null
const hoerer = new Set<() => void>()

/** Von App.tsx aufgerufen, sobald sich die Favoriten ändern (auch leer nach Abmelden). */
export function favoriIdsSetze(ids: ReadonlySet<string> | null) {
  if (ids === aktuell) return
  aktuell = ids
  hoerer.forEach((h) => h())
}

function abonnieren(h: () => void) {
  hoerer.add(h)
  return () => { hoerer.delete(h) }
}

function lesen() { return aktuell }

/** Aktuelle Favoriten-IDs oder null, wenn noch keine gemeldet wurden. */
export function useFavoriIds(): ReadonlySet<string> | null {
  return useSyncExternalStore(abonnieren, lesen, lesen)
}

/** Herz-Zustand einer Karte: gemeinsamer Status, sonst der Wert am İlan. */
export function istFavori(ids: ReadonlySet<string> | null, id: string | undefined, rueckfall?: boolean): boolean {
  if (ids && id) return ids.has(id)
  return !!rueckfall
}
